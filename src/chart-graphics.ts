import { compareLevels } from './research'
import type { DrawingContext } from './chart-drawing'
import { axisNumber, extent, fraction } from './chart-data'
import type { Role } from './chart-templates'

export type Value = string | number
export type Datum = Partial<Record<Role, Value>> & { id: number }
export type Point = [number, number]
export type Frame = { x: number; y: number; w: number; h: number }
export type ChartOptions = {
  focus: string; exactFocus: boolean; cutX?: number; cutY?: number; window: number; baseline?: number
  labels: Partial<Record<Role, string>>
  images: Map<string, HTMLImageElement>
}
export const colors = ['#166c79', '#ae641f', '#6552a6', '#b34868', '#4a7739', '#1a66af', '#8a6141', '#6e7c12', '#ac4057', '#46637d']
export const ink = '#243840'
export const faint = '#dce4e3'
export const gray = '#a2acad'
export const red = '#ad4051'
export const color = (i: number) => colors[i % colors.length] ?? colors[0]
export const value = (row: Datum, role: Role) => row[role] ?? ''
export const label = (row: Datum, role: Role) => String(value(row, role))
export const num = (row: Datum, role: Role, fallback = 0) => typeof row[role] === 'number' ? row[role] as number : fallback
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
export const largest = (values: number[], floor = 0) => values.reduce((max, value) => Math.max(max, value), floor)
export const mean = (values: number[]) => values.length ? sum(values.map(v => v / values.length)) : 0
export const compare = (a: Value, b: Value) => typeof a === 'number' && typeof b === 'number' ? a - b :
  compareLevels(String(a), String(b))
export const levels = (rows: Datum[], role: Role) => [...new Set(rows.map(row => value(row, role)))].sort(compare)
export const short = (v: Value) => typeof v === 'number' ? axisNumber(v) : v
export const key = (...names: Value[]) => JSON.stringify(names)
export function matches(text: string, options: ChartOptions) {
  if (!options.focus) return true
  if (options.exactFocus) return text === options.focus
  return text.normalize('NFKC').toLowerCase().includes(options.focus.normalize('NFKC').toLowerCase())
}

export function grouped<T>(rows: T[], getKey: (row: T) => string) {
  const out = new Map<string, T[]>()
  for (const item of rows) {
    const id = getKey(item)
    const group = out.get(id)
    if (group) group.push(item)
    else out.set(id, [item])
  }
  return out
}

export function domain(numbers: number[], zero = false): [number, number] {
  const { min, max } = extent(zero ? [0, ...numbers] : numbers)
  if (!Number.isFinite(min)) return [0, 1]
  if (min === max) return min === 0 ? [0, 1] : zero ? [0, Math.max(1, max)] : [min - Math.abs(min * .08), max + Math.abs(max * .08)]
  return [min, max]
}

export function scale([min, max]: [number, number], a: number, b: number) {
  return (n: number) => a + fraction(n, min, max) * (b - a)
}

export function text(g: DrawingContext, content: string, x: number, y: number, w: number, align: CanvasTextAlign = 'left',
  fill = ink, size = 11, bold = false) {
  g.font = (bold ? '650 ' : '') + size + 'px system-ui, sans-serif'
  g.textAlign = align
  g.fillStyle = fill
  const chars = [...content].slice(0, 100)
  while (chars.length > 1 && g.measureText(chars.join('')).width > w) chars.pop()
  g.fillText(chars.length < [...content].length ? chars.slice(0, -1).join('') + '…' : chars.join(''), x, y, Math.max(1, w))
}

export function path(g: DrawingContext, points: Point[], stroke?: string, fill?: string, width = 1.6, opacity = 1) {
  if (!points.length) return
  g.save()
  g.globalAlpha *= opacity
  g.beginPath()
  g.moveTo(...points[0])
  for (const point of points.slice(1)) g.lineTo(...point)
  if (fill) {
    g.closePath()
    g.fillStyle = fill
    g.fill()
  }
  if (stroke) {
    g.strokeStyle = stroke
    g.lineWidth = width
    g.stroke()
  }
  g.restore()
}

export function rect(g: DrawingContext, x: number, y: number, w: number, h: number, fill: string, opacity = 1) {
  g.save()
  g.globalAlpha *= opacity
  g.fillStyle = fill
  g.fillRect(x, y, w, h)
  g.restore()
}

export function circle(g: DrawingContext, x: number, y: number, r: number, fill: string, opacity = 1, outline?: string) {
  g.save()
  g.globalAlpha *= opacity
  g.beginPath()
  g.arc(x, y, Math.max(0, r), 0, 2 * Math.PI)
  g.fillStyle = fill
  g.fill()
  if (outline) { g.strokeStyle = outline; g.stroke() }
  g.restore()
}

