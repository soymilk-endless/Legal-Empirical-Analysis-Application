import type { DrawingContext } from './chart-drawing'
import { displayValue, validValue } from './research'
import type { RecordRow, Variable } from './research'
import { comparisons, composition, distributions } from './chart-comparisons'
import { flows, networks, tilePosition, tiles } from './chart-networks'
import { heatmap, radarPlot, scatterPlot } from './chart-relationships'
import { trends } from './chart-trends'
import { grouped, ink, label, levels, num, rect, text, value } from './chart-graphics'
import type { ChartOptions, Datum, Frame, Value } from './chart-graphics'
import type { Field, Role, Template } from './chart-templates'

export type Bindings = Partial<Record<Role, Variable>>

export function compatibleField(variable: Variable, field: Field) {
  return field.kind !== 'number' || variable.type === 'number'
}

function readField(row: RecordRow, field: Field, variable: Variable): Value | undefined {
  const raw = row.values[variable.id] ?? null
  if (!validValue(raw, variable)) return undefined
  if (field.kind === 'number' || (field.kind === 'ordered' && variable.type === 'number')) return Number(raw)
  return displayValue(raw, variable)
}

const nonnegativeStyles = new Set(['timeline', 'stack', 'percent', 'horizontalStack', 'horizontalPercent',
  'stream', 'bump', 'bumpPercent', 'pyramid', 'likert', 'symbols', 'circle', 'france'])

export function prepareChart(template: Template, sample: RecordRow[], bindings: Bindings) {
  const { family, style, fields, controls } = template
  const missing = fields.filter(field => !field.optional && !bindings[field.role])
  if (missing.length) return { rows: [], omitted: 0, invalid: 0, error: '请选择' + missing.map(field => field.label).join('、') + '。' }
  if (style === 'projection' && !bindings.y && !bindings.other) {
    return { rows: [], omitted: 0, invalid: 0, error: '请至少选择实际值或预测值。' }
  }
  if (family === 'tiles' && !!bindings.row !== !!bindings.col) {
    return { rows: [], omitted: 0, invalid: 0, error: '自定义布局需要同时指定网格行和网格列。' }
  }
  const rows: Datum[] = []
  let omitted = 0
  let invalid = 0
  for (const sampleRow of sample) {
    const entry: Datum = { id: sampleRow.row }
    let missingValue = false
    for (const field of fields) {
      const variable = bindings[field.role]
      if (!variable) continue
      const cell = readField(sampleRow, field, variable)
      if (cell !== undefined) entry[field.role] = cell
      else if (!['image', 'name'].includes(field.role) && !(style === 'projection' && ['y','other'].includes(field.role))) missingValue = true
      else if (!field.optional && field.role === 'name') missingValue = true
    }
    if (missingValue || (style === 'projection' && entry.y === undefined && entry.other === undefined)) { omitted++; continue }
    const y = num(entry, 'y', 1)
    if (((family === 'flow' || family === 'network' || family === 'radar' || family === 'parts' || nonnegativeStyles.has(style)) && y < 0) ||
        num(entry,'z') < 0 || (family === 'radar' && num(entry,'other') < 0) ||
        (entry.lo !== undefined && num(entry,'lo') > num(entry,'hi')) ||
        (style === 'forest' && (num(entry,'x') < num(entry,'lo') || num(entry,'x') > num(entry,'hi'))) ||
        (family === 'tiles' && (!tilePosition(entry,style) || [entry.row,entry.col].some(index => index !== undefined && !Number.isSafeInteger(index))))) {
      invalid++
      continue
    }
    if ((family === 'flow' && style !== 'funnel' || family === 'parts' || family === 'network') && y === 0) {
      omitted++; continue
    }
    rows.push(entry)
  }
  let error = ''
  if (style === 'pyramid' && rows.length && levels(rows, 'series').length !== 2) error = '人口金字塔需要恰好两个分组。'
  if (style === 'fan' && family === 'flow' && levels(rows, 'target').length > 1) error = '扇形汇聚桑基图需要同一个汇聚节点。'
  if (family === 'tiles' && rows.length && bindings.row && bindings.col) {
    const assigned = grouped(rows, row => label(row, 'panel'))
    if ([...assigned.values()].some(group => new Set(group.map(row => JSON.stringify([row.row, row.col]))).size !== 1)) {
      error = '同一分区需要使用同一组网格坐标。'
    }
  }
  const frames = controls.includes('time') ? levels(rows, 'period') : []
  const filters = controls.includes('filter') ? levels(rows, 'series').map(String) : []
  return { rows, omitted, invalid, error, frames, filters }
}

const renderers = {
  trend: trends,
  bars: comparisons,
  parts: (g: DrawingContext, f: Frame, rows: Datum[], style: string, _: ChartOptions, global: Datum[]) =>
    composition(g, f, rows, style, global),
  distribution: distributions,
  scatter: scatterPlot,
  tiles,
  flow: flows,
  network: networks,
  radar: radarPlot,
  heat: heatmap,
}

export function chartPanels(template: Template, rows: Datum[]) {
  if (template.family === 'tiles' || !template.fields.some(field => field.role === 'panel')) return [['', rows]] as const
  return [...grouped(rows, row => label(row,'panel'))].sort(([a],[b]) => a.localeCompare(b,'zh-CN',{ numeric:true }))
}

export function drawAdvanced(g: DrawingContext, width: number, height: number, title: string, template: Template,
  opts: ChartOptions, selected: [string, Datum[]][] | readonly (readonly [string, Datum[]])[], global: Datum[], note: string,
  compact = false) {
  rect(g,0,0,width,height,'#fff')
  if (!compact) text(g,title,16,26,width-32,'left',ink,16,true)
  if (note) text(g,note,16,44,width-32)
  if (!selected.length) return
  const top = compact ? 9 : note ? 65 : 48
  const columns = (compact ? selected.length <= 1 || template.style === 'horizon' : width < 510 || selected.length <= 1) ? 1 : 2
  const gapX = 12, gapY = 10
  const cellWidth = (width - gapX * (columns - 1) - 22) / columns
  const cellHeight = (height - top - 11 - gapY * (Math.ceil(selected.length / columns) - 1)) / Math.ceil(selected.length / columns)
  const render = renderers[template.family]
  for (const [index, [name, rows]] of selected.entries()) {
    const x = 11 + index % columns * (cellWidth + gapX)
    const y = top + Math.floor(index / columns) * (cellHeight + gapY)
    if (name) {
      rect(g,x,y,cellWidth,cellHeight,'#f9fbfa')
      text(g,name,x+7,y+14,cellWidth-14,'left',ink,11,true)
    }
    g.save()
    g.beginPath()
    g.rect(x,y,cellWidth,cellHeight)
    g.clip()
    render(g,{ x:x+5,y:y+(name ? 23 : 5),w:cellWidth-10,h:cellHeight-(name ? 26 : 8) },
      rows, template.style, opts, global)
    g.restore()
  }
}

export const frameRows = (rows: Datum[], period: Value | undefined, filter: string) =>
  rows.filter(row => (period === undefined || value(row,'period') === period) && (!filter || label(row,'series') === filter))
