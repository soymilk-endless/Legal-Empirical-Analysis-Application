import type { StudyBoards } from './study-board'
import type { DesignNotes, ProfileColumns } from './project-profile'
import type { ProjectDirection } from './project-direction'
import { measure } from './cell-number'
import type { ChartView } from './chart-view'
import type { JoinLog } from './join-worksheets'
import type { Derivation } from './compute-variable'
import type { WorkbookReference } from './xlsx-workbook'
import { methods, type AnalysisMethod } from './analysis-methods'
import type { AgentRun } from './agent-types'

export type Cell = string | number | null
export type Variable = {
  id: string
  sourceName: string
  name: string
  type: 'category' | 'number' | 'identifier'
  codes: { value: string; label: string }[]
  missing: string[]
}
export type RecordRow = { row: number; values: Record<string, Cell> }
export type Dataset = {
  id: string
  source: string
  unit: string
  variables: Variable[]
  records: RecordRow[]
  alias?: string
  sourceFileName?: string
  workbook?: WorkbookReference
  detached?: boolean
  synthetic?: boolean
  derivations?: Derivation[]
  joins?: JoinLog[]
  chartViews?: ChartView[]
  // Column identifiers are worksheet-local. The same profile can use different
  // columns on other sheets and copied sheets keep independent mappings.
  profileColumns?: ProfileColumns
  legacyExcelEdits?: Record<string, { before: Cell; value: Cell }>
  revision?: number
}
// A project label never replaces the filename or the Excel worksheet used for synchronization.
export function worksheetSource(data: Dataset) {
  return data.alias && data.alias !== data.source ? data.alias + ' · ' + data.source : data.source
}

export type Rule = { id: string; variable: string; operator: 'is' | 'isNot' | 'gte' | 'lte' | 'gt' | 'lt' | 'present' | 'missing' | 'invalid' | 'contains' | 'excludes'; value: string }
export type Settings = { method: AnalysisMethod; group: string; outcome: string; extra?: string[]; testValue?: number; event?: string }
export type AnalysisTable = { title: string; columns: string[]; rows: Cell[][] }
export type AnalysisChart =
  | { kind: 'histogram'; title: string; bins: { label: string; count: number }[] }
  | { kind: 'scatter'; x: string; y: string; points: [number, number][] }
export type Series = { name: string; counts: number[]; total: number }
export type Trace = { sourceRow: number; identifier: string }
// Denominators before removing missing outcomes. A group with no observed
// outcome has no row in the numeric estimates, but remains in a missingness report.
export type GroupBasis = { name: string; total: number; row: number | null; q1?: number; q3?: number }
export type Result = {
  id: string
  createdAt: string
  settings: Settings
  dataId: string
  dataRevision?: number
  synthetic?: boolean
  source: string
  unit: string
  population: number
  eligible: number
  missing: number
  variableNames: string[]
  rules: string[]
  ruleSnapshot?: Rule[]
  preparation?: string[]
  included: Trace[]
  detail:
    | { kind: 'crosstab'; levels: string[]; series: Series[] }
    | { kind: 'frequencies'; series: Series[] }
    | { kind: 'numeric'; mean: number; median: number; min: number; max: number }
    | { kind: 'statistical'; tables: AnalysisTable[]; notes: string[]; chart?: AnalysisChart; groupBasis?: GroupBasis[] }
}
export type Project = {
  direction?: ProjectDirection
  profile?: string
  designNotes?: DesignNotes
  studyBoards?: StudyBoards
  id: string
  name: string
  saveVersion?: string
  updatedAt?: string
  question?: string
  description?: string
  dataset: Dataset | null
  rules: Rule[]
  otherWorksheets?: ProjectWorksheet[]
  worksheetIndex?: number
  results: Result[]
  agentRuns?: AgentRun[]
}
export type ProjectWorksheet = { dataset: Dataset; rules: Rule[] }

export const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
  byte.toString(16).padStart(2, '0'),
).join('')
export const resultTitle = (result: Result) => result.variableNames.join(' × ')
export const methodName = (method: Settings['method']) => methods[method]?.label ?? '分析'
export const numberText = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format
export const percentage = (count: number, total: number) =>
  total ? `${(100 * count / total).toFixed(1)}%` : '—'
const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai',
})
export const dateTime = (value: string) => Number.isFinite(Date.parse(value)) ? dateFormatter.format(new Date(value)) : '—'
export const variableById = (data: Dataset, id: string) => data.variables.find(variable => variable.id === id)
export const isMissing = (value: Cell, variable: Variable) =>
  value == null || String(value).trim() === '' || variable.missing.includes(String(value))
