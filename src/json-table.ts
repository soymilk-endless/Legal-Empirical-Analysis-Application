import type { Cell } from './research'

type JsonRecord = Record<string, unknown>
const isRecord = (value: unknown): value is JsonRecord => !!value && typeof value === 'object' && !Array.isArray(value)
const containerFields = ['records', 'data', 'rows', 'items']
const numberMessage = '含有超出安全精度的数字。请用双引号保存长编号或高精度值。'

export function checkTableDimensions(rows: number, columns: number) {
  if (rows > 50_000 || columns > 100 || rows * columns > 500_000) {
    throw new Error('每张表最多可导入 50,000 行、100 列与 500,000 个单元格。')
  }
}

function parseJson(text: string, location: string): unknown {
  let unsafe = false
  let result: unknown
  try {
    result = JSON.parse(text, (_key, value: unknown) => {
      if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) unsafe = true
      return value
    })
  } catch { throw new Error(`${location}的 JSON 格式有误，请检查引号、逗号和括号。`) }
  if (unsafe) throw new Error(location + numberMessage)
  return result
}

function recordsFromJson(text: string) {
  const parsed = parseJson(text, '文件')
  if (Array.isArray(parsed)) return parsed as unknown[]
  if (!isRecord(parsed)) throw new Error('JSON 须包含对象或对象数组。')
  const wrapped = containerFields.flatMap(key => {
    const value = parsed[key]
    return Array.isArray(value) && value.every(isRecord) ? [value] : []
  })
  if (wrapped.length > 1) throw new Error('JSON 中有多个记录数组，请将要导入的数组单独保存。')
  return wrapped[0] ?? [parsed]
}

function cellValue(value: unknown): Cell {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' || typeof value === 'string') return value
  return JSON.stringify(value)
}

export function jsonTable(content: string, lineDelimited: boolean): { rows: Cell[][]; sourceRows: number[] } {
  const records: { value: JsonRecord; source: number }[] = []
  const fields = new Set<string>()
  function add(value: unknown, source: number) {
    if (!isRecord(value)) throw new Error(lineDelimited ? `第 ${source} 行须是一个 JSON 对象。` : `第 ${source} 条记录须是一个 JSON 对象。`)
    for (const field of Object.keys(value)) fields.add(field)
    records.push({ value, source })
    checkTableDimensions(records.length, fields.size)
  }
  if (lineDelimited) {
    content.split(/\r\n|\n|\r/u).forEach((line, index) => {
      if (line.trim()) add(parseJson(line, `第 ${index + 1} 行`), index + 1)
    })
  } else recordsFromJson(content).forEach((value, index) => add(value, index + 1))
  if (!records.length) throw new Error('文件中没有可导入的记录。')
  if (!fields.size) throw new Error('文件中的记录没有可显示的字段。')
  const headings = [...fields]
  return {
    rows: [headings, ...records.map(({ value }) => headings.map(field => Object.hasOwn(value, field) ? cellValue(value[field]) : null))],
    sourceRows: records.map(record => record.source),
  }
}
