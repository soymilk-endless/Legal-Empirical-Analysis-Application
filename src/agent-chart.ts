import { basicAdvice } from './chart-advice'
import { makeChart, chartTypes, extent } from './chart-data'
import type { ChartPlot, ChartType } from './chart-data'
import { plotChart } from './chart-preview'
import { ink, faint, numericX, path, rect, text } from './chart-graphics'
import type { ChartPainter } from './chart-drawing'
import { completeCases, displayValue, makeId } from './research'
import type { RecordRow, Variable } from './research'
import type { AgentChart } from './agent-types'

export const agentChartTypes = [
  ...chartTypes.map(({ id, label, inputs }) => ({ id, label, inputs })),
  { id: 'grouped_box', label: '分组箱线图', inputs: ['数值变量', '分类分组变量'] },
] as const
export type AgentChartType = typeof agentChartTypes[number]['id']

export function agentChartFields(kind: AgentChartType) {
  return {
    x: (kind === 'bar' || kind === 'pie' ? 'category' : 'number') as 'category' | 'number',
    y: kind === 'grouped_box' ? 'category' as const : kind === 'scatter' || kind === 'line' ? 'number' as const : undefined,
  }
}

function chartImage(title: string, included: number, paint: ChartPainter): AgentChart {
  const canvas = document.createElement('canvas')
  canvas.width = 1040
  canvas.height = 560
  const context = canvas.getContext('2d')
  if (!context) throw new Error('当前设备无法绘制图表。')
  paint(context, canvas.width, canvas.height)
  return { id: makeId(), title, included, image: canvas.toDataURL('image/png') }
}

export function createAgentCharts(kind: string, rows: RecordRow[], x: Variable, y: Variable | undefined, available: number) {
  const template = agentChartTypes.find(item => item.id === kind)
  if (!template) throw new Error('请选择图表目录中的图表类型。')
  const fields = agentChartFields(template.id)
  if (x.type !== fields.x || (fields.y ? y?.type !== fields.y || x.id === y?.id : !!y)) {
    throw new Error('图表字段或变量类型不匹配，请查看图表目录。')
  }
  if (kind === 'grouped_box' && y) {
    const equal = completeCases(rows, [x, y])
    const groups = new Map<string, RecordRow[]>()
    for (const row of equal) {
      const key = String(row.values[y.id])
      const previous = groups.get(key)
      if (previous) previous.push(row)
      else groups.set(key, [row])
    }
    if (!groups.size) throw new Error('选择的变量没有共同的有效记录。')
    if (Math.ceil(groups.size / 10) > available) throw new Error('分组过多，无法在本任务中绘完。请缩小工作表的样本范围。')
    const domain = extent(equal.map(row => Number(row.values[x.id])))
    const boxes = [...groups].sort(([a], [b]) => a.localeCompare(b, 'zh-CN', { numeric: true })).flatMap(([value, group]) => {
      const plot = makeChart('box', group, x)?.plot
      return plot?.type === 'box' ? [{ plot, name: displayValue(value, y), count: group.length }] : []
    })
    const title = x.name + '按' + y.name + '分组箱线图'
    const charts: AgentChart[] = []
    for (let offset = 0; offset < boxes.length; offset += 10) {
      const page = boxes.slice(offset, offset + 10)
      const pageTitle = boxes.length <= 10 ? title : title + '（第 ' + (offset / 10 + 1) + ' 幅）'
      charts.push(chartImage(pageTitle, page.reduce((total, group) => total + group.count, 0), (canvas, width, height) => {
        rect(canvas, 0, 0, width, height, '#fff')
        text(canvas, pageTitle, 18, 29, width - 36, 'left', ink, 18, true)
        const axis = { x: 220, y: 65, w: width - 255, h: height - 129 }
        const position = numericX(canvas, axis, [domain.min, domain.max], x.name)
        page.forEach(({ plot, name, count }, index) => {
          const rowY = axis.y + (index + .5) * axis.h / page.length
          text(canvas, name + '（' + count + '）', axis.x - 14, rowY + 4, axis.x - 25, 'right')
          drawBox(canvas, plot, position, rowY)
        })
      }))
    }
    return { charts, included: equal.length, omitted: rows.length - equal.length,
      warnings: ['各分组使用相同的数值范围。箱体展示第 1 至第 3 四分位数。'] }
  }
  if (available <= 0) throw new Error('本任务的图表数量已达上限。')
  const type = template.id as ChartType
  const computed = makeChart(type, rows, x, y)
  const plot = computed?.plot
  if (!computed || !plot) throw new Error('未找到足够的有效记录来绘图。')
  const title = x.name + (y ? ' × ' + y.name : '') + ' · ' + template.label
  const chart = chartImage(title, computed.included, (canvas, width, height) =>
    plotChart(canvas, width, height, plot, title, x.name, y?.name ?? (plot.type === 'histogram' ? '频数' : '')))
  return { charts: [chart], included: computed.included, omitted: computed.omitted, warnings: [...basicAdvice[type]] }
}

function drawBox(canvas: Parameters<ChartPainter>[0], plot: Extract<ChartPlot, { type: 'box' }>, x: (value: number) => number, y: number) {
  const color = '#166c79'
  const low = x(plot.low), high = x(plot.high), left = x(plot.q1), right = x(plot.q3), middle = x(plot.median)
  path(canvas, [[low, y], [high, y]], color)
  for (const end of [low, high]) path(canvas, [[end, y - 7], [end, y + 7]], color)
  rect(canvas, left, y - 10, Math.max(1, right - left), 20, faint)
  path(canvas, [[left, y - 10], [right, y - 10], [right, y + 10], [left, y + 10], [left, y - 10]], color)
  path(canvas, [[middle, y - 10], [middle, y + 10]], color, undefined, 2)
  for (const value of new Set(plot.outliers)) rect(canvas, x(value) - 1.5, y - 1.5, 3, 3, color)
}
