import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url&no-inline'

const cmaps = import.meta.glob<string>('../node_modules/pdfjs-dist/cmaps/*.bcmap', {
  query: '?url&no-inline', import: 'default', eager: true,
})
class LocalCMapReader {
  async fetch({ name }: { name: string }) {
    const url = cmaps[`../node_modules/pdfjs-dist/cmaps/${name}.bcmap`]
    if (!url) throw new Error('PDF 使用了未提供的字符映射。')
    const response = await fetch(url)
    if (!response.ok) throw new Error('PDF 字符映射读取失败。')
    return { cMapData: new Uint8Array(await response.arrayBuffer()), isCompressed: true }
  }
}

export async function readPdf(buffer: ArrayBuffer) {
  GlobalWorkerOptions.workerSrc = workerUrl
  const loading = getDocument({
    data: new Uint8Array(buffer),
    CMapReaderFactory: LocalCMapReader,
    useWorkerFetch: false,
    useWasm: false,
    isEvalSupported: false,
    disableFontFace: true,
  })
  try {
    const pdf = await loading.promise
    const pages: string[] = []
    const empty: number[] = []
    const parts: { start: number; kind: 'page'; number: number }[] = []
    let total = 0
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index)
      const { items } = await page.getTextContent()
      const chunks: string[] = []
      let previous: number | undefined
      for (const item of items) {
        if (!('str' in item)) continue
        const baseline = item.transform[5]
        if (previous !== undefined && Math.abs(previous - baseline) > 2 && chunks.at(-1) !== '\n') chunks.push('\n')
        chunks.push(item.str)
        if (item.hasEOL) chunks.push('\n')
        previous = baseline
      }
      const text = chunks.join('')
      if (!/[\p{Script=Han}A-Za-z0-9]/u.test(text)) empty.push(index)
      parts.push({ start: total, kind: 'page', number: index })
      total += text.length + 1
      if (total > 1_000_000) throw new Error('提取文本超过 100 万字符，请先分割文书。')
      pages.push(text)
      page.cleanup()
    }
    if (empty.length === pages.length) throw new Error('未读到 PDF 文本层，请先通过 OCR 生成带文本层的 PDF。')
    const issues = empty.length ? [`${empty.length} 页无可提取文本，请检查是否含扫描页`] : []
    return { text: pages.join('\n'), issues, parts }
  } finally {
    await loading.destroy()
  }
}
