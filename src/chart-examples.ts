import { drawAdvanced, chartPanels, frameRows } from './chart-advanced'
import { advancedTemplates } from './chart-templates'
import type { Template } from './chart-templates'
import type { ChartPainter } from './chart-drawing'
import { chartTypes } from './chart-data'
import type { ChartPlot, ChartType } from './chart-data'
import { plotChart } from './chart-preview'
import { color } from './chart-graphics'
import type { Datum, Value } from './chart-graphics'

type Sample = Omit<Datum, 'id'>
const range = (size: number) => Array.from({ length: size }, (_, index) => index)
const groups = ['甲', '乙', '丙']
const categories = ['A', 'B', 'C', 'D', 'E', 'F']
const noise = (index: number) => Math.sin(index * 127.1 + 17) * 43758.5453 % 1
const curves = [
  [11, 14, 15, 23, 25, 31, 35, 45, 52, 63],
  [27, 23, 26, 29, 33, 32, 33, 31, 28, 24],
  [35, 38, 39, 38, 35, 28, 24, 22, 18, 14],
]

const frequencies = [54, 33, 24, 15, 9].map((count, index) => ({ label: categories[index], count }))
const basic: Record<ChartType, ChartPlot> = {
  bar: { type: 'bar', counts: frequencies, combined: false },
  pie: { type: 'pie', counts: frequencies.slice(0, 4), combined: false },
  histogram: { type: 'histogram', bins: [5, 11, 19, 32, 45, 38, 29, 15, 10, 4].map((count, index) => ({
    start: index * 5, end: (index + 1) * 5, count,
  })) },
  box: { type: 'box', low: 15, high: 81, q1: 35, median: 49, q3: 63, outliers: [2, 91, 96] },
  line: { type: 'line', points: curves[0].map((v, index) => [index, v]) },
  scatter: { type: 'scatter', points: range(54).map(index => [index + 16 * noise(index), index * .8 + 29 * noise(index + 1)]) },
}

function timeSeries({ style, fields }: Template): Sample[] {
  if (style === 'projection') return curves[0].map((y, index) => ({
    x: index + 1, y: index <= 5 ? y : undefined, other: index >= 5 ? y : undefined,
  }))
  if (style === 'fan') return curves[0].flatMap((y, index) => [50, 80, 95].map((level, band) => {
    const uncertainty = Math.max(0, index - 3) * (band + 1) * 1.6
    return { x: index + 1, y, lo: y - uncertainty, hi: y + uncertainty, series: level }
  }))
  const panels = fields.some(field => field.role === 'panel') ? ['甲组', '乙组'] : ['']
  const names = fields.some(field => field.role === 'series')
    ? fields.some(field => field.label === '年份') ? ['2024', '2025'] : groups : ['']
  return panels.flatMap((panel, facet) => names.flatMap((series, group) => {
    const count = ['wave', 'signed', 'horizon'].includes(style) ? 26 : 10
    return range(count).map(index => {
      let y = curves[group][(index + 2 * facet) % 10]
      if (style === 'step') y = 8 + Math.floor(index / 2) * (9 - group * 2) + 11 * group
      if (style === 'wave') y = Math.abs(Math.sin(index * .8) * (6 + index * .7) + noise(index) * 5)
      if (style === 'signed' || style === 'horizon') y = Math.round(Math.sin(index / 3 + facet) * 10 + (index - 11) * .7 + noise(index) * 5)
      return { x: index + 1, y, z: 2 + Math.abs(noise(index * 9)) * (index + 2), series, panel,
        other: curves[2][index % 10] * .8 + 3, lo: y - 6 - index * .7, hi: y + 5 + index * .9 }
    })
  }))
}

function barSamples({ style, fields }: Template): Sample[] {
  if (style === 'symbols') return groups.flatMap((row, index) =>
    categories.map((x, j) => ({ row, x, y: 6 + Math.abs(noise(j * 4 + index)) * 45 })))
  const panels = fields.some(field => field.role === 'panel') ? ['甲组', '乙组'] : ['']
  const hasSeries = fields.some(field => field.role === 'series')
  const names: Value[] = style === 'likert' ? [1, 2, 3, 4, 5] : style === 'pyramid' ? ['甲', '乙'] :
    hasSeries && !['column', 'colored'].includes(style) ? groups : ['']
  const xLabels = style === 'pyramid' ? ['20–29', '30–39', '40–49', '50–59', '60–69', '70+'] : categories
  return panels.flatMap((panel, facet) => xLabels.flatMap((x, i) => names.map((series, j) => {
    const base = [44, 32, 37, 25, 21, 13][(i + facet) % 6]
    let y = Math.max(3, base - j * 8 + noise(i + j * 5) * 6)
    if (style === 'pyramid') y = [46, 37, 32, 24, 15, 9][i] * (j ? .8 + i * .04 : 1)
    if (style === 'waterfall') y = [32, 14, -12, 11, -9, 7][i]
    if (style === 'signed') y = [32, 18, 11, -4, -19, -28][i]
    if (style === 'signedStack') y = (j === 1 || (i + j) % 4 === 3 ? -1 : 1) * y * .6
    if (style === 'likert') y = 6 + Math.abs(noise(i * 10 + j)) * (36 - j * 2)
    return { x, y, other: 18 + i * 5 + noise(i) * 8, series, panel }
  })))
}

