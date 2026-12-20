import { checkTableDimensions } from './json-table'
import type { Dataset, RecordRow, Variable } from './research'

// Keep only the additional records or variable, not a snapshot of each large table.
export type EntryChange = {
  id: string
  count: number
  fields: string[]
} & ({ kind: 'rows'; rows: RecordRow[] } | { kind: 'field'; field: Variable })

export function entryChange(data: Dataset, addition: RecordRow[] | Variable): EntryChange {
  const base = { id: data.id, count: data.records.length, fields: data.variables.map(v => v.id) }
  return Array.isArray(addition) ? { ...base, kind: 'rows', rows: addition } : { ...base, kind: 'field', field: addition }
}

export function changeStructure(data: Dataset, change: EntryChange, reverse = false): Dataset {
  const mismatch = () => new Error('工作表结构或取值已改变，无法应用这次操作。')
  const width = change.fields.length + Number(reverse && change.kind === 'field')
  const length = change.count + (reverse && change.kind === 'rows' ? change.rows.length : 0)
  if (!data.detached || data.workbook || data.sourceFileName || data.legacyExcelEdits || data.id !== change.id ||
    data.variables.length !== width || data.records.length !== length ||
    change.fields.some((id, i) => data.variables[i].id !== id)) throw mismatch()
  const revision = (data.revision ?? 0) + 1
  if (!Number.isSafeInteger(revision)) throw new Error('工作表版本已超出范围，请新建工作表。')
  if (change.kind === 'rows') {
    if (!change.rows.length) throw mismatch()
    if (reverse) {
      const differs = change.rows.some((expected, i) => {
        const actual = data.records[change.count + i]
        return actual.row !== expected.row || actual !== expected && change.fields.some(id => actual.values[id] !== expected.values[id])
      })
      if (differs) throw mismatch()
      return { ...data, revision, records: data.records.slice(0, change.count) }
    }
    checkTableDimensions(length + change.rows.length, width)
    const last = data.records.reduce((max, r) => Math.max(max, r.row), 1)
    if (change.rows.some((row, i) => row.row !== last + i + 1 || !Number.isSafeInteger(row.row))) throw mismatch()
    return { ...data, revision, records: [...data.records, ...change.rows] }
  }
  const { field } = change
  if (reverse) {
    if (data.variables.at(-1)?.id !== field.id || data.records.some(row => row.values[field.id] != null)) throw mismatch()
    const records = data.records.map(row => {
      const values = { ...row.values }
      delete values[field.id]
      return { ...row, values }
    })
    // An undone column may be assigned in more than one discipline. Leave
    // those fields empty, even if another variable happens to share a label.
    const next = { ...data, revision, variables: data.variables.slice(0, -1), records }
    if (data.profileColumns) {
      next.profileColumns = Object.fromEntries(Object.entries(data.profileColumns).map(([topic, mapping]) =>
        [topic, Object.fromEntries(Object.entries(mapping).map(([key, id]) => [key, id === field.id ? null : id]))]))
    }
    return next
  }
  checkTableDimensions(length, width + 1)
  if (data.variables.some(v => v.id === field.id || v.name === field.name)) throw mismatch()
  const records = data.records.map(r => ({ ...r, values: { ...r.values, [field.id]: null } }))
  return { ...data, revision, variables: [...data.variables, field], records }
}
