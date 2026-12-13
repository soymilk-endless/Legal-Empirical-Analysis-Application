import type { ChartPainter, DrawingContext } from './chart-drawing'

type State = {
  fillStyle: DrawingContext['fillStyle']
  strokeStyle: DrawingContext['strokeStyle']
  font: string
  textAlign: CanvasTextAlign
  lineWidth: number
  globalAlpha: number
  dash: number[]
  clips: string[]
}

const number = (value: number) => String(Math.round(value * 1000) / 1000)
const coords = (...values: number[]) => values.map(number).join(' ')
const xml = (value: string) => value.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(
  /[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!)
const fontPattern = /^(?:(\d+)\s+)?([\d.]+)px\s+(.+)$/

export function chartSvg(paint: ChartPainter, width: number, height: number, title: string) {
  const metrics = document.createElement('canvas').getContext('2d')
  if (!metrics) throw new Error('无法读取图表字体。')
  const drawing = new SvgDrawing(metrics)
  paint(drawing, width, height)
  return drawing.serialize(width, height, title)
}

class SvgDrawing implements DrawingContext {
  private state: State = {
    fillStyle: '#000', strokeStyle: '#000', font: '10px sans-serif', textAlign: 'start',
    lineWidth: 1, globalAlpha: 1, dash: [], clips: [],
  }
  private readonly stack: State[] = []
  private readonly definitions: string[] = []
  private readonly elements: string[] = []
  private readonly images = new Map<HTMLImageElement, string>()
  private readonly metrics: CanvasRenderingContext2D
  private commands: string[] = []

  constructor(metrics: CanvasRenderingContext2D) { this.metrics = metrics }

  get fillStyle() { return this.state.fillStyle }
  set fillStyle(value) { this.state.fillStyle = value }
  get strokeStyle() { return this.state.strokeStyle }
  set strokeStyle(value) { this.state.strokeStyle = value }
  get lineWidth() { return this.state.lineWidth }
  set lineWidth(value) { this.state.lineWidth = value }
  get globalAlpha() { return this.state.globalAlpha }
  set globalAlpha(value) { this.state.globalAlpha = value }
  get font() { return this.state.font }
  set font(value) { this.state.font = value }
  get textAlign() { return this.state.textAlign }
  set textAlign(value) { this.state.textAlign = value }

  save() { this.stack.push({ ...this.state }) }
  restore() { this.state = this.stack.pop() ?? this.state }
  setLineDash(dash: number[]) { this.state.dash = [...dash] }

  beginPath() { this.commands = [] }
  moveTo(x: number, y: number) { this.commands.push('M ' + coords(x,y)) }
  lineTo(x: number, y: number) {
    if (!this.commands.length) this.moveTo(x,y)
    else this.commands.push('L ' + coords(x,y))
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) {
    if (!this.commands.length) this.moveTo(a,b)
    this.commands.push('C ' + coords(a,b,c,d,x,y))
  }
  closePath() { if (this.commands.length) this.commands.push('Z') }
  rect(x: number, y: number, w: number, h: number) {
    this.moveTo(x,y)
    this.lineTo(x+w,y)
    this.lineTo(x+w,y+h)
    this.lineTo(x,y+h)
    this.closePath()
  }
  arc(x: number, y: number, radius: number, start: number, end: number, reverse = false) {
    const full = Math.PI * 2
    const delta = reverse ? start - end : end - start
    const sweep = delta >= full ? full : (delta % full + full) % full
    const direction = reverse ? -1 : 1
    const point = (angle: number) => [x + radius * Math.cos(angle), y + radius * Math.sin(angle)] as const
    this.lineTo(...point(start))
    if (!radius || !sweep) return
    const pieces = Math.ceil(sweep / Math.PI)
    for (let i = 1; i <= pieces; i++) {
      this.commands.push('A ' + coords(radius,radius,0,0,reverse ? 0 : 1,...point(start + direction * sweep * i / pieces)))
    }
  }

  private add(markup: string) {
    this.elements.push(this.state.clips.reduceRight((part,id) => `<g clip-path="url(#${id})">${part}</g>`,markup))
  }
  private color(style: DrawingContext['fillStyle'], type: 'fill' | 'stroke') {
    if (typeof style !== 'string') throw new Error('此图表包含 SVG 导出未支持的画笔。')
    const hex = /^#([0-9a-f]{6})([0-9a-f]{2})$/iu.exec(style)
    const short = /^#([0-9a-f]{3})([0-9a-f])$/iu.exec(style)
    const light = hex ?? short
    const alpha = hex ? parseInt(hex[2],16)/255 : short ? parseInt(short[2],16)/15 : 1
    const opacity = number(this.globalAlpha * alpha)
    return `${type}="${xml(light ? '#' + light[1] : style)}"${opacity === '1' ? '' : ` ${type}-opacity="${opacity}"`}`
  }
  private strokeAttributes() {
    const dash = this.state.dash.length ? ` stroke-dasharray="${this.state.dash.map(number).join(' ')}"` : ''
    return `fill="none" ${this.color(this.strokeStyle,'stroke')} stroke-width="${number(this.lineWidth)}"${dash}`
  }
  private rectangle(x: number, y: number, width: number, height: number, attrs: string) {
    this.add(`<rect x="${number(Math.min(x,x+width))}" y="${number(Math.min(y,y+height))}" width="${number(Math.abs(width))}" height="${number(Math.abs(height))}" ${attrs}/>`)
  }
  fillRect(x: number, y: number, width: number, height: number) { this.rectangle(x,y,width,height,this.color(this.fillStyle,'fill')) }
  strokeRect(x: number, y: number, width: number, height: number) { this.rectangle(x,y,width,height,this.strokeAttributes()) }
  fill() {
    if (this.commands.length) this.add(`<path d="${this.commands.join(' ')}" ${this.color(this.fillStyle,'fill')}/>`)
  }
  stroke() {
    if (this.commands.length) this.add(`<path d="${this.commands.join(' ')}" ${this.strokeAttributes()}/>`)
  }
  clip() {
    const id = `chart-clip-${this.definitions.length}`
    this.definitions.push(`<clipPath id="${id}"><path d="${this.commands.join(' ')}"/></clipPath>`)
    this.state.clips = [...this.state.clips,id]
  }

  measureText(value: string) {
    this.metrics.font = this.font
    return this.metrics.measureText(value)
  }
  fillText(value: string, x: number, y: number, maxWidth?: number) {
    const font = fontPattern.exec(this.font)
    const fontAttributes = font ? `font-family="${xml(font[3])}" font-size="${font[2]}" font-weight="${font[1] ?? '400'}"` : ''
    const anchor = this.textAlign === 'center' ? 'middle' : ['right','end'].includes(this.textAlign) ? 'end' : 'start'
    const fit = maxWidth !== undefined && this.measureText(value).width > maxWidth
      ? ` textLength="${number(maxWidth)}" lengthAdjust="spacingAndGlyphs"` : ''
    this.add(`<text x="${number(x)}" y="${number(y)}" text-anchor="${anchor}" ${fontAttributes} ${this.color(this.fillStyle,'fill')}${fit}>${xml(value)}</text>`)
  }

  drawImage(image: HTMLImageElement, x: number, y: number, width: number, height: number) {
    let id = this.images.get(image)
    if (!id) {
      const scratch = document.createElement('canvas')
      const ratio = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight))
      scratch.width = Math.max(1, Math.round(image.naturalWidth * ratio))
      scratch.height = Math.max(1, Math.round(image.naturalHeight * ratio))
      const ctx = scratch.getContext('2d')
      if (!ctx) throw new Error('无法读取图表图片。')
      ctx.drawImage(image,0,0,scratch.width,scratch.height)
      id = `chart-image-${this.definitions.length}`
      this.images.set(image,id)
      this.definitions.push(`<image id="${id}" width="1" height="1" preserveAspectRatio="none" xlink:href="${scratch.toDataURL()}"/>`)
    }
    this.add(`<use xlink:href="#${id}" transform="translate(${coords(x,y)}) scale(${coords(width,height)})" opacity="${number(this.globalAlpha)}"/>`)
  }

  serialize(width: number, height: number, title: string) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${number(width)}" height="${number(height)}" viewBox="0 0 ${coords(width,height)}" xml:space="preserve"><title>${xml(title)}</title><defs>${this.definitions.join('')}</defs>\n${this.elements.join('\n')}\n</svg>`
  }
}
