import { batchDataset, documentRecord } from './document-batch'
import { batchChunks, readBatchPage, type Batch, type ReadyRow } from './document-batch-store'
import { downloadWorksheetData } from './files'

export const batchExportOptions = [['csv', 'CSV'], ['jsonl', 'JSONL']] as const
export type BatchExport = typeof batchExportOptions[number][0]
export const exportPartSize = 100

export async function batchProjectDataset(batch: Batch) {
  const output = batchDataset()
  output.source = `裁判文书摘取 · ${batch.label}`
  let characters = 0
  for await (const rows of batchChunks(batch, 50)) {
    for (const row of rows) {
      if (row.status !== 'ready') continue
      const record = documentRecord({ number: row.number, judgment: row.analysis.judgment }, row.number + 1)
      characters += Object.values(record.values).reduce<number>((sum, value) =>
        sum + (typeof value === 'string' ? value.length : 0), 0)
      if (output.records.length >= 50_000 || characters > 25_000_000) {
        throw new Error('数据超过单个项目工作表容量，请分片下载后再导入。')
      }
      output.records.push(record)
    }
  }
  if (!output.records.length) throw new Error('此批次还没有已摘取的文书。')
  return output
}

export async function exportBatchPart(batch: Batch, kind: BatchExport, part: number) {
  const start = (part - 1) * exportPartSize
  const rows = await readBatchPage(batch.id, start, Math.min(batch.total, start + exportPartSize))
  const ready = rows.filter((row): row is ReadyRow => row.status === 'ready')
  if (!ready.length) throw new Error('此分片还没有已摘取的文书。')
  const suffix = batch.total > exportPartSize ? `-第${part}部分` : ''
  downloadWorksheetData(batchDataset(ready.map(row => ({ number: row.number, judgment: row.analysis.judgment }))), kind, '裁判文书摘取' + suffix)
  return `已导出 ${ready.length} 份文书。`
}
