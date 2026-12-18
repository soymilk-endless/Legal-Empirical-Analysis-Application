import { checkTableDimensions } from './json-table'
import { makeId, validValue, type Dataset, type RecordRow, type Variable, worksheetSource } from './research'

export type JoinKey = { left: string; right: string }
export type JoinLog = {
  leftId: string; rightId: string; leftName: string; rightName: string; leftRevision: number; rightRevision: number
  keys: string[]; fields: string[]; matched: number; total: number; unused: number; createdAt: string
  sourceRows: [number, number][]
}
function getColumn(data: Dataset, id: string) {
  const v = data.variables.find(item => item.id === id)
  if (!v) throw new Error('请在两张工作表中选择匹配字段。')
  return v
}

export function defaultKey(left: Dataset, right: Dataset): JoinKey {
  const same = left.variables.filter(v => right.variables.some(w => v.name === w.name))
  const a = same.find(v => v.type === 'identifier') ?? left.variables.find(v => v.type === 'identifier') ?? same[0] ?? left.variables[0]
  const b = right.variables.find(w => w.name === a?.name) ?? right.variables.find(w => w.type === 'identifier') ?? right.variables[0]
  return { left: a?.id ?? '', right: b?.id ?? '' }
}

function keyOf(row: RecordRow, variables: Variable[]) {
  const parts: string[] = []
  for (const v of variables) {
    const value = row.values[v.id] ?? null
    if (!validValue(value, v)) return
    parts.push(String(value).trim())
  }
  return JSON.stringify(parts)
}

export const joinLabels = {
  matched: '已匹配', missing: '匹配字段缺失或无效', absent: '没有对应记录', conflict: '补充表编号重复', unused: '补充表未使用',
}
type Link = { row: RecordRow; match?: RecordRow; issue: keyof typeof joinLabels }
export function inspectJoin(left: Dataset, right: Dataset, keys: JoinKey[]) {
  if (left.id === right.id) throw new Error('请选择两张不同的工作表。')
  if (!keys.length) throw new Error('请在两张工作表中选择匹配字段。')
  const a = keys.map(k => getColumn(left, k.left))
  const b = keys.map(k => getColumn(right, k.right))
  if (new Set(a).size !== a.length || new Set(b).size !== b.length) throw new Error('联合匹配的每个字段只能使用一次。')
  const lookup = new Map<string, RecordRow>()
  const duplicates = new Set<string>()
  for (const row of right.records) {
    const key = keyOf(row, b)
    if (!key) continue
    if (lookup.has(key)) duplicates.add(key)
    else lookup.set(key, row)
  }
  const used = new Set<RecordRow>()
  let matched = 0
  const links = left.records.map((row): Link => {
    const key = keyOf(row, a)
    if (!key) return { row, issue: 'missing' }
    if (duplicates.has(key)) return { row, issue: 'conflict' }
    const match = lookup.get(key)
    if (!match) return { row, issue: 'absent' }
    used.add(match); matched++
    return { row, issue: 'matched', match }
  })
  const unused = right.records.filter(row => !used.has(row)).map((row): Link => {
    const key = keyOf(row, b)
    return { row, issue: !key ? 'missing' : duplicates.has(key) ? 'conflict' : 'unused' }
  })
  const conflicts = unused.filter(link => link.issue === 'conflict').length
  return { left, right, keys, links, unused, matched, conflicts, reused: matched - used.size,
    labels: a.map((v, i) => v.name + ' = ' + b[i].name) }
}
export type JoinPreview = ReturnType<typeof inspectJoin>

export function joinAudit(report: JoinPreview) {
  return [
    ['主表来源行', '补充表来源行', '匹配情况'],
    ...report.links.map(link => [link.row.row, link.match?.row ?? '', joinLabels[link.issue]]),
    ...report.unused.map(link => ['', link.row.row, joinLabels[link.issue]]),
  ]
}

export function joinFields({ left, right, keys }: JoinPreview, columns: string[]) {
  const selected = new Set(columns)
  if (!selected.size) throw new Error('至少选择一个需要补充的字段。')
  if (keys.some(key => selected.has(key.right))) throw new Error('请仅选择匹配字段以外的列。')
  checkTableDimensions(left.records.length, left.variables.length + selected.size)
  const reserved = new Set(left.variables.map(v => v.name.trim().toLowerCase()))
  const fields = right.variables.filter(v => selected.has(v.id)).map(v => {
    let name = v.name
    let index = 1
    while (reserved.has(name.trim().toLowerCase())) {
      name = v.name + '（补充' + (index === 1 ? '' : index) + '）'
      index++
    }
    reserved.add(name.trim().toLowerCase())
    return { variable: v, name }
  })
  if (fields.length !== selected.size) throw new Error('补充字段已经变化，请重新选择。')
  return fields
}

export function joinedWorksheet(report: JoinPreview, columns: string[], name: string): Dataset {
  if (!name.trim() || name.trim().length > 80) throw new Error('请填写 1 至 80 个字符的工作表名。')
  if (report.conflicts) throw new Error('补充表存在重复编号，请核对记录或增加匹配字段。')
  if (!report.matched) throw new Error('没有能匹配的记录，请检查字段和编号格式。')
  const { left, right, links, matched } = report
  const fields = joinFields(report, columns).map(({ variable, name }) => ({
    key: variable.id, column: { ...variable, name, id: makeId() },
  }))
  const sourceRows: [number, number][] = []
  const records = links.map(({ row, match }) => {
    if (match) sourceRows.push([row.row, match.row])
    const values = { ...row.values }
    for (const { key, column } of fields) values[column.id] = match?.values[key] ?? null
    return { row: row.row, values }
  })
  return {
    id: makeId(), source: name.trim(), unit: left.unit, detached: true, synthetic: left.synthetic || right.synthetic,
    variables: [...left.variables, ...fields.map(f => f.column)], records, derivations: left.derivations,
    joins: [...(left.joins ?? []), {
      leftId: left.id, rightId: right.id, leftName: worksheetSource(left), rightName: worksheetSource(right),
      leftRevision: left.revision ?? 0, rightRevision: right.revision ?? 0, createdAt: new Date().toISOString(),
      keys: report.labels, fields: fields.map(f => f.column.name), matched, total: links.length,
      unused: report.unused.length, sourceRows,
    }],
  }
}
