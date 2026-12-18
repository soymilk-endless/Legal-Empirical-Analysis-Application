import { makeId } from '../research'
import type { Dataset, RecordRow, Variable } from '../research'
import { checkTableDimensions } from '../json-table'

export type Annotation = { first?: string; second?: string; resolved?: string; note?: string }
export type Labels = Record<number, Annotation>

export function finalLabel(item?: Annotation) {
  if (!item) return ''
  if (item.resolved) return item.resolved
  if (item.first && item.second && item.first !== item.second) return ''
  return item.first || item.second || ''
}

export function agreement(rows: RecordRow[], labels: Labels) {
  let paired = 0, same = 0, ready = 0, conflicts = 0
  const first = new Map<string, number>(), second = new Map<string, number>()
  for (const { row } of rows) {
    const item = labels[row]
    if (finalLabel(item)) ready++
    if (!item?.first || !item.second) continue
    paired++
    if (item.first === item.second) same++
    else if (!item.resolved) conflicts++
    first.set(item.first, (first.get(item.first) ?? 0) + 1)
    second.set(item.second, (second.get(item.second) ?? 0) + 1)
  }
  const observed = paired ? same / paired : null
  let expected = 0
  for (const [label, count] of first) expected += count * (second.get(label) ?? 0) / (paired * paired)
  return { ready, conflicts, paired, same, observed, kappa: observed === null || expected === 1 ? null : (observed - expected) / (1 - expected) }
}

export function labeledWorksheet(data: Dataset, rows: RecordRow[], labels: Labels, labelName: string): Dataset {
  if (!labelName.trim() || data.variables.some(v => v.name.trim().toLowerCase() === labelName.trim().toLowerCase())) {
    throw new Error('请填写不与原字段重复的标签列名。')
  }
  checkTableDimensions(rows.length, data.variables.length + 1)
  if (!rows.some(item => finalLabel(labels[item.row]))) throw new Error('请先完成至少一条标注。')
  const variable: Variable = { id: makeId(), sourceName: labelName.trim(), name: labelName.trim(), type: 'category', codes: [], missing: [] }
  return { id: makeId(), source: '标注副本 · ' + data.source, detached: true, synthetic: data.synthetic, joins: data.joins, derivations: data.derivations, unit: data.unit, variables: [...data.variables, variable],
    records: rows.map(record => ({ ...record, values: { ...record.values, [variable.id]: finalLabel(labels[record.row]) || null } })) }
}
