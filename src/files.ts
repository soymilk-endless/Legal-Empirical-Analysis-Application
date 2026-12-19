import { workerTask } from './worker-task'
import { templateFiles as embeddedFiles } from './offline-assets'
import Papa from 'papaparse'
import { likelyNumber } from './cell-number'
import { inspectWorkbook } from './xlsx-workbook'
import { checkTableDimensions } from './json-table'
import { cleanCell, textTable, type TextTable } from './text-table'
export { decodeText } from './text-table'
import { makeId, resultRows } from './research'
import type { Cell, Dataset, Result, Variable } from './research'

type DataFile = { name: string; original: ArrayBuffer }

export type FilePreview = DataFile & {
  sheetNames: string[]
  sheet: string
  rows: Cell[][]
  sourceRows?: number[]
  rowNumbers?: number[]
  separator?: string
  workbook?: ReturnType<typeof inspectWorkbook>
}

export const templateName = '裁判文书导入模板.xlsx'
const maxFileBytes = 15 * 1024 * 1024
const fileReadTimeout = 12_000
export const caseTemplateUrl = embeddedFiles?.['templates/' + templateName] ?? `${import.meta.env.BASE_URL}templates/${encodeURIComponent(templateName)}`
export const dataFormats = {
  xlsx: { label: 'Excel', extension: '.xlsx' },
  csv: { label: 'CSV', extension: '.csv' },
  json: { label: 'JSON', extension: '.json', hint: '文件可包含一个对象、对象数组或由 records、data、rows、items 包裹的对象数组。' },
  jsonl: { label: 'JSONL', extension: '.jsonl', hint: '每个非空行是一条 JSON 对象。预览中的行号对应源文件。' },
} as const
export type DataFormat = keyof typeof dataFormats
export type TextDataFormat = Exclude<DataFormat, 'xlsx'>
export const dataFileAccept = [...Object.values(dataFormats).map(format => format.extension), '.tsv'].join(',')
export const dataFileExtension = /\.(xlsx|csv|tsv|json|jsonl)$/iu
export const dataFileFormats = 'Excel、CSV、TSV、JSON 或 JSONL'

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

export async function previewDataFile(file: DataFile, sheet = '', separator?: string): Promise<FilePreview> {
  if (file.original.byteLength > maxFileBytes) throw new Error('文件超过 15 MB。请先拆分为较小的数据表。')
  if (/\.(csv|tsv|json|jsonl)$/iu.test(file.name)) {
    const source = { name: file.name, original: file.original }
    const table = source.original.byteLength >= 256 * 1024 && typeof Worker !== 'undefined'
      ? await loadTextTable(source, separator) : textTable(source, separator)
    return { ...source, sheetNames: [], sheet: '', ...table }
  }
  if (!/\.xlsx$/i.test(file.name)) throw new Error(`请选择 ${dataFileFormats} 文件。`)
  const { default: readXlsx, readSheetNames } = await loadExcelReader()
  const bytes = file.original
  const names = await readSheetNames(bytes)
  const firstInspection = names.length > 1 && names.some(name => /^变量字典(?: \d+)?$/u.test(name))
    ? inspectWorkbook(bytes, names[0]) : undefined
  const sheetNames = firstInspection?.dictionarySheet ? names.filter(name => name !== firstInspection.dictionarySheet) : names
  const selection = sheet || sheetNames[0]
  if (!selection) throw new Error('Excel 文件里没有工作表。')
  const rows = (await readXlsx(bytes, { sheet: selection, trim: true })).map(row => row.map(cleanCell))
  return { ...file, sheetNames, sheet: selection, rows, workbook: selection === names[0] && firstInspection || inspectWorkbook(bytes, selection) }
}

