import { strToU8, zipSync } from 'fflate'
import { reportCell } from './empirical-report'
import type { EmpiricalReport } from './empirical-report'
import type { AnalysisTable, Cell } from './research'

export const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const drawingNamespace = 'http://schemas.openxmlformats.org/drawingml/2006'
const officeRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships'
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const bodyWidth = 9638

function xml(text: string) {
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\uD800-\uDFFF\uFFFE\uFFFF]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function paragraph(text: string, style = 'Normal') {
  const runs = text.split(/\r\n?|\n/).map(line => '<w:t xml:space="preserve">' + xml(line) + '</w:t>').join('<w:br/>')
  return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/></w:pPr><w:r>' + runs + '</w:r></w:p>'
}

function tableMarkup(table: AnalysisTable) {
  const width = Math.floor(bodyWidth / table.columns.length)
  const widths = table.columns.length === 2 && table.columns[0] === '项目'
    ? [Math.round(bodyWidth / 3), bodyWidth - Math.round(bodyWidth / 3)]
    : table.columns.map((_, index) => index === 0 ? width + bodyWidth % table.columns.length : width)
  const row = (cells: Cell[], header = false) => '<w:tr>' +
    (header ? '<w:trPr><w:tblHeader/></w:trPr>' : '') +
    widths.map((columnWidth, index) => {
      const fill = header ? '<w:shd w:val="clear" w:fill="EFF2F4"/>' : ''
      return '<w:tc><w:tcPr><w:tcW w:w="' + columnWidth + '" w:type="dxa"/>' + fill + '</w:tcPr>' +
        paragraph(reportCell(cells[index]), header ? 'TableHeader' : typeof cells[index] === 'number' ? 'TableNumber' : 'TableText') + '</w:tc>'
    }).join('') + '</w:tr>'
  const grid = widths.map(columnWidth => '<w:gridCol w:w="' + columnWidth + '"/>').join('')
  return paragraph(table.title, 'TableTitle') +
    '<w:tbl><w:tblPr><w:tblW w:w="' + bodyWidth + '" w:type="dxa"/>' +
    '<w:tblBorders><w:top w:val="single" w:sz="8" w:color="79848A"/><w:bottom w:val="single" w:sz="8" w:color="79848A"/><w:insideH w:val="single" w:sz="4" w:color="D8DFE2"/></w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="45" w:type="dxa"/><w:left w:w="85" w:type="dxa"/><w:bottom w:w="45" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    '<w:tblGrid>' + grid + '</w:tblGrid>' + row(table.columns, true) + table.rows.map(cells => row(cells)).join('') + '</w:tbl>'
}

function chartMarkup(alt: string, id: number, pixels: Uint8Array) {
  const png = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  if (png.byteLength < 24 || png.getUint32(0) !== 0x89504e47 || !png.getUint32(16) || !png.getUint32(20)) {
    throw new Error('报告中的图表图像损坏。')
  }
  const ratio = png.getUint32(16) / png.getUint32(20)
  const width = Math.round(Math.min(5900000, 4700000 * ratio))
  const height = Math.round(width / ratio)
  const dimensions = ' cx="' + width + '" cy="' + height + '"'
  return '<w:p><w:pPr><w:pStyle w:val="Figure"/></w:pPr><w:r><w:drawing><wp:inline>' +
    '<wp:extent' + dimensions + '/><wp:docPr id="' + id + '" name="Figure ' + id + '" descr="' + xml(alt) + '"/>' +
    '<a:graphic><a:graphicData uri="' + drawingNamespace + '/picture"><pic:pic><pic:nvPicPr>' +
    '<pic:cNvPr id="' + id + '" name="figure-' + id + '.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rIdChart' + id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext' + dimensions + '/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
}

function style(id: string, name: string, size: number, properties: string, runProperties = '', next = 'Normal') {
  const base = id === 'Normal' ? ' w:default="1"' : ''
  return '<w:style w:type="paragraph" w:styleId="' + id + '"' + base + '><w:name w:val="' + name + '"/>' +
    (base ? '' : '<w:basedOn w:val="Normal"/><w:next w:val="' + next + '"/>') +
    '<w:pPr>' + properties + '</w:pPr><w:rPr><w:sz w:val="' + size + '"/><w:szCs w:val="' + size +
    '"/>' + runProperties + '</w:rPr></w:style>'
}

