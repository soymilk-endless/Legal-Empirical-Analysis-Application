import { cellIssue, datasetIssues, type CellIssue, type Dataset } from './research'
import { excelColumn } from './xlsx-workbook'

export const issueNames = { duplicate: '重复', invalid: '无效数值', blank: '空白', code: '缺失代码' }
type Category = CellIssue | 'duplicate'
export type CheckFilter = Category | 'all'
export type CheckIndex = ReturnType<typeof datasetIssues>
export type Finding = { row: number; column: number; kind: Category; first?: number }

export function issueRows(data: Dataset, summary: CheckIndex, category: CheckFilter, field = '') {
  const items: Finding[] = []
  const idIndex = summary.identifier ? data.variables.indexOf(summary.identifier) : 0
  const fields = summary.fields.flatMap((stats, column) => {
    if (field && stats.variable.id !== field || category === 'duplicate') return []
    const count = category === 'all' ? stats.blank + stats.invalid + stats.code : stats[category]
    return count ? [{ v: stats.variable, column }] : []
  })
  for (const { row, values } of data.records) {
    const first = summary.firstOccurrence.get(row)
    if (first !== undefined && (category === 'duplicate' || category === 'all') && (!field || !summary.identifier || field === summary.identifier.id)) {
      items.push({ row, column: idIndex, kind: 'duplicate', first })
    }
    for (const { v, column } of fields) {
      const kind = cellIssue(values[v.id] ?? null, v)
      if (kind && (category === 'all' || category === kind)) items.push({ row, column, kind })
    }
  }
  return items
}

export function issueExport(data: Dataset, items: Finding[]) {
  const exact = !data.variables.some(v => v.type === 'identifier')
  return [['来源行', '位置', '变量', '问题', '同组首行'], ...items.map(({ row, column, kind, first }) =>
    [row, excelColumn(column) + row, exact && kind === 'duplicate' ? '整行' : data.variables[column].name,
      issueNames[kind], first ?? ''])]
}
