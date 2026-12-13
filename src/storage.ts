import { LocalDatabaseUnavailable, localDatabase, localTransaction } from './local-database'
import { fileProjectIds, fileProjectWrite, readFileProject, readFileSnapshot, removeFileProject, removeFileSnapshot,
  writeFileProject, writeFileSnapshot } from './project-files'
import type { Dataset, Project, Result, Rule } from './research'
import type { AgentRun } from './agent-types'
import { projectWorksheets, removeProjectWorksheet } from './project-worksheets'
import { isTauri } from '@tauri-apps/api/core'

// Opening at the existing version lets an older project window keep using the database.
const projectDatabase = localDatabase({
  name: 'legal-empirical-workbench',
  label: '本地项目存储',
  upgrade(db) {
    if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' })
    if (!db.objectStoreNames.contains('workbooks')) db.createObjectStore('workbooks', { keyPath: 'id' })
  },
})

const separateSnapshotDatabase = localDatabase({
  name: 'legal-empirical-workbench-workbooks',
  label: '本地导入备份存储',
  upgrade(db) {
    db.createObjectStore('workbooks', { keyPath: 'id' })
  },
})

async function snapshotDatabase() {
  const db = await projectDatabase()
  return db.objectStoreNames.contains('workbooks') ? db : separateSnapshotDatabase()
}

export type SourceSnapshot = { id: string; original: ArrayBuffer; synced?: ArrayBuffer }
export type ProjectSummary = { id: string; name: string; recordCount: number | null; resultCount: number }
const summaryPrefix = 'legal-empirical-project-summary:'

export function projectSummary(project: Project): ProjectSummary {
  const sheets = projectWorksheets(project)
  return { id: project.id, name: project.name, recordCount: sheets.length ? sheets.reduce((total, sheet) => total + sheet.dataset.records.length, 0) : null,
    resultCount: project.results.length }
}

function parseSummary(key: string, value: string | null): ProjectSummary | undefined {
  try {
    if (!value) return
    const summary = JSON.parse(value) as ProjectSummary | null
    if (typeof summary?.id === 'string' && key === summaryPrefix + summary.id && typeof summary.name === 'string' &&
      (summary.recordCount === null || Number.isSafeInteger(summary.recordCount) && summary.recordCount >= 0) &&
      Number.isSafeInteger(summary.resultCount) && summary.resultCount >= 0) return summary
  } catch { /* A damaged summary can be rebuilt from its project. */ }
}

export function cachedProjectSummaries(): ProjectSummary[] {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(summaryPrefix)).flatMap(key => {
      const summary = parseSummary(key, localStorage.getItem(key))
      return summary ? [summary] : []
    })
  } catch {
    return []
  }
}

function cacheProjectSummary(project: Project) {
  try { localStorage.setItem(summaryPrefix + project.id, JSON.stringify(projectSummary(project))) }
  catch { /* The project remains available from IndexedDB. */ }
}

export function onProjectSummaryChanged(change: (id: string, summary?: ProjectSummary) => void) {
  function receive(event: StorageEvent) {
    if (!event.key?.startsWith(summaryPrefix)) return
    if (event.newValue === null) {
      change(event.key.slice(summaryPrefix.length))
      return
    }
    const summary = parseSummary(event.key, event.newValue)
    if (summary) change(summary.id, summary)
  }
  window.addEventListener('storage', receive)
  return () => window.removeEventListener('storage', receive)
}

export async function getSourceSnapshot(id: string): Promise<SourceSnapshot | undefined> {
  const storedFile = await readFileSnapshot(id).catch(() => undefined)
  if (storedFile) return storedFile
  const db = await projectDatabase()
  if (db.objectStoreNames.contains('workbooks')) {
    const snapshot = await localTransaction<SourceSnapshot | undefined>(db, 'workbooks', 'readonly', store => store.get(id))
    if (snapshot) return snapshot
  }
  return localTransaction(await separateSnapshotDatabase(), 'workbooks', 'readonly', store => store.get(id))
}

