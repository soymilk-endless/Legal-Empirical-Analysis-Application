import { zlibSync } from 'fflate'
import type { ReportFont } from './report-font'
import { print } from './report-print'
import type { LocalPlot, Segment } from './report-vector'

const ascii = (s:string) => new TextEncoder().encode(s)
const number = (n:number) => String(Math.round(n*1000)/1000)
const hex = (n:number) => n.toString(16).padStart(4,'0')
const clean = (s:string) => s.replace(/\t/gu,'    ').replace(/[\p{Cc}\p{Cf}\uFE00-\uFE0F]/gu,'')
const rgb = (color:string) => [1,3,5].map(i => number(parseInt(color.slice(i,i+2),16)/255)).join(' ')
const names = ['Song','Hei'] as const

function toUnicode(font:ReportFont) {
  const lines = ['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /'+font.name+'-UCS def','/CMapType 2 def','1 begincodespacerange','<0000> <FFFF>','endcodespacerange']
  const entries = Array.from(font.characters,([code,id]) => {
    const utf16 = String.fromCodePoint(code).split('').map(c => hex(c.charCodeAt(0))).join('')
    return '<'+hex(id)+'> <'+utf16+'>'
  })
  for (let i=0;i<entries.length;i+=100) {
    const block = entries.slice(i,i+100)
    lines.push(block.length+' beginbfchar',...block,'endbfchar')
  }
  return ascii([...lines,'endcmap','CMapName currentdict /CMap defineresource pop','end','end',''].join('\n'))
}

