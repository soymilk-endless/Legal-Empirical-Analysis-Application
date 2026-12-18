import { digest } from './byte-digest'
import { measure } from './cell-number'
import { dataFileExtension, downloadFile, previewDataFile } from './files'
import { getSourceSnapshot, saveSourceDigest, saveSourceSnapshot } from './storage'
import { buildWorkbook, sheetForExport, workbookFilename } from './workbook-export'
import { excelColumn, rebuildWorkbook, workbookMime } from './xlsx-workbook'
import type { Cell, Dataset, RecordRow, Variable } from './research'
import type { WorkbookReference } from './xlsx-workbook'

type BrowserHandle = {
  getFile(): Promise<File>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  createWritable(): Promise<{ write(body: BlobPart): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>
}
type NativeInvocation = <T>(command: string, args?: object | Uint8Array, options?: { headers: Record<string, string> }) => Promise<T>
interface WorkbookWindow extends Window {
  showOpenFilePicker?: (options: object) => Promise<BrowserHandle[]>
  __TAURI_INTERNALS__?: { invoke: NativeInvocation }
}

export type WorkbookConnection = {
  name: string
  read(): Promise<ArrayBuffer>
  write(bytes: Uint8Array<ArrayBuffer>, expected: string): Promise<void>
}
const connections = new Map<string, WorkbookConnection>()
const queues = new Map<string, Promise<boolean>>()
const hashedOriginals = new Map<string, Promise<string>>()

export function writableWorkbookAvailable() {
  const api = window as WorkbookWindow
  return !!(api.showOpenFilePicker || api.__TAURI_INTERNALS__?.invoke)
}

async function originalDigest(id: string, bytes: ArrayBuffer) {
  let hash = hashedOriginals.get(id)
  if (!hash) {
    hash = digest(bytes)
    hashedOriginals.set(id, hash)
  }
  return hash
}

export async function pickWritableWorkbook(): Promise<WorkbookConnection | undefined> {
  const api = window as WorkbookWindow
  if (api.__TAURI_INTERNALS__?.invoke) {
    const invoke = api.__TAURI_INTERNALS__.invoke
    const selected = await invoke<{ token: string; name: string } | null>('choose_workbook')
    if (!selected) return
    return {
      name: selected.name,
      async read() {
        const bytes = await invoke<ArrayBuffer | Uint8Array | number[]>('read_workbook', { token: selected.token })
        if (bytes instanceof ArrayBuffer) return bytes
        return new Uint8Array(bytes).buffer
      },
      async write(bytes, expected) {
        await invoke('write_workbook', bytes, { headers: { 'x-workbook-token': selected.token, 'x-workbook-digest': expected } })
      },
    }
  }
  if (!api.showOpenFilePicker) throw new Error('当前浏览器可下载同步副本。请使用桌面版或支持文件写入的 Chromium 浏览器关联原表。')
  try {
    const [handle] = await api.showOpenFilePicker({ multiple: false, types: [{
      description: 'Excel 工作簿', accept: { [workbookMime]: ['.xlsx'] },
    }] })
    if (!handle) return
    if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('需要 Excel 文件的写入权限才能同步原表。')
    const file = await handle.getFile()
    return {
      name: file.name,
      async read() { return (await handle.getFile()).arrayBuffer() },
      async write(bytes, expected) {
        const writer = await handle.createWritable()
        try {
          if (await digest(await (await handle.getFile()).arrayBuffer()) !== expected) {
            throw new Error('原 Excel 已被其他程序修改。可以下载当前项目的 Excel 副本。')
          }
          await writer.write(bytes)
          await writer.close()
        } catch (error) {
          await writer.abort().catch(() => {})
          throw error
        }
      },
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    throw error
  }
}

export function connectImportedWorkbook(data: Dataset, connection?: WorkbookConnection) {
  if (data.workbook && connection) connections.set(data.workbook.id, connection)
}

export function coerceCell(value: string, variable: Variable, original: Cell): Cell {
  if (value.trim() === '') return null
  if (variable.type === 'number' && !variable.missing.includes(value.trim())) {
    if (!Number.isFinite(measure(value))) throw new Error('请输入有效数值。长编号请使用编号或分类类型。')
    return Number(value)
  }
  if (typeof original === 'number' && variable.type === 'category' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(value) &&
    Number.isFinite(measure(value))) return Number(value)
  if (value.length > 32_767) throw new Error('单元格最多可保存 32,767 个字符。')
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) throw new Error('单元格含有 Excel 不支持的控制字符。')
  return value
}

export type WorksheetEdit = { row: number; variableId: string; value: Cell }
export type WorksheetChange = { data: Dataset; before: WorksheetEdit[]; after: WorksheetEdit[] }

export function editDataCell(data: Dataset, row: number, variable: Variable, value: string): Dataset {
  return editDataCells(data, [{ row, variableId: variable.id, value }]).data
}

export function editDataCells(data: Dataset, input: WorksheetEdit[], restore = false): WorksheetChange {
  const rows = new Map(data.records.map(row => [row.row, row]))
  const columns = new Map(data.variables.map((variable, index) => [variable.id, { variable, index }]))
  const locked = new Set(data.workbook?.protectedCells)
  const changes = new Map<number, RecordRow>()
  const before: WorksheetEdit[] = []
  const after: WorksheetEdit[] = []
  const workbookEdits = data.workbook ? { ...data.workbook.edits } : undefined
  const legacy = !data.detached && !data.workbook && /\.xlsx · /iu.test(data.source)
  const legacyEdits = legacy ? { ...data.legacyExcelEdits } : undefined
  for (const { row, variableId, value } of input) {
    const column = columns.get(variableId)
    const record = rows.get(row)
    if (!record || !column) throw new Error('该单元格已找不到。')
    const address = excelColumn(column.index) + row
    const current = (changes.get(row) ?? record).values[variableId] ?? null
    if (!restore && String(value ?? '') === String(current ?? '')) continue
    let parsed: Cell
    try { parsed = restore ? value : coerceCell(String(value ?? ''), column.variable, current) }
    catch (issue) { throw new Error(address + '：' + (issue instanceof Error ? issue.message : '单元格内容无效。')) }
    if (parsed === current) continue
    if (locked.has(address)) throw new Error(address + ' 含有 Excel 公式。可编辑公式引用的原始数据。')
    const next = changes.get(row) ?? { ...record, values: { ...record.values } }
    next.values[variableId] = parsed
    changes.set(row, next)
    before.push({ row, variableId, value: current })
    after.push({ row, variableId, value: parsed })
    if (workbookEdits) workbookEdits[address] = parsed
    if (legacyEdits) legacyEdits[address] = { before: legacyEdits[address] ? legacyEdits[address].before : current, value: parsed }
  }
  if (!changes.size) return { data, before, after }
  return {
    data: { ...data, revision: (data.revision ?? 0) + 1,
      records: data.records.map(row => changes.get(row.row) ?? row),
      workbook: data.workbook && workbookEdits ? { ...data.workbook, edits: workbookEdits } : undefined,
      legacyExcelEdits: legacyEdits ?? data.legacyExcelEdits },
    before, after,
  }
}

export function editVariable(data: Dataset, variable: Variable): Dataset {
  const column = data.variables.findIndex(item => item.id === variable.id)
  const original = data.variables[column]
  if (!original) throw new Error('该变量已找不到。')
  if (!variable.name.trim()) throw new Error('请输入变量名称。')
  if (data.variables.some(item => item.id !== variable.id && item.name.trim().toLowerCase() === variable.name.trim().toLowerCase())) {
    throw new Error('同一张表中的变量名称不能重复。')
  }
  const metadata = [JSON.stringify(variable.missing), JSON.stringify(variable.codes)]
  if (metadata.some(text => text.length > 32_767)) throw new Error('变量的缺失代码或取值标签超过 Excel 单元格容量。')
  if (JSON.stringify(original) === JSON.stringify(variable)) return data
  const reference = data.workbook
  const address = reference ? excelColumn(column) + reference.headerRow : ''
  if (reference && variable.name !== original.name && reference.protectedCells.includes(address)) {
    throw new Error('该列标题包含 Excel 公式。')
  }
  const workbook = reference && {
    ...reference, dictionaryChanged: true,
    edits: variable.name !== original.name ? { ...reference.edits, [address]: variable.name } : reference.edits,
  }
  return { ...data, revision: (data.revision ?? 0) + 1, workbook,
    variables: data.variables.map(item => item.id === variable.id ? variable : item) }
}

export async function attachWorkbook(data: Dataset, connection: WorkbookConnection): Promise<Dataset> {
  const current = await connection.read()
  if (data.workbook) {
    const reference = data.workbook
    const snapshot = await getSourceSnapshot(reference.id)
    if (!snapshot) throw new Error('此项目的原始 Excel 快照已丢失。')
    const hash = await digest(current)
    const expected = await originalDigest(reference.id, snapshot.original)
    if (hash !== expected && hash !== snapshot.digest) {
      throw new Error('所选 Excel 与该项目最近一次导入或同步的版本不同。可下载项目中的 Excel 副本。')
    }
    if (snapshot.digest && hash === expected && hash !== snapshot.digest) {
      await saveSourceDigest(reference.id)
    }
    connections.set(reference.id, connection)
    return data
  }

  const name = connection.name
  if (!data.source.startsWith(name + ' · ') || data.variables.some((variable, index) => variable.id !== 'column-' + index)) {
    throw new Error('请选择用于导入该项目的原始 Excel 工作簿。')
  }
  const sheet = data.source.slice(name.length + 3)
  const preview = await previewDataFile({ name, original: current }, sheet)
  const candidateHeaders = preview.rows.slice(0, Math.min(20, data.records[0]?.row - 1))
    .flatMap((row, index) => data.variables.every((v, i) => [v.name, v.sourceName].includes(String(row[i] ?? ('列 ' + (i + 1))))) ? [index] : [])
  if (candidateHeaders.length !== 1 || data.records.some(row => !preview.rows[row.row - 1])) {
    throw new Error('原表标题或来源行与该项目不一致。')
  }
  const protectedCells = preview.workbook?.protectedCells ?? []
  const headerRow = candidateHeaders[0] + 1
  const reference: WorkbookReference = { id: data.id, name, sheet, headerRow, protectedCells, dictionaryChanged: true, edits: {} }
  function compare(column: number, row: number, value: Cell) {
    const address = excelColumn(column) + row
    if (value !== (preview.rows[row - 1][column] ?? null) && !protectedCells.includes(address)) reference.edits[address] = value
  }
  data.variables.forEach((variable, index) => {
    if (String(preview.rows[headerRow - 1][index] ?? ('列 ' + (index + 1))) !== variable.name) compare(index, headerRow, variable.name)
  })
  for (const row of data.records) {
    for (const [column, variable] of data.variables.entries()) {
      const address = excelColumn(column) + row.row
      const original = preview.rows[row.row - 1][column] ?? null
      const local = row.values[variable.id] ?? null
      if (local === original) continue
      const edit = data.legacyExcelEdits?.[address]
      if (!edit || edit.before !== original) throw new Error('原 Excel 的 ' + address + ' 与项目来源数据不同，请核对原表版本。')
      if (protectedCells.includes(address)) throw new Error('原 Excel 的 ' + address + ' 包含公式，无法覆盖。')
      reference.edits[address] = edit.value
    }
  }
  await saveSourceSnapshot({ id: data.id, original: current })
  connections.set(reference.id, connection)
  return { ...data, workbook: reference, legacyExcelEdits: undefined }
}

export function hasWorkbookConnection(data: Dataset) {
  return !!data.workbook && connections.has(data.workbook.id)
}

export async function syncWorkbook(data: Dataset) {
  const reference = data.workbook
  if (!reference || !connections.has(reference.id)) return false
  const pending = queues.get(reference.id) ?? Promise.resolve(false)
  const write = pending.catch(() => false).then(async () => {
    const connection = connections.get(reference.id)
    if (!connection) return false
    if (!reference.dictionaryChanged && !Object.keys(reference.edits).length) return true
    const snapshot = await getSourceSnapshot(reference.id)
    if (!snapshot) throw new Error('找不到工作簿快照。')
    const operation = async () => {
      const current = await digest(await connection.read())
      const expected = snapshot.digest ?? await originalDigest(reference.id, snapshot.original)
      const revised = rebuildWorkbook(snapshot.original, data, reference)
      const next = await digest(revised.buffer)
      if (current !== next) {
        if (current !== expected) throw new Error('原 Excel 已被其他程序修改。项目更改已保存在本机，可下载 Excel 副本。')
        await connection.write(revised, current)
      }
      return saveSourceDigest(reference.id, next)
    }
    return navigator.locks ? navigator.locks.request('workbench-xlsx:' + reference.id, operation) : operation()
  })
  queues.set(reference.id, write)
  try { return await write } finally { if (queues.get(reference.id) === write) queues.delete(reference.id) }
}

export async function downloadWorkbook(data: Dataset) {
  const reference = data.workbook
  let bytes = reference ? (await getSourceSnapshot(reference.id))?.original : undefined
  if (reference && !bytes) throw new Error('无法读取 Excel 快照。')
  if (reference && bytes && (reference.dictionaryChanged || Object.keys(reference.edits).length)) {
    bytes = rebuildWorkbook(bytes, data, reference).buffer
  }
  if (!bytes) bytes = await buildWorkbook([sheetForExport(data, data.alias || '数据')])
  const name = workbookFilename(data.alias || (data.sourceFileName ?? reference?.name)?.replace(dataFileExtension, '') || '研究数据', !!data.synthetic)
  downloadFile(name + '-已编辑.xlsx', [bytes], workbookMime)
}

export async function downloadSourceBackup(data: Dataset) {
  const name = data.sourceFileName ?? data.workbook?.name
  const snapshot = name && await getSourceSnapshot(data.workbook?.id ?? data.id)
  if (!snapshot) throw new Error('无法读取这份导入备份。')
  const mime = /\.jsonl$/iu.test(name) ? 'application/jsonl' : /\.json$/iu.test(name) ? 'application/json'
    : /\.tsv$/iu.test(name) ? 'text/tab-separated-values' : /\.csv$/iu.test(name) ? 'text/csv' : workbookMime
  downloadFile(name.replace(dataFileExtension, '-导入备份.$1'), [snapshot.original], mime)
}
