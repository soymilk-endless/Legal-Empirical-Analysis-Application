import { workbookFromSheets, type ExportSheet } from './xlsx-workbook'
import type { TaskReply } from './worker-task'

self.onmessage = ({ data }: MessageEvent<ExportSheet[]>) => {
  try {
    const result = workbookFromSheets(data).buffer
    self.postMessage({ result } satisfies TaskReply<ArrayBuffer>, { transfer: [result] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '无法导出工作表。' })
  }
}
