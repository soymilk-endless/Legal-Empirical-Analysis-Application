import { searchFont } from './pdf-search-font'

// The page image preserves platform typography. A positioned, non-painting
// text layer mirrors the text actually drawn, including headers repeated on
// later pages. Never derive its content from the underlying project.
export type PdfLine = { text: string; x: number; baseline: number; width: number; size: number }
type Glyph = { code: string; width: number }
type ObjectWriter = (dictionary: string, data?: Uint8Array<ArrayBuffer>) => void

function hex(code: number) {
  return code.toString(16).padStart(4, '0')
}

function unicode(s: string) {
  const first = s.charCodeAt(0)
  if (s.length === 2) return hex(first) + hex(s.charCodeAt(1))
  return hex(first >= 0xd800 && first <= 0xdfff ? 0xfffd : first)
}

// Estimate intra-line positions. The final scale uses the measured line width.
function advance(c: string) {
  if (/[.,:;'|!ilI ]/u.test(c)) return 280
  if (/[MW@]/u.test(c)) return 850
  return c.charCodeAt(0) < 0x2e80 ? 555 : 1000
}

const number = (value: number) => value.toFixed(3)

export function pdfTextLayer(first: number) {
  const fonts: Map<string, Glyph>[] = []
  function content(lines: PdfLine[], height: number) {
    if (!lines.length) return ''
    const commands = ['BT', '3 Tr']
    for (const { text, x, baseline, width, size } of lines) {
      if (!text || !width || size <= 0) continue
      let font = fonts.at(-1)
      if (!font || font.size + text.length > 65535) {
        font = new Map()
        fonts.push(font)
      }
      let encoded = '', units = 0
      for (const char of text) {
        let glyph = font.get(char)
        if (!glyph) {
          glyph = { code: hex(font.size + 1), width: advance(char) }
          font.set(char, glyph)
        }
        units += glyph.width
        encoded += glyph.code
      }
      const scale = width * 100000 / (size * units)
      commands.push(`/Search${fonts.length} ${number(size)} Tf ${number(scale)} Tz`,
        `1 0 0 1 ${number(x)} ${number(height - baseline)} Tm <${encoded}> Tj`)
    }
    return commands.join('\n') + '\nET\n'
  }

  function resources() {
    if (!fonts.length) return ''
    const refs = fonts.map((_, i) => `/Search${i + 1} ${first + i * 6} 0 R`)
    return '/Font << ' + refs.join(' ') + ' >>'
  }

  function write(object: ObjectWriter) {
    for (const [i, font] of fonts.entries()) {
      const id = first + i * 6
      const name = '/WorkbenchSearch'
      const widths: number[] = []
      const entries: string[] = []
      for (const [char, glyph] of font) {
        widths.push(glyph.width)
        entries.push(`<${glyph.code}> <${unicode(char)}>`)
      }
      const map = [
        '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
        '/CMapName /Workbench-UCS def', '/CMapType 2 def',
        '1 begincodespacerange', '<0000> <ffff>', 'endcodespacerange',
      ]
      for (let j = 0; j < entries.length; j += 100) {
        const chunk = entries.slice(j, j + 100)
        map.push(chunk.length + ' beginbfchar', ...chunk, 'endbfchar')
      }
      map.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end', '')
      const data = new TextEncoder().encode(map.join('\n'))
      object(`<< /Type /Font /Subtype /Type0 /BaseFont ${name} /Encoding /Identity-H /DescendantFonts [${id + 1} 0 R] /ToUnicode ${id + 3} 0 R >>`)
      object(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${id + 2} 0 R /CIDToGIDMap ${id + 4} 0 R /DW 1000 /W [1 [${widths.join(" ")}]] >>`)
      object(`<< /Type /FontDescriptor /FontName ${name} /Flags 4 /FontBBox [0 -160 1000 840] /ItalicAngle 0 /Ascent 840 /Descent -160 /CapHeight 750 /StemV 80 /FontFile2 ${id + 5} 0 R >>`)
      object('<< /Length ' + data.length + ' >>', data)
      // Map every CID to a real, blank glyph. Core Graphics can then use the
      // precise widths and Unicode map without looking for a system font.
      const ids = new Uint8Array((font.size + 1) * 2)
      for (let i = 3; i < ids.length; i += 2) ids[i] = 1
      object('<< /Length ' + ids.length + ' >>', ids)
      const bytes = searchFont()
      object('<< /Length ' + bytes.length + ' /Length1 ' + bytes.length + ' >>', bytes)
    }
  }
  return { content, resources, write }
}
