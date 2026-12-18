import { calendarDay } from './date-only'
import { measure } from './cell-number'
import { checkTableDimensions } from './json-table'
import { isMissing, makeId, variableById, type Dataset, type Variable, worksheetSource } from './research'

export const operations = {
  percent: '百分比（A ÷ B × 100）', ratio: '比值（A ÷ B）', difference: '差值（A − B）',
  add: '求和（A + B）', product: '乘积（A × B）', mean: '平均值（A 与 B）',
  absolute: '绝对值', ln: '自然对数 ln(A)', log1p: '自然对数 ln(1 + A)',
  days: '间隔天数（结束日 − 起始日）', equals: '等于指定值', contains: '包含指定文本',
} as const
export type Operation = keyof typeof operations
export type Calculation = { op: Operation; left: string; right: string; constant: string }
export type Derivation = {
  sourceId: string; sourceName: string; sourceRevision: number; createdAt: string
  formula: string; field: string; inputs: Calculation; omitted: number
}
export const isIndicator = (op: Operation) => op === 'equals' || op === 'contains'
export const isUnary = (op: Operation) => op === 'absolute' || op === 'ln' || op === 'log1p'
export function eligibleInputs(data: Dataset, op: Operation) {
  return isIndicator(op) || op === 'days' ? data.variables : data.variables.filter(v => v.type === 'number')
}
export function initialCalculation(data: Dataset, op?: Operation): Calculation {
  op ??= data.variables.some(v => v.type === 'number') ? 'percent' : 'equals'
  const inputs = eligibleInputs(data, op)
  const first = inputs[0]?.id ?? ''
  const second = inputs[1]?.id ?? ''
  return { op, left: first, right: isUnary(op) || isIndicator(op) ? '' : second, constant: '' }
}
export function checkFieldName(data: Dataset, name: string) {
  if (!name.trim() || name.trim().length > 80 || /[\u0000-\u001f]/u.test(name)) return '请填写 1 至 80 个字符的变量名称。'
  if (data.variables.some(v => v.name.trim().toLowerCase() === name.trim().toLowerCase())) return '新变量名称与现有字段重复。'
  return ''
}

function expression(op: Operation, a: string, b: string) {
  const symbols: Partial<Record<Operation, string>> = { ratio: '÷', difference: '−', add: '+', product: '×', equals: '=', contains: '含' }
  switch (op) {
    case 'percent': return a + ' ÷ ' + b + ' × 100'
    case 'mean': return '(' + a + ' + ' + b + ') ÷ 2'
    case 'absolute': return '|' + a + '|'
    case 'ln': return 'ln(' + a + ')'
    case 'log1p': return 'ln(1 + ' + a + ')'
    case 'days': return b + ' − ' + a + '（自然日）'
    default: return a + ' ' + symbols[op] + ' ' + b
  }
}
export function previewCalculation(data: Dataset, spec: Calculation) {
  const { op, left, right } = spec
  const indicator = isIndicator(op)
  const a = variableById(data, left)
  const b = isUnary(op) || indicator || !right ? undefined : variableById(data, right)
  const fixed = spec.constant.trim()
  const usesConstant = !b && !isUnary(op)
  if (!a || !indicator && !isUnary(op) && right && !b) throw new Error('请选择参与计算的变量。')
  if (op === 'days' && !b) throw new Error('请选择起始日和结束日。')
  if (!indicator && op !== 'days' && (a.type !== 'number' || b && b.type !== 'number')) {
    throw new Error('请先在变量视图中确认数值类型。')
  }
  if (usesConstant && !fixed) throw new Error(indicator ? '请填写用于比较的原始取值。' : '请填写计算常数。')
  if (usesConstant && (!indicator || op === 'equals' && a.type === 'number') && !Number.isFinite(measure(fixed))) {
    throw new Error('请填写有效数值。')
  }
  if (usesConstant && (op === 'percent' || op === 'ratio') && measure(fixed) === 0) throw new Error('分母不能是零。')
  const formula = expression(op, '「' + a.name + '」', b ? '「' + b.name + '」' : indicator ? '“' + fixed + '”' : fixed)
  const reasons = new Map<string, number>()
  const exceptions: { row: number; reason: string }[] = []
  const values = data.records.map(row => {
    const omit = (reason: string) => {
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
      exceptions.push({ row: row.row, reason })
      return null
    }
    const x = row.values[a.id] ?? null, y = b ? row.values[b.id] ?? null : fixed
    if (isMissing(x, a) || b && isMissing(y, b)) return omit('原始值缺失')
    if (op === 'days') {
      const elapsed = calendarDay(String(y)) - calendarDay(String(x))
      return Number.isFinite(elapsed) ? elapsed : omit('日期无效或不完整')
    }
    if (op === 'contains') return Number(String(x).includes(fixed))
    if (op === 'equals' && a.type !== 'number') return Number(String(x) === fixed)
    const u = measure(x), v = measure(y)
    if (!Number.isFinite(u) || !isUnary(op) && !Number.isFinite(v)) return omit('原始数值无效')
    let result: number
    switch (op) {
      case 'equals': result = Number(u === v); break
      case 'ratio': case 'percent':
        if (v === 0) return omit('分母为零')
        result = u / v * (op === 'percent' ? 100 : 1); break
      case 'add': result = u + v; break
      case 'product': result = u * v; break
      case 'difference': result = u - v; break
      case 'mean': result = (u + v) / 2; break
      case 'absolute': result = Math.abs(u); break
      case 'ln':
        if (u <= 0) return omit('对数的真数须为正')
        result = Math.log(u); break
      case 'log1p':
        if (u <= -1) return omit('对数的真数须为正')
        result = Math.log1p(u); break
      default: throw new Error('不支持的计算方式。')
    }
    return Number.isFinite(measure(result)) ? result : omit('计算结果超出数值范围')
  })
  return { a, b, formula, values, reasons, exceptions, valid: values.length - exceptions.length }
}

export function computedWorksheet(data: Dataset, name: string, spec: Calculation): Dataset {
  const issue = checkFieldName(data, name)
  if (issue) throw new Error(issue)
  checkTableDimensions(data.records.length, data.variables.length + 1)
  const { values, formula, exceptions, valid } = previewCalculation(data, spec)
  if (!valid) throw new Error('没有可计算的记录，请检查原始变量和缺失值设置。')
  const indicator = isIndicator(spec.op)
  const variable: Variable = { id: makeId(), name: name.trim(), sourceName: name.trim(), type: indicator ? 'category' : 'number',
    codes: indicator ? [{ value: '1', label: '是' }, { value: '0', label: '否' }] : [], missing: [] }
  return {
    id: makeId(), source: '计算 · ' + name.trim(), unit: data.unit, detached: true, synthetic: data.synthetic, joins: data.joins,
    variables: [...data.variables, variable],
    records: data.records.map((row, index) => ({ row: row.row, values: { ...row.values, [variable.id]: values[index] } })),
    derivations: [...data.derivations ?? [], {
      sourceId: data.id, sourceName: worksheetSource(data), sourceRevision: data.revision ?? 0, createdAt: new Date().toISOString(),
      field: name.trim(), formula, inputs: { ...spec }, omitted: exceptions.length,
    }],
  }
}