export async function saveSourceSnapshot(snapshot: SourceSnapshot): Promise<void> {
  await localTransaction(await snapshotDatabase(), 'workbooks', 'readwrite', store => store.put(snapshot))
}

export async function saveSourceVersion(id: string, synced?: ArrayBuffer): Promise<boolean> {
  const storedFile = await readFileSnapshot(id).catch(() => undefined)
  if (storedFile) return fileProjectWrite('snapshot:' + id, async () => {
    const current = await readFileSnapshot(id)
    if (!current) return false
    await writeFileSnapshot({ ...current, synced })
    return true
  })
  async function update(db: IDBDatabase) {
    const previous = await localTransaction(db, 'workbooks', 'readwrite', store => {
      const entry: IDBRequest<SourceSnapshot | undefined> = store.get(id)
      entry.onsuccess = () => {
        if (entry.result) store.put({ ...entry.result, synced })
      }
      return entry
    })
    return !!previous
  }

  const db = await projectDatabase()
  if (db.objectStoreNames.contains('workbooks') && await update(db)) return true
  return update(await separateSnapshotDatabase())
}

export async function listProjectIds(): Promise<string[]> {
  const [fileIds, primary] = await Promise.allSettled([
    fileProjectIds(),
    projectDatabase().then(db => localTransaction(db, 'projects', 'readonly', store => store.getAllKeys())),
  ])
  if (primary.status === 'rejected' && fileIds.status === 'rejected') throw primary.reason
  const keys = primary.status === 'fulfilled' ? primary.value.filter((key): key is string => typeof key === 'string') :
    cachedProjectSummaries().map(project => project.id)
  return [...new Set([...keys, ...(fileIds.status === 'fulfilled' ? fileIds.value : [])])]
}

export async function loadProject(id: string): Promise<Project | undefined> {
  const project = await readFileProject(id).catch(() => undefined) ??
    await localTransaction<Project | undefined>(await projectDatabase(), 'projects', 'readonly', store => store.get(id))
  if (project) cacheProjectSummary(project)
  return project
}

export async function saveProject(project: Project, sources?: SourceSnapshot | SourceSnapshot[], existingOnly = false): Promise<void> {
  const snapshots = Array.isArray(sources) ? sources : sources ? [sources] : []
  if (isTauri() && !existingOnly || await readFileProject(project.id).catch(() => undefined)) {
    project = await persistFileProject(project, snapshots, existingOnly)
  } else {
    try { project = await persistProject(project, snapshots, existingOnly) }
    catch (error) {
      if (existingOnly || !(error instanceof LocalDatabaseUnavailable)) throw error
      try { project = await persistFileProject(project, snapshots, false) }
      catch (fileError) {
        throw new Error('无法保存到本机。可检查浏览器存储权限或空间后重试。', { cause: fileError })
      }
    }
  }
  cacheProjectSummary(project)
}

function persistFileProject(project: Project, snapshots: SourceSnapshot[], existingOnly: boolean) {
  return fileProjectWrite(project.id, async () => {
    if (existingOnly) {
      const current = await readFileProject(project.id)
      if (!current) throw new Error('该项目已不存在，无法保存更改。')
      project = preserveAgentWork(current, project)
    }
    const saved: string[] = []
    try {
      for (const snapshot of snapshots) {
        await writeFileSnapshot(snapshot)
        saved.push(snapshot.id)
      }
      await writeFileProject(project)
      return project
    }
    catch (error) {
      await Promise.allSettled(saved.map(removeFileSnapshot))
      throw error
    }
  })
}

