import { markerBounds, markerCanvas } from './chart-marker'
import type { ChartPainter, DrawingContext } from './chart-drawing'

// A report stores drawing primitives, never SVG, XML or PDF instructions
// copied from a project file. Both exports validate and replay this same list.
type Color = { color:string; alpha:number }
export type Segment = ['M'|'L',number,number] | ['C',number,number,number,number,number,number] | ['Z']
type Shape = Color & (
  { kind:'path'; parts:Segment[]; stroke:number; dash:number[] } |
  { kind:'label'; x:number; y:number; size:number; text:string; bold:boolean; align:'left'|'center'|'right'; limit:number })
export type ReportVector = { width:number; height:number; shapes:Shape[] }

// Plot commands exist only while exporting a local chart. They never enter
// a saved report, a project archive or a request to a model provider.
export type PlotCommand = Shape | {kind:'save'} | {kind:'restore'} |
  {kind:'clip';parts:Segment[]} |
  {kind:'marker';pixels:ImageData;x:number;y:number;size:number;alpha:number}
export type LocalPlot = {width:number;height:number;shapes:PlotCommand[]}

const round = (n:number) => Math.round(n*1000)/1000
const color = (style: DrawingContext['fillStyle'], opacity:number): Color => {
  if (typeof style === 'string') {
    const rgb = style.match(/^rgb\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\)$/u)
    if (rgb && rgb.slice(1).every(v => Number(v)<=255)) {
      style = '#'+rgb.slice(1).map(v => Number(v).toString(16).padStart(2,'0')).join('')
    }
  }
  if (typeof style === 'string' && /^#[a-f0-9]{3,4}$/iu.test(style)) {
    style = '#'+[...style.slice(1)].map(c=>c+c).join('')
  }
  if (typeof style !== 'string' || !/^#(?:[\da-f]{6}|[\da-f]{8})$/iu.test(style)) throw new Error('无法转换图表颜色。')
  const hex = style.slice(0,7)
  return { color:hex, alpha:round(opacity * (style.length === 9 ? parseInt(style.slice(7),16)/255 : 1)) }
}

