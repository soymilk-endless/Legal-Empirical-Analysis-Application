import Papa from 'papaparse'
import { jsonTable } from './json-table'
import type { Cell } from './research'

type DataFile = { name: string; original: ArrayBuffer }
export type TextTable = { rows: Cell[][]; sourceRows?: number[]; rowNumbers?: number[]; separator?: string }

export function textTable(file: DataFile, separator?: string): TextTable {
  return /\.jsonl?$/iu.test(file.name) ? jsonTable(decodeText(file.original), /\.jsonl$/iu.test(file.name)) : delimitedTable(file, separator)
}

function delimitedTable(file: DataFile, selected?: string) {
  const content = decodeText(file.original)
  const separator = selected ?? (/\.tsv$/iu.test(file.name) ? '\t' : Papa.parse<string[]>(content.slice(0, 65536), {
    preview: 25, delimitersToGuess: [',', '\t', ';'], skipEmptyLines: 'greedy',
  }).meta.delimiter)
  if (![',', ';', '\t'].includes(separator)) throw new Error('请选择逗号、制表符或分号作为分隔符。')
  const rows: Cell[][] = []
  const rowNumbers: number[] = []
  let rowNumber = 1, offset = 0, cells = 0
  Papa.parse<string[]>(content, {
    delimiter: separator,
    step({ data, errors, meta }) {
      if (errors.length) throw new Error('第 ' + rowNumber + ' 行格式有误，请检查引号和分隔符。')
      if (data.length > 100 || rows.length > 50_020 || cells + data.length > 502_000) {
        throw new Error('每张表最多可导入 50,000 行、100 列与 500,000 个单元格。')
      }
      const values = data.map(cleanCell)
      if (values.some(v => v !== null)) {
        rowNumbers.push(rowNumber)
        rows.push(values)
        cells += values.length
      }
      for (; offset < meta.cursor; offset++) {
        if (content[offset] === '\n' || content[offset] === '\r' && content[offset + 1] !== '\n') rowNumber++
      }
    },
  })
  return { rows, rowNumbers, separator }
}

export function decodeText(buffer: ArrayBuffer | Uint8Array) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}

export function cleanCell(value: unknown): Cell {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).trim() || null
}

// Pasted cells keep the original text, including quoted line breaks and empty
// fields. Bound the matrix during parsing, before the grid or the entry form
// receives a large object. Reserve one row for headers and one for a final EOL.
export function parseClipboard(text: string): string[][] {
  if (text.length > 12_000_000) throw new Error('剪贴板内容过大，请拆分后粘贴。')
  if (!text.includes('\t') && !text.includes('\n') && !text.includes('\r') && !text.startsWith('"')) return [[text]]
  const rows: string[][] = []
  let cells = 0
  Papa.parse<string[]>(text, {
    delimiter: '\t', skipEmptyLines: false, fastMode: false,
    step({ data, errors }) {
      if (errors.some(error => error.code === 'MissingQuotes' || error.code === 'InvalidQuotes')) throw new Error('剪贴板中的表格引号不完整。')
      cells += data.length
      if (data.length > 100 || rows.length >= 50_002 || cells > 500_101) {
        throw new Error('每张表最多可导入 50,000 行、100 列与 500,000 个单元格。')
      }
      rows.push(data)
    },
  })
  if (/[\r\n]$/u.test(text) && rows.at(-1)?.length === 1 && rows.at(-1)?.[0] === '') rows.pop()
  return rows.length ? rows : [['']]
}