function partSamples({ style, fields, controls }: Template): Sample[] {
  if (style === 'icons') return [{ x: '已完成', y: 25 }, { x: '待完成', y: 11 }]
  const panels = fields.some(field => field.role === 'panel') ? ['甲组', '乙组'] : ['']
  const periods = controls.includes('time') ? [2024, 2025] : [2025]
  return periods.flatMap(period => panels.flatMap((panel, i) => categories.slice(0, 4).map((x, j) => ({
    x, panel, period, y: [47, 24, 17, 12][(j + i + period - 2021) % 4] * (i ? .48 : 1),
  }))))
}

function distributionSamples({ style }: Template): Sample[] {
  if (style === 'forest') return categories.slice(0, 5).map((series, i) => {
    const x = [3.1, 7.2, 5.9, 9.2, 8.1][i]
    return { series, x, lo: x - 1.4 - .3 * i, hi: x + 1 + .23 * i }
  })
  return groups.flatMap((series, group) => range(23).map(i => ({
    x: Math.round(35 + group * 13 + noise(i + group * 31) * 7 + noise(i * 9) * 12),
    series,
  })))
}

const imageNames = ['像A', '像B', '像C']
function scatterSamples({ style, fields, controls }: Template): Sample[] {
  if (style === 'average') return range(25).map(i => ({ x: i, y: 20 + 9 * Math.sin(i / 4) + 9 * noise(i) }))
  if (style === 'connected') return [[1, 2], [2, 5], [4, 4], [3, 7], [6, 8], [8, 7], [9, 10]].map(([x, y], period) => ({ x, y, period }))
  const panels = fields.some(field => field.role === 'panel') ? ['甲组', '乙组'] : ['']
  const temporal = controls.includes('time')
  const images = style === 'image'
  const names = fields.some(field => field.role === 'series') ? groups : ['']
  return panels.flatMap((panel, facet) => names.flatMap((series, group) =>
    range(images ? 10 : temporal ? 24 : 18).map(i => {
      const x = 15 + i * 2.6 + 16 * noise(i + group * 11) + group * 12
      const y = style === 'quadrant' || images ? 25 + 22 * noise(i + 30 * group + facet) + 8 * group
        : 10 + x * (.57 + .07 * facet) + noise(i * 4 + group) * 13 + group * 4
      return { x, y, series, panel, period: temporal ? 2024 + i % 2 : 2025,
        z: 3 + Math.abs(noise(i + 3 * group)) * 55, name: images ? imageNames[i % 3] : '观测 ' + (i + 1) }
    }),
  ))
}

const regionCodes: Record<string, string[]> = {
  europe: ['IS', 'NO', 'SE', 'FI', 'IE', 'GB', 'DK', 'EE', 'LV', 'NL', 'DE', 'PL', 'BE', 'LU', 'CZ', 'SK', 'FR', 'CH', 'AT', 'HU', 'PT', 'ES', 'IT', 'SI', 'HR', 'RO', 'BG', 'GR', 'TR'],
  france: ['NOR', 'HDF', 'BRE', 'PDL', 'IDF', 'GES', 'CVL', 'BFC', 'NAQ', 'ARA', 'OCC', 'PAC', 'COR'],
  london: ['ENF', 'HRW', 'BNE', 'HRY', 'WFT', 'RDB', 'HIL', 'BRE', 'CMD', 'ISL', 'HCK', 'NWM', 'BDG', 'HNS', 'EAL', 'KCT', 'WSM', 'CTY', 'TWH', 'GRN', 'BEX', 'RIC', 'HMF', 'WND', 'LBH', 'SWK', 'LEW', 'KNG', 'MRT', 'STN', 'CRY', 'BRM'],
}
function tileSamples({ style }: Template): Sample[] {
  const codes = regionCodes[style]
  return (codes ?? categories).flatMap((panel, i) => range(style === 'line' ? 6 : ['circle', 'france'].includes(style) ? 1 : 3)
    .map(x => ({ panel, row: codes ? undefined : Math.floor(i / 3), col: codes ? undefined : i % 3,
      x, y: 6 + Math.abs(noise(i * 10 + x)) * 40 + x * 4 })))
}

