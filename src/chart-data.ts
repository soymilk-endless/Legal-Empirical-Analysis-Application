import { completeCases, displayValue } from './research'
import type { RecordRow, Variable } from './research'
import { quantile } from './statistics'

export const chartTypes = [
  { id: 'bar', label: '条形图', purpose: '比较各类别频数', inputs: ['分类变量'] },
  { id: 'histogram', label: '直方图', purpose: '查看数值分布', inputs: ['数值变量'] },
  { id: 'box', label: '箱线图', purpose: '查看中位数、四分位数和离群值', inputs: ['数值变量'] },
  { id: 'scatter', label: '散点图', purpose: '查看两个数值变量的关系', inputs: ['横轴数值变量', '纵轴数值变量'] },
  { id: 'line', label: '折线图', purpose: '按数值顺序展示各组均值', inputs: ['横轴数值变量', '纵轴数值变量'] },
  { id: 'pie', label: '饼图', purpose: '查看各类别构成比例', inputs: ['分类变量'] },
] as const

export type ChartType = typeof chartTypes[number]['id']

type Point = [number, number]
type Count = { label: string; count: number }
type HistogramBin = { start: number; end: number; count: number }
export type ChartPlot =
  | { type: 'bar' | 'pie'; counts: Count[]; combined: boolean }
  | { type: 'histogram'; bins: HistogramBin[] }
  | { type: 'box'; low: number; high: number; q1: number; median: number; q3: number; outliers: number[] }
  | { type: 'scatter' | 'line'; points: Point[] }

export function extent(values: Iterable<number>) {
  let min = Infinity, max = -Infinity
  for (const value of values) {
    min = Math.min(value, min)
    max = Math.max(value, max)
  }
  return { min, max }
}

export function fraction(value: number, min: number, max: number) {
  if (min === max) return .5
  const span = max - min
  return Number.isFinite(span) ? (value - min) / span : (value / 2 - min / 2) / (max / 2 - min / 2)
}

export const between = (min: number, max: number, part: number) => min * (1 - part) + max * part
const formatAxisValue = new Intl.NumberFormat('zh-CN', { useGrouping: false, maximumFractionDigits: 2 }).format
export const axisNumber = (value: number) =>
  value !== 0 && (Math.abs(value) < .01 || Math.abs(value) >= 1_000_000) ? value.toExponential(1) : formatAxisValue(value)

function frequencies(rows: RecordRow[], variable: Variable) {
  const unique = new Map<string, Count>()
  for (const row of rows) {
    const raw = row.values[variable.id]
    const key = String(raw)
    const item = unique.get(key)
    if (item) item.count++
    else unique.set(key, { label: displayValue(raw, variable), count: 1 })
  }
  const labels = new Map<string, number>()
  for (const { label } of unique.values()) labels.set(label, (labels.get(label) ?? 0) + 1)
  const counts = Array.from(unique, ([raw, item]) => labels.get(item.label) === 1 ? item :
    { ...item, label: `${item.label}（${raw}）` })
  counts.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
  if (counts.length <= 10) return { counts, combined: false }
  return { counts: [...counts.slice(0, 9), {
    label: '其余类别', count: counts.slice(9).reduce((total, item) => total + item.count, 0),
  }], combined: true }
}

export function makeChart(type: ChartType, sample: RecordRow[], x: Variable, y?: Variable) {
  if ((type === 'scatter' || type === 'line') && !y) return
  const rows = completeCases(sample, y ? [x, y] : [x])
  if (!rows.length) return
  const included = rows.length
  let plot: ChartPlot
  if (type === 'bar' || type === 'pie') {
    plot = { type, ...frequencies(rows, x) }
  } else if (type === 'histogram') {
    const values = rows.map(row => Number(row.values[x.id]))
    const { min, max } = extent(values)
    const size = min === max ? 1 : Math.min(20, Math.ceil(Math.sqrt(values.length)))
    const bins = Array.from({ length: size }, (_, i) =>
      ({ start: between(min, max, i / size), end: between(min, max, (i + 1) / size), count: 0 }))
    for (const value of values) bins[Math.min(size - 1, Math.floor(fraction(value, min, max) * size))].count++
    plot = { type, bins }
  } else if (type === 'box') {
    const values = rows.map(row => Number(row.values[x.id])).sort((a, b) => a - b)
    const q1 = quantile(values, .25), median = quantile(values, .5), q3 = quantile(values, .75)
    const spread = 1.5 * (q3 - q1)
    const inner = values.filter(value => value >= q1 - spread && value <= q3 + spread)
    const low = inner[0], high = inner[inner.length - 1]
    plot = { type, low, high, q1, median, q3, outliers: values.filter(value => value < low || value > high) }
  } else {
    const points = rows.map(row => [Number(row.values[x.id]), Number(row.values[y!.id])] as Point)
    if (type === 'scatter') plot = { type, points }
    else {
      const groups = new Map<number, { mean: number; count: number }>()
      for (const [coordinate, value] of points) {
        const group = groups.get(coordinate)
        if (!group) groups.set(coordinate, { mean: value, count: 1 })
        else {
          group.count++
          group.mean = between(group.mean, value, 1 / group.count)
        }
      }
      plot = { type, points: [...groups].sort(([a], [b]) => a - b).map(([coordinate, item]) => [coordinate, item.mean]) }
    }
  }
  return { plot, included, omitted: sample.length - included }
}
