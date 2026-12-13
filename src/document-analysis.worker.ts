import { analyzeDocument } from './document-analysis'
import type { SourceDocument } from './document-batch'

self.onmessage = ({ data }: MessageEvent<{ source: SourceDocument; includeText: boolean }>) => {
  try {
    self.postMessage(analyzeDocument(data.source, data.includeText))
  } catch {
    self.postMessage(null)
  }
}
