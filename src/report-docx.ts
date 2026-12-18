import { strToU8, zipSync } from 'fflate'
import { numericReportCell, numericReportColumns, reportColumnWidths, reportLines, tableRules } from './report-layout'
import { checkedFigure, figureSvg, type ReportVector } from './report-vector'
import { frontSections } from './report-publication'
import { print, printReport, printWidth, typography, twips } from './report-print'
import { reportCell } from './empirical-report'
import type { EmpiricalReport } from './empirical-report'
import type { AnalysisTable, Cell } from './research'

export const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const drawingNamespace = 'http://schemas.openxmlformats.org/drawingml/2006'
const officeRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships'
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const bodyWidth = twips(printWidth)

function xml(text: string) {
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\uD800-\uDFFF\uFFFE\uFFFF]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function paragraph(text: string, style = 'Normal', keepNext = false, newPage = false, target?:number) {
  const runs = text.split(/\r\n?|\n/).map(line => '<w:t xml:space="preserve">' + xml(line) + '</w:t>').join('<w:br/>')
  return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' + (keepNext ? '<w:keepNext/>' : '') +
    (newPage ? '<w:pageBreakBefore/>' : '') + '</w:pPr>' +
    (target === undefined ? '' : '<w:bookmarkStart w:id="'+target+'" w:name="BodyItem'+target+'"/>') +
    '<w:r>'+runs+'</w:r>' + (target === undefined ? '' : '<w:bookmarkEnd w:id="'+target+'"/>') + '</w:p>'
}

// A DOCX repeated header cannot change its caption on later pages. Make
// editable continuation tables with the original columns and explicit page
// breaks. Keep repeated headers on each piece for later edits in Word.
function pageRows(table:AnalysisTable,widths:number[]) {
  const measure = (s:string) => {
    let em = 0
    for (const char of s) em += /[0-9]/u.test(char) ? .52 : /[a-z ,.:;()\-]/u.test(char) ? .6 : 1
    return em*print.table
  }
  const rowHeight = (row:Cell[]) => 5+14*Math.max(1,...widths.map((w,i) => {
    const text = reportCell(row[i]), width = w/20-8
    if (text.length*print.table <= width && !/[\r\n]/u.test(text)) return 1
    return reportLines(text,width,measure).length
  }))
  const titleHeight = 16*Math.ceil((2+Array.from(table.title).length)*print.caption/printWidth)
  const room = print.height-2*print.marginY-titleHeight-rowHeight(table.columns)-40
  const pages:Cell[][][] = [[]]
  // Leave room for the first citation and the heading above it.
  let left = room-176
  for (const cells of table.rows) {
    const needed = rowHeight(cells)
    if (left < needed && pages.at(-1)!.length) {
      pages.push([])
      left = room
    }
    pages.at(-1)!.push(cells)
    left -= needed
  }
  // Avoid a final continuation containing a single short row.
  const last = pages.at(-1)!, before = pages.at(-2)
  if (before && before.length >= 4 && last.length === 1 && rowHeight(before.at(-1)!) <= left) {
    last.unshift(before.pop()!)
  }
  return pages
}

