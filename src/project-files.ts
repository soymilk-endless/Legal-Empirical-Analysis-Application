import { checkedProject } from './project-check'
import type { Project } from './research'
import type { SourceSnapshot } from './storage'
import { invoke, isTauri } from '@tauri-apps/api/core'

const filesTimeout = 8_000
let backupCache: Promise<Cache> | undefined

async function bounded<T>(operation: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([operation(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('本机文件存储暂未响应。')), filesTimeout)
    })])
  } finally { clearTimeout(timer) }
}

function projectCache() {
  if (!backupCache) {
    backupCache = bounded(() => caches.open('workbench-project-files'))
    void backupCache.catch(() => { backupCache = undefined })
  }
  return backupCache
}

function filename(id: string, suffix: string) {
  return encodeURIComponent(id).replaceAll('.', '%2E') + suffix
}

function fileKey(name: string) {
  return new URL('/.workbench-local/' + encodeURIComponent(name), location.origin).href
}

async function read(name: string) {
  if (isTauri()) {
    const bytes = await invoke<ArrayBuffer | Uint8Array | number[]>('read_desktop_project_file', { name })
    const contents = bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer
    if (contents.byteLength) return new Blob([contents])
    return
  }
  const cache = await projectCache()
  return bounded(async () => (await cache.match(fileKey(name)))?.blob())
}

async function write(name: string, contents: string | Blob, expected?: string) {
  if (isTauri()) {
    const bytes = typeof contents === 'string' ? new TextEncoder().encode(contents) : new Uint8Array(await contents.arrayBuffer())
    return invoke<string | null>('write_desktop_project_file', bytes, { headers: { 'x-project-file': name,
      ...(expected && { 'x-project-if-match': expected }) } })
  }
  const cache = await projectCache()
  await bounded(() => cache.put(fileKey(name), new Response(contents)))
}

async function remove(name: string, expected?: string) {
  if (isTauri()) return invoke<void>('remove_desktop_project_file', { name, expected })
  const cache = await projectCache()
  await bounded(() => cache.delete(fileKey(name)))
}

const localWrites = new Map<string, Promise<unknown>>()
export async function fileProjectWrite<T>(id: string, writeProject: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request('workbench-file-project:' + id, writeProject)
  const queued = (localWrites.get(id) ?? Promise.resolve()).catch(() => {}).then(writeProject)
  localWrites.set(id, queued)
  try { return await queued }
  finally { if (localWrites.get(id) === queued) localWrites.delete(id) }
}

export async function fileProjectIds() {
  function decode(name: string) {
    if (!name.endsWith('.json')) return []
    try { return [decodeURIComponent(name.slice(0, -5))] } catch { return [] }
  }
  if (isTauri()) {
    const names = await invoke<string[]>('list_desktop_projects')
    return names.flatMap(decode)
  }
  const cache = await projectCache()
  const keys = await bounded(() => cache.keys())
  return keys.flatMap(request => {
    try { return decode(decodeURIComponent(new URL(request.url).pathname.split('/').at(-1) ?? '')) }
    catch { return [] }
  })
}

export async function readFileProject(id: string): Promise<Project | undefined> {
  const file = await read(filename(id, '.json')).catch(error => {
    if (isTauri()) throw error
    return undefined // Cache storage is optional in the browser.
  })
  if (!file) return
  const text = await bounded(() => file.text())
  try {
    return checkedProject(JSON.parse(text), id)
  } catch { /* Preserve the unreadable file. */ }
  throw new Error('项目文件不完整或格式无法识别，已保留原文件。')
}

function fileVersion(project?: Project) {
  return project ? (project.saveVersion ?? '') + '/' + (project.updatedAt ?? '') : 'new'
}

// Project edits copy this in-memory acknowledgement through object spread.
// JSON and project packages omit symbols. A fresh load starts without one.
const acknowledgement = Symbol('saved desktop project')
type FileProject = Project & { [acknowledgement]?: { id: string; version: string; hash: string } }

export function savedFileHash(project: FileProject) {
  const saved = project[acknowledgement]
  return saved && isTauri() && saved.id === project.id && saved.version === project.saveVersion &&
    !project.agentRuns?.length ? saved.hash : undefined
}

export async function writeFileProject(project: Project, previous?: Project, hash?: string): Promise<Project> {
  const checksum = await write(filename(project.id, '.json'), JSON.stringify(project), hash ? 'sha256:' + hash : fileVersion(previous))
  if (!project.saveVersion || project.agentRuns?.length || !checksum || !/^[a-f0-9]{64}$/u.test(checksum)) return project
  const saved: FileProject = { ...project, [acknowledgement]: { id: project.id, version: project.saveVersion, hash: checksum } }
  return saved
}

export function removeFileProject(project: Project) { return remove(filename(project.id, '.json'), fileVersion(project)) }

export async function readFileSnapshot(id: string): Promise<SourceSnapshot | undefined> {
  const file = await read(filename(id, '.backup'))
  if (!file?.size) return undefined
  const contents = new Uint8Array(await bounded(() => file.arrayBuffer()))
  const separator = contents.indexOf(10)
  if (separator < 0 || separator > 128) throw new Error('导入备份的本机记录不完整。')
  const digest = new TextDecoder().decode(contents.subarray(0, separator))
  return { id, original: contents.slice(separator + 1).buffer, digest: digest || undefined }
}

export function writeFileSnapshot(snapshot: SourceSnapshot, createOnly = false) {
  return write(filename(snapshot.id, '.backup'), new Blob([(snapshot.digest ?? '') + '\n', snapshot.original]), createOnly ? 'new' : undefined)
}

export function removeFileSnapshot(id: string) { return remove(filename(id, '.backup')) }
