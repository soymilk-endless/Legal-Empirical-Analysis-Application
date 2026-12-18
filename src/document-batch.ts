import { invoke } from '@tauri-apps/api/core'
import { decodeText } from './files'
import { documentFileLimit, supportsLegacyWord } from './document-formats'
import type { Judgment } from './judgment-rules'
import { analyzeDocument, type DocumentAnalysis } from './document-analysis'
import type { SourcePart } from './criminal-judgment'
import { makeId } from './research'
import type { Cell, Dataset, Variable } from './research'

const textLimit = 1_000_000
const wordNamespaces = [
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]
const wordPart = 'word/document.xml'

export type ProcessedDocument = {
  number: number
  judgment: Judgment
}
export type SourceDocument = { text: string; issues: string[]; parts: SourcePart[] }

export async function readDocumentBytes(file: File) {
  if (!file.size) throw new Error('文件内容为空。')
  if (file.size > documentFileLimit) throw new Error('文件超过 40 MB，请先分割。')
  return file.arrayBuffer()
}

export async function readSourceDocument(file: File, bytes: ArrayBuffer): Promise<SourceDocument> {
  const source = await readDocument(bytes, file.name.split('.').at(-1)?.toLowerCase())
  if (source.text.length > textLimit) throw new Error('提取文本超过 100 万字符，请先分割文书。')
  if (!/[\p{Script=Han}A-Za-z0-9]/u.test(source.text)) throw new Error('文件中未读到可量化的正文。')
  return source
}

export function documentError(error: unknown) {
  return error instanceof Error && /[\u4e00-\u9fff]/u.test(error.message)
    ? error.message : '文件无法读取。请检查格式、文件完整性或 PDF 密码。'
}

export function documentAnalyzer() {
  let worker: Worker | undefined
  return {
    analyze(source: SourceDocument, includeText = false): Promise<DocumentAnalysis> {
      try {
        worker ??= new Worker(new URL('./document-analysis.worker.ts', import.meta.url), { type: 'module' })
      } catch {
        return Promise.resolve(analyzeDocument(source, includeText))
      }
      return new Promise((resolve, reject) => {
        const active = worker!
        active.onmessage = ({ data }: MessageEvent<DocumentAnalysis | null>) => {
          if (data) resolve(data)
          else reject(new Error('文书规则提取失败，请重试。'))
        }
        active.onerror = () => {
          active.terminate()
          worker = undefined
          try { resolve(analyzeDocument(source, includeText)) } catch (error) { reject(error) }
        }
        active.postMessage({ source, includeText })
      })
    },
    close() { worker?.terminate(); worker = undefined },
  }
}

async function readDocument(bytes: ArrayBuffer, extension: string | undefined): Promise<SourceDocument> {
  if (extension === 'txt' || extension === 'md' || extension === 'markdown') {
    const text = decodeText(bytes)
    if (text.includes('\u0000') || (text.match(/\uFFFD/g)?.length ?? 0) > text.length / 30) {
      throw new Error('文本编码无法识别，请另存为 UTF-8 后重试。')
    }
    return { text: extension === 'txt' ? text : markdownText(text), issues: [], parts: [] }
  }
  if (extension === 'docx') return readWord(bytes)
  if (extension === 'doc') {
    if (!supportsLegacyWord()) throw new Error('请将旧版 Word 文件另存为 DOCX 后导入。')
    try {
      const text = await invoke<string>('read_legacy_word', bytes)
      return { text, issues: [], parts: [] }
    } catch (error) {
      throw new Error(typeof error === 'string' ? error : '旧版 Word 文件无法读取，请另存为 DOCX 后重试。')
    }
  }
  if (extension === 'pdf') {
    const { readPdf } = await import('./pdf-text')
    return readPdf(bytes)
  }
  throw new Error('请选择 PDF、Word、Markdown 或 TXT 文书。')
}

function markdownText(text: string) {
  return text
    .replace(/^[ \t]{0,3}(?:\x60{3,}|~{3,})[^\r\n]*$/gm, '')
    .replace(/^[ \t]{0,3}(?:>[ \t]?)+/gm, '')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+([^\r\n]*?)(?:[ \t]+#+)?[ \t]*$/gm, '$1')
    .replace(/\*\*([^*\r\n]+)\*\*|__([^_\r\n]+)__/g, (_, stars, underscores) => stars ?? underscores)
}

async function readWord(bytes: ArrayBuffer) {
  const { unzipSync } = await import('fflate')
  const files = unzipSync(new Uint8Array(bytes), { filter: entry => {
    if (entry.name !== wordPart) return false
    if (entry.originalSize > 12 * 1024 * 1024) throw new Error('Word 正文 XML 过大，请先分割文书。')
    return true
  } })
  if (!files[wordPart]) throw new Error('未找到 Word 正文，请选择有效的 DOCX 文件。')
  const xml = new DOMParser().parseFromString(decodeText(files[wordPart]), 'application/xml')
  if (xml.getElementsByTagName('parsererror').length) throw new Error('Word 正文格式有误，请另存后重试。')
  const namespace = xml.documentElement.namespaceURI
  if (!namespace || !wordNamespaces.includes(namespace)) throw new Error('Word 正文格式无法识别。')
  const paragraphs = [...xml.getElementsByTagNameNS(namespace, 'p')]
  let offset = 0
  const parts: SourcePart[] = []
  const lines = paragraphs.map((paragraph, index) => {
    const text = [...paragraph.getElementsByTagNameNS(namespace, '*')].map(element => {
      if (element.localName === 't') return element.textContent ?? ''
      if (element.localName === 'tab' || element.localName === 'br') return ' '
      return ''
    }).join('')
    parts.push({ start: offset, kind: 'paragraph', number: index + 1 })
    offset += text.length + 1
    return text
  })
  return { text: lines.join('\n'), issues: [], parts }
}

export const documentNumber = (number: number) => `W${String(number).padStart(4, '0')}`

export const documentColumns: [string, string, Variable['type'], (judgment?: Judgment) => Cell][] = [
  ['document', '编号', 'identifier', () => null],
  ['title', '标题', 'category', judgment => (judgment?.extract?.title ?? judgment?.documentType) || null],
  ['court', '审理法院', 'category', judgment => judgment?.court || null],
  ['date', '审理时间', 'category', judgment => judgment?.extract?.date || null],
  ['cause', '案由', 'category', judgment => judgment?.cause || null],
  ['evidence', '证据清单', 'category', judgment => judgment?.extract?.evidence || null],
  ['facts', '本院查明', 'category', judgment => judgment?.extract?.facts || null],
  ['reasoning', '本院认为', 'category', judgment => judgment?.extract?.reasoning || null],
  ['order', '裁判结果', 'category', judgment => judgment?.extract?.order || null],
]

export function documentValues(number: number, judgment?: Judgment): Cell[] {
  return documentColumns.map(([id, , , read]) => id === 'document' ? documentNumber(number) : read(judgment))
}

export function batchDataset(documents: ProcessedDocument[] = []): Dataset {
  return {
    id: makeId(), detached: true,
    source: '裁判文书批处理',
    unit: '文书',
    variables: documentColumns.map(([id, name, type]) => ({ id, sourceName: name, name, type, codes: [], missing: [] })),
    records: documents.map((document, index) => documentRecord(document, index + 2)),
  }
}

export function documentRecord(document: ProcessedDocument, row: number) {
  const values = documentValues(document.number, document.judgment)
  return { row, values: Object.fromEntries(documentColumns.map(([id], index) => [id, values[index]])) }
}
