import type { EmpiricalReport, ReportBlock } from './empirical-report'

// GB/T 7713.3—2014, 5.1–5.3 and informative table E.1 (technical report).
// GB/T 7713.2—2022, 5.2, 5.4–5.5 and informative table B.1 (paper excerpt).
// Points: 二号 22, 小二 18, 小四 12, 五号 10.5, 小五 9. Margins, leading,
// indentation and the rule widths form the application's print template.
const mm = (n:number) => 72*n/25.4
export const print = {
  width:mm(210), height:mm(297), marginX:mm(25), marginY:mm(25), footer:mm(12.5),
  title:22, h1:10.5, h2:10.5, body:10.5, table:9, caption:10.5, note:9, folio:10.5,
  lineHeight:1.5, indent:2, latin:'Times New Roman', song:'宋体', hei:'黑体',
} as const
const paper = { ...print,title:18,h1:12,caption:9 } as const
export const typography = (report:EmpiricalReport) => report.academic ? paper : print
export const printWidth = print.width - print.marginX*2
export const twips = (points:number) => Math.round(points*20)
const frontOrEnd = /^(?:摘要|关键词|参考文献|致谢|目次|目录|前言|引言前说明|Abstract|Keywords|Contents)$|^附录/iu
const existingHeading = /^(?:\d+(?:\.\d+)*[.．、\s]|第[一二三四五六七八九十\d]+[章篇节]|[一二三四五六七八九十]+、|[（(][一二三四五六七八九十\d]+[）)])/u

// Numbers belong to logical tables, including any consecutive panels. Move
// the computed interpretation to the first reference, keeping notes below
// the whole table. Never deduce an interpretation from presentation strings.
export function printReport(report:EmpiricalReport):EmpiricalReport {
  let top = 0, sub = 0, figure = 0, table = 0
  const blocks:ReportBlock[] = []
  const source = report.blocks
  function refer(id:string,reading:string) {
    const prev = blocks.at(-1)
    if (prev?.kind === 'paragraph' && (prev.text === reading ||
      (reading.endsWith('见'+id+'。') && new RegExp(id+'(?![0-9])','u').test(prev.text)))) return
    blocks.push({kind:'paragraph',text:reading})
  }
  for (let i=0;i<source.length;i++) {
    const block = source[i]
    if (block.kind === 'heading') {
      if (frontOrEnd.test(block.text.trim())) { blocks.push(block); continue }
      const section = block.level === 1 || !top
      if (section) { top++; sub = 0 } else sub++
      const number = section ? String(top) : top + '.' + sub
      blocks.push({ ...block, text:existingHeading.test(block.text) ? block.text : number + '　' + block.text })
    } else if (block.kind === 'table') {
      const match = block.table.title.match(/^表\s*(\d+)\s*/u)
      table = match ? Number(match[1]) : table+1
      const id = '表 ' + table
      const label = block.table.title.slice(match?.[0].length ?? 0) || '统计结果'
      const parts:ReportBlock[] = [{kind:'table',table:{ ...block.table,title:id+'　'+label }}]
      for (let next=source[i+1];match && next?.kind === 'table' && next.table.title.startsWith(id+'　');next=source[i+1]) {
        parts.push(next)
        i++
      }
      const note = source[i+1]
      const hasNote = note?.kind === 'paragraph' && note.note && /^注[　：]/u.test(note.text)
      const after = source[i+(hasNote ? 2:1)]
      if (after?.kind === 'paragraph' && (after.text.startsWith(id+'显示，') || after.text.startsWith(id+'所列 '))) {
        refer(id,after.text)
        blocks.push(...parts)
        if (hasNote) blocks.push(note)
        i += hasNote ? 2:1
      } else {
        refer(id,label.replace(/（1\/\d+）$/u,'')+'见'+id+'。')
        blocks.push(...parts)
      }
    } else if (block.kind === 'chart') {
      const id = '图 ' + ++figure
      const caption = (block.caption || block.chart.title).replace(/^图\s*\d+\s*/u,'')
      const reading = block.chart.reading ? id+'显示，'+block.chart.reading : block.chart.title+'见'+id+'。'
      refer(id,reading)
      blocks.push({...block,caption:id+'　'+caption})
      const next = source[i+1]
      if (next?.kind === 'paragraph' && next.text === reading) i++
    } else blocks.push(block)
  }
  return { ...report,blocks,tableStyle:'three-line' }
}
