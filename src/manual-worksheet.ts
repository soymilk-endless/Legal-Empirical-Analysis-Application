import { likelyNumber } from './cell-number'
import { inferColumnType } from './files'
import { checkTableDimensions } from './json-table'
import { appendProjectWorksheets, checkWorksheetName, copyWorksheet, labelKey } from './project-worksheets'
import { isMissing, makeId, sampleRecords, type Dataset, type Project, type RecordRow, type Variable } from './research'
import { coerceCell } from './workbook-sync'
import { changeStructure, entryChange } from './worksheet-structure'
import { parseClipboard } from './text-table'

export type EntryMode = 'new-sheet' | 'add-rows' | 'add-field'
export type Field = Pick<Variable, 'name' | 'type'>
type Draft = { fields: Field[]; rows: string[][] }
type Entry =
  | { mode: 'new-sheet'; title: string; unit: string; draft: Draft }
  | { mode: 'add-rows'; rows: string[][] }
  | { mode: 'add-field'; field: Field }

type Translate = (message: string, values?: Record<string, string | number>) => string
const message: Translate = (text, values) => text.replace(/\{(\w+)\}/gu, (s, k) => String(values?.[k] ?? s))

export function needsEntryCopy(data: Dataset) {
  return !!(data.workbook || data.sourceFileName || data.legacyExcelEdits || !data.detached)
}

function checkFields(names: string[], previous: Field[] = []) {
  if (!names.length) throw new Error('请至少保留一列。')
  const seen = new Set(previous.map(v => labelKey(v.name)))
  for (const name of names) {
    if (!name.trim() || name.trim().length > 80 || /[\u0000-\u001f]/u.test(name)) throw new Error('请填写 1 至 80 个字符的变量名称。')
    const key = labelKey(name)
    if (seen.has(key)) throw new Error('同一张表中的变量名称不能重复。')
    seen.add(key)
  }
}

// A paste either has a complete, unambiguous set of column names or is positional.
// Never silently pad, truncate or use the visible grid order (columns may be hidden).
export function pasteRecords(text: string, data?: Dataset, header = true, t: Translate = message): Draft {
  if (!text.trim()) throw new Error('请粘贴表格内容。')
  return pastedRows(parseClipboard(text), data, header, t)
}

export function pastedRows(input: string[][], data?: Dataset, header = true, t: Translate = message): Draft {
  const incoming = input.slice()
  const heading = header || !data ? incoming.shift()?.map(v => v.trim()) : undefined
  const width = data?.variables.length ?? heading?.length ?? 0
  checkTableDimensions(0, width)
  let order: number[] | undefined
  if (heading) {
    if (!data) checkFields(heading)
    else {
      const positions = new Map(heading.map((value, i) => [labelKey(value), i]))
      order = data.variables.map(v => positions.get(labelKey(v.name)) ?? -1)
      if (heading.length !== width || new Set(order).size !== width || order.includes(-1)) {
        throw new Error('首行需包含当前表的全部变量名，每列一次。')
      }
    }
  }
  const rows: string[][] = []
  for (const [i, row] of incoming.entries()) {
    if (!row.some(v => v.trim())) continue
    if (row.length !== width) throw new Error(t('第 {row} 行有 {actual} 列，应为 {expected} 列。', {
      row: i + (heading ? 2 : 1), actual: row.length, expected: width,
    }))
    checkTableDimensions((data?.records.length ?? 0) + rows.length + 1, width)
    rows.push(order ? order.map(index => row[index]) : row)
  }
  if (!rows.length) throw new Error('请至少录入一条非空记录。')
  if (data && !heading && rows[0].every((value, i) => labelKey(value) === labelKey(data.variables[i].name))) {
    throw new Error('检测到变量名，请勾选“首行是变量名”。')
  }
  const fields = data?.variables ?? heading!.map((name, i) => {
    let observed = false
    const numeric = rows.every(row => {
      if (!row[i].trim()) return true
      observed = true
      return likelyNumber(row[i])
    })
    return { name, type: inferColumnType(name, observed && numeric) }
  })
  return { fields, rows }
}

