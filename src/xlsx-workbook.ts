import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { Cell, Dataset, Variable } from './research'

export const workbookMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const officeRels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRels = 'http://schemas.openxmlformats.org/package/2006/relationships'
const mainNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const contentNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types'
const dictionaryTitle = '变量字典'
const dictionaryMarker = '法学实证分析变量字典 v1'
const workbookPath = 'xl/workbook.xml'
const relsPath = 'xl/_rels/workbook.xml.rels'
type Parts = Record<string, Uint8Array>
type DictionaryRow = { sheet: string; column: number; variable: Variable }

export type WorkbookReference = {
  id: string
  name: string
  sheet: string
  headerRow: number
  protectedCells: string[]
  edits: Record<string, Cell>
  dictionaryChanged: boolean
}

export function excelColumn(index: number) {
  let value = ''
  for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26)) {
    value = String.fromCharCode(65 + (column - 1) % 26) + value
  }
  return value
}

const columnOf = (reference: string) => [...reference.match(/^[A-Z]+/u)![0]]
  .reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1

const xml = (value: string) => value.replace(/[&<>"']/gu, match =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[match]!,
)
const children = (element: Element | Document, name: string) =>
  [...element.getElementsByTagNameNS('*', name)]
const child = (element: Element, name: string) => [...element.children].find(node => node.localName === name)
const serialization = (doc: Document) => strToU8(new XMLSerializer().serializeToString(doc))

function documentFor(parts: Parts, path: string) {
  const bytes = parts[path]
  if (!bytes) throw new Error('Excel 工作簿结构不完整。')
  const document = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
  if (children(document, 'parsererror').length) throw new Error('Excel 工作簿结构无法解析。')
  return document
}

function unpack(bytes: ArrayBuffer) {
  let expanded = 0
  return unzipSync(new Uint8Array(bytes), { filter: entry => {
    expanded += entry.originalSize
    if (expanded > 160 * 1024 * 1024) throw new Error('Excel 解压后超过 160 MB。')
    return true
  } })
}

function packagePath(target: string, owner = workbookPath) {
  const tokens: string[] = []
  for (const piece of (target.startsWith('/') ? target.slice(1) : owner.slice(0, owner.lastIndexOf('/') + 1) + target).split('/')) {
    if (piece === '..') tokens.pop()
    else if (piece !== '.' && piece) tokens.push(piece)
  }
  return tokens.join('/')
}

function relatedParts(parts: Parts, part: string, kind: string) {
  const slash = part.lastIndexOf('/')
  const path = part.slice(0, slash + 1) + '_rels/' + part.slice(slash + 1) + '.rels'
  if (!parts[path]) return []
  return children(documentFor(parts, path), 'Relationship')
    .filter(link => link.getAttribute('Type')?.endsWith('/' + kind) && link.getAttribute('TargetMode') !== 'External')
    .map(link => packagePath(link.getAttribute('Target') ?? '', part))
}

function book(parts: Parts) {
  const workbook = documentFor(parts, workbookPath)
  const relationships = documentFor(parts, relsPath)
  const targets = new Map(children(relationships, 'Relationship')
    .filter(item => item.getAttribute('TargetMode') !== 'External' && item.getAttribute('Type')?.endsWith('/worksheet'))
    .map(item => [item.getAttribute('Id'), packagePath(item.getAttribute('Target') ?? '')]))
  const sheets = children(workbook, 'sheet').map(element => {
    const rel = [...element.attributes].find(attribute => attribute.localName === 'id' && attribute.namespaceURI)
    return { element, name: element.getAttribute('name') ?? '', path: targets.get(rel?.value ?? null) }
  })
  return { workbook, relationships, sheets }
}

function readDictionary(parts: Parts, sheets: ReturnType<typeof book>['sheets']) {
  for (const sheet of sheets) {
    if (!sheet.path || !/^变量字典(?: \d+)?$/u.test(sheet.name)) continue
    const doc = documentFor(parts, sheet.path)
    let shared: string[] | undefined
    const value = (cell: Element) => {
      if (cell.getAttribute('t') === 'inlineStr') return children(cell, 't').map(t => t.textContent).join('')
      const stored = child(cell, 'v')?.textContent ?? ''
      if (cell.getAttribute('t') !== 's') return stored
      if (!shared && parts['xl/sharedStrings.xml']) {
        shared = children(documentFor(parts, 'xl/sharedStrings.xml'), 'si')
          .map(item => children(item, 't').map(t => t.textContent).join(''))
      }
      return shared?.[Number(stored)] ?? ''
    }
    const rows = children(doc, 'row')
    if (!rows[0]?.children[0] || value(rows[0].children[0]) !== dictionaryMarker) continue
    const records = rows.slice(2).flatMap(row => {
      const cells: string[] = []
      for (const cell of [...row.children]) {
        const address = cell.getAttribute('r')
        if (address && /^[A-Z]+[1-9]\d*$/u.test(address)) cells[columnOf(address)] = value(cell)
      }
      const [source, index, sourceName, name, type, missing, codes] = cells
      if (!source || !/^\d+$/u.test(index ?? '') || !name || !['number', 'category', 'identifier'].includes(type)) return []
      try {
        const missingValues = JSON.parse(missing)
        const labels = JSON.parse(codes)
        if (!Array.isArray(missingValues) || !missingValues.every(x => typeof x === 'string') || !Array.isArray(labels) ||
          !labels.every(x => x && typeof x.value === 'string' && typeof x.label === 'string')) return []
        const column = Number(index)
        return [{ sheet: source, column, variable: { id: 'column-' + column, sourceName, name,
          type: type as Variable['type'], missing: missingValues, codes: labels } }]
      } catch { return [] }
    })
    return { sheet, records }
  }
  return { sheet: undefined, records: [] as DictionaryRow[] }
}

export function inspectWorkbook(bytes: ArrayBuffer, sheetName: string) {
  const parts = unpack(bytes)
  const { sheets } = book(parts)
  const selected = sheets.find(sheet => sheet.name === sheetName)
  if (!selected?.path) throw new Error('无法定位对应的 Excel 工作表。')
  const document = documentFor(parts, selected.path)
  const dictionary = readDictionary(parts, sheets)
  const protectedCells = children(document, 'c').filter(cell => child(cell, 'f'))
    .map(cell => cell.getAttribute('r')).filter((address): address is string => !!address)
  return {
    variables: dictionary.records.filter(row => row.sheet === sheetName).map(row => row.variable),
    dictionarySheet: dictionary.sheet?.name,
    protectedCells,
  }
}

function standaloneCell(value: Cell, address: string) {
  if (value === null) return ''
  if (typeof value === 'number') return '<c r="' + address + '"><v>' + value + '</v></c>'
  return '<c r="' + address + '" t="inlineStr"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>'
}

function sheetXml(rows: Cell[][], namespace = mainNamespace, layout = '') {
  return '<worksheet xmlns="' + namespace + '">' + layout + '<sheetData>' + rows.map((row, index) =>
    '<row r="' + (index + 1) + '">' + row.map((value, column) => standaloneCell(value, excelColumn(column) + (index + 1))).join('') +
      '</row>',
  ).join('') + '</sheetData></worksheet>'
}

function dictionaryXml(records: DictionaryRow[], namespace = mainNamespace) {
  const layout = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews><cols>' + [19, 21, 24, 24, 13, 24, 43].map((width, index) =>
    '<col min="' + (index + 1) + '" max="' + (index + 1) + '" width="' + width + '" customWidth="1"/>',
  ).join('') + '</cols>'
  return sheetXml([
    [dictionaryMarker],
    ['数据表', '列索引（从零起算）', '原字段', '变量名称', '类型', '缺失值代码（JSON）', '取值标签（JSON）'],
    ...records.map(({ sheet, column, variable }) => [
      sheet, column, variable.sourceName, variable.name, variable.type,
      JSON.stringify(variable.missing), JSON.stringify(variable.codes),
    ]),
  ], namespace, layout)
}

