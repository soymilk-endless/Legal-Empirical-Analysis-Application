import { validStudyBoards } from './study-board'
import { validClassification, validColumnChoices } from './project-profile'
import { isDirection } from './project-direction'
import { validChart } from './chart-view'
import { methods } from './analysis-methods'
import { compatibleRule, operatorNames, type Dataset, type Project, type Result, type Rule } from './research'

const record = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => typeof v === 'string'
const list = (v: unknown) => Array.isArray(v) && v.every(text)
const cell = (v: unknown) => v === null || text(v) || Number.isFinite(v)
const id = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200 &&
  !['__proto__', 'constructor', 'prototype'].includes(v) && !/[\x00-\x1f]/u.test(v)
const count = (value: number) => Number.isSafeInteger(value) && value >= 0
const revision = (value?: number) => value === undefined || count(value)
const date = (value: string) => text(value) && Number.isFinite(Date.parse(value))
const address = (key: string) => /^[A-Z]{1,3}[1-9]\d{0,6}$/u.test(key) && Number(key.replace(/^[A-Z]+/u, '')) <= 1048576
const distinct = (rows: { id: string }[]) => rows.every(r => r && id(r.id)) && new Set(rows.map(r => r.id)).size === rows.length
const rules = (items: Rule[]) => Array.isArray(items) && distinct(items) && items.every(rule => rule && id(rule.variable) && id(rule.id) &&
  text(rule.operator) && Object.hasOwn(operatorNames, rule.operator) && text(rule.value))

function checkSheet(data: Dataset, deep: boolean) {
  if (!data || !id(data.id) || !text(data.source) || !text(data.unit) || !Array.isArray(data.variables) ||
    !data.variables.length || !revision(data.revision) || !Array.isArray(data.records) || !distinct(data.variables)) return false
  if (!data.variables.every(v => text(v.name) && text(v.sourceName) && list(v.missing) &&
    ['number', 'identifier', 'category'].includes(v.type) && Array.isArray(v.codes) &&
    v.codes.every(c => c && text(c.value) && text(c.label)))) return false
  if (!validColumnChoices(data)) return false
  if (data.chartViews !== undefined) {
    const fields = new Set(data.variables.map(v => v.id))
    if (!Array.isArray(data.chartViews) || !distinct(data.chartViews) ||
      !data.chartViews.every(view => validChart(view, fields) && rules(view.rules) &&
        view.rules.every(rule => fields.has(rule.variable)))) return false
  }
  const ref = data.workbook
  if (ref !== undefined && (!record(ref) || !id(ref.id) || !text(ref.name) || !text(ref.sheet) || !list(ref.protectedCells) ||
    !Number.isSafeInteger(ref.headerRow) || ref.headerRow < 1 || !record(ref.edits))) return false
  if (data.alias !== undefined && (!text(data.alias) || !data.alias.trim() || data.alias.length > 80 || /[\x00-\x1f]/u.test(data.alias))) return false
  if (data.sourceFileName !== undefined && !text(data.sourceFileName)) return false
  if (data.detached !== undefined && typeof data.detached !== 'boolean') return false
  if (data.synthetic !== undefined && typeof data.synthetic !== 'boolean') return false
  if (data.joins !== undefined && (!Array.isArray(data.joins) || !data.joins.every(log =>
    log && id(log.leftId) && id(log.rightId) && text(log.leftName) && text(log.rightName) &&
    text(log.createdAt) && list(log.keys) && list(log.fields) &&
    [log.leftRevision, log.rightRevision, log.matched, log.total, log.unused].every(n => Number.isSafeInteger(n) && n >= 0) &&
    Array.isArray(log.sourceRows) && log.sourceRows.length === log.matched && log.matched <= log.total &&
    (!deep || log.sourceRows.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(n => Number.isSafeInteger(n) && n > 0)))))) return false
  // Legacy derivations only stored the source, name and formula.
  if (data.derivations !== undefined && (!Array.isArray(data.derivations) || data.derivations.some(d =>
    !d || !id(d.sourceId) || !text(d.formula) || !text(d.sourceName) || !revision(d.sourceRevision) ||
    d.field !== undefined && !text(d.field) || d.createdAt !== undefined && !date(d.createdAt) ||
    d.omitted !== undefined && !count(d.omitted) || d.inputs !== undefined &&
      (!record(d.inputs) || ![d.inputs.op, d.inputs.left, d.inputs.right, d.inputs.constant].every(text))))) return false
  if (!deep) return data.records.every(row => row && record(row.values) && Number.isSafeInteger(row.row))
  if (data.records.length > 50000 || data.variables.length > 100 || data.records.length * data.variables.length > 500000) return false
  if (ref && (ref.headerRow > 1048576 || ref.dictionaryChanged !== undefined && typeof ref.dictionaryChanged !== 'boolean' ||
    !ref.protectedCells.every(address) || !Object.entries(ref.edits).every(([key, value]) => address(key) && cell(value)))) return false
  if (data.legacyExcelEdits !== undefined && (!record(data.legacyExcelEdits) ||
    !Object.entries(data.legacyExcelEdits).every(([key, edit]) => address(key) && record(edit) && cell(edit.before) && cell(edit.value)))) return false
  const fields = new Set(data.variables.map(v => v.id))
  const lines = new Set<number>()
  for (const row of data.records) {
    if (!row || !Number.isSafeInteger(row.row) || row.row <= 0 || lines.has(row.row) || !record(row.values) ||
      !Object.keys(row.values).every(key => fields.has(key) && cell(row.values[key]))) return false
    lines.add(row.row)
  }
  return true
}

