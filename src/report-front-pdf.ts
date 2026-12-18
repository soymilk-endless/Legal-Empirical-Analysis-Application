import { frontSections, roman, type FrontLine } from './report-publication'
import { print, printWidth } from './report-print'
import { reportLines } from './report-layout'
import type { EmpiricalReport } from './empirical-report'
import type { vectorDocument } from './report-vector-pdf'

type Document = ReturnType<typeof vectorDocument>
export type BodyPosition = { bodyPage:number; bodyTop:number }
type Placement = {line:FrontLine; text:string; y:number; last:boolean}
const top = print.marginY, bottom = print.height-print.marginY
const right = print.width-print.marginX

// Run after the body and before serializing font subsets. All text, including
// the linked contents and folios, remains selectable and uses the same fonts.
export function frontPdf(doc:Document, report:EmpiricalReport, bodyPages:number, targets:Map<number,BodyPosition>) {
  const pages:Placement[][] = []
  for (const [section,lines] of frontSections(report).entries()) {
    let y = top
    let placed:Placement[] = []
    pages.push(placed)
    for (const line of lines) {
      const {text,size,bold,indent=0,after=0,before=0} = line
      const width = printWidth-indent-(line.target === undefined ? 0 : 46)
      const limit = line.right && text ? width-doc.width(line.right,size)-16 : width
      const content = reportLines(text,limit,s => doc.width(s,size,bold))
      const leading = size*print.lineHeight
      const need = content.length*leading+before+(size === 16 ? 21+2*16:0)
      if (y>top && y+need > bottom && need <= bottom-top && section>0) {
        placed = []
        pages.push(placed)
        y = top
      }
      y += before
      for (const [index,value] of content.entries()) {
        if (y+leading>bottom) {
          if (!section) throw new Error('封面信息过长，请缩短题名、署名或资助信息。')
          placed = []
          pages.push(placed)
          y = top
        }
        placed.push({line,text:value,y,last:index===content.length-1})
        y += leading
      }
      y += after
    }
  }
  for (const [index,lines] of pages.entries()) {
    for (const {text,y,line,last} of lines) {
      const {centered,bold,size,indent=0,target} = line
      const x = print.marginX+indent, baseline = y+size*1.1
      const content = line.total ? line.text+(pages.length+bodyPages) : text
      doc.text(content,centered ? print.width/2 : x,baseline,size,bold,centered ? 'center':'left')
      if (!last) continue
      if (line.right) doc.text(line.right,right,baseline,size,false,'right')
      if (target !== undefined) {
        const position = targets.get(target)
        if (!position) throw new Error('未能核对正文页码，请重新生成报告。')
        const {bodyPage} = position
        const end = right-doc.width(String(bodyPage),size)-8
        for (let i=x+doc.width(text,size,bold)+7;i<end;i+=3.6) doc.rule(i,baseline-1,1,.65)
        doc.text(String(bodyPage),right,baseline,size,false,'right')
        doc.link({left:x,top:y,width:right-x,height:size*1.5,...position})
      }
    }
    doc.finishPage(index ? roman(index) : '')
  }
  doc.prependFront(bodyPages)
  return pages.length
}
