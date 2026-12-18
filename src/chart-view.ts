import { advancedTemplates, type Role } from './chart-templates'
import { chartTypes } from './chart-types'
import { compatibleRule, makeId, sameRules, variableById, type Dataset, type Rule } from './research'

export type ChartControls = {
  focus?: string; filter?: string; facet?: string; period?: string | number
  cutX?: string; cutY?: string; baseline?: string; windowSize?: number
}
export type ChartSpec = {
  template: string; title: string; fields: Partial<Record<Role, string>>; controls?: ChartControls
}
export type ChartView = ChartSpec & {
  id: string; createdAt: string; revision: number; rules: Rule[]
}
export type ChartTarget = { name: string; viewId?: string }
export type ChartSave = { view?: ChartView; save: (spec: ChartSpec) => void; stored: (spec: ChartSpec) => boolean }

function validFields(view: ChartView, fields: Set<string>) {
  const bound = Object.entries(view.fields)
  if (!bound.length || bound.some(([, id]) => !fields.has(id))) return false
  const basic = chartTypes.find(chart => chart.label === view.template)
  if (basic) return bound.length === basic.inputs.length && !!view.fields.x &&
    (basic.inputs.length === 1 || !!view.fields.y && view.fields.x !== view.fields.y)
  if (!Object.hasOwn(advancedTemplates, view.template)) return false
  const template = advancedTemplates[view.template]
  return template.fields.every(f => f.optional || Object.hasOwn(view.fields, f.role)) &&
    bound.every(([key]) => template.fields.some(f => f.role === key))
}

const options = new Set(['focus','filter','facet','period','cutX','cutY','baseline','windowSize'])
const object = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (v: unknown) => typeof v === 'string'
export function validChart(view: ChartView, fields: Set<string>) {
  if (!object(view) || !text(view.template) || typeof view.title !== 'string' ||
    !Number.isSafeInteger(view.revision) || view.revision < 0 || !text(view.createdAt) || !object(view.fields)) return false
  if (!validFields(view, fields)) return false
  if (view.controls === undefined) return true
  return object(view.controls) && Object.entries(view.controls).every(([key, value]) => {
    if (!options.has(key)) return false
    if (key === 'windowSize') return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    if (key === 'period' && typeof value === 'number') return Number.isFinite(value)
    if (['cutX', 'cutY', 'baseline'].includes(key)) return text(value) && Number.isFinite(Number(value))
    return text(value)
  })
}

export function createChartView(spec: ChartSpec, data: Dataset, rules: Rule[]): ChartView {
  const controls = spec.controls && Object.fromEntries(Object.entries(spec.controls).filter(([, v]) => v !== undefined))
  return { ...spec, controls, id: makeId(), createdAt: new Date().toISOString(), revision: data.revision ?? 0,
    rules: rules.map(rule => ({ ...rule })) }
}

function sameOptions(a: object = {}, b: object = {}) {
  const entries = Object.entries(a).filter(([, v]) => v !== undefined)
  return entries.length === Object.values(b).filter(v => v !== undefined).length &&
    entries.every(([k, v]) => Object.hasOwn(b, k) && Reflect.get(b, k) === v)
}

export function alreadySaved(spec: ChartSpec, data: Dataset, rules: Rule[]) {
  return !!data.chartViews?.some(v => v.template === spec.template && v.title === spec.title &&
    v.revision === (data.revision ?? 0) && sameRules(v.rules, rules) &&
    sameOptions(v.fields, spec.fields) && sameOptions(v.controls, spec.controls))
}

export function chartChanges(view: ChartView, data: Dataset, rules: Rule[]) {
  return {
    newData: (data.revision ?? 0) !== view.revision,
    newSample: !sameRules(view.rules, rules),
    canRestore: view.rules.every(rule => compatibleRule(variableById(data, rule.variable), rule)),
  }
}