function appendDictionary(parts: Parts, source: ReturnType<typeof book>) {
  const { workbook, relationships, sheets } = source
  let name = dictionaryTitle
  for (let number = 2; sheets.some(sheet => sheet.name.toLowerCase() === name.toLowerCase()); number++) name = dictionaryTitle + ' ' + number
  let path = 'xl/worksheets/workbench-dictionary.xml'
  for (let number = 2; parts[path]; number++) path = 'xl/worksheets/workbench-dictionary-' + number + '.xml'
  const links = children(relationships, 'Relationship')
  let relationshipId = 'rIdWorkbench'
  for (let number = 2; links.some(link => link.getAttribute('Id') === relationshipId); number++) relationshipId = 'rIdWorkbench' + number
  const rel = relationships.createElementNS(packageRels, 'Relationship')
  rel.setAttribute('Id', relationshipId)
  rel.setAttribute('Target', path.slice(3))
  const relNamespace = links.find(link => link.getAttribute('Type')?.endsWith('/worksheet'))?.getAttribute('Type')?.replace(/\/worksheet$/u, '') ?? officeRels
  rel.setAttribute('Type', relNamespace + '/worksheet')
  relationships.documentElement.append(rel)

  const entry = workbook.createElementNS(workbook.documentElement.namespaceURI, 'sheet')
  entry.setAttribute('name', name)
  const ids = sheets.map(sheet => Number(sheet.element.getAttribute('sheetId')) || 0)
  entry.setAttribute('sheetId', String(Math.max(0, ...ids) + 1))
  entry.setAttributeNS(relNamespace, 'r:id', relationshipId)
  const sheetList = children(workbook, 'sheets')[0]
  sheetList.append(entry)

  const types = documentFor(parts, '[Content_Types].xml')
  const override = types.createElementNS(contentNamespace, 'Override')
  override.setAttribute('PartName', '/' + path)
  override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml')
  types.documentElement.append(override)
  parts['[Content_Types].xml'] = serialization(types)
  parts[relsPath] = serialization(relationships)
  return path
}