class Recorder implements DrawingContext {
  readonly shapes:Shape[] = []
  private parts:Segment[] = []
  private readonly stack: ReturnType<Recorder['snapshot']>[] = []
  fillStyle = '#000'
  strokeStyle = '#000'
  font = '12px serif'
  textAlign:CanvasTextAlign = 'left'
  lineWidth = 1
  globalAlpha = 1
  dash:number[] = []
  private readonly markers = new Map<HTMLImageElement,ImageData>()
  constructor(private readonly metrics:CanvasRenderingContext2D, private readonly width:number,
    private readonly plot?:PlotCommand[]) {}
  private emit(shape:Shape) {
    if (this.plot) this.plot.push(shape)
    else this.shapes.push(shape)
  }
  private snapshot() {
    const { fillStyle,strokeStyle,font,textAlign,lineWidth,globalAlpha,dash } = this
    return { fillStyle,strokeStyle,font,textAlign,lineWidth,globalAlpha,dash }
  }
  save() { this.stack.push(this.snapshot()); this.plot?.push({kind:'save'}) }
  restore() {
    if (!this.stack.length) return
    Object.assign(this,this.stack.pop())
    this.plot?.push({kind:'restore'})
  }
  setLineDash(dash:number[]) { this.dash = [...dash] }
  beginPath() { this.parts = [] }
  moveTo(x:number,y:number) { this.parts.push(['M',round(x),round(y)]) }
  lineTo(x:number,y:number) { this.parts.push([this.parts.length ? 'L':'M',round(x),round(y)]) }
  bezierCurveTo(a:number,b:number,c:number,d:number,x:number,y:number) {
    this.parts.push(['C',round(a),round(b),round(c),round(d),round(x),round(y)])
  }
  closePath() { this.parts.push(['Z']) }
  rect(x:number,y:number,w:number,h:number) {
    this.moveTo(x,y); this.lineTo(x+w,y); this.lineTo(x+w,y+h); this.lineTo(x,y+h); this.closePath()
  }
  arc(x:number,y:number,r:number,start:number,end:number,reverse=false) {
    const turn = 2*Math.PI, delta = reverse ? start-end : end-start
    const sweep = (delta >= turn ? turn : (delta%turn + turn)%turn) * (reverse ? -1 : 1)
    const count = Math.ceil(Math.abs(sweep)/(Math.PI/2))
    this.lineTo(x+r*Math.cos(start),y+r*Math.sin(start))
    for (let i=0; i<count; i++) {
      const a = start+i*sweep/count, b = a+sweep/count, k = 4/3*Math.tan((b-a)/4)
      this.bezierCurveTo(x+r*(Math.cos(a)-k*Math.sin(a)),y+r*(Math.sin(a)+k*Math.cos(a)),
        x+r*(Math.cos(b)+k*Math.sin(b)),y+r*(Math.sin(b)-k*Math.cos(b)),x+r*Math.cos(b),y+r*Math.sin(b))
    }
  }
  private path(stroke:boolean) {
    if (this.parts.length) this.emit({kind:'path',parts:this.parts.slice(),stroke:stroke ? this.lineWidth:0,
      dash:this.dash,...color(stroke ? this.strokeStyle:this.fillStyle,this.globalAlpha)})
  }
  fill() { this.path(false) }
  stroke() { this.path(true) }
  private rectangle(x:number,y:number,w:number,h:number,stroke:boolean) {
    const path = this.parts
    this.beginPath(); this.rect(x,y,w,h); this.path(stroke)
    this.parts = path
  }
  fillRect(x:number,y:number,w:number,h:number) { this.rectangle(x,y,w,h,false) }
  strokeRect(x:number,y:number,w:number,h:number) { this.rectangle(x,y,w,h,true) }
  measureText(text:string) {
    this.metrics.font = this.plot ? this.font : this.font.replace(/([\d.]+)px/u,(_,n) => Math.max(13,Number(n))+'px')
    return this.metrics.measureText(text)
  }
  fillText(text:string,x:number,y:number,maxWidth?:number) {
    const size = Number(this.font.match(/([\d.]+)px/u)?.[1] ?? 12)
    // Printed charts have a single numbered caption below the artwork.
    if (!this.plot && y <= 32 && size >= 16) return
    const align = this.textAlign === 'center' ? 'center' : this.textAlign === 'right' || this.textAlign === 'end' ? 'right':'left'
    const available = align === 'right' ? x : align === 'center' ? Math.min(x,this.width-x)*2 : this.width-x
    this.emit({kind:'label',x:round(x),y:round(y),size:this.plot ? size : Math.max(13,size),text,align,
      bold:/^(?:bold|[6-9]\d\d) /u.test(this.font),limit:Math.max(1,Math.min(maxWidth ?? Infinity,available)),
      ...color(this.fillStyle,this.globalAlpha)})
  }
  clip() {
    if (!this.plot) throw new Error('报告图形不支持裁切。')
    this.plot.push({kind:'clip',parts:this.parts.slice()})
  }
  drawImage(image:HTMLImageElement,x:number,y:number,width:number,height:number) {
    if (!this.plot) throw new Error('请使用由数据绘制的矢量图。')
    let pixels = this.markers.get(image)
    if (!pixels) {
      const {context,size} = markerCanvas(image)
      pixels = context.getImageData(0,0,size,size)
      this.markers.set(image,pixels)
    }
    this.plot.push({kind:'marker',pixels,alpha:this.globalAlpha,...markerBounds(x,y,width,height)})
  }
}

// Standalone plots keep the original title, geometry and nested clipping.
// Measurements use a detached canvas and never read the chart's pixels.
export function recordPlot(paint:ChartPainter,metrics:CanvasRenderingContext2D,width:number,height:number):LocalPlot {
  const shapes:PlotCommand[] = []
  const g = new Recorder(metrics,width,shapes)
  metrics.save()
  try { paint(g,width,height) } finally { metrics.restore() }
  return {width,height,shapes}
}

