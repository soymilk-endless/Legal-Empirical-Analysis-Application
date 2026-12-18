import type { ChartPainter } from './chart-drawing'
import { loadReportFonts } from './report-font'
import { recordPlot } from './report-vector'
import { vectorDocument } from './report-vector-pdf'

// Retain the displayed viewport (CSS pixels at 96 dpi). A standalone chart
// has no A4 margins, figure number or footer.
export async function chartVectorPdf(paint:ChartPainter,width:number,height:number) {
  const metrics = document.createElement('canvas').getContext('2d')
  if (!metrics || !(width>0 && height>0)) throw new Error('无法生成图表。')
  const drawing = recordPlot(paint,metrics,width,height)
  const paper = {width:width*.75,height:height*.75}
  const doc = vectorDocument(await loadReportFonts(),paper)
  doc.figure(drawing,0,0,paper.width)
  doc.finishPage('')
  return doc.file()
}