// Keep the original ArrayBuffer on the main thread for the byte-for-byte import backup.
// Only text parsing goes to a worker. Native Excel parsing needs the DOM.
async function loadTextTable(file: DataFile, separator?: string): Promise<TextTable> {
  return workerTask(() => new Worker(new URL('./text-table.worker.ts', import.meta.url), { type: 'module' }),
    () => ({ file, separator }), () => textTable(file, separator))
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

export function inferColumnType(name: string, numeric: boolean): Variable['type'] {
  return /^(案号|案件编号|文书编号|编号|id)$/i.test(name) ? 'identifier' : numeric ? 'number' : 'category'
}

export function importDataset(file: FilePreview, headerRow: number, unit: string): Dataset {
  if (file.sourceRows) headerRow = 0
  const headings = file.rows[headerRow]
  if (!headings?.some(value => value !== null)) throw new Error('请选择包含列标题的行。')
  const rows = file.rows.slice(headerRow + 1)
  if (rows.some(row => row.slice(headings.length).some(value => value !== null))) {
    throw new Error('有数据位于标题范围外。请为每列补上标题后重新导入。')
  }
  const count = file.sourceRows ? rows.length : rows.reduce((n, row) => n + Number(row.some(v => v !== null)), 0)
  checkTableDimensions(count, headings.length)
  const keys = headings.map((_, col) => 'column-' + col)
  const records = rows.flatMap((row, index) =>
    file.sourceRows || row.some(value => value !== null) ? [{
      row: file.sourceRows?.[index] ?? file.rowNumbers?.[index + headerRow + 1] ?? index + headerRow + 2,
      values: Object.fromEntries(keys.map((id, column) => [id, row[column] ?? null])),
    }] : [],
  )
  if (!records.length) throw new Error('标题之后没有可导入的数据。')
  const labels = headings.map((value, index) => String(value ?? '').trim() || '列 ' + (index + 1))
  const reserved = new Set(labels.map(name => name.toLowerCase()))
  const assigned = new Set<string>()
  const variables: Variable[] = headings.map((value, column) => {
    const id = keys[column]
    const sourceName = labels[column]
    let name = sourceName, suffix = 2
    if (assigned.has(name.toLowerCase())) {
      do { name = sourceName + '（' + suffix++ + '）' } while (assigned.has(name.toLowerCase()) || reserved.has(name.toLowerCase()))
    }
    assigned.add(name.toLowerCase())
    const saved = file.workbook?.variables.find(variable => variable.id === id && variable.name === sourceName)
    if (saved) return { ...saved, name }
    let numeric = false
    for (const row of records) {
      const observed = row.values[id]
      if (observed === null || !String(observed).trim()) continue
      numeric = likelyNumber(observed)
      if (!numeric) break
    }
    return {
      id, sourceName, name, codes: [], missing: [],
      type: inferColumnType(sourceName, numeric),
    }
  })
  const id = makeId()
  return {
    id, source: file.sheet ? file.name + ' · ' + file.sheet : file.name, unit, variables, records, sourceFileName: file.name,
    synthetic: file.workbook?.synthetic || undefined,
    workbook: file.workbook ? {
      id, name: file.name, sheet: file.sheet, headerRow: headerRow + 1,
      protectedCells: file.workbook.protectedCells, edits: {}, dictionaryChanged: false,
    } : undefined,
  }
}

export type ImportTypes = Record<string, Variable['type']>
export function importWithTypes(data: Dataset, unit: string, overrides: ImportTypes): Dataset {
  const variables = data.variables.map(v => overrides[v.id] && overrides[v.id] !== v.type ? { ...v, type: overrides[v.id] } : v)
  const changed = variables.some((v, i) => v !== data.variables[i])
  return { ...data, unit, variables, workbook: changed && data.workbook ? { ...data.workbook, dictionaryChanged: true } : data.workbook }
}

export function downloadResult(result: Result) {
  const table = [
    ...(result.synthetic ? [['数据性质', '模拟数据，仅用于演示']] : []),
    ['分析变量', ...result.variableNames], ['数据来源', result.source], ['数据单位', result.unit],
    ['原始数据量', result.population], ['筛选后样本', result.eligible],
    ['参与分析', result.included.length], ['因取值缺失或无效排除', result.missing],
    ['筛选规则', ...(result.rules.length ? result.rules : ['全部记录'])],
    ...(result.preparation?.map(note => ['任务缺失处理', note]) ?? []),
    ['运行时间（UTC）', result.createdAt], [],
    ...resultRows(result), [], ['参与分析记录的来源行号', '编号'],
    ...result.included.map(row => [row.sourceRow, row.identifier]),
  ]
  downloadCsv(`${result.synthetic ? '模拟数据-' : ''}分析结果-${result.createdAt.slice(0, 10)}.csv`, table)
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
  const base = (data.synthetic && !sheetName.includes('模拟数据') ? '模拟数据-' : '') + ([...sheetName.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').trim()].slice(0, 70).join('') || '工作表')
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
  anchor.hidden = true
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
