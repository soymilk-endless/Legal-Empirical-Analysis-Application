import { docxType, reportDocx } from './report-docx'
import { reportPdf } from './report-pdf'
import type { ReportJob } from './report-download'
import type { TaskReply } from './worker-task'
import { mountFonts, type OfflineFonts } from './offline-assets'

// The optional offline font blobs come from the same HTML file.
self.onmessage = async ({ data: { report, format, offlineFonts } }: MessageEvent<ReportJob & { offlineFonts?: OfflineFonts }>) => {
  try {
    if (format === 'docx') {
      self.postMessage({ result: new Blob([reportDocx(report)], { type: docxType }) } satisfies TaskReply<Blob>)
      return
    }
    if (offlineFonts) mountFonts(offlineFonts)
    const result = await reportPdf(report, progress => self.postMessage({ progress }))
    self.postMessage({ result } satisfies TaskReply<Blob>)
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '无法生成报告。' })
  }
}