function checkResult(item: Result) {
  if (!item || !id(item.id) || !id(item.dataId) || !date(item.createdAt) || !list(item.variableNames) || !list(item.rules) ||
    !text(item.source) || !text(item.unit) || !revision(item.dataRevision) ||
    item.synthetic !== undefined && typeof item.synthetic !== 'boolean' ||
    ![item.population, item.eligible, item.missing].every(count) || item.population < item.eligible ||
    !Array.isArray(item.included) || item.missing + item.included.length !== item.eligible ||
    item.ruleSnapshot !== undefined && !rules(item.ruleSnapshot) ||
    item.preparation !== undefined && !list(item.preparation) || !record(item.detail)) return false
  const seen = new Set<number>()
  for (const row of item.included) {
    if (!row || !count(row.sourceRow) || !row.sourceRow || seen.has(row.sourceRow) || !text(row.identifier)) return false
    seen.add(row.sourceRow)
  }
  const settings = item.settings
  if (!record(settings) || !text(settings.method) || !Object.hasOwn(methods, settings.method) ||
    !text(settings.outcome) || !text(settings.group) || settings.extra !== undefined && !list(settings.extra) ||
    settings.event !== undefined && !text(settings.event) ||
    settings.testValue !== undefined && !Number.isFinite(settings.testValue)) return false
  const info = item.detail
  if (info.kind === 'statistical') {
    if (!Array.isArray(info.tables) || !list(info.notes) || !info.tables.every(t => t && text(t.title) && list(t.columns) &&
      Array.isArray(t.rows) && t.rows.every(r => Array.isArray(r) && r.every(cell)))) return false
    const chart = info.chart
    if (chart === undefined) return true
    if (!record(chart)) return false
    return chart.kind === 'histogram'
      ? text(chart.title) && Array.isArray(chart.bins) && chart.bins.every(b => b && text(b.label) && count(b.count))
      : chart.kind === 'scatter' && text(chart.x) && text(chart.y) && Array.isArray(chart.points) &&
        chart.points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
  }
  if (info.kind === 'numeric') return [info.mean, info.median, info.min, info.max].every(Number.isFinite)
  return (info.kind === 'frequencies' || info.kind === 'crosstab' && list(info.levels)) && Array.isArray(info.series) &&
    info.series.every(s => s && text(s.name) && count(s.total) && Array.isArray(s.counts) &&
      s.counts.length === (info.kind === 'frequencies' ? 1 : info.levels.length) && s.counts.every(count))
}

// Opening local data keeps compatibility with earlier result formats. Imported project
// packages additionally validate cells and the structures used to render old results.
export function checkedProject(value: unknown, expected?: string, deep = false): Project {
  const p = value as Project
  const message = '项目文件不完整或格式无法识别，已保留原文件。'
  if (!p || !id(p.id) || expected !== undefined && p.id !== expected || !text(p.name) || !p.name.trim() ||
    p.direction !== undefined && !isDirection(p.direction) || !validClassification(p) || !validStudyBoards(p.studyBoards) ||
    p.question !== undefined && !text(p.question) || p.description !== undefined && !text(p.description) ||
    p.saveVersion !== undefined && !text(p.saveVersion) || p.updatedAt !== undefined && !text(p.updatedAt) ||
    !Array.isArray(p.results) || !rules(p.rules) || p.dataset !== null && !checkSheet(p.dataset, deep) ||
    p.otherWorksheets !== undefined && (!Array.isArray(p.otherWorksheets) || !p.dataset && p.otherWorksheets.length > 0 || p.otherWorksheets.some(sheet =>
      !sheet || !checkSheet(sheet.dataset, deep) || !rules(sheet.rules)))) throw new Error(message)
  if (deep) {
    const sheets = [...(p.dataset ? [p.dataset] : []), ...(p.otherWorksheets ?? []).map(sheet => sheet.dataset)]
    const all = [...(p.dataset ? [{ dataset: p.dataset, rules: p.rules }] : []), ...(p.otherWorksheets ?? [])]
    if (!p.dataset && p.rules.length || all.some(sheet => {
      const variables = new Map(sheet.dataset.variables.map(v => [v.id, v]))
      return !sheet.rules.every(rule => compatibleRule(variables.get(rule.variable), rule))
    })) throw new Error(message)
    if (!distinct(sheets) || p.worksheetIndex !== undefined && (!Number.isInteger(p.worksheetIndex) ||
      p.worksheetIndex < 0 || p.worksheetIndex >= Math.max(sheets.length, 1)) ||
      p.agentRuns !== undefined || !distinct(p.results) || !p.results.every(checkResult)) throw new Error(message)
  }
  return p
}