export const validValue = (value: Cell, variable: Variable) =>
  !isMissing(value, variable) && (variable.type !== 'number' || Number.isFinite(measure(value)))
const completeRow = (row: RecordRow, variables: Variable[]) =>
  variables.every(variable => validValue(row.values[variable.id] ?? null, variable))
export const completeCases = (rows: RecordRow[], variables: Variable[]) =>
  rows.filter(row => completeRow(row, variables))
export const completeCaseCount = (rows: RecordRow[], variables: Variable[]) =>
  rows.reduce((n, row) => n + Number(completeRow(row, variables)), 0)
export const displayValue = (value: Cell, variable: Variable) =>
  isMissing(value, variable) ? '—' : variable.codes.find(code => code.value === String(value))?.label || String(value)

export function defaultSettings(data: Dataset | null): Settings {
  const variables = data?.variables.filter(v => v.type === 'category') ?? []
  const group = variables.find(v => v.id === 'court' || /^(审理)?法院$/.test(v.sourceName)) ?? variables[0]
  const alternatives = variables.filter(v => v.id !== group?.id)
  const outcome = alternatives.find(v => v.id === 'disposition' || v.id === 'probation' || /^(裁判)?结果分类$/.test(v.sourceName)) ?? alternatives[0]
  return { method: 'describe', group: group?.id ?? '', outcome: outcome?.id ?? data?.variables.find(v => v.type !== 'identifier')?.id ?? '' }
}

export const operatorNames: Record<Rule['operator'], string> = {
  is: '等于', isNot: '不等于', gt: '大于', gte: '大于或等于', lt: '小于', lte: '小于或等于',
  present: '有有效值', missing: '是缺失值', invalid: '是无效数值', contains: '包含文本', excludes: '不包含文本',
}
export const needsRuleValue = (op: Rule['operator']) => op !== 'present' && op !== 'missing' && op !== 'invalid'
export function availableOperators(variable: Variable): Rule['operator'][] {
  return variable.type === 'number' ? ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'present', 'missing', 'invalid'] :
    ['is', 'isNot', 'contains', 'excludes', 'present', 'missing']
}
export function compatibleRule(variable: Variable | undefined, rule: Rule) {
  if (!variable || !availableOperators(variable).includes(rule.operator)) return false
  if (!needsRuleValue(rule.operator)) return true
  if (!rule.value.trim()) return false
  return variable.type !== 'number' || Number.isFinite(measure(rule.value))
}

export function sameRules(a: Rule[], b: Rule[]) {
  return a.length === b.length && a.every((rule, i) => rule.variable === b[i].variable && rule.operator === b[i].operator &&
    (!needsRuleValue(rule.operator) || rule.value === b[i].value))
}

function condition(data: Dataset, rule: Rule) {
  const variable = variableById(data, rule.variable)
  if (!variable || !compatibleRule(variable, rule)) return () => false
  const numeric = variable.type === 'number'
  const expected = numeric ? measure(rule.value) : rule.value
  const text = rule.value.toLowerCase()
  return (row: RecordRow) => {
    const value = row.values[variable.id] ?? null
    if (isMissing(value, variable)) return rule.operator === 'missing'
    const actual = numeric ? measure(value) : String(value)
    if (numeric && !Number.isFinite(actual)) return rule.operator === 'invalid'
    switch (rule.operator) {
      case 'invalid': case 'missing': return false
      case 'present': return true
      case 'is': return actual === expected
      case 'isNot': return actual !== expected
      case 'gt': return actual > expected
      case 'lt': return actual < expected
      case 'gte': return actual >= expected
      case 'lte': return actual <= expected
      case 'contains': return String(value).toLowerCase().includes(text)
      case 'excludes': return !String(value).toLowerCase().includes(text)
    }
  }
}

export function sampleRecords(data: Dataset, rules: Rule[]) {
  let included = data.records
  const steps = rules.map(rule => {
    const matches = condition(data, rule)
    const next: RecordRow[] = [], excluded: RecordRow[] = []
    for (const row of included) (matches(row) ? next : excluded).push(row)
    included = next
    return { rule, count: next.length, excluded }
  })
  return { included, excluded: steps.flatMap(step => step.excluded), steps }
}

export function ruleName(data: Dataset, rule: Rule) {
  const variable = variableById(data, rule.variable)
  if (!variable) return '未知变量'
  const operation = variable.name + ' ' + operatorNames[rule.operator]
  if (!needsRuleValue(rule.operator)) return operation
  if (rule.operator === 'contains' || rule.operator === 'excludes') return operation + ' “' + rule.value + '”'
  const label = displayValue(rule.value, variable)
  return operation + ' ' + (label === rule.value ? label : label + '（' + rule.value + '）')
}

