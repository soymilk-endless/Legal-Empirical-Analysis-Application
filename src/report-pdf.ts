import { numericReportCell, numericReportColumns, reportColumnWidths, reportLines, tableRules } from './report-layout'
import { reportCell } from './empirical-report'
import type { EmpiricalReport, ReportBlock } from './empirical-report'
import type { AnalysisTable, Cell } from './research'
import { print, printReport, printWidth, typography } from './report-print'
import { loadReportFonts } from './report-font'
import { checkedFigure } from './report-vector'
import { frontPdf, type BodyPosition } from './report-front-pdf'
import { vectorDocument } from './report-vector-pdf'

const bottom = print.height - print.marginY
const height = bottom - print.marginY
const center = print.width/2
const rowLine = 14, padding = 3.5
const leading = (size:number) => size * print.lineHeight
const topGap = (size:number) => (leading(size)-size)/2 + .85*size

export async function reportPdf(input:EmpiricalReport, onPage?: (pages:number) => void, signal?:AbortSignal) {
  signal?.throwIfAborted()
  const report = printReport(input)
  const print = typography(report)
  const headingSize = (level:1|2) => level === 1 ? print.h1 : print.h2
  const page = vectorDocument(await loadReportFonts(signal))
  const targets = new Map<number,BodyPosition>()
  function mark(index:number) {
    if (report.front) targets.set(index,{ bodyPage:currentPage,bodyTop:y })
  }
  let currentPage = 1
  let y = print.marginY
  async function newPage() {
    const count = page.finishPage()
    currentPage++
    onPage?.(count)
    // Yield to the stop button both in a worker and in the main-thread fallback.
    await new Promise<void>(resolve => setTimeout(resolve,count <= 12 ? 16 : 0))
    signal?.throwIfAborted()
    y = print.marginY
  }
  async function reserve(h:number) {
    if (y+h > bottom && y > print.marginY) await newPage()
  }
  const wrap = (text:string,size:number,bold=false,width=printWidth,indent=0) =>
    reportLines(text,width,s => page.width(s,size,bold),width-indent)
  function paragraphLines(text:string,note=false) {
    const size = note ? print.note : print.body
    const indent = note ? 0 : size*print.indent
    return text.replace(/\r\n?/gu,'\n').split('\n').flatMap(p =>
      wrap(p,size,false,printWidth,indent).map((line,i) => ({line,offset:i ? 0:indent})))
  }
  function paragraphHeight(block:ReportBlock|undefined,limit=3) {
    if (block?.kind !== 'paragraph') return 0
    return Math.min(limit,paragraphLines(block.text,block.note).length)*leading(block.note ? print.note : print.body)+6
  }
  async function prose(text:string,size:number,{bold=false,note=false,after=6,centered=false}={}) {
    const lineHeight = leading(size)
    const lines = bold || centered ? wrap(text,size,bold).map(line => ({line,offset:0})) : paragraphLines(text,note)
    // Keep short paragraphs together and avoid leaving one line on either side of a break.
    const group = Math.min(lines.length,bold || lines.length <= 3 ? lines.length : 2)
    await reserve(group*lineHeight)
    for (const [index,{line,offset}] of lines.entries()) {
      await reserve((lines.length-index === 2 ? 2 : 1)*lineHeight)
      page.text(line,centered ? center:print.marginX+offset,y+topGap(size),size,bold,centered ? 'center':'left')
      y += lineHeight
    }
    y += after
  }

  function tableLayout(table:AnalysisTable,index:number) {
    const widths = reportColumnWidths(table,printWidth)
    const linesFor = (row:Cell[]) =>
      widths.map((width,i) => wrap(reportCell(row[i]),print.table,false,width-2*padding))
    const full = linesFor(table.columns)
    const header = full.map(cell => cell.length <= 6 ? cell : [...cell.slice(0,5),'…'])
    const lineCount = (cells:string[][]) => Math.max(1,...cells.map(cell => cell.length))
    const headerHeight = lineCount(header)*rowLine + padding*2
    const titleHeight = wrap(table.title,print.caption,true).length*leading(print.caption)+4
    let lead = 0
    const compact = table.rows.length <= 5
    for (const row of table.rows.slice(0,compact ? 5:2)) {
      lead += Math.min(compact ? 7:3,lineCount(linesFor(row)))*rowLine+2*padding
    }
    let reading = 0
    if (compact) {
      for (const next of report.blocks.slice(index+1,index+3)) {
        if (next.kind !== 'paragraph' || !next.note) break
        reading += paragraphHeight(next)
      }
    }
    const minimum = titleHeight+headerHeight+rowLine+2*padding
    const start = titleHeight+headerHeight+lead+10+reading
    return {widths,full,header,linesFor,lineCount,start:start <= height ? Math.max(start,minimum) : minimum}
  }

  async function drawTable(table:AnalysisTable,index:number) {
    const layout = tableLayout(table,index)
    const numeric = numericReportColumns(table)
    const rule = (size:number) => page.rule(print.marginX,y,printWidth,size)
    function row(cells:string[][],offset:number,count:number,header=false,values:Cell[]=[]) {
      if (header) rule(tableRules.outer)
      let left = print.marginX
      cells.forEach((cell,i) => {
        const right = header ? numeric[i] : numericReportCell(values[i]) || (numeric[i] && cell[0] === '—')
        const x = right ? left+layout.widths[i]-padding : left+padding
        const segment = cell.slice(offset,offset+count)
        const top = y+padding+(count-segment.length)*rowLine/2 + rowLine/2 + print.table*.35
        segment.forEach((line,k) => page.text(line,x,top+k*rowLine,print.table,false,right ? 'right':'left'))
        left += layout.widths[i]
      })
      y += count*rowLine+2*padding
      if (header) rule(tableRules.header)
    }
    const header = () => row(layout.header,0,layout.lineCount(layout.header),true)
    await reserve(layout.start)
    mark(index)
    await prose(table.title,print.caption,{bold:true,centered:true,after:4})
    header()
    for (const values of table.rows) {
      const lines = layout.linesFor(values)
      const count = layout.lineCount(lines)
      for (let start=0;start<count;) {
        const capacity = Math.floor((bottom-y-2*padding)/rowLine)
        if (capacity < Math.min(count-start,6)) {
          rule(tableRules.outer)
          await newPage()
          // Reserve enough room for the header and the next row even with
          // unusual pasted titles. Normal continuations retain the full title.
          const title = '续'+table.title
          const label = wrap(title,print.caption,true).length > 8 ? Array.from(title).slice(0,120).join('')+'…' : title
          await prose(label,print.caption,{bold:true,centered:true,after:4})
          header()
          continue
        }
        const amount = Math.min(capacity,count-start)
        row(lines,start,amount,false,values)
        start += amount
      }
    }
    rule(tableRules.outer)
    y += 10
    for (const [i,lines] of layout.full.entries()) {
      if (lines.length > 6) await prose('第 '+(i+1)+' 列完整标题　'+table.columns[i],print.note,{note:true})
    }
  }

  function chartLayout(block:Extract<ReportBlock,{kind:'chart'}>) {
    const vector = checkedFigure(block.chart.vector)
    const ratio = vector.width/vector.height
    const note = block.chart.note ? '注　'+block.chart.note : ''
    const caption = wrap(block.caption,print.caption,true).length*leading(print.caption)+11+
      (note ? paragraphLines(note,true).length*leading(print.note)+4 : 0)
    const desired = Math.min(325,printWidth/ratio)
    return { vector,ratio,desired,lead:desired*.88+caption,extra:caption,note }
  }
  // Keep the first reference and the illustration together. Long paragraphs
  // can still flow, reserving room for the table header and the last lines.
  function paragraphLead(index:number) {
    const item = report.blocks[index]
    const next = report.blocks[index+1]
    const text = paragraphHeight(item,6)
    const visual = next?.kind === 'chart' ? chartLayout(next).lead :
      next?.kind === 'table' ? tableLayout(next.table,index+1).start : 0
    return visual && text+visual <= height ? text+visual : paragraphHeight(item)
  }
  function headingLead(index:number) {
    let total = 0
    const first = report.blocks[index]
    if (first.kind !== 'heading') return 0
    const limit = index+(first.level === 1 ? 2:1)
    for (; index<limit;index++) {
      const item = report.blocks[index]
      if (item?.kind !== 'heading') break
      const size = headingSize(item.level)
      total += 10+wrap(item.text,size,true).length*leading(size)
    }
    const next = report.blocks[index]
    if (next?.kind === 'chart') return total+chartLayout(next).lead
    if (next?.kind === 'table') return total+tableLayout(next.table,index).start
    if (next?.kind === 'paragraph') {
      return total+paragraphLead(index)
    }
    return total+24
  }

  if (!report.front) await prose(report.title,print.title,{bold:true,centered:true,after:11})
  for (const [i,block] of report.blocks.entries()) {
    signal?.throwIfAborted()
    switch (block.kind) {
      case 'heading': {
        if (report.front && /^(?:参考文献|附录)/u.test(block.text) && y>print.marginY) await newPage()
        await reserve(headingLead(i))
        mark(i)
        if (y > print.marginY) y += 5
        await prose(block.text,headingSize(block.level),{bold:true,after:5})
        break
      }
      case 'paragraph':
        await reserve(paragraphLead(i))
        await prose(block.text,block.note ? print.note:print.body,{note:block.note})
        break
      case 'table':
        await drawTable(block.table,i)
        break
      case 'chart': {
        const {vector,ratio,desired,lead,extra,note} = chartLayout(block)
        await reserve(lead)
        mark(i)
        const h = Math.min(desired,Math.max(desired*.88,bottom-y-extra))
        page.figure(vector,(print.width-h*ratio)/2,y,h*ratio)
        y += h+5
        if (note) await prose(note,print.note,{note:true,after:4})
        await prose(block.caption,print.caption,{bold:true,centered:true})
        break
      }
    }
  }
  const pages = page.finishPage()
  const extra = report.front ? frontPdf(page,report,pages,targets):0
  onPage?.(pages+extra)
  signal?.throwIfAborted()
  return page.file()
}
