import Papa from 'papaparse'
import { inspectWorkbook } from './xlsx-workbook'
import { checkTableDimensions, jsonTable } from './json-table'
import { makeId, resultRows } from './research'
import type { Cell, Dataset, Result, Variable } from './research'

type DataFile = { name: string; original: ArrayBuffer }

export type FilePreview = DataFile & {
  sheetNames: string[]
  sheet: string
  rows: Cell[][]
  sourceRows?: number[]
  workbook?: ReturnType<typeof inspectWorkbook>
}

const templateName = '裁判文书导入模板.xlsx'
const maxFileBytes = 15 * 1024 * 1024
const fileReadTimeout = 12_000
const embeddedFiles = (globalThis as typeof globalThis & { workbenchFiles?: Record<string, string> }).workbenchFiles
export const caseTemplateUrl = embeddedFiles?.['templates/' + templateName] ?? `${import.meta.env.BASE_URL}templates/${encodeURIComponent(templateName)}`
export const dataFormats = {
  xlsx: { label: 'Excel', extension: '.xlsx' },
  csv: { label: 'CSV', extension: '.csv' },
  json: { label: 'JSON', extension: '.json', hint: '文件可包含一个对象、对象数组或由 records、data、rows、items 包裹的对象数组。' },
  jsonl: { label: 'JSONL', extension: '.jsonl', hint: '每个非空行是一条 JSON 对象。预览中的行号对应源文件。' },
} as const
export type DataFormat = keyof typeof dataFormats
export type TextDataFormat = Exclude<DataFormat, 'xlsx'>
export const dataFileAccept = Object.values(dataFormats).map(format => format.extension).join(',')
export const dataFileExtension = /\.(xlsx|csv|json|jsonl)$/iu
export const dataFileFormats = 'Excel、CSV、JSON 或 JSONL'

export async function readCaseTemplate(): Promise<FilePreview> {
  const response = await fetch(caseTemplateUrl, { signal: AbortSignal.timeout(fileReadTimeout) })
  if (!response.ok) throw new Error('模板读取失败，请下载 Excel 后选择本地文件导入。')
  return previewDataFile({ name: templateName, original: await response.arrayBuffer() })
}

export async function readFile(file: File, sheet = ''): Promise<FilePreview> {
  if (file.size > maxFileBytes) throw new Error('文件超过 15 MB。请先拆分为较小的数据表。')
  const original = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    const timeout = setTimeout(() => {
      reject(new Error('数据文件读取超时。请确认文件可在本机打开，再重新选择文件。'))
      reader.abort()
    }, fileReadTimeout)
    reader.onloadend = () => {
      clearTimeout(timeout)
      if (reader.result instanceof ArrayBuffer) resolve(reader.result)
      else reject(new Error('无法读取数据文件。请重新选择文件。'))
    }
    try { reader.readAsArrayBuffer(file) }
    catch (error) { clearTimeout(timeout); reject(error) }
  })
  return previewDataFile({ name: file.name, original }, sheet)
}

export async function previewDataFile(file: DataFile, sheet = ''): Promise<FilePreview> {
  if (file.original.byteLength > maxFileBytes) throw new Error('文件超过 15 MB。请先拆分为较小的数据表。')
  if (/\.csv$/i.test(file.name)) {
    const content = decodeText(file.original)
    const parsed = Papa.parse<string[]>(content, { delimiter: ',' })
    if (parsed.errors.length) throw new Error('CSV 格式有误。请检查引号和分隔符，或另存为 Excel。')
    const rows = parsed.data.map(row => row.map(cleanCell))
    return { ...file, sheetNames: [], sheet: '', rows }
  }
  if (/\.jsonl?$/iu.test(file.name)) {
    const table = jsonTable(decodeText(file.original), /\.jsonl$/iu.test(file.name))
    return { ...file, sheetNames: [], sheet: '', ...table }
  }
  if (!/\.xlsx$/i.test(file.name)) throw new Error(`请选择 ${dataFileFormats} 文件。`)
  const { default: readXlsx, readSheetNames } = await loadExcelReader()
  const bytes = file.original
  const names = await readSheetNames(bytes)
  const sheetNames = names.length > 1 && names.some(name => /^变量字典(?: \d+)?$/u.test(name)) ?
    names.filter(name => name !== inspectWorkbook(bytes, names[0]).dictionarySheet) : names
  const selection = sheet || sheetNames[0]
  if (!selection) throw new Error('Excel 文件里没有工作表。')
  const rows = (await readXlsx(bytes, { sheet: selection, trim: true })).map(row => row.map(cleanCell))
  return { ...file, sheetNames, sheet: selection, rows, workbook: inspectWorkbook(bytes, selection) }
}

