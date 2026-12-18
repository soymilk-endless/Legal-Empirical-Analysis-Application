import { makeId, type Dataset, type Project } from './research'
import { projectBackupIds, type SourceSnapshot } from './storage'

// Create independent backup ids so deleting either project never removes the other's source.
// Workbook handles are session-only and keyed by id, so the copy cannot edit the original file.
export async function projectCopy(source: Project, name: string,
  read: (id: string) => Promise<SourceSnapshot | undefined>, allowMissing = false) {
  const missing: string[] = []
  const backups = new Map<string, SourceSnapshot>()
  for (const id of projectBackupIds(source)) {
    const snapshot = await read(id).catch(() => undefined)
    if (snapshot) backups.set(id, { ...snapshot, id: makeId() })
    else missing.push(id)
  }
  if (missing.length && !allowMissing) return { missing, copy: undefined, snapshots: [] }
  const dataIds = new Map<string, string>()
  function duplicate(data: Dataset): Dataset {
    const originalId = data.workbook?.id ?? data.id
    const backup = backups.get(originalId)
    const id = (data.workbook && data.workbook.id !== data.id ? undefined : backup?.id) ?? makeId()
    dataIds.set(data.id, id)
    return {
      ...data, id, chartViews: data.chartViews?.map(view => ({ ...view, id: makeId() })),
      sourceFileName: backup ? data.sourceFileName : undefined,
      workbook: data.workbook && backup ? { ...data.workbook, id: backup.id } : undefined,
      ...(missing.includes(originalId) && { legacyExcelEdits: undefined, detached: true }),
    }
  }
  const dataset = source.dataset && duplicate(source.dataset)
  const otherWorksheets = source.otherWorksheets?.map(sheet => ({ ...sheet, dataset: duplicate(sheet.dataset) }))
  function reconnect(sheet: Dataset) {
    if (sheet.joins) sheet.joins = sheet.joins.map(log => ({ ...log,
      leftId: dataIds.get(log.leftId) ?? log.leftId, rightId: dataIds.get(log.rightId) ?? log.rightId }))
    if (sheet.derivations) sheet.derivations = sheet.derivations.map(d => ({ ...d, sourceId: dataIds.get(d.sourceId) ?? d.sourceId }))
  }
  if (dataset) reconnect(dataset)
  for (const sheet of otherWorksheets ?? []) reconnect(sheet.dataset)
  const resultIds = new Map(source.results.map(item => [item.id, makeId()]))
  const copy: Project = {
    ...source, id: makeId(), name: name.trim(), saveVersion: undefined, updatedAt: undefined, dataset, otherWorksheets,
    results: source.results.map(result => ({
      ...result, id: resultIds.get(result.id)!, dataId: dataIds.get(result.dataId) ?? result.dataId,
    })),
    agentRuns: source.agentRuns?.map(run => ({
      ...run, id: makeId(), worksheetId: dataIds.get(run.worksheetId) ?? run.worksheetId,
      resultIds: run.resultIds.map(id => resultIds.get(id) ?? id),
    })),
  }
  return { copy, missing, snapshots: [...backups.values()] }
}
