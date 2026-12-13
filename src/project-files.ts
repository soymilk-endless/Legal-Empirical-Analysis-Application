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

async function write(name: string, contents: string | Blob) {
  if (isTauri()) {
    const bytes = typeof contents === 'string' ? new TextEncoder().encode(contents) : new Uint8Array(await contents.arrayBuffer())
    await invoke('write_desktop_project_file', bytes, { headers: { 'x-project-file': name } })
    return
  }
  const cache = await projectCache()
  await bounded(() => cache.put(fileKey(name), new Response(contents)))
}

async function remove(name: string) {
  if (isTauri()) return invoke<void>('remove_desktop_project_file', { name })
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
  if (isTauri()) {
    const names = await invoke<string[]>('list_desktop_projects')
    return names.map(name => decodeURIComponent(name.slice(0, -5)))
  }
  const cache = await projectCache()
  const keys = await bounded(() => cache.keys())
  return keys.flatMap(request => {
    const name = decodeURIComponent(new URL(request.url).pathname.split('/').at(-1) ?? '')
    return name.endsWith('.json') ? [decodeURIComponent(name.slice(0, -5))] : []
  })
}

export async function readFileProject(id: string): Promise<Project | undefined> {
  const file = await read(filename(id, '.json'))
  if (file?.size) return JSON.parse(await bounded(() => file.text())) as Project
}

export function writeFileProject(project: Project) {
  return write(filename(project.id, '.json'), JSON.stringify(project))
}

export function removeFileProject(id: string) { return remove(filename(id, '.json')) }

export async function readFileSnapshot(id: string): Promise<SourceSnapshot | undefined> {
  const file = await read(filename(id, '.backup'))
  if (!file?.size) return undefined
  const contents = new Uint8Array(await bounded(() => file.arrayBuffer()))
  const separator = contents.indexOf(10)
  if (separator < 0 || separator > 128) throw new Error('导入备份的本机记录不完整。')
  const header = new TextDecoder().decode(contents.subarray(0, separator))
  const originalStart = separator + 1
  if (!header.startsWith('v2:')) return { id, original: contents.slice(originalStart).buffer }
  const length = Number(header.slice(3))
  const originalEnd = originalStart + length
  if (!Number.isSafeInteger(length) || length < 0 || originalEnd > contents.length) throw new Error('导入备份的本机记录不完整。')
  return { id, original: contents.slice(originalStart, originalEnd).buffer,
    synced: originalEnd < contents.length ? contents.slice(originalEnd).buffer : undefined }
}

export function writeFileSnapshot(snapshot: SourceSnapshot) {
  const parts: BlobPart[] = ['v2:' + snapshot.original.byteLength + '\n', snapshot.original]
  if (snapshot.synced) parts.push(snapshot.synced)
  return write(filename(snapshot.id, '.backup'), new Blob(parts))
}

export function removeFileSnapshot(id: string) { return remove(filename(id, '.backup')) }
