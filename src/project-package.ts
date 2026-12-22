import { digest } from './byte-digest'
import { checkedProject } from './project-check'
import { projectCopy } from './project-copy'
import { projectBackupIds, type SourceSnapshot } from './storage'
import type { Project } from './research'

export const projectExtension = '.lawproj'
const magic = 'LAWPRJ01'
const prefixSize = 80 // magic + 8 decimal length bytes + 64 ASCII SHA-256 bytes
const MiB = 1024 * 1024
const block = 8 * MiB
const packageLimit = 256 * MiB
const projectLimit = 128 * MiB
const headerLimit = MiB
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const broken = '项目包结构不完整或版本不受支持，请重新选择文件。'
const changed = '项目包校验未通过，文件可能有缺失或改动。请使用完整备份。'

type Segment = { source: string | null; size: number; hashes: string[] }
export type PackageInfo = { project: Project; snapshots: Map<string, SourceSnapshot>; createdAt: string; filesIncluded: boolean }

async function hashes(bytes: ArrayBuffer) {
  const values: string[] = []
  for (let pos = 0; pos < bytes.byteLength; pos += block) {
    values.push(await digest(bytes.byteLength <= block ? bytes : bytes.slice(pos, pos + block)))
  }
  return values
}

export async function packProject(input: Project, includeFiles: boolean, read: (id: string) => Promise<SourceSnapshot | undefined>) {
  // Only include the analysis project. Preferences, agents, and study records have separate lifecycles.
  const { id, name, direction, profile, designNotes, studyBoards, question, description, dataset, rules, otherWorksheets, worksheetIndex, results } = input
  const project = checkedProject({ id, name, direction, profile, designNotes, studyBoards, question, description, dataset, rules, otherWorksheets, worksheetIndex, results }, id, true)
  const data = encoder.encode(JSON.stringify(project)).buffer
  if (data.byteLength > projectLimit) throw new Error('项目正文超出 128 MB，请先精简工作表或结果。')
  const content = [data]
  const parts: Segment[] = [{ source: null, size: data.byteLength, hashes: await hashes(data) }]
  let total = data.byteLength
  for (const source of includeFiles ? projectBackupIds(project) : []) {
    const snapshot = await read(source)
    if (!snapshot?.original.byteLength) throw new Error('部分导入备份不可用。可关闭“包含导入原文件”后重试。')
    const size = snapshot.original.byteLength
    total += size
    if (size > projectLimit || total > packageLimit) throw new Error('项目包超过 256 MB，请取消包含导入原文件。')
    parts.push({ source, size, hashes: await hashes(snapshot.original) })
    content.push(snapshot.original)
  }
  const header = encoder.encode(JSON.stringify({ createdAt: new Date().toISOString(), filesIncluded: includeFiles, parts }))
  if (header.byteLength > headerLimit || total + header.byteLength + prefixSize > packageLimit) {
    throw new Error('项目包过大，请精简工作表或取消包含导入原文件。')
  }
  const prefix = magic + String(header.byteLength).padStart(8, '0') + await digest(header.buffer)
  return new Blob([prefix, header, ...content], { type: 'application/octet-stream' })
}

function parse(bytes: ArrayBuffer) {
  try { return JSON.parse(decoder.decode(bytes)) }
  catch { throw new Error(broken) }
}

export async function inspectPackage(file: Blob): Promise<PackageInfo> {
  if (file.size > packageLimit) throw new Error('项目包超过 256 MB。')
  if (file.size <= prefixSize) throw new Error(broken)
  const prefix = await file.slice(0, prefixSize).text()
  if (!prefix.startsWith(magic) || !/^\d{8}[a-f0-9]{64}$/u.test(prefix.slice(magic.length))) throw new Error(broken)
  const length = Number(prefix.slice(magic.length, 16))
  let cursor = prefixSize + length
  if (!length || length > headerLimit || cursor >= file.size) throw new Error(broken)
  const header = await file.slice(prefixSize, cursor).arrayBuffer()
  if (await digest(header) !== prefix.slice(16)) throw new Error(changed)
  const description = parse(header)
  if (!description || !Array.isArray(description.parts) || !description.parts.length ||
    typeof description.filesIncluded !== 'boolean' || typeof description.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(description.createdAt))) throw new Error(broken)
  const { createdAt, filesIncluded, parts } = description
  const snapshots = new Map<string, SourceSnapshot>()
  let project: Project | undefined
  const expected = new Set<string>()
  for (const part of parts as Segment[]) {
    if (!part || !Number.isSafeInteger(part.size) || part.size <= 0 || part.size > projectLimit ||
      cursor + part.size > file.size || !Array.isArray(part.hashes) || part.hashes.length !== Math.ceil(part.size / block) ||
      (project ? typeof part.source !== 'string' || !expected.has(part.source) : part.source !== null)) throw new Error(broken)
    const bytes = await file.slice(cursor, cursor + part.size).arrayBuffer()
    const actual = await hashes(bytes)
    if (actual.some((item, i) => item !== part.hashes[i])) throw new Error(changed)
    cursor += part.size
    if (!project) {
      project = checkedProject(parse(bytes), undefined, true)
      if (filesIncluded) for (const id of projectBackupIds(project)) expected.add(id)
    } else if (part.source) {
      expected.delete(part.source)
      snapshots.set(part.source, { id: part.source, original: bytes })
    }
  }
  if (!project || expected.size || cursor !== file.size) throw new Error(broken)
  return { project, snapshots, filesIncluded, createdAt }
}

export async function packageCopy(info: PackageInfo, name: string) {
  if (!name.trim() || name.trim().length > 80) throw new Error('请填写新项目名称。')
  // An imported ID can resolve only within this package, never to a backup on the receiving device.
  const result = await projectCopy(info.project, name, async id => info.snapshots.get(id), !info.filesIncluded)
  if (!result.copy) throw new Error(broken)
  return { project: result.copy, sources: result.snapshots }
}
