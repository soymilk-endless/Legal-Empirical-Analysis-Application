import { batchChunks, checkBatchVersion, readBatchPage, type Batch, type BatchRow } from './document-batch-store'
import { documentTables, observations, observationTable, type DocumentTable } from './document-observations'
import { downloadWorksheetData } from './files'

export const batchExportOptions = [['csv', 'CSV'], ['jsonl', 'JSONL']] as const
export type BatchExport = typeof batchExportOptions[number][0]
export const exportPartSize = 100

function collector(batch: Batch, kind: DocumentTable) {
  const output = observationTable(kind, batch.label)
  let characters = 0
  return {
    output,
    add(rows: BatchRow[], project: boolean) {
      for (const row of rows) {
        for (const values of observations(kind, row)) {
          const count = output.records.length + 1
          if (project) {
            for (const value of Object.values(values)) if (typeof value === 'string') characters += value.length
            if (count > 50_000 || count * output.variables.length > 500_000 || characters > 25_000_000) {
              throw new Error('数据超过单个项目工作表容量，请分片下载后再导入。')
            }
          }
          const index = kind === 'documents' || kind === 'audit' ? row.number + 1 : count + 1
          output.records.push({ row: index, values })
        }
      }
    },
  }
}

export async function batchProjectDataset(batch: Batch, kind: DocumentTable = 'documents') {
  const result = collector(batch, kind)
  for await (const rows of batchChunks(batch, 50)) result.add(rows, true)
  await checkBatchVersion(batch)
  if (!result.output.records.length) throw new Error('当前批次没有可导入的此类记录。')
  return result.output
}

export async function exportBatchPart(batch: Batch, format: BatchExport, part: number, kind: DocumentTable = 'documents') {
  const start = (part - 1) * exportPartSize
  const rows = await readBatchPage(batch.id, start, Math.min(batch.total, start + exportPartSize))
  await checkBatchVersion(batch)
  const result = collector(batch, kind)
  result.add(rows, false)
  const count = result.output.records.length
  if (!count) throw new Error('此分片没有可导出的此类记录。')
  const suffix = batch.total > exportPartSize ? '-第' + part + '部分' : ''
  downloadWorksheetData(result.output, format, documentTables[kind] + suffix)
  return '已导出' + documentTables[kind] + '，共 ' + count + ' 行。'
}
