import { workerTask } from './worker-task'
import { workbookFromSheets, type ExportSheet } from './xlsx-workbook'
import type { Dataset, RecordRow } from './research'

export function sheetForExport(data: Dataset, name: string, included?: Dataset['records'],
  options?: { fields?: ReadonlySet<string>; minimal?: boolean }): ExportSheet {
  const { unit, synthetic, variables, records } = data
  const selected = options?.fields ? variables.filter(v => options.fields!.has(v.id)) : variables
  if (!selected.length) throw new Error('每张选中的工作表至少需要一列。')
  const source = included ?? records
  // Project the selected values before the worker boundary. A removed field
  // cannot appear in cell XML, column widths, or the workbook dictionary.
  const rows = selected.length === variables.length ? source : source.map(record => {
    const values: RecordRow['values'] = Object.create(null)
    for (const v of selected) values[v.id] = record.values[v.id] ?? null
    return { row: record.row, values }
  })
  const columns = options?.minimal ? selected.map(v => ({ ...v, sourceName: v.name, codes: [] })) : selected
  return { name, unit, synthetic, variables: columns, records: rows,
    scope: included ? '样本 ' + included.length + ' / ' + records.length : '全部 ' + records.length }
}

export function buildWorkbook(sheets: ExportSheet[], signal?: AbortSignal) {
  return workerTask(() => new Worker(new URL('./workbook-export.worker.ts', import.meta.url), { type: 'module' }),
    () => sheets, () => workbookFromSheets(sheets).buffer, signal)
}

export function workbookFilename(input: string, synthetic: boolean) {
  const name = input.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').trim().slice(0, 70).replace(/[\uD800-\uDBFF]$/u, '') || '研究数据'
  return (synthetic && !name.includes('模拟数据') ? '模拟数据-' : '') + name
}
