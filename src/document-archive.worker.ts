import { unzipSync } from 'fflate'
import { documentFileLimit, ignoredPath } from './document-formats'
import type { ArchiveResult } from './document-input'

self.onmessage = ({ data }: MessageEvent<{ bytes: ArrayBuffer; accepted: string[]; limit: number }>) => {
  let skipped = 0
  let total = 0
  const paths = new Map<string, string>()
  const members = new Set<string>()
  try {
    const files = unzipSync(new Uint8Array(data.bytes), { filter: entry => {
      const path = entry.name.replaceAll('\\', '/')
      if (path.endsWith('/')) return false
      if (/^[A-Za-z]:|^\/|[\u0000-\u001f]/u.test(path) || ignoredPath(path) || path.split('/').includes('..')) {
        skipped++
        return false
      }
      const extension = /\.[^./]+$/u.exec(path)?.[0].toLowerCase()
      if (!extension || !data.accepted.includes(extension) || entry.originalSize > documentFileLimit || ![0, 8].includes(entry.compression)) {
        skipped++
        return false
      }
      if (members.has(path)) throw new Error('ZIP 内有重复路径，请调整文件名后重新压缩。')
      if ((total += entry.originalSize) > data.limit) throw new Error('本次 ZIP 解压的文书超过 256 MB，请分批导入。')
      if (entry.compression === 0 && entry.size !== entry.originalSize) throw new Error('ZIP 文件目录有误。')
      members.add(path)
      paths.set(entry.name, path)
      return true
    } })
    const result: ArchiveResult = { skipped, entries: Object.entries(files).map(([name, bytes]) => ({
      path: paths.get(name)!, bytes: bytes as Uint8Array<ArrayBuffer>,
    })) }
    self.postMessage(result, { transfer: result.entries.map(entry => entry.bytes.buffer) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error && /[\p{Script=Han}]/u.test(error.message)
      ? error.message : 'ZIP 无法读取，请检查是否加密或损坏。' })
  }
}
