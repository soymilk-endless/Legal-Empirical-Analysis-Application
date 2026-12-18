import type { ChartPainter, DrawingContext } from './chart-drawing'
import { useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { axisNumber, between, extent, fraction } from './chart-data'
import type { ChartPlot } from './chart-data'

const palette = ['#217567', '#d49a41', '#426697', '#ad5268', '#789a4f', '#7d5a98', '#539da7', '#ba7246', '#76859a', '#666457']
const ink = '#20362f'
const muted = '#425f55'
const grid = '#dbe6e1'
const accent = '#175e51'
const font = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'

function text(ctx: DrawingContext, value: string, x: number, y: number, width: number, align: CanvasTextAlign = 'left') {
  ctx.textAlign = align
  if (value.length > 160) value = value.slice(0, 160) + '…'
  const chars = Array.from(value)
  if (ctx.measureText(value).width > width) {
    while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > width) chars.pop()
    value = chars.join('') + '…'
  }
  ctx.fillText(value, x, y)
}

function stroke(ctx: DrawingContext, coordinates: number[]) {
  ctx.beginPath()
  ctx.moveTo(coordinates[0], coordinates[1])
  for (let index = 2; index < coordinates.length; index += 2) ctx.lineTo(coordinates[index], coordinates[index + 1])
  ctx.stroke()
}

function ticks(min: number, max: number) {
  return min === max ? [min] : [0, .25, .5, .75, 1].map(part => between(min, max, part))
}