function dateStyles(parts: Parts) {
  const result = new Set<string>()
  if (!parts['xl/styles.xml']) return result
  const style = documentFor(parts, 'xl/styles.xml')
  const custom = new Map(children(style, 'numFmt').map(item =>
    [item.getAttribute('numFmtId'), item.getAttribute('formatCode') ?? '']))
  const xfs = children(style, 'cellXfs')[0]
  if (!xfs) return result
  for (const [index, xf] of [...xfs.children].entries()) {
    const id = xf.getAttribute('numFmtId')
    const number = Number(id)
    const format = (custom.get(id) ?? '').replace(/"[^"]*"|\\.|[_*].|\[[^\]]*\]/gu, '')
    if ((number >= 14 && number <= 17) || number === 22 || /[yd]/iu.test(format)) result.add(String(index))
  }
  return result
}

type ExcelTable = { path: string; ref: string; names: string[]; renames: Map<string, string>; xml: Document }

function updateExcelTables(parts: Parts, path: string, edits: WorkbookReference['edits']) {
  const changed: ExcelTable[] = []
  for (const tablePath of relatedParts(parts, path, 'table')) {
    const document = documentFor(parts, tablePath)
    const element = document.documentElement
    const ref = element.getAttribute('ref') ?? ''
    const left = ref.split(':')[0]
    if (!/^[A-Z]+[1-9]\d*$/u.test(left) || element.getAttribute('headerRowCount') === '0') continue
    const row = left.match(/\d+$/u)![0]
    const columns = children(document, 'tableColumn')
    const names = [element.getAttribute('name'), element.getAttribute('displayName')]
      .filter((name): name is string => !!name).map(name => name.toLowerCase())
    const renames = new Map<string, string>()
    for (const [index, column] of columns.entries()) {
      const value = edits[excelColumn(columnOf(left) + index) + row]
      const before = column.getAttribute('name')
      if (before && typeof value === 'string' && before !== value) {
        column.setAttribute('name', value)
        renames.set(before.toLowerCase(), value)
      }
    }
    if (renames.size) {
      const possible = columns.map(column => column.getAttribute('name')?.toLowerCase())
      if (new Set(possible).size !== possible.length) throw new Error('Excel 表格列标题必须唯一。')
      changed.push({ path: tablePath, ref, names, renames, xml: document })
    }
  }
  return changed
}

function inside(reference: string | null, box: string) {
  if (!reference || !/^[A-Z]+[1-9]\d*$/u.test(reference)) return false
  const [first, last = first] = box.split(':')
  const col = columnOf(reference), row = Number(reference.match(/\d+$/u)?.[0])
  return col >= columnOf(first) && col <= columnOf(last) &&
    row >= Number(first.match(/\d+$/u)?.[0]) && row <= Number(last.match(/\d+$/u)?.[0])
}