export function sampleAuditRows(data: Dataset, sample: ReturnType<typeof sampleRecords>): Cell[][] {
  const reason = new Map<RecordRow, number>()
  const steps = sample.steps.map(({ rule, count, excluded }, i) => {
    for (const row of excluded) reason.set(row, i)
    return [i + 1, ruleName(data, rule), rule.value, excluded.length, count]
  })
  const id = data.variables.find(v => v.type === 'identifier')
  return [
    ['工作表', worksheetSource(data)], ['数据版本', data.revision ?? 0], ['原始记录', data.records.length],
    ['纳入样本', sample.included.length], ['排除记录', sample.excluded.length], [],
    ['顺序', '筛选规则', '原始条件值', '该步排除', '剩余记录'], ...steps, [],
    ['来源行', '编号', '纳入情况', '首次排除步骤', '首次排除原因'],
    ...data.records.map(row => {
      const index = reason.get(row)
      return [row.row, id ? row.values[id.id] ?? '' : '', index === undefined ? '已纳入' : '已排除',
        index === undefined ? '' : index + 1, index === undefined ? '' : steps[index][1]]
    }),
  ]
}

export const compareLevels = new Intl.Collator('zh-CN', { numeric: true }).compare

export function categories(data: Dataset, variable: Variable) {
  const values = new Set<string>()
  for (const row of data.records) {
    const value = row.values[variable.id]
    if (validValue(value, variable)) values.add(String(value))
  }
  return [...values].sort(compareLevels)
}

export type CellIssue = 'blank' | 'code' | 'invalid'
export function cellIssue(value: Cell, variable: Variable): CellIssue | undefined {
  if (value == null || !String(value).trim()) return 'blank'
  if (variable.missing.includes(String(value))) return 'code'
  if (variable.type === 'number' && !Number.isFinite(measure(value))) return 'invalid'
}

// Retain only the first source row for each key. Missing identifiers cannot establish a match.
export function datasetIssues(data: Dataset) {
  const seen = new Map<string, number>()
  const duplicateGroupRows = new Set<number>()
  const firstOccurrence = new Map<number, number>()
  const fields = data.variables.map(variable => ({ variable, blank: 0, code: 0, invalid: 0 }))
  let incompleteRows = 0
  let invalidNumeric = 0
  let affectedRows = 0
  const identifier = data.variables.find(v => v.type === 'identifier')
  for (const row of data.records) {
    const value = identifier && row.values[identifier.id]
    const key = identifier ? isMissing(value ?? null, identifier) ? undefined : String(value)
      : JSON.stringify(data.variables.map(v => row.values[v.id] ?? null))
    if (key !== undefined) {
      const first = seen.get(key)
      if (first === undefined) seen.set(key, row.row)
      else {
        duplicateGroupRows.add(first)
        duplicateGroupRows.add(row.row)
        firstOccurrence.set(first, first)
        firstOccurrence.set(row.row, first)
      }
    }
    let hasMissing = false, hasInvalid = false
    for (const field of fields) {
      const kind = cellIssue(row.values[field.variable.id] ?? null, field.variable)
      if (!kind) continue
      field[kind]++
      if (kind === 'invalid') { invalidNumeric++; hasInvalid = true }
      else hasMissing = true
    }
    if (hasMissing) incompleteRows++
    if (hasMissing || hasInvalid) affectedRows++
  }
  return { duplicateGroupRows, firstOccurrence, incompleteRows, affectedRows, invalidNumeric, identifier, fields }
}

export function analyze(data: Dataset, rules: Rule[], settings: Settings, now = new Date()): Result {
  const outcome = variableById(data, settings.outcome)
  const group = settings.method === 'crosstab' ? variableById(data, settings.group) : undefined
  if (!outcome || outcome.type === 'identifier') throw new Error('请选择要分析的变量。')
  if (settings.method === 'crosstab' &&
      (!group || group.type !== 'category' || outcome.type !== 'category' || group.id === outcome.id)) {
    throw new Error('请选择两个不同的分类变量。')
  }
  const { included: eligible } = sampleRecords(data, rules)
  const complete = completeCases(eligible, group ? [outcome, group] : [outcome])
  if (!complete.length) throw new Error('当前样本没有同时满足所选变量取值要求的案件。')
  const identifier = data.variables.find(v => v.type === 'identifier')
  const included = complete.map(row => ({
    sourceRow: row.row, identifier: identifier ? displayValue(row.values[identifier.id], identifier) : '',
  }))
  const resultBase = {
    id: makeId(), createdAt: now.toISOString(), settings: { ...settings }, synthetic: data.synthetic, dataId: data.id, dataRevision: data.revision, source: worksheetSource(data), unit: data.unit,
    population: data.records.length, eligible: eligible.length, missing: eligible.length - complete.length,
    variableNames: group ? [group.name, outcome.name] : [outcome.name],
    rules: rules.map(rule => ruleName(data, rule)), ruleSnapshot: rules.map(rule => ({ ...rule })), included,
  }
  if (outcome.type === 'number') {
    const values = complete.map(row => Number(row.values[outcome.id])).sort((a, b) => a - b)
    const middle = Math.floor(values.length / 2)
    return { ...resultBase, detail: {
      kind: 'numeric',
      mean: values.reduce((sum, value) => sum + value / values.length, 0),
      median: values.length % 2 ? values[middle] : values[middle - 1] / 2 + values[middle] / 2,
      min: values[0], max: values[values.length - 1],
    } }
  }

  return { ...resultBase, detail: categoryCounts(complete, outcome, group) }
}

