import { parseClipboard, textTable } from './text-table'

self.onmessage = (event: MessageEvent<{ file: Parameters<typeof textTable>[0]; separator?: string } | { text: string }>) => {
  try {
    self.postMessage({ result: 'text' in event.data ? parseClipboard(event.data.text) : textTable(event.data.file, event.data.separator) })
  } catch (problem) {
    self.postMessage({ error: problem instanceof Error ? problem.message : '无法解析数据表。' })
  }
}