function variable(field: Field, id = makeId()): Variable {
  const name = field.name.trim()
  return { id, name, sourceName: name, type: field.type, missing: [], codes: [] }
}

function materialize(variables: Variable[], rows: string[][], last: number, t: Translate): RecordRow[] {
  if (!rows.length) throw new Error('请至少录入一条非空记录。')
  if (!Number.isSafeInteger(last + rows.length)) throw new Error('来源行编号已超出范围，请新建工作表。')
  return rows.map((row, index) => {
    if (row.length !== variables.length) throw new Error('粘贴列数与工作表不一致。')
    if (!row.some(v => v.trim())) throw new Error('请至少录入一条非空记录。')
    const values: RecordRow['values'] = {}
    for (const [i, v] of variables.entries()) {
      try { values[v.id] = coerceCell(row[i].trim(), v, null) }
      catch (problem) {
        const reason = t(problem instanceof Error ? problem.message : '单元格内容无效。')
        throw new Error(t('第 {row} 条 · {name}　{reason}', { row: index + 1, name: v.name, reason }))
      }
    }
    return { row: last + index + 1, values }
  })
}

// Cell edits replace the records array. Editing codes replaces the variable.
const indexByRows = new WeakMap<RecordRow[], { field: Variable; ids: ReadonlySet<string> }>()
function existingIds(records: RecordRow[], field: Variable) {
  const previous = indexByRows.get(records)
  if (previous?.field === field) return previous.ids
  const ids = new Set<string>()
  for (const { values } of records) {
    if (!isMissing(values[field.id], field)) ids.add(String(values[field.id]).trim())
  }
  indexByRows.set(records, { field, ids })
  return ids
}

export function repeatedIds(data: Dataset | undefined, fields: Field[], rows: string[][]) {
  const index = fields.findIndex(v => v.type === 'identifier')
  if (index < 0) return 0
  const v = data?.variables[index]
  const seen = new Set<string>()
  const existing = data && v && existingIds(data.records, v)
  let repeated = 0
  for (const row of rows) {
    const id = row[index]?.trim()
    if (!id || v && isMissing(id, v)) continue
    if (existing?.has(id) || seen.has(id)) repeated++
    seen.add(id)
  }
  return repeated
}

export function applyEntry(project: Project, entry: Entry, t: Translate = message) {
  if (entry.mode === 'new-sheet') {
    const { fields, rows } = entry.draft
    const source = checkWorksheetName(project, entry.title)
    const unit = entry.unit.trim()
    if (!unit || unit.length > 30 || /[\u0000-\u001f]/u.test(unit)) throw new Error('请填写 1 至 30 个字符的数据单位。')
    checkTableDimensions(rows.length, fields.length)
    checkFields(fields.map(v => v.name))
    // Use the same compact, sheet-local keys as imported tables.
    const variables = fields.map((field, i) => variable(field, 'column-' + i))
    const records = materialize(variables, rows, 1, t)
    const data = { id: makeId(), source, unit, variables, records, detached: true }
    return { project: appendProjectWorksheets(project, [data]), row: records[0].row, added: records.length, included: records.length, change: undefined }
  }
  const original = project.dataset
  if (!original) throw new Error('此工作表已不存在。')
  const addingField = entry.mode === 'add-field'
  checkTableDimensions(original.records.length + (addingField ? 0 : entry.rows.length), original.variables.length + Number(addingField))
  if (addingField) checkFields([entry.field.name], original.variables)
  const last = original.records.reduce((n, r) => Math.max(n, r.row), 1)
  const extra = addingField ? [] : materialize(original.variables, entry.rows, last, t)
  // Copy only once, after every value passed validation. Linked sources and saved
  // reports remain on the original worksheet, even when repeating data entry.
  const base = needsEntryCopy(original) ? copyWorksheet(project, original.id, '录入') : project
  const data = base.dataset!
  const change = entryChange(data, addingField ? variable(entry.field) : extra)
  const dataset = changeStructure(data, change)
  const included = sampleRecords({ ...data, records: extra }, base.rules).included.length
  return { project: { ...base, dataset }, row: addingField ? data.records[0]?.row : extra[0].row,
    column: change.kind === 'field' ? change.field.id : undefined, added: extra.length, included, change }
}