function structureReference(formula: string, tables: ExcelTable[], local?: ExcelTable) {
  const changes: { start: number; end: number; text: string }[] = []
  const escapable = /['@\[\]#]/u
  for (let index = 0; index < formula.length; index++) {
    if (formula[index] === '"') {
      while (++index < formula.length) {
        if (formula[index] !== '"') continue
        if (formula[index + 1] === '"') index++
        else break
      }
    }
    if (formula[index] !== '[') continue
    const prefix = formula.slice(0, index)
    const qualifier = /[\p{L}\p{N}_\\.]+$/u.exec(prefix)?.[0]?.toLowerCase()
    const external = qualifier && /\[[^\]]+\][\p{L}\p{N} _.'-]*!$/u.test(prefix.slice(0, -qualifier.length))
    const table = qualifier ? (external ? undefined : tables.find(item => item.names.includes(qualifier))) : local
    const stack: { start: number; child: boolean }[] = []
    for (; index < formula.length; index++) {
      const marker = formula[index]
      if (stack.length && marker === "'" && escapable.test(formula[index + 1] ?? '')) { index++; continue }
      if (marker === '[') {
        if (stack.length) stack[stack.length - 1].child = true
        stack.push({ start: index + 1, child: false })
      } else if (marker === ']') {
        const span = stack.pop()
        if (table && span && !span.child) {
          const raw = formula.slice(span.start, index)
          const scope = raw.startsWith('@') ? '@' : ''
          const field = raw.slice(scope.length).replace(/'(['@\[\]#])/gu, '$1')
          const next = table.renames.get(field.toLowerCase())
          if (next && !raw.startsWith('#')) {
            changes.push({ start: span.start, end: index, text: scope + next.replace(/['@\[\]#]/gu, "'$&") })
          }
        }
        if (!stack.length) break
      }
    }
  }
  for (const change of changes.reverse()) formula = formula.slice(0, change.start) + change.text + formula.slice(change.end)
  return formula
}

function updateStructuredFormulas(parts: Parts, workbook: Document, editedPath: string, tables: ExcelTable[]) {
  if (!tables.length) return
  function rewrite(document: Document, path: string, own?: ExcelTable) {
    let changed = false
    const formulas = ['f', 'formula', 'formula1', 'formula2', 'calculatedColumnFormula', 'totalsRowFormula', 'definedName']
      .flatMap(name => children(document, name))
    for (const node of formulas) {
      const before = node.textContent ?? ''
      if (!before.includes('[')) continue
      const address = node.parentElement?.getAttribute('r') ?? null
      const context = own ?? (path === editedPath && address ? tables.find(table => inside(address, table.ref)) : undefined)
      const next = structureReference(before, tables, context)
      if (next !== before) {
        node.textContent = next
        changed = true
      }
    }
    return changed
  }
  rewrite(workbook, workbookPath)
  for (const table of tables) {
    rewrite(table.xml, table.path, table)
    parts[table.path] = serialization(table.xml)
  }
  for (const path of Object.keys(parts)) {
    if (!/^xl\/(?:worksheets|charts|tables)\/[^/]+\.xml$/u.test(path) || tables.some(table => table.path === path)) continue
    const document = documentFor(parts, path)
    if (rewrite(document, path)) parts[path] = serialization(document)
  }
}

function patchSourceSheet(parts: Parts, path: string, edits: WorkbookReference['edits'], workbook: Document) {
  const document = documentFor(parts, path)
  const sheetData = children(document, 'sheetData')[0]
  if (!sheetData) throw new Error('Excel 工作表中没有可写的数据区域。')
  const ns = document.documentElement.namespaceURI
  const rows = new Map([...sheetData.children].filter(row => row.localName === 'row')
    .map(row => [Number(row.getAttribute('r')), row]))
  const styles = dateStyles(parts)
  const is1904 = /^(?:1|true)$/u.test(children(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '')
  const byRow = new Map<number, [string, Cell][]>()
  for (const [address, value] of Object.entries(edits)) {
    if (!/^[A-Z]{1,3}[1-9]\d{0,6}$/u.test(address)) throw new Error('Excel 单元格地址无效。')
    const rowNumber = Number(address.match(/\d+$/u)![0])
    const pending = byRow.get(rowNumber)
    if (pending) pending.push([address, value])
    else byRow.set(rowNumber, [[address, value]])
  }
  for (const [rowNumber, pending] of byRow) {
    let row = rows.get(rowNumber)
    if (!row) {
      row = document.createElementNS(ns, 'row')
      row.setAttribute('r', String(rowNumber))
      sheetData.insertBefore(row, [...sheetData.children].find(item => Number(item.getAttribute('r')) > rowNumber) ?? null)
      rows.set(rowNumber, row)
    }
    const cells = new Map([...row.children].map(cell => [cell.getAttribute('r'), cell]))
    for (const [address, value] of pending) {
      let cell = cells.get(address)
      if (cell && child(cell, 'f')) throw new Error('单元格 ' + address + ' 含 Excel 公式。')
      if (!cell && value === null) continue
      if (!cell) {
        cell = document.createElementNS(ns, 'c')
        cell.setAttribute('r', address)
        const column = columnOf(address)
        row.insertBefore(cell, [...row.children].find(next => next.localName !== 'c' ||
          (next.getAttribute('r') && columnOf(next.getAttribute('r')!) > column)) ?? null)
      }
      for (const item of [...cell.children]) if (item.localName === 'v' || item.localName === 'is') item.remove()
      cell.removeAttribute('t')
      if (value === null) continue
      let stored: string | number = value
      if (typeof value === 'string' && styles.has(cell.getAttribute('s') ?? '') && /^\d{4}-\d{2}-\d{2}$/u.test(value)) {
        const date = new Date(value + 'T00:00:00Z')
        if (Number.isFinite(+date) && date.toISOString().slice(0, 10) === value) {
          stored = +date / 86_400_000 + (is1904 ? 24107 : (value < '1900-03-01' ? 25568 : 25569))
        }
      }
      if (typeof stored === 'number') {
        const node = document.createElementNS(ns, 'v')
        node.textContent = String(stored)
        cell.prepend(node)
      } else {
        cell.setAttribute('t', 'inlineStr')
        const inline = document.createElementNS(ns, 'is')
        const content = document.createElementNS(ns, 't')
        content.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
        content.textContent = stored
        inline.append(content)
        cell.prepend(inline)
      }
    }
  }
  parts[path] = serialization(document)
}

const pack = (parts: Parts) => new Uint8Array(zipSync(parts, { level: 6, mtime: new Date(2020, 0, 1) }))

export function rebuildWorkbook(original: ArrayBuffer, data: Dataset, reference: WorkbookReference) {
  const parts = unpack(original)
  const source = book(parts)
  const selected = source.sheets.find(sheet => sheet.name === reference.sheet)
  if (!selected?.path) throw new Error('找不到需要同步的 Excel 工作表。')
  if (Object.keys(reference.edits).length) {
    patchSourceSheet(parts, selected.path, reference.edits, source.workbook)
    const tables = updateExcelTables(parts, selected.path, reference.edits)
    updateStructuredFormulas(parts, source.workbook, selected.path, tables)
    const entry = children(source.workbook, 'calcPr')[0]
    if (entry) entry.setAttribute('fullCalcOnLoad', '1')
    else {
      const settings = source.workbook.createElementNS(source.workbook.documentElement.namespaceURI, 'calcPr')
      settings.setAttribute('fullCalcOnLoad', '1')
      const after = new Set(['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes',
        'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst'])
      source.workbook.documentElement.insertBefore(settings,
        [...source.workbook.documentElement.children].find(node => after.has(node.localName)) ?? null)
    }
  }
  if (reference.dictionaryChanged) {
    const existing = readDictionary(parts, source.sheets)
    const records = existing.records.filter(record => record.sheet !== reference.sheet)
    for (const [column, variable] of data.variables.entries()) records.push({ sheet: reference.sheet, column, variable })
    const path = existing.sheet?.path ?? appendDictionary(parts, source)
    parts[path] = strToU8(dictionaryXml(records, source.workbook.documentElement.namespaceURI ?? mainNamespace))
  }
  parts[workbookPath] = serialization(source.workbook)
  return pack(parts)
}

export function newWorkbook(data: Dataset) {
  const records = [['数据', 1], [dictionaryTitle, 2]] as const
  const namespaces = '<workbook xmlns="' + mainNamespace + '" xmlns:r="' + officeRels + '"><sheets>'
  const extension = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
  const { variables } = data
  const sheet1 = sheetXml([variables.map(variable => variable.name),
    ...data.records.map(row => variables.map(variable => row.values[variable.id] ?? null))])
  const parts = {
    '[Content_Types].xml': '<Types xmlns="' + contentNamespace +
      '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' +
      extension + 'sheet.main+xml"/>' + records.map(([, index]) =>
        '<Override PartName="/xl/worksheets/sheet' + index + '.xml" ContentType="' + extension + 'worksheet+xml"/>',
      ).join('') + '</Types>',
    '_rels/.rels': '<Relationships xmlns="' + packageRels + '"><Relationship Id="rId1" Type="' + officeRels +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    [workbookPath]: namespaces + records.map(([name, index]) =>
      '<sheet name="' + name + '" sheetId="' + index + '" r:id="rId' + index + '"/>',
    ).join('') + '</sheets></workbook>',
    [relsPath]: '<Relationships xmlns="' + packageRels + '">' + records.map(([, index]) =>
      '<Relationship Id="rId' + index + '" Type="' + officeRels + '/worksheet" Target="worksheets/sheet' + index + '.xml"/>',
    ).join('') + '</Relationships>',
    'xl/worksheets/sheet1.xml': sheet1,
    'xl/worksheets/sheet2.xml': dictionaryXml(variables.map((variable, column) => ({ sheet: '数据', column, variable }))),
  }
  return pack(Object.fromEntries(Object.entries(parts).map(([path, value]) => [path, strToU8(value)])))
}