const styles = declaration + '<w:styles xmlns:w="' + wordNamespace + '">' +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos" w:eastAsia="宋体"/><w:lang w:val="zh-CN" w:eastAsia="zh-CN"/><w:color w:val="000000"/></w:rPr></w:rPrDefault></w:docDefaults>' +
  style('Normal', 'Normal', 22, '<w:spacing w:after="130" w:line="322" w:lineRule="auto"/>') +
  style('Title', 'Title', 40, '<w:keepNext/><w:keepLines/><w:spacing w:after="200"/>', '<w:b/>') +
  style('Heading1', 'heading 1', 30, '<w:keepNext/><w:keepLines/><w:spacing w:before="315" w:after="105"/><w:outlineLvl w:val="0"/>', '<w:b/>') +
  style('Heading2', 'heading 2', 24, '<w:keepNext/><w:keepLines/><w:spacing w:before="200" w:after="90"/><w:outlineLvl w:val="1"/>', '<w:b/>') +
  style('TableTitle', 'Table Title', 20, '<w:keepNext/><w:keepLines/><w:spacing w:before="155" w:after="65"/>', '<w:b/>') +
  style('TableText', 'Table Text', 20, '<w:spacing w:after="0" w:line="265" w:lineRule="auto"/>') +
  style('TableNumber', 'Table Number', 20, '<w:spacing w:after="0" w:line="265" w:lineRule="auto"/><w:jc w:val="right"/>') +
  style('TableHeader', 'Table Header', 20, '<w:keepNext/><w:spacing w:after="0" w:line="265" w:lineRule="auto"/>', '<w:b/>') +
  style('Note', 'Note', 20, '<w:spacing w:before="65" w:after="100"/>', '<w:color w:val="3D4951"/>') +
  style('Figure', 'Figure', 22, '<w:keepNext/><w:spacing w:before="140" w:after="50"/><w:jc w:val="center"/>') +
  style('Caption', 'Caption', 20, '<w:keepLines/><w:spacing w:after="160"/><w:jc w:val="center"/>') +
  '</w:styles>'

export function reportDocx(report: EmpiricalReport) {
  const files: Record<string, Uint8Array> = {}
  const relations = ['<Relationship Id="rIdStyles" Type="' + officeRelationships + '/styles" Target="styles.xml"/>']
  let figures = 0
  const body = report.blocks.map(block => {
    switch (block.kind) {
      case 'heading': return paragraph(block.text, 'Heading' + block.level)
      case 'paragraph': return paragraph(block.text, block.note ? 'Note' : 'Normal')
      case 'table': return tableMarkup(block.table)
      case 'chart': {
        const prefix = 'data:image/png;base64,'
        if (!block.chart.image.startsWith(prefix)) throw new Error('报告中的图表格式无法读取。')
        const binary = atob(block.chart.image.slice(prefix.length))
        const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
        const id = ++figures
        const path = 'media/figure-' + id + '.png'
        files['word/' + path] = bytes
        relations.push('<Relationship Id="rIdChart' + id + '" Type="' + officeRelationships + '/image" Target="' + path + '"/>')
        return chartMarkup(block.chart.title, id, bytes) + paragraph(block.caption, 'Caption')
      }
    }
  }).join('')
  files['[Content_Types].xml'] = strToU8(declaration + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/>' +
    '<Override PartName="/word/document.xml" ContentType="' + docxType + '.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
  files['_rels/.rels'] = strToU8(declaration + '<Relationships xmlns="' + packageRelationships + '">' +
    '<Relationship Id="rId1" Type="' + officeRelationships + '/officeDocument" Target="word/document.xml"/></Relationships>')
  files['word/_rels/document.xml.rels'] = strToU8(declaration + '<Relationships xmlns="' + packageRelationships + '">' + relations.join('') + '</Relationships>')
  files['word/styles.xml'] = strToU8(styles)
  files['word/document.xml'] = strToU8(declaration + '<w:document xmlns:w="' + wordNamespace + '" xmlns:r="' + officeRelationships +
    '" xmlns:wp="' + drawingNamespace + '/wordprocessingDrawing" xmlns:a="' + drawingNamespace + '/main" xmlns:pic="' + drawingNamespace + '/picture"><w:body>' +
    paragraph(report.title, 'Title') + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>')
  return new Uint8Array(zipSync(files, { level: 3 }))
}
