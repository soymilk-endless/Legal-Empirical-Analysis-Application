import { cellIssue, datasetIssues, sampleRecords, validValue } from './research'
import type { Cell, Dataset, Rule, Variable } from './research'

export const treatmentLabels = {
  keep: '保留缺失，按各项方法处理',
  mean: '用有效样本均值填补',
  median: '用有效样本中位数填补',
  mode: '用有效样本的唯一众数填补',
  unknown: '标为单独的缺失类别',
} as const

export type Treatment = keyof typeof treatmentLabels
export type MissingTreatment = { field: string; method: Exclude<Treatment, 'keep'>; blanksOnly?: boolean; keepInvalid?: boolean }
export type TreatmentEffect = { field: string; method: MissingTreatment['method']; count: number; value: Cell }
export function describeTreatment(effect: TreatmentEffect) {
  return `「${effect.field}」${treatmentLabels[effect.method]}，处理 ${effect.count} 条，取值为 ${effect.value}。`
}
export type DataReviewCounts = { rows: number; incompleteRows: number; duplicateRows: number; invalidNumeric: number }
type FieldReview = {
  id: string; name: string; type: Variable['type']; blank: number; missingCode: number; invalid: number; valid: number
  options: Treatment[]
}

function soleMode(values: Cell[]) {
  const counts = new Map<string, number>()
  for (const value of values) {
    const label = String(value)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  let most = 0
  let mode: string | undefined
  for (const [value, count] of counts) {
    if (count > most) {
      most = count
      mode = value
    } else if (count === most) mode = undefined
  }
  return mode
}

export function inspectReportData(data: Dataset, rules: Rule[]) {
  const sample = sampleRecords(data, rules).included
  const issues = datasetIssues({ ...data, records: sample })
  const fields = issues.fields.map(({ variable: field, blank, code: missingCode, invalid }): FieldReview => {
    const valid = sample.length - blank - missingCode - invalid
    const options: Treatment[] = ['keep']
    if (blank + missingCode + invalid > 0) {
      if (field.type === 'number' && valid) options.push('median', 'mean')
      if (field.type === 'category') {
        options.push('unknown')
        const observed = sample.map(row => row.values[field.id] ?? null).filter(v => validValue(v, field))
        if (soleMode(observed) !== undefined) options.push('mode')
      }
    }
    return { id: field.id, name: field.name, type: field.type, blank, missingCode, invalid, valid, options }
  })
  const counts: DataReviewCounts = {
    rows: sample.length, incompleteRows: issues.affectedRows, duplicateRows: issues.duplicateGroupRows.size, invalidNumeric: issues.invalidNumeric,
  }
  return { fields, counts, duplicateBasis: issues.identifier ? '相同编号' : '整行取值相同' }
}

function replacement(field: Variable, method: MissingTreatment['method'], observed: Cell[], all: Dataset['records']) {
  if (field.type === 'number' && observed.length && (method === 'mean' || method === 'median')) {
    const values = observed.map(Number)
    if (method === 'mean') return values.reduce((total, value) => total + value / values.length, 0)
    values.sort((a, b) => a - b)
    const middle = Math.floor(values.length / 2)
    return values.length % 2 ? values[middle] : values[middle - 1] / 2 + values[middle] / 2
  }
  if (field.type !== 'category') return
  if (method === 'mode') return soleMode(observed)
  if (method !== 'unknown') return
  const used = new Set([...field.missing, ...field.codes.flatMap(code => [code.value, code.label]),
    ...all.map(row => String(row.values[field.id] ?? ''))])
  const base = '缺失（未记录）'
  let value = base
  for (let index = 2; used.has(value); index++) value = base + index
  return value
}

export function prepareReportData(data: Dataset, rules: Rule[], choices: MissingTreatment[]) {
  const changes: TreatmentEffect[] = []
  // Keep the membership of the original sample even if a value that matched
  // a missing-value filter is subsequently replaced in the analysis copy.
  const sample = sampleRecords(data, rules).included
  if (!choices.length) return { data, changes, sample }
  const included = new Set(sample)
  const fields = new Map(data.variables.map(field => [field.id, field]))
  const replacements = new Map<Variable, { value: Cell; applies: (v: Cell) => boolean }>()
  for (const { field: id, method, blanksOnly, keepInvalid } of choices) {
    const field = fields.get(id)
    if (!field || replacements.has(field)) throw new Error('缺失处理的变量已更改，请重新检查数据。')
    const observed = sample.map(row => row.values[id] ?? null).filter(value => validValue(value, field))
    const value = replacement(field, method, observed, data.records)
    if (value === undefined || !validValue(value, field)) {
      throw new Error('「' + field.name + '」无法应用所选缺失处理，请重新选择。')
    }
    const applies = (v: Cell) => {
      const issue = cellIssue(v,field)
      return issue === 'blank' || !blanksOnly && (issue === 'code' || !keepInvalid && issue === 'invalid')
    }
    const count = sample.filter(row => applies(row.values[id] ?? null)).length
    if (!count) continue
    replacements.set(field, { value, applies })
    changes.push({ field: field.name, method, value, count })
  }
  const entries = [...replacements]
  const prepared: Dataset['records'] = []
  const records = data.records.map(row => {
    if (!included.has(row)) return row
    const edits = entries.filter(([field, { applies }]) => applies(row.values[field.id] ?? null))
    if (!edits.length) { prepared.push(row); return row }
    const values = { ...row.values }
    for (const [field, { value }] of edits) values[field.id] = value
    const updated = { ...row, values }
    prepared.push(updated)
    return updated
  })
  return { data: { ...data, records }, changes, sample: prepared }
}