// Both the cross-tabulation and its chart start with the exact same complete
// rows. Form counts before resolving labels so codes with equal labels stay distinct.
type CrossTable = Extract<Result['detail'], { kind: 'crosstab' }>
type Counts = CrossTable | Extract<Result['detail'], { kind: 'frequencies' }>
export function categoryCounts(complete: RecordRow[], outcome: Variable, group: Variable): CrossTable
export function categoryCounts(complete: RecordRow[], outcome: Variable, group?: Variable): Counts
export function categoryCounts(complete: RecordRow[], outcome: Variable, group?: Variable): Counts {
  const levels = categoriesInRows(complete, outcome)
  const countByLevel = (rows: RecordRow[]) => {
    const frequencies = new Map<string, number>()
    for (const row of rows) {
      const key = String(row.values[outcome.id])
      frequencies.set(key, (frequencies.get(key) ?? 0) + 1)
    }
    return levels.map(level => frequencies.get(level) ?? 0)
  }
  if (!group) {
    const counts = countByLevel(complete)
    const series = levelLabels(levels, outcome).map((name, index) => ({
      name, counts: [counts[index]], total: complete.length,
    }))
    return { kind: 'frequencies', series }
  }
  const groups = categoriesInRows(complete, group)
  if (levels.length > 40 || groups.length > 200) {
    throw new Error('交叉表最多显示 40 个结果类别和 200 个分组。请筛选样本或调整变量。')
  }
  const rowsByGroup = new Map<string, RecordRow[]>()
  for (const row of complete) {
    const key = String(row.values[group.id])
    const groupRows = rowsByGroup.get(key)
    if (groupRows) groupRows.push(row)
    else rowsByGroup.set(key, [row])
  }
  const names = levelLabels(groups, group)
  const series = groups.map((key, index) => {
    const rows = rowsByGroup.get(key) ?? []
    return { name: names[index], counts: countByLevel(rows), total: rows.length }
  })
  return { kind: 'crosstab', levels: levelLabels(levels, outcome), series }
}

function categoriesInRows(rows: RecordRow[], variable: Variable) {
  return [...new Set(rows.map(row => String(row.values[variable.id])))].sort(compareLevels)
}

// These levels already passed completeCases. Count collisions among observed values only.
function levelLabels(levels: string[], variable: Variable) {
  if (!variable.codes.length) return levels
  const codes = new Map<string, string>()
  for (const code of variable.codes) if (!codes.has(code.value)) codes.set(code.value, code.label)
  const counts = new Map<string, number>()
  const labels = levels.map(value => {
    const label = codes.get(value) || value
    counts.set(label, (counts.get(label) ?? 0) + 1)
    return label
  })
  return labels.map((label, i) => counts.get(label) === 1 ? label : label + ' (' + levels[i] + ')')
}

export function resultRows(result: Result): (string | number)[][] {
  const { detail } = result
  if (detail.kind === 'statistical') return [
    ...detail.tables.flatMap(table => [[table.title], table.columns, ...table.rows.map(row => row.map(value => value ?? '')), []]),
    ...detail.notes.map(note => [note]),
  ]
  if (detail.kind === 'numeric') return [
    ['统计量', '数值'], ['均值', detail.mean], ['中位数', detail.median],
    ['最小值', detail.min], ['最大值', detail.max],
  ]
  if (detail.kind === 'frequencies') return [
    ['取值', '计数', '比例', '分母'],
    ...detail.series.map(row => [row.name, row.counts[0], percentage(row.counts[0], row.total), row.total]),
  ]
  return [
    [result.variableNames[0], '分母', ...detail.levels.flatMap(level => [`${level}（数）`, `${level}（组内比例）`])],
    ...detail.series.map(row => [
      row.name, row.total, ...row.counts.flatMap(count => [count, percentage(count, row.total)]),
    ]),
  ]
}
