import { categoryCounts, completeCases, percentage, type RecordRow, type Series, type Variable } from './research'
import { ink, rect, text } from './chart-graphics'
import type { ChartPainter } from './chart-drawing'

export const shareNote = '图中每组以两个变量均有效的记录为分母。条形的完整长度代表 100%。'
const columnsPerPanel = 4
const rowsPerPanel = 6
const accent = '#136957'
const muted = '#506663'

type Panel = { groups: Series[]; levels: string[]; offset: number }

export function shareChartCount(complete: RecordRow[], outcome: Variable, group: Variable) {
  const levels = new Set<string>(), groups = new Set<string>()
  for (const row of complete) {
    levels.add(String(row.values[outcome.id]))
    groups.add(String(row.values[group.id]))
  }
  return Math.ceil(levels.size / rowsPerPanel) * Math.ceil(groups.size / columnsPerPanel)
}

// A panel can show part of the outcome list, so ALWAYS retain the full group
// denominator. The count of observations for the job uses each record once.
export function sharePanels(rows: RecordRow[], outcome: Variable, group: Variable, available: number) {
  const complete = completeCases(rows, [outcome, group])
  if (!complete.length) throw new Error('选择的变量没有共同的有效记录。')
  if (shareChartCount(complete, outcome, group) > available) {
    throw new Error('组别或结果类别较多，请缩小样本范围，或用交叉表查看完整分布。')
  }
  const { levels, series } = categoryCounts(complete, outcome, group)
  const parts: Panel[] = []
  for (let col = 0; col < series.length; col += columnsPerPanel) {
    for (let row = 0; row < levels.length; row += rowsPerPanel) {
      parts.push({ groups: series.slice(col, col + columnsPerPanel), levels: levels.slice(row, row + rowsPerPanel), offset: row })
    }
  }
  const warnings = [shareNote]
  if (levels.length > rowsPerPanel) warnings.push('类别分在多幅图中展示，各图沿用整组分母。同一组的有效记录数只计算一次。')
  if (series.some(s => s.total < 10)) warnings.push('有组的有效记录少于 10 条，个别记录就可能明显改变组内比例。')
  return { parts, warnings, included: complete.length, omitted: rows.length - complete.length }
}

export function paintShares(title: string, outcome: string, panel: Panel): ChartPainter {
  return (canvas, width, height) => {
    const { groups, levels, offset } = panel
    const start = 125, right = width - 17, top = 83
    const colWidth = (right - start) / groups.length
    const rowHeight = Math.min(85, (height - top - 19) / levels.length)
    const fontSize = levels.length > 4 || groups.length > 3 ? 12 : 14
    rect(canvas, 0, 0, width, height, '#ffffff')
    text(canvas, title, 18, 28, width - 36, 'left', ink, 18, true)
    rect(canvas, 16, 44, width - 32, 36, '#f0f5f3')
    text(canvas, outcome, 22, 67, start - 30, 'left', muted, 13, true)
    groups.forEach((group, i) => {
      const x = start + colWidth * i
      const content = colWidth - 26
      const count = 'n = ' + group.total
      const labelWidth = content - Math.max(48, count.length * 7) - 4
      text(canvas, group.name, x + 13, 67, labelWidth, 'left', ink, fontSize, true)
      text(canvas, count, x + colWidth - 13, 67, content - labelWidth - 4, 'right', muted, 12)
    })
    levels.forEach((name, i) => {
      const y = top + rowHeight * (i + .5)
      text(canvas, name, 22, y + 4, start - 30, 'left', ink, fontSize, true)
      groups.forEach((group, j) => {
        const x = start + j * colWidth + 13
        const span = colWidth - 26
        const n = group.counts[i + offset]
        const barHeight = rowHeight < 49 ? 7 : 10
        text(canvas, String(n), x, y - 3, span * .4, 'left', muted, fontSize)
        text(canvas, percentage(n, group.total), x + span, y - 3, span * .6, 'right', accent, fontSize, true)
        rect(canvas, x, y + 6, span, barHeight, '#e4eeeb')
        rect(canvas, x, y + 6, span * n / group.total, barHeight, accent)
      })
      if (i + 1 < levels.length) rect(canvas, 16, y + rowHeight / 2, width - 32, 1, '#e3ebe8')
    })
  }
}
