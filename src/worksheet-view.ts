import Papa from 'papaparse'
import { displayValue, isMissing } from './research'
import type { Cell, RecordRow, Variable } from './research'
import { excelColumn } from './xlsx-workbook'

export type SheetColumn = { variable: Variable; letter: string }
export type SheetPoint = { row: number; column: string }
export type Selection = { kind: 'cells' | 'rows' | 'columns' | 'all'; start: SheetPoint; end: SheetPoint }
export type SortColumn = { id: string; direction: 'asc' | 'desc' }
export type FilterOperation = 'contains' | 'excludes' | 'equals' | 'differs' | 'starts' | 'ends' | 'gte' | 'lte' | 'empty' | 'filled' | 'values'
export type ColumnFilter = { operator: FilterOperation; text: string; values: string[] }

export const batchCellLimit = 100_000
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

export function cellText(value: Cell, variable: Variable, labels: boolean) {
  return String(labels ? displayValue(value, variable) : value ?? '')
}

export function cellKey(value: Cell, variable: Variable) {
  return isMissing(value, variable) ? 'missing' : JSON.stringify(value)
}

export function columnOptions(records: RecordRow[], variable: Variable, labels: boolean) {
  const result = new Map<string, { value: string; count: number }>()
  for (const row of records) {
    const value = row.values[variable.id] ?? null
    const key = cellKey(value, variable)
    const option = result.get(key)
    if (option) option.count++
    else result.set(key, { value: key === 'missing' ? '空白或缺失' : cellText(value, variable, labels), count: 1 })
  }
  return [...result].map(([key, item]) => ({ key, ...item })).sort((a, b) => collator.compare(a.value, b.value))
}

export function filterWorksheet(records: RecordRow[], variables: Variable[], filters: Record<string, ColumnFilter>, labels: boolean) {
  const active = variables.flatMap(variable => {
    const filter = filters[variable.id]
    return filter ? [{ variable, ...filter, text: filter.text.trim().toLocaleLowerCase(), values: new Set(filter.values) }] : []
  })
  if (!active.length) return records
  return records.filter(row => active.every(({ variable, operator, text, values }) => {
    const value = row.values[variable.id] ?? null
    if (operator === 'values') return values.has(cellKey(value, variable))
    const missing = isMissing(value, variable)
    if (operator === 'empty') return missing
    if (operator === 'filled') return !missing
    if (missing) return false
    if (operator === 'gte' || operator === 'lte') {
      if (!Number.isFinite(Number(value))) return false
      return operator === 'gte' ? Number(value) >= Number(text) : Number(value) <= Number(text)
    }
    const item = cellText(value, variable, labels).toLocaleLowerCase()
    switch (operator) {
      case 'contains': return item.includes(text)
      case 'excludes': return !item.includes(text)
      case 'equals': return item === text
      case 'differs': return item !== text
      case 'starts': return item.startsWith(text)
      case 'ends': return item.endsWith(text)
    }
  }))
}

export function sortWorksheet(records: RecordRow[], variables: Variable[], sorts: SortColumn[], labels: boolean) {
  const active = sorts.flatMap(sort => {
    const variable = variables.find(item => item.id === sort.id)
    return variable ? [{ ...sort, variable }] : []
  })
  if (!active.length) return records
  return [...records].sort((a, b) => {
    for (const { variable, id, direction } of active) {
      const first = a.values[id] ?? null
      const second = b.values[id] ?? null
      const firstInvalid = isMissing(first, variable) || variable.type === 'number' && !Number.isFinite(Number(first))
      const secondInvalid = isMissing(second, variable) || variable.type === 'number' && !Number.isFinite(Number(second))
      if (firstInvalid !== secondInvalid) return firstInvalid ? 1 : -1
      if (firstInvalid) continue
      const order = variable.type === 'number' ? Number(first) - Number(second) :
        collator.compare(cellText(first, variable, labels), cellText(second, variable, labels))
      if (order) return direction === 'asc' ? order : -order
    }
    return a.row - b.row
  })
}

export function sheetColumns(variables: Variable[]): SheetColumn[] {
  return variables.map((variable, index) => ({ variable, letter: excelColumn(index) }))
}

export function selectionBounds(selection: Selection | undefined, rowIndices: ReadonlyMap<number, number>,
  columnIndices: ReadonlyMap<string, number>, rows: number, columns: number) {
  if (!selection || !columns) return undefined
  const { kind, start, end } = selection
  const wholeColumn = kind === 'columns' || kind === 'all'
  const wholeRow = kind === 'rows' || kind === 'all'
  const r1 = wholeColumn ? 0 : rowIndices.get(start.row), r2 = wholeColumn ? rows - 1 : rowIndices.get(end.row)
  const c1 = wholeRow ? 0 : columnIndices.get(start.column), c2 = wholeRow ? columns - 1 : columnIndices.get(end.column)
  if (r1 === undefined || r2 === undefined || c1 === undefined || c2 === undefined) return undefined
  return { top: wholeColumn ? 0 : Math.min(r1, r2), bottom: Math.max(r1, r2) === 0 && !rows ? -1 : Math.max(r1, r2),
    left: Math.min(c1, c2), right: Math.max(c1, c2) }
}

export function serializeClipboard(rows: string[][]) {
  return rows.map(row => row.map(value => /[\r\n\t"]/u.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value).join('\t')).join('\r\n')
}

export function parseClipboard(text: string) {
  if (text.length > 12_000_000) throw new Error('剪贴板内容过大，请拆分后粘贴。')
  if (!text.includes('\t') && !text.includes('\n') && !text.includes('\r') && !text.startsWith('"')) return [[text]]
  const { data, errors } = Papa.parse<string[]>(text, { delimiter: '\t', skipEmptyLines: false })
  if (errors.some(error => error.code === 'MissingQuotes' || error.code === 'InvalidQuotes')) throw new Error('剪贴板中的表格引号不完整。')
  if (/[\r\n]$/u.test(text) && data.at(-1)?.length === 1 && data.at(-1)?.[0] === '') data.pop()
  return data.length ? data : [['']]
}

export function searchText(value: string, query: string, exact: boolean, caseSensitive: boolean) {
  const source = caseSensitive ? value : value.toLocaleLowerCase()
  const keyword = caseSensitive ? query : query.toLocaleLowerCase()
  return exact ? source === keyword : source.includes(keyword)
}

export function replaceText(value: string, query: string, replacement: string, exact: boolean, caseSensitive: boolean) {
  if (exact) return replacement
  const literal = query.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  return value.replace(new RegExp(literal, caseSensitive ? 'gu' : 'giu'), () => replacement)
}