async function persistProject(project: Project, snapshots: SourceSnapshot[], existingOnly: boolean): Promise<Project> {
  const db = await projectDatabase()
  const inline = snapshots.length > 0 && db.objectStoreNames.contains('workbooks')
  const backups = snapshots.length && !inline ? await separateSnapshotDatabase() : undefined
  // Older project databases keep source files in a separate database.
  if (backups) await localTransaction(backups, 'workbooks', 'readwrite', store => snapshots.map(source => store.put(source)).at(-1)!)
  const stores = inline ? ['workbooks'] : []
  function write(store: IDBObjectStore, transaction: IDBTransaction) {
    if (inline) for (const source of snapshots) transaction.objectStore('workbooks').put(source)
    return store.put(project)
  }
  try {
    if (!existingOnly) {
      await localTransaction(db, 'projects', 'readwrite', write, stores)
      return project
    }
    let existed = false
    await localTransaction(db, 'projects', 'readwrite', (store, transaction) => {
      const current: IDBRequest<Project | undefined> = store.get(project.id)
      current.onsuccess = () => {
        if (current.result === undefined) return
        existed = true
        project = preserveAgentWork(current.result, project)
        write(store, transaction)
      }
      return current
    }, stores)
    if (!existed) throw new Error('该项目已不存在，无法保存更改。')
    return project
  } catch (error) {
    if (backups) {
      await localTransaction(backups, 'workbooks', 'readwrite', store => snapshots.map(source => store.delete(source.id)).at(-1)!).catch(() => {})
    }
    throw error
  }
}

function projectBackupIds(project?: Project) {
  return project ? [...new Set(projectWorksheets(project).flatMap(({ dataset }) => {
    const id = dataset.workbook?.id ?? (dataset.sourceFileName ? dataset.id : undefined)
    return id ? [id] : []
  }))] : []
}

function preserveAgentWork(current: Project, incoming: Project): Project {
  if (!current.agentRuns && !incoming.agentRuns) return incoming
  const ids = new Set([...(current.agentRuns ?? []), ...(incoming.agentRuns ?? [])].flatMap(run => run.resultIds))
  const currentResults = new Map(current.results.filter(item => ids.has(item.id)).map(item => [item.id, item]))
  const retained = incoming.results.flatMap(item => {
    if (!ids.has(item.id)) return [item]
    const latest = currentResults.get(item.id)
    currentResults.delete(item.id)
    return latest ? [latest] : []
  })
  return { ...incoming, agentRuns: current.agentRuns, results: [...currentResults.values(), ...retained] }
}

async function mutateStoredProject(id: string, edit: (project: Project) => Project, obsoleteBackup?: () => string | undefined) {
  let changed: Project | undefined
  function editExisting(project?: Project) {
    if (!project) throw new Error('此项目已不存在。')
    return edit(project)
  }
  if (await readFileProject(id).catch(() => undefined)) {
    changed = await fileProjectWrite(id, async () => {
      const updated = editExisting(await readFileProject(id))
      await writeFileProject(updated)
      return updated
    })
  } else {
    const db = await projectDatabase()
    const inline = !!obsoleteBackup && db.objectStoreNames.contains('workbooks')
    let failure: unknown
    await localTransaction(db, 'projects', 'readwrite', (store, transaction) => {
      const request: IDBRequest<Project | undefined> = store.get(id)
      request.onsuccess = () => {
        try {
          changed = editExisting(request.result)
          store.put(changed)
          const backupId = obsoleteBackup?.()
          if (inline && backupId) transaction.objectStore('workbooks').delete(backupId)
        } catch (error) { failure = error; transaction.abort() }
      }
      return request
    }, inline ? ['workbooks'] : []).catch(error => { throw failure ?? error })
  }
  if (!changed) throw new Error('本机项目更新未完成。')
  cacheProjectSummary(changed)
  return changed
}

export function saveAgentRun(projectId: string, source: Dataset, rules: Rule[], run: AgentRun, results: Result[]) {
  return mutateStoredProject(projectId, project => {
    const stored = project.agentRuns?.find(item => item.id === run.id)
    const attempt = run.attempt ?? 1
    const storedAttempt = stored?.attempt ?? (stored ? 1 : 0)
    if (run.attemptId && stored?.attemptId === run.attemptId) return project
    if (storedAttempt !== attempt - 1) throw new Error('任务记录已在其他窗口更新，请从任务记录重新打开。')
    const sheet = projectWorksheets(project).find(item => item.dataset.id === source.id)
    if (!sheet || (sheet.dataset.revision ?? 0) !== (source.revision ?? 0) ||
        run.scope === 'filtered' && JSON.stringify(sheet.rules) !== JSON.stringify(rules)) {
      throw new Error('任务期间工作表或筛选条件发生变化，请按当前版本重新运行。')
    }
    const storedResults = new Set(project.results.map(result => result.id))
    return { ...project, agentRuns: [run, ...(project.agentRuns ?? []).filter(item => item.id !== run.id)],
      results: [...results.filter(result => !storedResults.has(result.id)), ...project.results] }
  })
}

