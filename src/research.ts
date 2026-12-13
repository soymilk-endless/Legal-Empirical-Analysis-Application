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
  sourceFileName?: string
  workbook?: WorkbookReference
  legacyExcelEdits?: Record<string, { before: Cell; value: Cell }>
  revision?: number
}
export type Rule = { id: string; variable: string; operator: 'is' | 'isNot' | 'gte' | 'lte' | 'present'; value: string }
export type Settings = { method: AnalysisMethod; group: string; outcome: string; extra?: string[]; testValue?: number; event?: string }
export type AnalysisTable = { title: string; columns: string[]; rows: Cell[][] }
export type AnalysisChart =
  | { kind: 'histogram'; title: string; bins: { label: string; count: number }[] }
  | { kind: 'scatter'; x: string; y: string; points: [number, number][] }
export type Series = { name: string; counts: number[]; total: number }
export type Trace = { sourceRow: number; identifier: string }
export type Result = {
  id: string
  createdAt: string
  settings: Settings
  dataId: string
  dataRevision?: number
  source: string
  unit: string
  population: number
  eligible: number
  missing: number
  variableNames: string[]
  rules: string[]
  included: Trace[]
  detail:
    | { kind: 'crosstab'; levels: string[]; series: Series[] }
    | { kind: 'frequencies'; series: Series[] }
    | { kind: 'numeric'; mean: number; median: number; min: number; max: number }
    | { kind: 'statistical'; tables: AnalysisTable[]; notes: string[]; chart?: AnalysisChart }
}
export type Project = {
  id: string
  name: string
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
export const methodName = (method: Settings['method']) => methods[method]?.label ?? '分析'
export const numberText = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format
export const percentage = (count: number, total: number) =>
  total ? `${(100 * count / total).toFixed(1)}%` : '—'
export const dateTime = (value: string) => new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai',
}).format(new Date(value))
export const variableById = (data: Dataset, id: string) => data.variables.find(variable => variable.id === id)
export const isMissing = (value: Cell, variable: Variable) =>
  value === null || String(value).trim() === '' || variable.missing.includes(String(value))
export const validValue = (value: Cell, variable: Variable) =>
  !isMissing(value, variable) && (variable.type !== 'number' || Number.isFinite(Number(value)))
export const completeCases = (rows: RecordRow[], variables: Variable[]) =>
  rows.filter(row => variables.every(variable => validValue(row.values[variable.id] ?? null, variable)))
export const displayValue = (value: Cell, variable: Variable) =>
  isMissing(value, variable) ? '—' : variable.codes.find(code => code.value === String(value))?.label || String(value)

export function defaultSettings(data: Dataset | null): Settings {
  const variables = data?.variables.filter(v => v.type === 'category') ?? []
  const group = variables.find(v => v.id === 'court' || /^(审理)?法院$/.test(v.sourceName)) ?? variables[0]
  const alternatives = variables.filter(v => v.id !== group?.id)
  const outcome = alternatives.find(v => v.id === 'disposition' || v.id === 'probation' || /^(裁判)?结果分类$/.test(v.sourceName)) ?? alternatives[0]
  return { method: 'describe', group: group?.id ?? '', outcome: outcome?.id ?? data?.variables.find(v => v.type !== 'identifier')?.id ?? '' }
}

function matches(row: RecordRow, data: Dataset, rule: Rule) {
  const variable = variableById(data, rule.variable)
  if (!variable) return false
  const value = row.values[variable.id]
  if (!validValue(value, variable)) return false
  switch (rule.operator) {
    case 'present': return true
    case 'is': return variable.type === 'number' ? Number(value) === Number(rule.value) : String(value) === rule.value
    case 'isNot': return variable.type === 'number' ? Number(value) !== Number(rule.value) : String(value) !== rule.value
    case 'gte': return Number(value) >= Number(rule.value)
    case 'lte': return Number(value) <= Number(rule.value)
  }
}

export function sampleRecords(data: Dataset, rules: Rule[]) {
  let included = data.records
  const steps = rules.map(rule => {
    const next = included.filter(row => matches(row, data, rule))
    const omitted = new Set(next)
    const excluded = included.filter(row => !omitted.has(row))
    included = next
    return { rule, count: included.length, excluded }
  })
  return { included, excluded: steps.flatMap(step => step.excluded), steps }
}

export const operatorNames: Record<Rule['operator'], string> = {
  is: '等于', isNot: '不等于', gte: '大于或等于', lte: '小于或等于', present: '有有效值',
}

export function ruleName(data: Dataset, rule: Rule) {
  const variable = variableById(data, rule.variable)
  if (!variable) return '未知变量'
  const operation = `${variable.name} ${operatorNames[rule.operator]}`
  return rule.operator === 'present' ? operation : `${operation} ${displayValue(rule.value, variable)}`
}

export function categories(data: Dataset, variable: Variable) {
  return [...new Set(data.records.map(row => row.values[variable.id])
    .filter(value => validValue(value, variable)).map(String))]
    .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }))
}

export function datasetIssues(data: Dataset) {
  const seen = new Map<string, number>()
  const duplicateGroupRows = new Set<number>()
  let incompleteRows = 0
  let invalidNumeric = 0
  const identifier = data.variables.find(v => v.type === 'identifier')
  for (const row of data.records) {
    const key = identifier ? row.values[identifier.id] : JSON.stringify(data.variables.map(v => row.values[v.id]))
    if (key !== undefined && key !== null && key !== '') {
      const serialized = String(key)
      const first = seen.get(serialized)
      if (first === undefined) seen.set(serialized, row.row)
      else {
        duplicateGroupRows.add(first)
        duplicateGroupRows.add(row.row)
      }
    }
    if (data.variables.some(v => isMissing(row.values[v.id], v))) incompleteRows++
    invalidNumeric += data.variables.filter(v => v.type === 'number' && !isMissing(row.values[v.id], v) &&
      !validValue(row.values[v.id], v)).length
  }
  return { duplicateGroupRows, incompleteRows, invalidNumeric, identifier }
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
    id: makeId(), createdAt: now.toISOString(), settings: { ...settings }, dataId: data.id, dataRevision: data.revision, source: data.source, unit: data.unit,
    population: data.records.length, eligible: eligible.length, missing: eligible.length - complete.length,
    variableNames: group ? [group.name, outcome.name] : [outcome.name],
    rules: rules.map(rule => ruleName(data, rule)), included,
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
    const series = levels.map((level, index) => ({
      name: uniqueLabel(level, levels, outcome), counts: [counts[index]], total: complete.length,
    }))
    return { ...resultBase, detail: { kind: 'frequencies', series } }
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
  const series = groups.map(key => {
    const rows = rowsByGroup.get(key) ?? []
    return { name: uniqueLabel(key, groups, group), counts: countByLevel(rows), total: rows.length }
  })
  return { ...resultBase, detail: { kind: 'crosstab', levels: levels.map(level => uniqueLabel(level, levels, outcome)), series } }
}

function categoriesInRows(rows: RecordRow[], variable: Variable) {
  return [...new Set(rows.map(row => String(row.values[variable.id])))].sort((a, b) =>
    a.localeCompare(b, 'zh-CN', { numeric: true }),
  )
}

function uniqueLabel(level: string, levels: string[], variable: Variable) {
  const label = displayValue(level, variable)
  return levels.some(other => other !== level && displayValue(other, variable) === label) ? `${label} (${level})` : label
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