export function plotChart(ctx: DrawingContext, width: number, height: number, plot: ChartPlot,
  title: string, xLabel: string, yLabel: string, compact = false) {
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = ink
  ctx.font = '650 17px ' + font
  if (!compact) text(ctx, title, 14, 29, width - 28)
  ctx.font = '12px ' + font

  if (plot.type === 'pie') {
    const wide = compact || width >= 485
    const diameter = compact ? Math.min(width * .48, height - 30) :
      Math.min(wide ? width * .46 : width * .55, wide ? height - 83 : (height - 56) * .55)
    const cx = wide ? diameter / 2 + 25 : width / 2
    const cy = wide ? height / 2 + (compact ? 0 : 15) : diameter / 2 + 49
    const total = plot.counts.reduce((sum, item) => sum + item.count, 0)
    const legendTop = wide ? (height - plot.counts.length * 22) / 2 + 19 : cy + diameter / 2 + 23
    const lane = wide ? width - diameter - 60 : (width - 28) / 2
    let start = -Math.PI / 2
    plot.counts.forEach(({ label, count }, index) => {
      const end = start + 2 * Math.PI * count / total
      ctx.fillStyle = palette[index]
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.arc(cx, cy, diameter / 2, start, end)
      ctx.fill()
      start = end
      const x = wide ? diameter + 48 : 14 + (index % 2) * lane
      const y = legendTop + (wide ? index : Math.floor(index / 2)) * 20
      ctx.fillRect(x, y - 10, 9, 9)
      ctx.fillStyle = muted
      const percent = `${(100 * count / total).toFixed(1)}%`
      text(ctx, label, x + 14, y, Math.max(28, lane - 60))
      text(ctx, percent, x + lane - 6, y, 48, 'right')
    })
    return
  }

  if (plot.type === 'bar') {
    const left = compact ? 62 : Math.min(158, width * .39), right = width - 44
    const top = compact ? 14 : 49
    const step = (height - (compact ? top + 18 : 83)) / plot.counts.length
    const max = Math.max(...plot.counts.map(item => item.count))
    plot.counts.forEach(({ label, count }, index) => {
      const y = top + index * step + step / 2
      const bar = count / max * (right - left)
      ctx.fillStyle = muted
      text(ctx, label, left - 8, y + 4, left - 17, 'right')
      ctx.fillStyle = palette[0]
      const thickness = Math.min(27, step * .61)
      ctx.fillRect(left, y - thickness / 2, bar, thickness)
      ctx.fillStyle = ink
      text(ctx, axisNumber(count), left + bar + 5, y + 4, 37)
    })
    ctx.fillStyle = muted
    text(ctx, xLabel, width / 2, height - 8, width - 28, 'center')
    return
  }

  const left = compact ? 43 : 62, right = width - (compact ? 19 : 30), top = compact ? 29 : 73, bottom = height - (compact ? 31 : 52)
  function xAxis(min: number, max: number, observed?: number[]) {
    const x = (value: number) => left + fraction(value, min, max) * (right - left)
    ctx.strokeStyle = grid
    stroke(ctx, [left, bottom, right, bottom])
    ctx.fillStyle = muted
    if (observed) {
      let lastLabel = -Infinity
      for (const value of observed) {
        const position = x(value)
        if (value !== min && value !== max && (position - lastLabel < 62 || right - position < 62)) continue
        text(ctx, axisNumber(value), position, bottom + 17, 56, 'center')
        lastLabel = position
      }
    } else {
      for (const value of ticks(min, max)) text(ctx, axisNumber(value), x(value), bottom + 17, 52, 'center')
    }
    text(ctx, xLabel, (left + right) / 2, height - 9, right - left, 'center')
    return x
  }
  function yAxis(min: number, max: number, label: string) {
    const y = (value: number) => bottom - fraction(value, min, max) * (bottom - top)
    ctx.fillStyle = muted
    text(ctx, label, left, top - 14, right - left)
    ctx.strokeStyle = grid
    ticks(min, max).forEach(value => {
      stroke(ctx, [left, y(value), right, y(value)])
      text(ctx, axisNumber(value), left - 7, y(value) + 4, 53, 'right')
    })
    return y
  }

  if (plot.type === 'histogram') {
    const min = plot.bins[0].start, max = plot.bins[plot.bins.length - 1].end
    const ceiling = Math.max(4, Math.ceil(Math.max(...plot.bins.map(bin => bin.count)) / 4) * 4)
    const y = yAxis(0, ceiling, '频数')
    xAxis(min, max)
    const step = (right - left) / plot.bins.length
    ctx.fillStyle = palette[0]
    plot.bins.forEach((bin, index) => ctx.fillRect(left + step * index + 1, y(bin.count), step - 2, bottom - y(bin.count)))
  } else if (plot.type === 'box') {
    const axis = extent([plot.low, plot.high, ...plot.outliers])
    const x = xAxis(axis.min, axis.max), y = (top + bottom) / 2
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.5
    stroke(ctx, [x(plot.low), y, x(plot.high), y])
    for (const whisker of [plot.low, plot.high]) stroke(ctx, [x(whisker), y - 13, x(whisker), y + 13])
    ctx.fillStyle = '#c2e0d5'
    const boxWidth = Math.max(1, x(plot.q3) - x(plot.q1))
    ctx.fillRect(x(plot.q1), y - 27, boxWidth, 54)
    ctx.strokeRect(x(plot.q1), y - 27, boxWidth, 54)
    ctx.strokeStyle = ink
    stroke(ctx, [x(plot.median), y - 27, x(plot.median), y + 27])
    ctx.fillStyle = accent
    for (const value of plot.outliers) ctx.fillRect(x(value) - 2, y - 2, 4, 4)
    ctx.lineWidth = 1
  } else if (plot.type === 'scatter' || plot.type === 'line') {
    const coordinates = plot.points.map(point => point[0])
    const horizontal = extent(coordinates)
    const vertical = extent(plot.points.map(point => point[1]))
    const y = yAxis(vertical.min, vertical.max, yLabel)
    const x = xAxis(horizontal.min, horizontal.max, plot.type === 'line' ? coordinates : undefined)
    if (plot.type === 'line') {
      ctx.strokeStyle = accent
      ctx.lineWidth = 1.75
      stroke(ctx, plot.points.flatMap(([a, b]) => [x(a), y(b)]))
      ctx.lineWidth = 1
    }
    ctx.fillStyle = plot.type === 'scatter' ? '#187361aa' : accent
    const radius = compact ? 2.5 : 3.3
    for (const [a, b] of plot.points) {
      if (plot.points.length > 2500) {
        ctx.fillRect(x(a) - 1.5, y(b) - 1.5, 3, 3)
        continue
      }
      ctx.beginPath()
      ctx.arc(x(a), y(b), radius, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
}

export function ChartPreview({ canvas, paint, title, className = '' }: {
  canvas: RefObject<HTMLCanvasElement | null>; paint: ChartPainter; title: string; className?: string
}) {
  useLayoutEffect(() => {
    const node = canvas.current
    if (!node) return
    const element = node
    function draw() {
      const { width, height } = element.getBoundingClientRect()
      if (!width || !height) return
      const ratio = Math.min(devicePixelRatio || 1, 2)
      element.width = Math.round(width * ratio)
      element.height = Math.round(height * ratio)
      const ctx = element.getContext('2d')
      if (!ctx) return
      ctx.scale(element.width / width, element.height / height)
      paint(ctx, width, height)
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(element)
    return () => observer.disconnect()
  }, [canvas, paint])

  return <canvas ref={canvas} className={`editor-canvas ${className}`} role="img" aria-label={title} />
}
