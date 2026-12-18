import { isTauri } from '@tauri-apps/api/core'
import { digest } from './byte-digest'
import { documentAnalyzer, documentError, readDocumentBytes, readSourceDocument } from './document-batch'
import { batchChunks, readBatchRow, commitBatchRow, refreshBatchExtraction, rowSourceKey, withBatchLock, type Batch, type BatchRow, type Completed } from './document-batch-store'

// Hash fixed-size pieces so the native digest bridge never receives an oversized document.
export async function verifiedDocument(row: BatchRow, file: File) {
  const expected = row.status === 'ready' ? row.sourceDigest : undefined
  if (file.name !== row.name || file.size !== row.size || !expected && file.lastModified !== row.modified) {
    throw new Error('所选文件的文件名、大小或修改时间与原记录不同，请重新关联原文件。')
  }
  const bytes = await readDocumentBytes(file)
  const parts: string[] = []
  if (expected || crypto.subtle || isTauri()) {
    const size = 8 * 1024 * 1024
    for (let start = 0; start < bytes.byteLength; start += size) {
      parts.push(await digest(bytes.byteLength <= size ? bytes : bytes.slice(start, start + size)))
    }
  }
  const sourceDigest = parts.length ? parts.join('.') : undefined
  if (expected && expected !== sourceDigest) throw new Error('文件内容与摘取时不一致，已保留原记录。请重新选择对应原件。')
  return { source: await readSourceDocument(file, bytes), sourceDigest }
}

export async function runDocumentBatch(
  batch: Batch,
  mode: 'pending' | 'retry' | 'refresh',
  getFile: (row: BatchRow) => File | undefined,
  stopped: () => boolean,
  progress: (batch: Batch) => void,
  onlyNumber?: number,
) {
  let missing = 0
  let processed = 0
  let failed = 0
  const expected = mode === 'pending' ? 'pending' : mode === 'retry' ? 'failed' : 'ready'
  async function* candidates() {
    if (onlyNumber === undefined) yield* batchChunks(batch, 50)
    else {
      const row = await readBatchRow(batch.id, onlyNumber)
      if (row) yield [row]
    }
  }
  async function run() {
    const analyze = documentAnalyzer()
    try {
      for await (const chunk of candidates()) {
        for (const row of chunk) {
          if (stopped()) return { processed, missing, failed }
          if (row.status !== expected || mode === 'refresh' && row.status === 'ready' && !onlyNumber && row.analysis.judgment.extract) continue
          const file = getFile(row)
          if (!file) {
            missing++
            continue
          }
          let completed: Completed
          try {
            const { source, sourceDigest } = await verifiedDocument(row, file)
            completed = { status: 'ready', sourceDigest, analysis: await analyze.analyze(source) }
          } catch (error) {
            failed++
            completed = { status: 'failed', message: documentError(error) }
          }
          if (row.status === 'ready') {
            if (completed.status !== 'ready') continue
            progress(await refreshBatchExtraction(row, completed.analysis.judgment, completed.sourceDigest))
          } else {
            progress(await commitBatchRow(row, completed))
          }
          processed++
        }
      }
      return { processed, missing, failed }
    } finally {
      analyze.close()
    }
  }
  return withBatchLock(batch.id, run)
}

export async function loadBatchSource(row: BatchRow, files: Map<string, File>, fallback?: File) {
  const file = fallback ?? files.get(rowSourceKey(row))
  if (!file) throw new Error('请重新关联此批次的原文件、文件夹或 ZIP。')
  return (await verifiedDocument(row, file)).source
}