function tableMarkup(table: AnalysisTable, hasNote: boolean, target?:number) {
  const widths = reportColumnWidths(table, bodyWidth)
  const numeric = numericReportColumns(table)
  const line = (side: string, size: number) => size ?
    '<w:' + side + ' w:val="single" w:sz="' + (size * 8) + '" w:color="000000"/>' : '<w:' + side + ' w:val="nil"/>'
  const outer = tableRules.outer
  const inner = 0
  const borders = line('top', outer) + line('left', inner) + line('bottom', outer) +
    line('right', inner) + line('insideH', inner) + line('insideV', inner)
  const row = (cells: Cell[], header = false, keepNext = false) => '<w:tr>' +
    (header ? '<w:trPr><w:tblHeader/></w:trPr>' : cells.every(cell => String(cell ?? '').length <= 90) ? '<w:trPr><w:cantSplit/></w:trPr>' : '') +
    widths.map((columnWidth, index) => {
      const rule = header ? '<w:tcBorders>' + line('bottom', tableRules.header) + '</w:tcBorders>' : ''
      const style = header ? (numeric[index] ? 'TableHeaderNumber' : 'TableHeader') :
        (numericReportCell(cells[index]) ? 'TableNumber' : 'TableText')
      return '<w:tc><w:tcPr><w:tcW w:w="' + columnWidth + '" w:type="dxa"/>' + rule + '<w:vAlign w:val="center"/></w:tcPr>' +
        paragraph(reportCell(cells[index]), style, keepNext) + '</w:tc>'
    }).join('') + '</w:tr>'
  const columns = widths.map(columnWidth => '<w:gridCol w:w="' + columnWidth + '"/>').join('')
  const pages = pageRows(table,widths)
  return pages.map((part,index) => {
    const caption = (index ? '续' : '')+table.title
    const attachNote = hasNote && index === pages.length-1
    const records = part.map((cells,i) => row(cells,false,i < part.length-1 || attachNote)).join('')
    return paragraph(caption, 'TableTitle',false,index>0,index ? undefined:target) +
    '<w:tbl><w:tblPr><w:tblW w:w="' + bodyWidth + '" w:type="dxa"/>' +
    '<w:jc w:val="center"/><w:tblBorders>' + borders + '</w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="45" w:type="dxa"/><w:left w:w="70" w:type="dxa"/><w:bottom w:w="45" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    '<w:tblGrid>' + columns + '</w:tblGrid>' + row(table.columns, true) + records + '</w:tbl>'
  }).join('')
}

function chartMarkup(alt:string, id:number, vector:ReportVector) {
  const ratio = vector.width/vector.height
  const width = Math.round(Math.min(printWidth-1,325*ratio)*12700)
  const height = Math.round(width / ratio)
  const dimensions = ' cx="' + width + '" cy="' + height + '"'
  return '<w:p><w:pPr><w:pStyle w:val="Figure"/></w:pPr><w:r><w:drawing><wp:inline>' +
    '<wp:extent' + dimensions + '/><wp:docPr id="' + id + '" name="Figure ' + id + '" descr="' + xml(alt) + '"/>' +
    '<a:graphic><a:graphicData uri="' + drawingNamespace + '/picture"><pic:pic><pic:nvPicPr>' +
    '<pic:cNvPr id="' + id + '" name="figure-' + id + '.svg"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rIdChart' + id + '">' +
    '<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rIdChart' + id +
    '"/></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext' + dimensions + '/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
}

function runFont(heading=false) {
  return '<w:rFonts w:ascii="' + print.latin + '" w:hAnsi="' + print.latin +
    '" w:eastAsia="' + (heading ? print.hei : print.song) + '" w:cs="' + print.latin + '"/>'
}

function style(id:string,name:string,points:number,properties:string,bold=false) {
  const base = id === 'Normal' ? ' w:default="1"' : ''
  return '<w:style w:type="paragraph" w:styleId="' + id + '"' + base + '><w:name w:val="' + name + '"/>' +
    (base ? '' : '<w:basedOn w:val="Normal"/><w:next w:val="Body"/>') +
    '<w:pPr>' + properties + '</w:pPr><w:rPr>' + runFont(bold) + (bold ? '<w:b/><w:bCs/>' : '') +
    '<w:sz w:val="' + points*2 + '"/><w:szCs w:val="' + points*2 + '"/></w:rPr></w:style>'
}

const keep = '<w:keepNext/><w:keepLines/>'
const center = '<w:jc w:val="center"/>'
const right = '<w:jc w:val="right"/>'
const spacing = (before:number,after:number,line=1) => '<w:spacing w:before="' + twips(before) + '" w:after="' + twips(after) +
  '" w:line="' + Math.round(line*240) + '" w:lineRule="auto"/>'
// A fixed baseline grid prevents the platform's substitute CJK font metrics
// from turning 1.5 × the point size into a much larger line height.
const baseline = (before:number,after:number,line:number) => '<w:spacing w:before="'+twips(before)+'" w:after="'+twips(after)+
  '" w:line="'+twips(line)+'" w:lineRule="exact"/>'
