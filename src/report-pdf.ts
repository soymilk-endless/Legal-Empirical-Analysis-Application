import { rasterPage, rasterPdf } from './chart-pdf'
import { reportCell } from './empirical-report'
import type { EmpiricalReport } from './empirical-report'
import type { AnalysisTable, Cell } from './research'

const pageWidth = 595.28
const pageHeight = 841.89
const margin = 48
const contentWidth = pageWidth - margin * 2
const bottom = pageHeight - margin
const scale = 2.5
const fontFamily = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'

async function readChart(source: string) {
  if (!source.startsWith('data:image/png;base64,')) throw new Error('报告中的图表格式无法读取。')
  const image = new Image()
  image.src = source
  await image.decode()
  return image
}

export async function reportPdf(report: EmpiricalReport) {
  const charts = new Map(await Promise.all(report.blocks.flatMap(block => block.kind === 'chart' ?
    [readChart(block.chart.image).then(image => [block.chart.id, image] as const)] : [])))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(pageWidth * scale)
  canvas.height = Math.round(pageHeight * scale)
  const canvasContext = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!canvasContext) throw new Error('当前设备无法排版 PDF。')
  const context: CanvasRenderingContext2D = canvasContext
  const pages: ReturnType<typeof rasterPage>[] = []
  let y = margin

  const setFont = (size: number, bold = false) => { context.font = (bold ? 'bold ' : '') + size + 'px ' + fontFamily }
  function clearPage() {
    context.setTransform(canvas.width / pageWidth, 0, 0, canvas.height / pageHeight, 0, 0)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, pageWidth, pageHeight)
    context.textBaseline = 'top'
    y = margin
  }
  function finishPage() {
    setFont(9)
    context.fillStyle = '#51616a'
    context.textAlign = 'center'
    context.fillText(String(pages.length + 1), pageWidth / 2, pageHeight - 31)
    context.textAlign = 'left'
    pages.push(rasterPage(context.getImageData(0, 0, canvas.width, canvas.height), pageWidth, pageHeight))
  }
  function newPage() {
    finishPage()
    clearPage()
  }
  function reserve(height: number) {
    if (y + height > bottom && y > margin) newPage()
  }
  function wrap(text: string, width: number) {
    return text.replace(/\r\n?/g, '\n').split('\n').flatMap(paragraph => {
      const lines: string[] = []
      let line = ''
      for (const word of paragraph.match(/[A-Za-z0-9_.%+-]+|\s+|./gu) ?? []) {
        if (context.measureText(line + word).width <= width) {
          line += word
          continue
        }
        if (line) lines.push(line.trimEnd())
        line = word.trimStart()
        if (context.measureText(line).width <= width) continue
        const characters = Array.from(line)
        line = ''
        for (const char of characters) {
          if (context.measureText(line + char).width > width && line) {
            lines.push(line)
            line = ''
          }
          line += char
        }
      }
      return [...lines, line.trimEnd()]
    })
  }
  function prose(text: string, size: number, { bold = false, note = false, after = 8 } = {}) {
    const lineHeight = size * 1.55
    setFont(size, bold)
    const lines = wrap(text, contentWidth)
    if (bold) reserve(Math.min(lines.length, 3) * lineHeight + 24)
    for (const line of lines) {
      reserve(lineHeight)
      setFont(size, bold)
      context.fillStyle = note ? '#43535d' : '#172128'
      context.fillText(line, margin, y)
      y += lineHeight
    }
    y += after
  }

  function drawTable(table: AnalysisTable) {
    const lineHeight = 14
    const padding = 5
    const widths = table.columns.length === 2 && table.columns[0] === '项目' ?
      [contentWidth / 3, contentWidth * 2 / 3] : table.columns.map(() => contentWidth / table.columns.length)
    function linesFor(row: Cell[], header: boolean) {
      setFont(9.4, header)
      return widths.map((width, index) => wrap(reportCell(row[index]), width - 2 * padding))
    }
    function drawLines(lines: string[][], start: number, count: number, header = false, row: Cell[] = []) {
      const height = count * lineHeight + 2 * padding
      if (header) {
        context.fillStyle = '#edf1f3'
        context.fillRect(margin, y, contentWidth, height)
      }
      let left = margin
      setFont(9.4, header)
      context.fillStyle = '#172128'
      lines.forEach((cell, index) => {
        const numeric = typeof row[index] === 'number'
        context.textAlign = numeric ? 'right' : 'left'
        const x = numeric ? left + widths[index] - padding : left + padding
        cell.slice(start, start + count).forEach((line, lineIndex) => context.fillText(line, x, y + padding + lineIndex * lineHeight))
        left += widths[index]
      })
      context.textAlign = 'left'
      y += height
      context.fillStyle = header ? '#9aa8ae' : '#d9dfe2'
      context.fillRect(margin, y, contentWidth, header ? 0.8 : 0.45)
    }
    const fullHeader = linesFor(table.columns, true)
    const header = fullHeader.map(lines => lines.length <= 6 ? lines : [...lines.slice(0, 5), '…'])
    const headerHeight = Math.max(...header.map(lines => lines.length))
    const drawHeader = () => drawLines(header, 0, headerHeight, true)
    reserve((headerHeight + 1) * lineHeight + 48)
    prose(table.title, 10.5, { bold: true, after: 4 })
    reserve(headerHeight * lineHeight + 2 * padding + lineHeight + 2 * padding)
    drawHeader()
    for (const row of table.rows) {
      const lines = linesFor(row, false)
      const count = Math.max(...lines.map(cell => cell.length))
      let start = 0
      while (start < count) {
        const capacity = Math.floor((bottom - y - 2 * padding) / lineHeight)
        if (capacity < Math.min(count - start, 3)) {
          newPage()
          drawHeader()
          continue
        }
        const amount = Math.min(capacity, count - start)
        drawLines(lines, start, amount, false, row)
        start += amount
      }
    }
    y += 13
    fullHeader.forEach((lines, index) => {
      if (lines.length > 6) prose(`第 ${index + 1} 列完整标题　${table.columns[index]}`, 9.5, { note: true })
    })
  }

  clearPage()
  prose(report.title, 22, { bold: true, after: 11 })
  for (const block of report.blocks) {
    switch (block.kind) {
      case 'heading':
        y += 6
        prose(block.text, block.level === 1 ? 15 : 12, { bold: true, after: 5 })
        break
      case 'paragraph':
        prose(block.text, block.note ? 9.5 : 11, { note: block.note })
        break
      case 'table':
        drawTable(block.table)
        break
      case 'chart': {
        const image = charts.get(block.chart.id)!
        const ratio = image.naturalWidth / image.naturalHeight
        const width = Math.min(contentWidth, 350 * ratio)
        const height = width / ratio
        reserve(height + 55)
        context.drawImage(image, (pageWidth - width) / 2, y, width, height)
        y += height + 5
        prose(block.caption, 10, { note: true, after: 13 })
        break
      }
    }
  }
  finishPage()
  return rasterPdf(pages)
}