export function arrow(g: DrawingContext, a: Point, b: Point, shade: string, width = 1.4) {
  path(g, [a, b], shade, undefined, width)
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
  const side = (offset: number): Point => [b[0] - 7 * Math.cos(angle + offset), b[1] - 7 * Math.sin(angle + offset)]
  path(g, [side(.45), b, side(-.45)], shade, undefined, width)
}

export function numericTicks(range: [number, number]) {
  return Array.from({ length: 5 }, (_, i) => range[0] * (1 - i / 4) + range[1] * (i / 4))
}

export function reserve(frame: Frame, left = 58, top = 15, right = 16, bottom = 34): Frame {
  return { x: frame.x + left, y: frame.y + top, w: Math.max(16, frame.w - left - right), h: Math.max(16, frame.h - top - bottom) }
}

export function numericY(g: DrawingContext, b: Frame, limits: [number, number], name?: string) {
  const y = scale(limits, b.y + b.h, b.y)
  for (const v of numericTicks(limits)) {
    const py = y(v)
    path(g, [[b.x, py], [b.x + b.w, py]], faint)
    text(g, axisNumber(v), b.x - 6, py + 4, 46, 'right')
  }
  if (name) text(g, name, b.x, b.y - 5, b.w)
  return y
}

export function numericX(g: DrawingContext, b: Frame, limits: [number, number], name?: string) {
  const x = scale(limits, b.x, b.x + b.w)
  for (const v of numericTicks(limits)) {
    const px = x(v)
    path(g, [[px, b.y], [px, b.y + b.h]], faint)
    text(g, axisNumber(v), px, b.y + b.h + 15, 49, 'center')
  }
  if (name) text(g, name, b.x + b.w / 2, b.y + b.h + 29, b.w, 'center')
  return x
}

export function discreteX(g: DrawingContext, b: Frame, values: Value[], bands = false, name?: string) {
  const index = new Map(values.map((v, i) => [v, i]))
  const numeric = !bands && values.every(v => typeof v === 'number')
  const timed = !bands && values.every(v => typeof v === 'string' && /^\d{4}[-/]\d/.test(v) && Number.isFinite(Date.parse(v)))
  const slots = numeric || timed ? scale(domain(values.map(v => timed ? Date.parse(String(v)) : Number(v))), b.x + 4, b.x + b.w - 4) : undefined
  const pos = (v: Value) => slots ? slots(timed ? Date.parse(String(v)) : Number(v)) :
    b.x + (values.length <= 1 ? .5 : bands ? ((index.get(v) ?? 0) + .5) / values.length : (index.get(v) ?? 0) / (values.length - 1)) * b.w
  path(g, [[b.x, b.y + b.h], [b.x + b.w, b.y + b.h]], faint)
  const tickWidth = Math.min(82, b.w / 2)
  const tickPosition = (v: Value) => {
    const x = pos(v)
    const start = Math.max(b.x, Math.min(b.x + b.w - tickWidth, x - tickWidth / 2))
    return { x, start }
  }
  const last = values.at(-1)
  const end = last === undefined ? Infinity : tickPosition(last).start
  let previous = -Infinity
  values.forEach((v, i) => {
    const { x, start } = tickPosition(v)
    if (start < previous || (i > 0 && i < values.length - 1 && start + tickWidth > end)) return
    const y = b.y + b.h
    path(g, [[x, y], [x, y + 3]], gray, undefined, 1)
    text(g, short(v), start + tickWidth / 2, y + 15, tickWidth, 'center')
    previous = start + tickWidth
  })
  if (name) text(g, name, b.x + b.w / 2, b.y + b.h + 28, b.w, 'center')
  return pos
}

export function legend(g: DrawingContext, frame: Frame, names: string[], shades = colors) {
  if (names.length < 1 || (names.length === 1 && !names[0])) return
  const slots = Math.max(1, Math.floor(frame.w / 90))
  const count = Math.min(slots, names.length)
  const w = frame.w / count
  names.slice(0, count).forEach((name, i) => {
    const x = frame.x + i * w
    rect(g, x, frame.y - 8, 8, 8, shades[i % shades.length])
    text(g, i === count - 1 && count < names.length ? name + ' 等' : name, x + 11, frame.y, w - 15)
  })
}

export function markImage(g: DrawingContext, asset: HTMLImageElement | undefined, x: number, y: number, r: number, name: string, shade: string) {
  if (!asset) {
    circle(g, x, y, r, shade)
    text(g, [...name].slice(0, 2).join(''), x, y + 3, r * 1.65, 'center', '#fff', 9, true)
    return
  }
  g.save()
  g.beginPath()
  g.arc(x, y, r, 0, 2 * Math.PI)
  g.clip()
  const ratio = (r * 2) / Math.min(asset.naturalWidth, asset.naturalHeight)
  const w = asset.naturalWidth * ratio, h = asset.naturalHeight * ratio
  g.drawImage(asset, x - w / 2, y - h / 2, w, h)
  g.restore()
}
