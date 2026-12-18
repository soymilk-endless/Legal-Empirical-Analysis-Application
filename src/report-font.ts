import { unzlibSync } from 'fflate'

// These two local WOFFs are built by scripts/make-report-fonts.py. In
// particular they have 1000 units per em and no composite glyph references.
// Never parse a font from a document, worksheet, network model or user input.
const view = (bytes:Uint8Array) => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
const align = (n:number) => (n+3) & ~3
function checksum(data:Uint8Array) {
  let sum = 0
  for (let i=0;i<data.length;i+=4) sum = (sum + ((data[i]<<24) | (data[i+1]<<16) | (data[i+2]<<8) | data[i+3])) >>> 0
  return sum
}
function trueType(tables:Record<string,Uint8Array>) {
  const tags = Object.keys(tables).sort()
  const length = tags.reduce((n,tag) => n+align(tables[tag].length),12+tags.length*16)
  const bytes = new Uint8Array(length), header = view(bytes)
  const power = Math.floor(Math.log2(tags.length))
  header.setUint32(0,0x10000)
  header.setUint16(4,tags.length)
  header.setUint16(6,16*(2**power))
  header.setUint16(8,power)
  header.setUint16(10,16*(tags.length-2**power))
  let offset = 12+tags.length*16, adjustment = 0
  tags.forEach((tag,i) => {
    const entry = 12+i*16, table = tables[tag]
    bytes.set(new TextEncoder().encode(tag),entry)
    header.setUint32(entry+4,checksum(table))
    header.setUint32(entry+8,offset)
    header.setUint32(entry+12,table.length)
    bytes.set(table,offset)
    if (tag === 'head') adjustment = offset+8
    offset += align(table.length)
  })
  header.setUint32(adjustment,(0xb1b0afba-checksum(bytes)) >>> 0)
  return bytes
}

// The embedded TrueType font uses the same glyph indices as the PDF CIDs.
// Include a Unicode cmap for readers that don't consult the CID map.
function characterMap(characters:Map<number,number>) {
  const sorted = Array.from(characters).sort(([a],[b]) => a-b)
  const bytes = new Uint8Array(28+12*sorted.length), data = view(bytes)
  data.setUint16(2,1)
  data.setUint16(4,3)
  data.setUint16(6,10)
  data.setUint32(8,12)
  data.setUint16(12,12)
  data.setUint32(16,bytes.length-12)
  data.setUint32(24,sorted.length)
  sorted.forEach(([code,gid],index) => {
    data.setUint32(28+index*12,code)
    data.setUint32(32+index*12,code)
    data.setUint32(36+index*12,gid)
  })
  return bytes
}

export function reportFont(buffer:ArrayBuffer, name:string) {
  const directory = new DataView(buffer)
  if (directory.getUint32(0) !== 0x774f4646) throw new Error('报告字体文件损坏，请更新或重新安装应用。')
  const tables:Record<string,Uint8Array> = {}
  for (let i=0;i<directory.getUint16(12);i++) {
    const entry = 44+20*i
    const tag = new TextDecoder().decode(new Uint8Array(buffer,entry,4))
    const data = new Uint8Array(buffer,directory.getUint32(entry+4),directory.getUint32(entry+8))
    tables[tag] = data.length < directory.getUint32(entry+12) ? unzlibSync(data) : data
  }
  const cmap = view(tables.cmap), codes = new Map<number,number>()
  for (let i=0;i<cmap.getUint16(2);i++) {
    const base = cmap.getUint32(8+i*8)
    if (cmap.getUint16(base) !== 12) continue
    for (let j=0;j<cmap.getUint32(base+12);j++) {
      const p = base+16+12*j
      const first = cmap.getUint32(p), last = cmap.getUint32(p+4), start = cmap.getUint32(p+8)
      for (let c=first;c<=last;c++) codes.set(c,start+c-first)
    }
    break
  }
  if (!codes.size || view(tables.head).getUint16(18) !== 1000) throw new Error('报告字体版本不匹配。')
  const hmtx = view(tables.hmtx), loca = view(tables.loca)
  const longMetrics = view(tables.hhea).getUint16(34), longOffsets = view(tables.head).getInt16(50) === 1
  const offset = (gid:number) => longOffsets ? loca.getUint32(4*gid) : loca.getUint16(2*gid)*2
  const advance = (gid:number) => hmtx.getUint16(4*Math.min(gid,longMetrics-1))
  const bearing = (gid:number) => hmtx.getInt16(gid < longMetrics ? 4*gid+2 : 4*longMetrics+2*(gid-longMetrics))

  const glyphs = [0], characters = new Map<number,number>()
  function encode(text:string) {
    let hex = ''
    for (const ch of text) {
      const code = ch.codePointAt(0)!
      let cid = characters.get(code)
      if (!cid) {
        const gid = codes.get(code)
        if (!gid) throw new Error('本地 PDF 字体缺少字符「'+ch+'」(U+'+code.toString(16).toUpperCase()+')。可先导出 Word 保留原文。')
        cid = glyphs.length
        glyphs.push(gid)
        characters.set(code,cid)
      }
      hex += cid.toString(16).padStart(4,'0')
    }
    return hex
  }
  function subset() {
    const glyf = new Uint8Array(glyphs.reduce((n,gid) => n+align(offset(gid+1)-offset(gid)),0))
    const locations = new Uint8Array(4*(glyphs.length+1)), metrics = new Uint8Array(4*glyphs.length)
    const loc = view(locations), horizontal = view(metrics)
    let start = 0
    glyphs.forEach((gid,i) => {
      const outline = tables.glyf.subarray(offset(gid),offset(gid+1))
      if (outline.length && view(outline).getInt16(0) < 0) throw new Error('报告字体存在未展开的复合字形。')
      glyf.set(outline,start)
      start += align(outline.length)
      loc.setUint32((i+1)*4,start)
      horizontal.setUint16(i*4,advance(gid))
      horizontal.setInt16(i*4+2,bearing(gid))
    })
    const head = tables.head.slice(), maxp = tables.maxp.slice(), hhea = tables.hhea.slice()
    view(head).setUint32(8,0)
    view(head).setInt16(50,1)
    view(maxp).setUint16(4,glyphs.length)
    view(hhea).setUint16(34,glyphs.length)
    return trueType({head,maxp,hhea,glyf,loca:locations,hmtx:metrics,cmap:characterMap(characters),
      name:tables.name,post:tables.post,'OS/2':tables['OS/2']})
  }
  return { name,characters,encode,subset,has:(code:number) => codes.has(code),
    widths:() => glyphs.slice(1).map(advance),width:(code:number) => advance(codes.get(code) ?? 0) }
}

export type ReportFont = ReturnType<typeof reportFont>

export async function loadReportFonts(signal?:AbortSignal) {
  const read = async (url:URL,name:string) => {
    const response = await fetch(url,{signal})
    if (!response.ok) throw new Error('无法读取随应用安装的报告字体。')
    const buffer = await response.arrayBuffer()
    signal?.throwIfAborted()
    return reportFont(buffer,name)
  }
  return Promise.all([
    read(new URL('./print-song.woff',import.meta.url),'LegalResearchSong'),
    read(new URL('./print-hei.woff',import.meta.url),'LegalResearchHei'),
  ])
}