async function loadExcelReader() {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([import('read-excel-file'), new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('Excel 组件加载超时。请重新选择文件，或刷新页面后再试。')), fileReadTimeout)
    })])
  } finally {
    clearTimeout(timeout)
  }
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

function cleanCell(value: unknown): Cell {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).trim() || null
}

export function importDataset(file: FilePreview, headerRow: number, unit: string): Dataset {
  if (file.sourceRows) headerRow = 0
  const headings = file.rows[headerRow]
  if (!headings?.some(value => value !== null)) throw new Error('请选择包含列标题的行。')
  const rows = file.rows.slice(headerRow + 1)
  if (rows.some(row => row.slice(headings.length).some(value => value !== null))) {
    throw new Error('有数据位于标题范围外。请为每列补上标题后重新导入。')
  }
  const records = rows.flatMap((row, index) =>
    file.sourceRows || row.some(value => value !== null) ? [{ row: file.sourceRows?.[index] ?? index + headerRow + 2, values: Object.fromEntries(
      headings.map((_, column) => [`column-${column}`, row[column] ?? null]),
    ) }] : [],
  )
  if (!records.length) throw new Error('标题之后没有可导入的数据。')
  checkTableDimensions(records.length, headings.length)
  const variables: Variable[] = headings.map((value, column) => {
    const id = `column-${column}`
    const sourceName = String(value ?? `列 ${column + 1}`)
    const present = records.map(row => row.values[id]).filter(value => value !== null)
    const numeric = present.length > 0 && present.every(value =>
      Number.isFinite(Number(value)) && !/^0\d/.test(String(value)) &&
      (!file.sourceRows || (String(value).trim() !== '' && (!Number.isInteger(Number(value)) || Number.isSafeInteger(Number(value))))),
    )
    const saved = file.workbook?.variables.find(variable => variable.id === id && variable.name === sourceName)
    return saved ?? {
      id, sourceName, name: sourceName, codes: [], missing: [],
      type: /^(案号|案件编号|文书编号|编号|id)$/i.test(sourceName) ? 'identifier' : numeric ? 'number' : 'category',
    }
  })
  const id = makeId()
  return {
    id, source: file.sheet ? file.name + ' · ' + file.sheet : file.name, unit, variables, records, sourceFileName: file.name,
    workbook: file.workbook ? {
      id, name: file.name, sheet: file.sheet, headerRow: headerRow + 1,
      protectedCells: file.workbook.protectedCells, edits: {}, dictionaryChanged: false,
    } : undefined,
  }
}

export function downloadResult(result: Result) {
  const table = [
    ['分析变量', ...result.variableNames], ['数据来源', result.source], ['数据单位', result.unit],
    ['原始数据量', result.population], ['筛选后样本', result.eligible],
    ['参与分析', result.included.length], ['因取值缺失或无效排除', result.missing],
    ['筛选规则', ...(result.rules.length ? result.rules : ['全部记录'])],
    ['运行时间（UTC）', result.createdAt], [],
    ...resultRows(result), [], ['参与分析记录的来源行号', '编号'],
    ...result.included.map(row => [row.sourceRow, row.identifier]),
  ]
  downloadCsv(`分析结果-${result.createdAt.slice(0, 10)}.csv`, table)
}

export function downloadWorksheetData(data: Dataset, format: TextDataFormat, sheetName: string) {
  const reserved = new Set(data.variables.map(variable => variable.name))
  const assigned = new Set<string>()
  const headings = data.variables.map(variable => {
    let name = variable.name
    if (assigned.has(name)) {
      let index = 2
      do { name = variable.name + '（' + index++ + '）' } while (reserved.has(name) || assigned.has(name))
    }
    assigned.add(name)
    return name
  })
  const base = [...sheetName.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').trim()].slice(0, 70).join('') || '工作表'
  const rows = data.records.map(row => data.variables.map(variable => row.values[variable.id] ?? null))
  if (format === 'csv') {
    downloadCsv(base + '.csv', [headings, ...rows])
    return
  }
  const records = rows.map(row => Object.fromEntries(headings.map((name, index) => [name, row[index]])))
  if (format === 'jsonl') {
    downloadFile(base + '.jsonl', [records.map(record => JSON.stringify(record) + '\n').join('')], 'application/x-ndjson;charset=utf-8')
  } else downloadFile(base + '.json', [JSON.stringify(records, null, 2) + '\n'], 'application/json;charset=utf-8')
}

export function downloadCsv(filename: string, table: Cell[][]) {
  downloadFile(filename, ['\uFEFF', Papa.unparse(table, { escapeFormulae: true })], 'text/csv;charset=utf-8;')
}

export function downloadFile(filename: string, contents: BlobPart[], type: string) {
  const blob = new Blob(contents, { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