const cellSpacing = baseline(0,0,14)
function documentStyles(report:EmpiricalReport) {
  const print = typography(report)
  return declaration + '<w:styles xmlns:w="' + wordNamespace + '">' +
  '<w:docDefaults><w:rPrDefault><w:rPr>' + runFont() + '<w:color w:val="000000"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/>' +
  '</w:rPr></w:rPrDefault></w:docDefaults>' +
  style('Normal','Normal',print.body,'<w:widowControl/><w:kinsoku/><w:wordWrap w:val="0"/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/>'+spacing(0,0)) +
  style('Body','Report Body',print.body,baseline(0,6,print.body*print.lineHeight)+'<w:ind w:firstLine="'+twips(print.body*print.indent)+
    '" w:firstLineChars="'+print.indent*100+'"/><w:jc w:val="both"/>') +
  style('Title','Title',print.title,keep+baseline(0,10,print.title*print.lineHeight)+center,true) +
  style('Heading1','heading 1',print.h1,keep+baseline(7,5,print.h1*print.lineHeight)+'<w:outlineLvl w:val="0"/>',true) +
  style('Heading2','heading 2',print.h2,keep+baseline(4,5,print.h2*print.lineHeight)+'<w:outlineLvl w:val="1"/>',true) +
  style('TableTitle','Table Title',print.caption,keep+baseline(4,4,print.caption*print.lineHeight)+center,true) +
  style('TableText','Table Text',print.table,cellSpacing) +
  style('TableNumber','Table Number',print.table,cellSpacing+right) +
  style('TableHeader','Table Header',print.table,'<w:keepNext/>'+cellSpacing) +
  style('TableHeaderNumber','Numeric Table Header',print.table,'<w:keepNext/>'+cellSpacing+right) +
  style('Note','Note',print.note,baseline(4,5,13.5)) +
  style('Figure','Figure',1,keep+spacing(3,2)+center) +
  style('FigureNote','Figure Note',print.note,keep+baseline(1,3,13.5)) +
  style('Caption','Caption',print.caption,'<w:keepLines/>'+baseline(0,6,print.caption*print.lineHeight)+center,true) +
  style('Folio','Page Number',print.folio,spacing(0,0)+center) +
  '</w:styles>'
}

const footer = declaration + '<w:ftr xmlns:w="'+wordNamespace+'"><w:p><w:pPr><w:pStyle w:val="Folio"/></w:pPr>' +
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>'
const section = '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="'+twips(print.width)+
  '" w:h="'+twips(print.height)+'"/><w:pgMar w:top="'+twips(print.marginY)+'" w:right="'+twips(print.marginX)+
  '" w:bottom="'+twips(print.marginY)+'" w:left="'+twips(print.marginX)+'" w:header="'+twips(print.footer)+
  '" w:footer="'+twips(print.footer)+'" w:gutter="0"/><w:pgNumType w:fmt="decimal" w:start="1"/></w:sectPr>'

// These are internal, calculated references. No user text enters a field
// instruction or bookmark name. Section breaks isolate the two folio series.
const frontSection = section.replace('rIdFooter','rIdRoman').replace('decimal','upperRoman')
const coverSection = section.replace(/<w:footerReference[^>]+\/>/u,'').replace('w:start="1"','w:start="0"')
function field(code:string) {
  return '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> '+
    code+' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'+
    '<w:r><w:t>–</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
}
function frontMarkup(report:EmpiricalReport) {
  const parts = frontSections(report)
  return parts.map((lines,i) => lines.map((line,j) => {
    const {text,bold,centered,size,before=0,after=0,right,indent=0,total,target} = line
    const refs = target !== undefined
    const last = j === lines.length-1
    const end = last && i === 0 ? coverSection : last && i === parts.length-1 ? frontSection : ''
    const properties = runFont(bold)+(bold ? '<w:b/><w:bCs/>' : '')+'<w:sz w:val="'+2*size+'"/><w:szCs w:val="'+2*size+'"/>'
    const tab = right || refs ? '<w:tabs><w:tab w:val="right" w:pos="'+bodyWidth+'"'+(refs ? ' w:leader="dot"':'')+'/></w:tabs>' : ''
    const format = '<w:pPr>'+(bold && !last ? '<w:keepNext/>' : '')+(refs ? '<w:keepLines/>':'')+
      (!j && i>1 ? '<w:pageBreakBefore/>' : '')+tab+baseline(before,after,size*print.lineHeight)+
      (indent ? '<w:ind w:left="'+twips(indent)+'"/>' : '')+(centered ? center : '')+
      '<w:rPr>'+properties+'</w:rPr>'+end+'</w:pPr>'
    const content = text.split(/\r\n?|\n/u).map(s => '<w:t xml:space="preserve">'+xml(s)+'</w:t>').join('<w:br/>')
    const tabText = right ? '<w:tab/><w:t>'+xml(right)+'</w:t>' : refs ? '<w:tab/>' : ''
    const value = total ? field('NUMPAGES \\* Arabic') : refs ? field('PAGEREF BodyItem'+target+' \\h') : ''
    return '<w:p>'+format+'<w:r><w:rPr>'+properties+'</w:rPr>'+content+tabText+'</w:r>'+value+'</w:p>'
  }).join('')).join('')
}