// Only internal graphics operators and hex-encoded CIDs are written to the
// page streams. Reports are vector only. A standalone chart can additionally
// contain the cropped photo markers chosen by its author.
export function vectorDocument(fonts:[ReportFont,ReportFont],media:{width:number;height:number}=print) {
  const images = new Map<ImageData,number>()
  const pages:Uint8Array[] = []
  type Link = { left:number;top:number;width:number;height:number;bodyPage:number;bodyTop:number }
  const links = new Map<number,Link[]>()
  let frontCount = 0
  function link(destination:Link) {
    const list = links.get(pages.length) ?? []
    list.push(destination)
    links.set(pages.length,list)
  }
  // Body pagination happens first, so every front-matter link and number
  // points to the actual laid-out page, even for long tables and figures.
  function prependFront(bodyPages:number) {
    frontCount = pages.length-bodyPages
    const front = pages.splice(bodyPages)
    pages.unshift(...front)
  }
  const opacity = new Set<number>()
  const ops:string[] = []
  const select = (bold:boolean,code:number) => {
    const preferred = bold ? 1 : 0
    return fonts[preferred].has(code) ? preferred : 1-preferred
  }
  function width(text:string,size:number,bold=false) {
    let result = 0
    for (const c of clean(text)) {
      const code = c.codePointAt(0)!
      result += fonts[select(bold,code)].width(code)
    }
    return result*size/1000
  }
  function text(input:string,x:number,baseline:number,size:number,bold=false,align:'left'|'right'|'center'='left',
    color='#000000',limit=Infinity) {
    const s = clean(input)
    if (!s.trim()) return
    const advance = width(s,size,bold), scale = advance > limit ? limit/advance : 1
    const left = x - advance*scale*(align === 'left' ? 0 : align === 'center' ? .5 : 1)
    ops.push('BT '+rgb(color)+' rg '+number(scale*100)+' Tz 1 0 0 1 '+number(left)+' '+number(media.height-baseline)+' Tm')
    let face = -1, run = ''
    const flush = () => { if (run) ops.push('/'+names[face]+' '+number(size)+' Tf <'+fonts[face].encode(run)+'> Tj') }
    for (const c of s) {
      const next = select(bold,c.codePointAt(0)!)
      if (next !== face) { flush(); run = ''; face = next }
      run += c
    }
    flush()
    ops.push('ET')
  }
  function rule(x:number,y:number,w:number,h:number) {
    ops.push('0 g '+[x,media.height-y-h/2,w,h].map(number).join(' ')+' re f')
  }
  function figure(vector:LocalPlot,x:number,top:number,w:number) {
    const scale = w/vector.width
    const px = (n:number) => number(x+n*scale), py = (n:number) => number(media.height-top-n*scale)
    function path(parts:Segment[]) {
      for (const p of parts) {
        if (p[0]==='Z') ops.push('h')
        else if (p[0]==='C') ops.push([px(p[1]),py(p[2]),px(p[3]),py(p[4]),px(p[5]),py(p[6]),'c'].join(' '))
        else ops.push(px(p[1])+' '+py(p[2])+(p[0]==='M' ? ' m':' l'))
      }
    }
    for (const shape of vector.shapes) {
      if (shape.kind==='save') { ops.push('q'); continue }
      if (shape.kind==='restore') { ops.push('Q'); continue }
      if (shape.kind==='clip') { path(shape.parts); ops.push('W n'); continue }
      ops.push('q')
      if (shape.alpha !== 1) {
        const id = Math.round(shape.alpha*1000)
        opacity.add(id)
        ops.push('/a'+id+' gs')
      }
      if (shape.kind === 'marker') {
        if (!images.has(shape.pixels)) images.set(shape.pixels,images.size)
        const edge = number(shape.size*scale)
        ops.push([edge,0,0,edge,px(shape.x),py(shape.y+shape.size),'cm /Marker'+images.get(shape.pixels)+' Do'].join(' '))
      } else if (shape.kind === 'label') {
        text(shape.text,x+shape.x*scale,top+shape.y*scale,shape.size*scale,shape.bold,shape.align,shape.color,shape.limit*scale)
      } else {
        ops.push(rgb(shape.color)+(shape.stroke ? ' RG '+number(shape.stroke*scale)+' w' : ' rg'))
        if (shape.dash.length) ops.push('['+shape.dash.map(n => number(n*scale)).join(' ')+'] 0 d')
        path(shape.parts)
        ops.push(shape.stroke ? 'S' : 'f')
      }
      ops.push('Q')
    }
  }
  function finishPage(folio=String(pages.length+1)) {
    if (folio) text(folio,media.width/2,media.height-print.footer,print.folio,false,'center')
    pages.push(zlibSync(ascii(ops.join('\n')+'\n')))
    ops.length = 0
    return pages.length
  }
  function file() {
    const pieces:Uint8Array<ArrayBuffer>[] = [], offsets = [0]
    let length = 0
    function add(part:string|Uint8Array) {
      const bytes = typeof part === 'string' ? ascii(part) : new Uint8Array(part)
      pieces.push(bytes)
      length += bytes.length
    }
    function object(id:number,body:string,stream?:Uint8Array) {
      offsets[id] = length
      add(id+' 0 obj\n<< '+body)
      if (stream) {
        add(' /Length '+stream.length+' /Filter /FlateDecode >>\nstream\n')
        add(stream)
        add('\nendstream')
      } else add(' >>')
      add('\nendobj\n')
    }
    add('%PDF-1.7\n%âãÏÓ\n')
    const labels = frontCount ? ' /PageLabels << /Nums [0 << /P (Cover) >> 1 << /S /R >> '+frontCount+' << /S /D >>] >>':''
    object(1,'/Type /Catalog /Pages 2 0 R /Lang (zh-CN)'+labels)
    object(2,'/Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i) => 13+2*i+' 0 R').join(' ')+']')
    fonts.forEach((font,i) => {
      const n = 3+i*5, ps = '/'+(i ? 'LGRHEI':'LGRSON')+'+'+font.name
      object(n,'/Type /Font /Subtype /Type0 /BaseFont '+ps+' /Encoding /Identity-H /DescendantFonts ['+(n+1)+' 0 R] /ToUnicode '+(n+4)+' 0 R')
      object(n+1,'/Type /Font /Subtype /CIDFontType2 /BaseFont '+ps+
        ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /CIDToGIDMap /Identity /FontDescriptor '+
        (n+2)+' 0 R /DW 1000 /W [1 ['+font.widths().join(' ')+']]')
      object(n+2,'/Type /FontDescriptor /FontName '+ps+' /Flags '+(i ? 4:6)+
        ' /FontBBox [-1000 -400 2000 1400] /Ascent 900 /Descent -220 /CapHeight 700 /ItalicAngle 0 /StemV '+
        (i ? 115:80)+' /FontFile2 '+(n+3)+' 0 R')
      const ttf = font.subset()
      object(n+3,'/Length1 '+ttf.length,zlibSync(ttf))
      object(n+4,'',zlibSync(toUnicode(font)))
    })
    const states = Array.from(opacity,id => '/a'+id+' << /Type /ExtGState /ca '+number(id/1000)+' /CA '+number(id/1000)+' >>').join(' ')
    // Only the circular marker's visible pixels survive. A soft mask keeps
    // transparency. Repeated observations sharing a marker share one XObject.
    const imageRefs:string[] = []
    for (const [pixels,index] of images) {
      const {width,height,data} = pixels
      const id = 13+pages.length*2+index*2
      const rgb = new Uint8Array(width*height*3), alpha = new Uint8Array(width*height)
      for (let i=0;i<alpha.length;i++) {
        alpha[i] = data[i*4+3]
        if (!alpha[i]) continue
        rgb[3*i] = data[4*i]
        rgb[3*i+1] = data[4*i+1]
        rgb[3*i+2] = data[4*i+2]
      }
      const meta = '/Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /BitsPerComponent 8'
      object(id,meta+' /ColorSpace /DeviceRGB /SMask '+(id+1)+' 0 R',zlibSync(rgb))
      object(id+1,meta+' /ColorSpace /DeviceGray',zlibSync(alpha))
      imageRefs.push('/Marker'+index+' '+id+' 0 R')
    }
    const resources = '/Resources << /Font << /Song 3 0 R /Hei 8 0 R >> /ExtGState << '+states+' >>'+
      (imageRefs.length ? ' /XObject << '+imageRefs.join(' ')+' >>':'')+' >>'
    pages.forEach((page,index) => {
      const id = 13+index*2
      const original = index < frontCount ? pages.length-frontCount+index : index-frontCount
      const pageLinks = links.get(original)
      const annotations = pageLinks?.map(({left,top,width,height,bodyPage,bodyTop}) => {
        const rect = [left,media.height-top-height,left+width,media.height-top].map(number).join(' ')
        return '<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect ['+rect+'] /Dest ['+(13+2*(frontCount+bodyPage-1))+' 0 R /XYZ 0 '+number(media.height-Math.max(0,bodyTop-12))+' null] >>'
      })
      object(id,'/Type /Page /Parent 2 0 R /MediaBox [0 0 '+number(media.width)+' '+number(media.height)+'] '+resources+' /Contents '+(id+1)+' 0 R'+
        (annotations ? ' /Annots ['+annotations.join(' ')+']' : ''))
      object(id+1,'',page)
    })
    const start = length
    add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n')
    for (const offset of offsets.slice(1)) add(String(offset).padStart(10,'0')+' 00000 n \n')
    add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n')
    return new Blob(pieces,{ type:'application/pdf' })
  }
  return {width,text,rule,figure,finishPage,link,prependFront,file}
}