export type StoredProjectContent = { kind: 'worksheet' | 'result' | 'result-chart'; projectId: string; id: string }

export async function deleteProjectContent(target: StoredProjectContent) {
  let backupId: string | undefined
  function edit(project: Project) {
    if (target.kind === 'worksheet') {
      const data = projectWorksheets(project).find(sheet => sheet.dataset.id === target.id)?.dataset
      if (!data) throw new Error('此工作表已不存在。')
      const updated = removeProjectWorksheet(project, target.id)
      const candidate = data.workbook?.id ?? (data.sourceFileName ? data.id : undefined)
      if (candidate && !projectBackupIds(updated).includes(candidate)) backupId = candidate
      return updated
    }
    const old = project.results.find(result => result.id === target.id)
    if (!old) throw new Error('此分析结果已不存在。')
    if (target.kind === 'result') return { ...project, results: project.results.filter(result => result.id !== target.id) }
    if (old.detail.kind !== 'statistical' || !old.detail.chart) throw new Error('此分析附图已不存在。')
    const { chart: _chart, ...detail } = old.detail
    return { ...project, results: project.results.map(result => result.id === target.id ? { ...result, detail } : result) }
  }

  const changed = await mutateStoredProject(target.projectId, edit, () => backupId)
  let cleanup = true
  if (backupId) {
    const id = backupId
    const results = await Promise.allSettled([
      fileProjectWrite('snapshot:' + id, async () => { if (await readFileSnapshot(id)) await removeFileSnapshot(id) }),
      separateSnapshotDatabase().then(db => localTransaction(db, 'workbooks', 'readwrite', store => store.delete(id))),
    ])
    cleanup = results.every(result => result.status === 'fulfilled')
  }
  return { project: changed, cleanup }
}

export async function deleteProject(id: string): Promise<boolean> {
  if (await readFileProject(id).catch(() => undefined)) {
    return fileProjectWrite(id, async () => {
      const project = await readFileProject(id)
      const backupIds = projectBackupIds(project)
      await removeFileProject(id)
      removeProjectSummary(id)
      const deleted = await Promise.allSettled(backupIds.map(backupId => fileProjectWrite('snapshot:' + backupId, () => removeFileSnapshot(backupId))))
      return deleted.every(result => result.status === 'fulfilled')
    })
  }
  const db = await projectDatabase()
  const hasBackups = db.objectStoreNames.contains('workbooks')
  const separateBackupIds = new Set<string>()
  await localTransaction(db, 'projects', 'readwrite', (store, transaction) => {
    const existing: IDBRequest<Project | undefined> = store.get(id)
    existing.onsuccess = () => {
      const project = existing.result
      if (!project) return
      store.delete(id)
      for (const backupId of projectBackupIds(project)) {
        separateBackupIds.add(backupId)
        if (hasBackups) {
          const backups = transaction.objectStore('workbooks')
          const inline = backups.getKey(backupId)
          inline.onsuccess = () => {
            if (inline.result === undefined) return
            backups.delete(backupId)
            separateBackupIds.delete(backupId)
          }
        }
      }
    }
    return existing
  }, hasBackups ? ['workbooks'] : [])
  removeProjectSummary(id)
  if (!separateBackupIds.size) return true
  try {
    await localTransaction(await separateSnapshotDatabase(), 'workbooks', 'readwrite', store => [...separateBackupIds].map(id => store.delete(id)).at(-1)!)
    return true
  } catch {
    return false
  }
}

function removeProjectSummary(id: string) {
  try { localStorage.removeItem(summaryPrefix + id) }
  catch { /* The directory is reconciled with local storage on startup. */ }
}