export function reportDocx(input: EmpiricalReport) {
  const report = printReport(input)
  const files: Record<string, Uint8Array> = {}
  const relations = ['<Relationship Id="rIdStyles" Type="' + officeRelationships + '/styles" Target="styles.xml"/>',
    '<Relationship Id="rIdFooter" Type="' + officeRelationships + '/footer" Target="footer1.xml"/>']
  let extras = ''
  if (report.front) {
    relations.push('<Relationship Id="rIdRoman" Type="'+officeRelationships+'/footer" Target="footer2.xml"/>',
      '<Relationship Id="rIdSettings" Type="'+officeRelationships+'/settings" Target="settings.xml"/>')
    files['word/footer2.xml'] = strToU8(footer.replace(' PAGE ',' PAGE \\* ROMAN ').replace('<w:t>1</w:t>','<w:t>I</w:t>'))
    files['word/settings.xml'] = strToU8(declaration+'<w:settings xmlns:w="'+wordNamespace+'"><w:updateFields w:val="true"/></w:settings>')
    extras = '<Override PartName="/word/footer2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'+
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'
  }
  let figures = 0
  const body = report.blocks.map((block,i) => {
    const next = report.blocks[i+1]
    const target = report.front ? i:undefined
    const hasNote = next?.kind === 'paragraph' && next.note === true
    switch (block.kind) {
      case 'heading': return paragraph(block.text,'Heading'+block.level,false,
        !!report.front && i>0 && /^(?:参考文献|附录)/u.test(block.text),target)
      case 'paragraph': return paragraph(block.text, block.note ? 'Note' : 'Body', next?.kind === 'table' || next?.kind === 'chart')
      case 'table': return tableMarkup(block.table, hasNote,target)
      case 'chart': {
        const vector = checkedFigure(block.chart.vector)
        const id = ++figures
        const path = 'media/figure-' + id + '.svg'
        files['word/' + path] = strToU8(figureSvg(vector,block.chart.title))
        relations.push('<Relationship Id="rIdChart' + id + '" Type="' + officeRelationships + '/image" Target="' + path + '"/>')
        const note = block.chart.note ? paragraph('注　'+block.chart.note,'FigureNote') : ''
        // Keep a short closing section with the final illustration. This
        // avoids a page containing only one or two lines of interpretation.
        const conclusion = !!report.front && next?.kind === 'heading' && /^(?:\d+\s+)?(?:结论|主要结论|结语)/u.test(next.text)
        return chartMarkup(block.chart.title, id, vector) + note + paragraph(block.caption,'Caption',conclusion,false,target)
      }
    }
  }).join('')
  files['[Content_Types].xml'] = strToU8(declaration + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="svg" ContentType="image/svg+xml"/>' +
    extras + '<Override PartName="/word/document.xml" ContentType="' + docxType + '.main+xml"/>' +
    '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
  files['_rels/.rels'] = strToU8(declaration + '<Relationships xmlns="' + packageRelationships + '">' +
    '<Relationship Id="rId1" Type="' + officeRelationships + '/officeDocument" Target="word/document.xml"/></Relationships>')
  files['word/_rels/document.xml.rels'] = strToU8(declaration + '<Relationships xmlns="' + packageRelationships + '">' + relations.join('') + '</Relationships>')
  files['word/footer1.xml'] = strToU8(footer)
  files['word/styles.xml'] = strToU8(documentStyles(report))
  files['word/document.xml'] = strToU8(declaration + '<w:document xmlns:w="' + wordNamespace + '" xmlns:r="' + officeRelationships +
    '" xmlns:wp="' + drawingNamespace + '/wordprocessingDrawing" xmlns:a="' + drawingNamespace + '/main" xmlns:pic="' + drawingNamespace + '/picture"><w:body>' +
    (report.front ? frontMarkup(report) : paragraph(report.title,'Title')) + body + section + '</w:body></w:document>')
  return new Uint8Array(zipSync(files, { level: 3 }))
}