export function recordFigure(paint:ChartPainter, metrics:CanvasRenderingContext2D, width:number, height:number) {
  const g = new Recorder(metrics, width)
  metrics.save()
  try { paint(g,width,height) } finally { metrics.restore() }
  // The canvas title is now a numbered caption. Reclaim its blank band.
  const trim = 28
  for (const shape of g.shapes) {
    if (shape.kind === 'label') shape.y -= trim
    else for (const p of shape.parts) {
      if (p[0] === 'Z') continue
      p[2] = Math.max(0,round(p[2]-trim))
      if (p[0] === 'C') { p[4] = round(p[4]-trim); p[6] = round(p[6]-trim) }
    }
  }
  return { width,height:height-trim,shapes:g.shapes }
}

export function checkedFigure(vector?:ReportVector) {
  if (!vector) throw new Error('这份旧结果只保存了位图。请在原工作表重新绘图后导出矢量报告。')
  const invalid = () => { throw new Error('图形数据不完整，请重新绘图。') }
  const finite = (n:unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100000
  if (!finite(vector.width) || !finite(vector.height) || vector.width < 1 || vector.height < 1 ||
      !Array.isArray(vector.shapes) || !vector.shapes.length) invalid()
  for (const shape of vector.shapes) {
    if (typeof shape.color !== 'string' || !/^#[0-9a-f]{6}$/iu.test(shape.color) || !finite(shape.alpha) || shape.alpha < 0 || shape.alpha > 1) invalid()
    if (shape.kind === 'path') {
      if (!finite(shape.stroke) || shape.stroke < 0 || !Array.isArray(shape.parts) || !Array.isArray(shape.dash) || !shape.dash.every(n => finite(n) && n >= 0) || (shape.dash.length && !shape.dash.some(n => n > 0))) invalid()
      for (const part of shape.parts) {
        if (!Array.isArray(part) || !['M','L','C','Z'].includes(part[0]) ||
          part.length !== (part[0] === 'Z' ? 1:part[0] === 'C' ? 7:3) || !part.slice(1).every(finite)) invalid()
      }
    } else if (shape.kind !== 'label' || ![shape.x,shape.y,shape.size,shape.limit].every(finite) ||
      !['left','center','right'].includes(shape.align) || typeof shape.text !== 'string' || shape.limit <= 0 || shape.size <= 0 || typeof shape.bold !== 'boolean') invalid()
  }
  return vector
}

const escape = (text:string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

export function figureSvg(value:ReportVector, title:string) {
  const { width,height,shapes } = checkedFigure(value)
  const size = width + ' ' + height
  const body = shapes.map(shape => {
    const alpha = shape.alpha === 1 ? '' : ' opacity="' + shape.alpha + '"'
    if (shape.kind === 'label') {
      const anchor = shape.align === 'left' ? 'start' : shape.align === 'right' ? 'end':'middle'
      return '<text x="' + shape.x + '" y="' + shape.y + '" text-anchor="' + anchor + '" font-size="' + shape.size +
        '" font-family="Times New Roman, SimSun, Songti SC, serif" font-weight="' + (shape.bold ? 700 : 400) +
        '" fill="' + shape.color + '"' + alpha + '>' + escape(shape.text) + '</text>'
    }
    const style = shape.stroke ? 'fill="none" stroke="' + shape.color + '" stroke-width="' + shape.stroke +
      '"' + (shape.dash.length ? ' stroke-dasharray="' + shape.dash.join(' ') + '"' : '') : 'fill="' + shape.color + '"'
    return '<path d="' + shape.parts.map(p => p.join(' ')).join(' ') + '" ' + style + alpha + '/>'
  })
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + size +
    '"><title>' + escape(title) + '</title>' + body.join('\n') + '</svg>'
}