const transitions = [[0, 0, 24], [0, 1, 8], [1, 0, 6], [1, 1, 16], [1, 2, 9], [2, 1, 7], [2, 2, 25]]
function flowSamples({ style, fields }: Template): Sample[] {
  if (style === 'funnel') return [92, 64, 43, 27, 13].map((y, index) => ({ x: index + 1, y }))
  if (style === 'fan') return categories.map((source, i) => ({ source, target: '汇总', y: [28, 21, 17, 14, 11, 9][i] }))
  if (style === 'network' || style === 'profit') {
    const names = style === 'profit' ? ['营收 A', '营收 B', '合计', '支出', '余额', '净额'] : categories
    return [[0, 2, 41], [1, 2, 28], [2, 3, 23], [2, 4, 46], [3, 5, 11], [4, 5, 33]].map(([a, b, y]) =>
      ({ source: names[a], target: names[b], series: groups[a % 3], y }))
  }
  const panels = fields.some(field => field.role === 'panel') ? ['甲组', '乙组'] : ['']
  return panels.flatMap((panel, i) => transitions.map(([a, b, y]) => ({
    source: groups[a], mid: '环节 ' + (a % 2 + 1), target: categories[(b + i) % 3],
    period: '终点 ' + ((b + 1) % 2 + 1), y, panel,
  })))
}

function networkSamples({ style }: Template): Sample[] {
  const dense = style === 'dense'
  const size = dense ? 16 : 9
  const names = range(size).map(i => String.fromCharCode(65 + i))
  return names.flatMap((source, i) => (dense ? [1, 4, 7, 11] : [1, i % 2 === 0 ? 3 : 5]).map((shift, j) =>
    ({ source, target: names[(i + shift) % size], series: groups[Math.floor(i / 3) % 3],
      image: imageNames[i % 3], y: (i * 3 + j * 7) % 15 + 2 })))
}

function radarSamples({ fields, controls }: Template): Sample[] {
  const panels = fields.some(field => field.role === 'panel') ? ['甲组', '乙组'] : ['']
  const names = fields.some(field => field.role === 'series') ? groups : ['']
  const periods = controls.includes('time') ? [2024, 2025] : [2025]
  return panels.flatMap((panel, i) => names.flatMap((series, j) =>
    periods.flatMap(period => categories.map((x, k) => ({ x, panel, series, period,
      y: 22 + Math.abs(noise(i * 7 + j * 12 + k + period)) * 76, other: 61 + 16 * noise(k * 4) })))))
}

function heatSamples({ style, controls }: Template): Sample[] {
  if (style === 'stripe') return range(35).map(i => ({ x: i + 1, y: (i - 17) * .15 + 2.5 * noise(i) }))
  const filters = controls.includes('filter') ? ['甲', '乙'] : ['']
  return filters.flatMap(filter => categories.slice(0, 5).flatMap((row, i) => range(11).flatMap(x => {
    if (style === 'cohort' && x > 10 - i) return []
    return [{ row, x: x + 1, y: Math.abs(noise(i * 11 + x)) * 31 + (x + 1) * 6 - i * 2,
      series: style === 'category' ? groups[(i * 7 + x * 5 + i * x) % 3] : filter }]
  })))
}

const makeSamples = {
  trend: timeSeries, bars: barSamples, parts: partSamples, distribution: distributionSamples,
  scatter: scatterSamples, tiles: tileSamples, flow: flowSamples, network: networkSamples,
  radar: radarSamples, heat: heatSamples,
} satisfies Record<Template['family'], (template: Template) => Sample[]>

let exampleImages: Promise<Map<string, HTMLImageElement>> | undefined
function sampleImages() {
  // Small geometric badges demonstrate local-image markers without loading any external asset.
  return exampleImages ??= Promise.all(imageNames.map(async (name, i) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 40
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = color(i + 1)
    ctx.fillRect(0, 0, 40, 40)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(20, 13, 6 + i, 0, Math.PI * 2)
    ctx.moveTo(33, 34)
    ctx.arc(20, 34, 13, 0, Math.PI * 2)
    ctx.fill()
    const image = new Image()
    image.src = canvas.toDataURL()
    await image.decode()
    return [name.toLowerCase(), image] as const
  })).then(entries => new Map(entries))
}

export async function chartExample(name: string): Promise<ChartPainter> {
  const preset = chartTypes.find(type => type.label === name)
  if (preset) return (g, width, height) => plotChart(g, width, height, basic[preset.id], '', '', '', true)
  const template = advancedTemplates[name]
  const rows = makeSamples[template.family](template).map((row, id): Datum => ({ ...row, id }))
  const focus = template.controls.includes('search') ? (template.family === 'scatter' ? '观测 6' : '乙') :
    template.controls.includes('highlight') ? (template.style === 'column' ? 'B' : '甲') : ''
  const filter = template.controls.includes('filter') ? '甲' : ''
  const period = template.controls.includes('time') ? 2025 : undefined
  const frame = frameRows(rows, period, filter)
  const images = template.fields.some(field => field.role === 'image')
    ? await sampleImages().catch(() => new Map<string, HTMLImageElement>()) : new Map<string, HTMLImageElement>()
  return (g, width, height) => drawAdvanced(g, width, height, '', template,
    { focus, exactFocus: template.controls.includes('highlight'), window: 3, labels: {}, images },
    chartPanels(template, frame), period === undefined ? frame : rows, '', true)
}
