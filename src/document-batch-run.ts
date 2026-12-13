import { documentAnalyzer, documentError, readDocumentBytes, readSourceDocument } from './document-batch'
import { batchChunks, commitBatchRow, refreshBatchExtraction, rowSourceKey, withBatchLock, type Batch, type BatchRow, type Completed } from './document-batch-store'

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
  async function run() {
    const analyze = documentAnalyzer()
    try {
      for await (const chunk of batchChunks(batch, 50)) {
        for (const row of chunk) {
          if (stopped()) return { processed, missing, failed }
          if (onlyNumber !== undefined && row.number !== onlyNumber) continue
          if (row.status !== expected || mode === 'refresh' && row.status === 'ready' && !onlyNumber && row.analysis.judgment.extract) continue
          const file = getFile(row)
          if (!file) {
            missing++
            continue
          }
          let completed: Completed
          try {
            const bytes = await readDocumentBytes(file)
            const source = await readSourceDocument(file, bytes)
            completed = { status: 'ready', analysis: await analyze.analyze(source) }
          } catch (error) {
            failed++
            completed = { status: 'failed', message: documentError(error) }
          }
          if (row.status === 'ready') {
            if (completed.status !== 'ready') continue
            progress(await refreshBatchExtraction(row, completed.analysis.judgment))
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
  if (file.name !== row.name || file.size !== row.size || file.lastModified !== row.modified) {
    throw new Error('所选文件的文件名、大小或修改时间与原记录不同，请重新关联原文件。')
  }
  return readSourceDocument(file, await readDocumentBytes(file))
}
