import { useTranslation } from './interface-language'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ClipboardEvent, CSSProperties, KeyboardEvent, MouseEvent } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Columns3, FileDown, FilePlus2, Filter, FilterX, Info,
  ListChecks, PanelLeft, Plus, Redo2, Search, Sigma, Undo2 } from 'lucide-react'
import { PageSizeContext } from './preferences'
import { numberText, validValue } from './research'
import type { Dataset, RecordRow } from './research'
import { TechnicalText } from './technical-text'
import { CheckDialog } from './worksheet-check-dialog'
import { errorMessage } from './ui'
import { useWorksheetSizing, WorksheetResizeHandle } from './worksheet-sizing'
import type { WorksheetAxis } from './worksheet-sizing'
import { WorksheetContext } from './worksheet-context'
import type { WorksheetMenuItem } from './worksheet-context'
import { ColumnFilterDialog, ColumnDetailDialog, WorksheetAddressDialog, WorksheetColumnsDialog, WorksheetFindDialog, WorksheetPasteDialog,
  WorksheetSizeDialog, WorksheetValueDialog } from './worksheet-tools'
import { batchCellLimit, cellText, filterWorksheet, parseClipboard, selectionBounds, serializeClipboard,
  sheetColumns, sortWorksheet } from './worksheet-view'
import type { ColumnFilter, Selection, SheetColumn, SheetPoint, SortColumn } from './worksheet-view'
import { changeStructure, type EntryChange } from './worksheet-structure'
import type { WorksheetChange, WorksheetEdit } from './workbook-sync'

export type WorksheetAction = 'sort' | 'find' | 'columns' | 'locate' | 'filter' | 'freeze' | 'undo' | 'redo' | 'copy'
  | 'copy-headers' | 'copy-display' | 'paste' | 'clear' | 'inspect' | 'select-all' | 'width' | 'height' | 'fit-width'
  | 'fit-height' | 'reset-height' | 'reset-sort' | 'reset-filters' | 'search-data' | 'labels' | 'fill-down' | 'fill-right'
  | 'hide-columns' | 'show-columns' | 'view-cell' | 'info' | 'check'
export type WorksheetCommand = { action: WorksheetAction; serial: number; row?: number; column?: string; notice?: string; change?: EntryChange }
type Layout = { hidden: string[]; frozen: boolean }
type History = { before: WorksheetEdit[]; after: WorksheetEdit[]; label: string } | { change: EntryChange; label: string }
type ContextTarget = { kind: 'cell' | 'row' | 'column' | 'corner'; point: SheetPoint; x: number; y: number }

function readLayout(key: string): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    return { hidden: Array.isArray(saved?.hidden) ? saved.hidden.filter((id: unknown) => typeof id === 'string') : [], frozen: saved?.frozen === true }
  } catch { return { hidden: [], frozen: false } }
}

function estimatedTextWidth(text: string) {
  return [...text.slice(0, 720)].reduce((width, char) => width + (/^[\u0000-\u00ff]$/u.test(char) ? 8 : 15), 0)
}

function idealWidth(column: SheetColumn, rows: RecordRow[], labels: boolean, limit: number) {
  let width = Math.max(112, estimatedTextWidth(column.variable.name) + 79)
  for (const row of rows) {
    const value = cellText(row.values[column.variable.id] ?? null, column.variable, labels)
    width = Math.max(width, ...value.split(/\r?\n/u).slice(0, 20).map(line => estimatedTextWidth(line) + 19))
    if (width >= limit) return limit
  }
  return width
}

export type SheetActions = { restructure: (next: Dataset) => void; create: () => void; append: () => void; variables: () => void; compute: () => void; download?: () => void }
export function WorksheetGrid({ data, tools, openImport, search, sourceRows, labels, edit, command, resetSearch, viewRestricted, searchKey, workbookStatus, showInfo }: {
  tools: SheetActions; openImport: () => void; search: () => void
  data: Dataset; sourceRows: RecordRow[]; labels: boolean; edit: (changes: WorksheetEdit[], restore?: boolean) => WorksheetChange
  command?: WorksheetCommand; resetSearch: () => void; viewRestricted: boolean; searchKey: string; workbookStatus: string; showInfo: () => void
}) {
  const t = useTranslation()
  const { worksheetPageSize, tableDensity } = useContext(PageSizeContext)
  const rowHeight = tableDensity === 'comfortable' ? 43 : 32
  const layoutKey = 'legal-empirical-workbench.worksheet-layout.' + data.id
  const [layout, setLayout] = useState(() => readLayout(layoutKey))
  const [sorts, setSorts] = useState<SortColumn[]>([])
  const [filters, setFilters] = useState<Record<string, ColumnFilter>>({})
  const [selection, setSelection] = useState<Selection>()
  const [page, setPage] = useState(0)
  const [checking, setChecking] = useState(false)
  const [detailColumn, setDetailColumn] = useState('')
  const [columnMenu, setColumnMenu] = useState('')
  const [dialog, setDialog] = useState<'find' | 'columns' | 'paste' | 'locate'>()
  const [context, setContext] = useState<ContextTarget>()
  const [sizeAxis, setSizeAxis] = useState<WorksheetAxis>()
  const [viewCell, setViewCell] = useState<SheetPoint>()
  const [editing, setEditing] = useState<SheetPoint>()
  const [draft, setDraft] = useState('')
  const [undo, setUndo] = useState<History[]>([])
  const [redo, setRedo] = useState<History[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [pendingLocate, setPendingLocate] = useState<SheetPoint>()
  const clipboardFocus = useRef<HTMLDivElement>(null)
  const contextInvoker = useRef<HTMLElement>(undefined)
  const focus = useRef<SheetPoint>(undefined)
  const dragged = useRef<{ point: SheetPoint; moved: boolean } | undefined>(undefined)
  const cancelled = useRef(false)
  const appliedCommand = useRef(0)
  const appliedEntry = useRef(0)
  const sizing = useWorksheetSizing(data.id)

  const allColumns = useMemo(() => sheetColumns(data.variables), [data.variables])
  const hidden = allColumns.filter(item => layout.hidden.includes(item.variable.id)).map(item => item.variable.id)
  const columns = useMemo(() => {
    const visible = allColumns.filter(item => !layout.hidden.includes(item.variable.id))
    return visible.length ? visible : allColumns
  }, [allColumns, layout.hidden])
  const rows = useMemo(() => sortWorksheet(filterWorksheet(sourceRows, data.variables, filters, labels), data.variables, sorts, labels),
    [sourceRows, data.variables, filters, sorts, labels])
  const rowIndices = useMemo(() => new Map(rows.map((row, index) => [row.row, index])), [rows])
  const columnIndices = useMemo(() => new Map(columns.map(({ variable }, index) => [variable.id, index])), [columns])
  const formulaCells = useMemo(() => new Set(data.workbook?.protectedCells), [data.workbook?.protectedCells])
  const autoWidths = useMemo(() => columns.map(column => idealWidth(column, data.records.slice(0, 36), labels, 315)), [columns, data.records, labels])
  const widths = columns.map(({ variable }, index) => sizing.sizeFor('column', variable.id) ?? autoWidths[index])
  const gutter = data.records.some(row => row.row >= 100000) ? 68 : 48
  const bounds = selectionBounds(selection, rowIndices, columnIndices, rows.length, columns.length)
  const first = rows.length && columns.length ? { row: rows[0].row, column: columns[0].variable.id } : undefined
  const active = selection && (selection.kind === 'cells' || selection.kind === 'rows') &&
    rowIndices.has(selection.end.row) && columnIndices.has(selection.end.column) ? selection.end : first
  const selectedColumn = selection && selection.kind !== 'all' && selection.kind !== 'rows' && columns.find(item => item.variable.id === selection.end.column)
  const detailed = columns.find(item => item.variable.id === detailColumn)
  const menuColumn = columns.find(item => item.variable.id === columnMenu)
  const lastPage = Math.max(0, Math.ceil(rows.length / worksheetPageSize) - 1)
  const visiblePage = Math.min(page, lastPage)
  const start = visiblePage * worksheetPageSize
  const end = Math.min(start + worksheetPageSize, rows.length)
  const filterCount = Object.keys(filters).length

  const chosenRows = useMemo(() => bounds ? rows.slice(bounds.top, bounds.bottom + 1) : undefined, [rows, bounds?.top, bounds?.bottom])
  const chosenColumns = useMemo(() => bounds ? columns.slice(bounds.left, bounds.right + 1) : undefined, [columns, bounds?.left, bounds?.right])
  const marked = chosenRows && chosenColumns ? chosenRows.length * chosenColumns.length : 0
  const coordinate = selection && bounds && chosenColumns?.length ? (
    selection.kind === 'columns' ? (chosenColumns.length === 1
      ? chosenColumns[0].letter + ':' + chosenColumns[0].letter : chosenColumns[0].letter + ':' + chosenColumns.at(-1)!.letter)
      : selection.kind === 'rows' ? chosenRows?.[0]?.row + ':' + chosenRows?.at(-1)?.row
      : selection.kind === 'all' ? '整张工作表' : coordinateFor(chosenRows?.[0], chosenColumns[0]) +
        (marked > 1 ? ':' + coordinateFor(chosenRows?.at(-1), chosenColumns.at(-1)!) : '')
  ) : ''

  const stats = useMemo(() => {
    if (!bounds) return
    let nonempty = 0, numeric = 0, sum = 0
    for (let row = bounds.top; row <= bounds.bottom; row++) for (let col = bounds.left; col <= bounds.right; col++) {
      const { variable } = columns[col]
      const cell = rows[row].values[variable.id] ?? null
      if (cell === null || String(cell).trim() === '') continue
      nonempty++
      if ((typeof cell === 'number' || variable.type === 'number') && validValue(cell, variable) && Number.isFinite(Number(cell))) {
        numeric++
        sum += Number(cell)
      }
    }
    return { nonempty, numeric, sum }
  }, [bounds?.top, bounds?.bottom, bounds?.left, bounds?.right, rows, columns])

  useEffect(() => {
    function stop() { dragged.current = undefined }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => { window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop) }
  }, [])

  useEffect(() => {
    if (!focus.current) return
    const { row, column } = focus.current
    const target = columns.find(item => item.variable.id === column)
    const cell = target && clipboardFocus.current?.querySelector<HTMLElement>('[data-cell="' + target.letter + row + '"]')
    if (cell) {
      focus.current = undefined
      cell.focus({ preventScroll: true })
      cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [selection, visiblePage, rows, columns])

  useEffect(() => { setPage(0) }, [searchKey])

  useEffect(() => {
    if (!pendingLocate || !rowIndices.has(pendingLocate.row) || !columnIndices.has(pendingLocate.column)) return
    goTo(pendingLocate)
    setPendingLocate(undefined)
  }, [pendingLocate, rowIndices, columnIndices])

  // Clear redo before a new entry becomes visible. Navigation must run after
  // the view's initial search reset, or a source link beyond page one is lost.
  useLayoutEffect(() => {
    if (!command?.change || command.change.id !== data.id || appliedEntry.current === command.serial) return
    appliedEntry.current = command.serial
    remember({ change: command.change, label: command.change.kind === 'rows' ? '追加记录' : '添加变量' })
  }, [command, data.id])

  useEffect(() => {
    if (!command || command.serial === appliedCommand.current) return
    appliedCommand.current = command.serial
    if (command.action === 'locate' && command.row !== undefined && columns.length) {
      const row = command.row
      if (!data.records.some(item => item.row === row)) setError('找不到这条来源记录。')
      else {
        goTo({ row, column: command.column ?? columns[0].variable.id }, true)
        if (command.notice) setMessage(command.notice)
      }
    } else commands[command.action]?.()
  }, [command])

  function saveLayout(next: Layout) {
    setLayout(next)
    try { localStorage.setItem(layoutKey, JSON.stringify(next)) } catch { /* The current worksheet can still use it. */ }
  }

  function clearFeedback() { setMessage(''); setError('') }

  function mark(point: SheetPoint, kind: Selection['kind'] = 'cells', extend = false) {
    clearFeedback()
    setSelection(previous => ({ kind, start: extend && previous?.kind === kind ? previous.start : point, end: point }))
  }

  function goTo(point: SheetPoint, reveal = false) {
    const index = rowIndices.get(point.row)
    if (reveal && !columnIndices.has(point.column) && data.variables.some(v => v.id === point.column)) {
      saveLayout({ ...layout, hidden: layout.hidden.filter(id => id !== point.column) })
      if (index === undefined) { setFilters({}); resetSearch() }
      setPendingLocate(point)
      return
    }
    if (!columnIndices.has(point.column)) {
      setError('此列已隐藏，可从「列显示设置」重新显示。')
      return
    }
    if (index === undefined) {
      if (reveal) {
        setFilters({})
        resetSearch()
        setPendingLocate(point)
      } else setError('此来源行不在当前表格视图中。')
      return
    }
    setDialog(undefined)
    setPage(Math.floor(index / worksheetPageSize))
    focus.current = point
    mark(point)
  }

  function enterAddress(value: string) {
    const text = value.trim().toUpperCase()
    const points = /^([A-Z]{1,5})([1-9]\d*)(?::([A-Z]{1,5})([1-9]\d*))?$/u.exec(text)
    const whole = /^([A-Z]{1,5})(?::([A-Z]{1,5}))?$/u.exec(text)
    const wholeRows = /^([1-9]\d*)(?::([1-9]\d*))?$/u.exec(text)
    if (whole) {
      const start = allColumns.find(item => item.letter === whole[1])
      const end = whole[2] ? allColumns.find(item => item.letter === whole[2]) : start
      if (start && end && columnIndices.has(start.variable.id) && columnIndices.has(end.variable.id)) {
        const point = { column: start.variable.id, row: first?.row ?? 0 }
        setSelection({ kind: 'columns', start: point, end: { ...point, column: end.variable.id } })
        clearFeedback(); return ''
      }
    }
    if (wholeRows && columns.length) {
      const from = { row: Number(wholeRows[1]), column: columns[0].variable.id }
      const to = { ...from, row: Number(wholeRows[2] ?? wholeRows[1]) }
      if (rowIndices.has(from.row) && rowIndices.has(to.row)) {
        goTo(to)
        setSelection({ kind: 'rows', start: from, end: to })
        return ''
      }
    }
    if (points) {
      const a = allColumns.find(item => item.letter === points[1])
      const b = points[3] ? allColumns.find(item => item.letter === points[3]) : a
      if (a && b) {
        const from = { row: Number(points[2]), column: a.variable.id }
        const to = { row: Number(points[4] ?? points[2]), column: b.variable.id }
        if (columnIndices.has(from.column) && columnIndices.has(to.column) && rowIndices.has(from.row) && rowIndices.has(to.row)) {
          goTo(to)
          setSelection({ kind: 'cells', start: from, end: to })
          return ''
        }
      }
    }
    return '在当前视图找不到这个地址。请输入可见列、来源行或区域。'
  }

  function selectedText(headers: boolean, display = false) {
    if (!chosenColumns?.length || !chosenRows || (!chosenRows.length && !headers)) throw new Error('请先选择要复制的单元格。')
    if (marked > batchCellLimit) throw new Error('选区大于 100,000 个单元格，请拆分后复制。')
    const matrix = chosenRows.map(row => chosenColumns.map(({ variable }) => {
      const value = row.values[variable.id] ?? null
      return display ? cellText(value, variable, labels) : String(value ?? '')
    }))
    if (headers) matrix.unshift(chosenColumns.map(({ variable }) => variable.name))
    return serializeClipboard(matrix)
  }

  async function copy(headers = false, display = false) {
    clearFeedback()
    try {
      await copyToClipboard(selectedText(headers, display))
      setMessage('已复制选区。')
    } catch (problem) { setError(errorMessage(problem)) }
  }

  function handleCopy(event: ClipboardEvent) {
    if (isTextEntry(event.target) || !selection) return
    event.preventDefault()
    try { event.clipboardData.setData('text/plain', selectedText(false)); setMessage('已复制选区。'); setError('') }
    catch (problem) { setError(errorMessage(problem)) }
  }

  function remember(entry: History) {
    setUndo(all => [...all.slice(-29), entry])
    setRedo([])
  }

  function apply(changes: WorksheetEdit[], label: string, report = true) {
    clearFeedback()
    try {
      if (changes.length > batchCellLimit) throw new Error('选区大于 100,000 个单元格，请拆分处理。')
      const updated = edit(changes)
      if (updated.after.length) {
        remember({ before: updated.before, after: updated.after, label })
        if (report) setMessage('已' + label + ' ' + numberText(updated.after.length) + ' 个单元格。')
      } else if (report) setMessage('单元格内容无需更新。')
      return ''
    } catch (problem) {
      const issue = errorMessage(problem)
      if (report) setError(issue)
      return issue
    }
  }

  function restore(reverse: boolean) {
    const stack = reverse ? undo : redo
    const entry = stack.at(-1)
    if (!entry) return
    clearFeedback()
    try {
      if ('change' in entry) {
        const next = changeStructure(data, entry.change, reverse)
        tools.restructure(next)
        setSelection(undefined)
        setPendingLocate(undefined)
        if (reverse && entry.change.kind === 'field') {
          const id = entry.change.field.id
          if (filters[id]) filterColumn(id)
          setSorts(all => all.filter(sort => sort.id !== id))
          const remaining = hidden.filter(key => key !== id)
          saveLayout({ ...layout, hidden: remaining.length < next.variables.length ? remaining : [] })
        }
        clipboardFocus.current?.focus({ preventScroll: true })
      } else edit(reverse ? entry.before : entry.after, true)
      if (reverse) { setUndo(stack.slice(0, -1)); setRedo(all => [...all, entry]) }
      else { setRedo(stack.slice(0, -1)); setUndo(all => [...all, entry]) }
      setMessage(t(reverse ? '已撤销{action}。' : '已重做{action}。', { action: t(entry.label) }))
    } catch (issue) { setError(errorMessage(issue)) }
  }

  function paste(text: string) {
    if (!rows.length || !columns.length) { setError('当前视图没有可粘贴的单元格。'); return false }
    try {
      const matrix = parseClipboard(text)
      const height = matrix.length, width = matrix.reduce((max, row) => Math.max(max, row.length), 1)
      if (!bounds || selection?.kind !== 'cells') throw new Error('请选择单元格或矩形区域作为粘贴位置。')
      const origin = bounds
      const selectedHeight = origin.bottom - origin.top + 1, selectedWidth = origin.right - origin.left + 1
      const multiple = selectedHeight * selectedWidth > 1
      if (multiple && (selectedHeight % height || selectedWidth % width)) throw new Error('粘贴内容无法填满选区，请选择左上角的单个单元格。')
      const h = multiple ? selectedHeight : height, w = multiple ? selectedWidth : width
      if (h * w > batchCellLimit) throw new Error('粘贴范围大于 100,000 个单元格，请拆分后粘贴。')
      if (origin.top + h > rows.length || origin.left + w > columns.length) throw new Error('粘贴内容超出了当前可见表格的范围。')
      const changes: WorksheetEdit[] = []
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
        const value = matrix[r % height][c % width]
        if (value !== undefined) changes.push({ row: rows[origin.top + r].row, variableId: columns[origin.left + c].variable.id, value })
      }
      if (apply(changes, '粘贴')) return false
      const point = { row: rows[origin.top].row, column: columns[origin.left].variable.id }
      setSelection({ kind: 'cells', start: point,
        end: { row: rows[origin.top + h - 1].row, column: columns[origin.left + w - 1].variable.id } })
      return true
    } catch (issue) { setError(errorMessage(issue)); return false }
  }

  async function readClipboard() {
    clearFeedback()
    if (navigator.clipboard?.readText) {
      try { const text = await navigator.clipboard.readText(); if (text) { paste(text); return } } catch { /* Safari may require pasting directly. */ }
    }
    setDialog('paste')
  }

  function clearCells() {
    if (!chosenColumns || !chosenRows) return
    if (marked > batchCellLimit) { setError('选区大于 100,000 个单元格，请拆分后清空。'); return }
    apply(chosenRows.flatMap(row => chosenColumns.map(({ variable }) => ({ row: row.row, variableId: variable.id, value: '' }))), '清空')
  }

  function startEditor(point: SheetPoint, seed?: string) {
    const column = columns.find(item => item.variable.id === point.column)
    const index = rowIndices.get(point.row)
    if (!column || index === undefined) return
    const address = coordinateFor(rows[index], column)
    if (formulaCells.has(address)) { setError(address + ' 含有 Excel 公式，可编辑公式引用的原始数据。'); return }
    clearFeedback()
    cancelled.current = false
    setDraft(seed ?? String(rows[index].values[point.column] ?? ''))
    setEditing(point)
  }

  function finishEditor(move: 0 | -1 | 1 = 0, refocus = true) {
    if (!editing || cancelled.current) return
    if (apply([{ row: editing.row, variableId: editing.column, value: draft }], '编辑')) return
    cancelled.current = true
    setEditing(undefined)
    if (!refocus) return
    if (move) {
      const col = columnIndices.get(editing.column) ?? 0
      const row = rowIndices.get(editing.row) ?? 0
      const next = columns[col + move]
      if (next && rows[row]) { goTo({ row: rows[row].row, column: next.variable.id }); return }
    }
    goTo(editing)
  }

  function keydown(event: KeyboardEvent) {
    if (isTextEntry(event.target)) return
    const key = event.key
    const accel = event.metaKey || event.ctrlKey
    if (accel && key.toLowerCase() === 'a' && first) { event.preventDefault(); mark(first, 'all'); return }
    if (accel && key.toLowerCase() === 'f') { event.preventDefault(); setDialog('find'); return }
    if (accel && key.toLowerCase() === 'g') { event.preventDefault(); setDialog('locate'); return }
    if (accel && ['z', 'y'].includes(key.toLowerCase())) { event.preventDefault(); restore(key.toLowerCase() === 'z' && !event.shiftKey); return }
    if (key === 'ContextMenu' || event.shiftKey && key === 'F10') {
      event.preventDefault()
      const target = event.target instanceof HTMLElement ? event.target : clipboardFocus.current
      if (target) requestContext(target, target.getBoundingClientRect().left, target.getBoundingClientRect().bottom)
      return
    }
    if (event.target instanceof Element && event.target.closest('[data-sheet-control]')) return
    if (accel && selection?.kind === 'cells' && key.toLowerCase() === 'd') { event.preventDefault(); fill('row'); return }
    if (event.nativeEvent.isComposing || !active) return
    if (!accel && key === 'Escape') { setSelection(undefined); clearFeedback(); return }
    if (key === 'Delete' || key === 'Backspace') { if (selection) { event.preventDefault(); clearCells() }; return }
    if (key === ' ' && (accel || event.shiftKey)) {
      event.preventDefault(); mark(active, accel ? 'columns' : 'rows')
      return
    }
    if (key === 'Enter' || key === 'F2') { event.preventDefault(); startEditor(active); return }
    const dirs: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
      PageUp: [-worksheetPageSize, 0], PageDown: [worksheetPageSize, 0] }
    const direction = dirs[key]
    if (direction || key === 'Home' || key === 'End' || key === 'Tab' && event.target !== clipboardFocus.current) {
      const ri = rowIndices.get(active.row) ?? 0, ci = columnIndices.get(active.column) ?? 0
      let row = ri, col = ci
      if (direction) {
        row = accel && direction[0] ? direction[0] < 0 ? 0 : rows.length - 1 : ri + direction[0]
        col = accel && direction[1] ? direction[1] < 0 ? 0 : columns.length - 1 : ci + direction[1]
      } else if (key === 'Tab') {
        col += event.shiftKey ? -1 : 1
        if (col < 0 && ri > 0) { row--; col = columns.length - 1 }
        else if (col >= columns.length && ri < rows.length - 1) { row++; col = 0 }
        else if (col < 0 || col >= columns.length) return
      } else {
        col = key === 'Home' ? 0 : columns.length - 1
        if (accel) row = key === 'Home' ? 0 : rows.length - 1
      }
      const point = { row: rows[Math.max(0, Math.min(rows.length - 1, row))].row,
        column: columns[Math.max(0, Math.min(columns.length - 1, col))].variable.id }
      event.preventDefault()
      const anchor = selection?.kind === 'cells' ? selection.start : active
      goTo(point)
      if (event.shiftKey && key !== 'Tab') setSelection({ kind: 'cells', start: anchor, end: point })
      return
    }
    if (!accel && !event.altKey && key.length === 1) { event.preventDefault(); startEditor(active, key) }
  }

  function updateColumns(hiddenIds: string[]) {
    if (hiddenIds.length >= allColumns.length) { setError('至少保留一列可见。'); return }
    saveLayout({ ...layout, hidden: hiddenIds })
    if (selection && (hiddenIds.includes(selection.start.column) || hiddenIds.includes(selection.end.column))) setSelection(undefined)
  }

  function sortColumn(column: SheetColumn, direction: SortColumn['direction'], also: boolean) {
    const id = column.variable.id
    setSorts(previous => also ? previous.some(rule => rule.id === id)
      ? previous.map(rule => rule.id === id ? { id, direction } : rule) : [...previous, { id, direction }] : [{ id, direction }])
    setPage(0)
    setSelection(previous => previous?.kind === 'columns' || previous?.kind === 'all' ? previous : undefined)
    setColumnMenu('')
  }

  function filterColumn(id: string, value?: ColumnFilter) {
    setFilters(previous => {
      const next = { ...previous }
      if (value) next[id] = value
      else delete next[id]
      return next
    })
    setPage(0)
    setSelection(previous => previous?.kind === 'columns' || previous?.kind === 'all' ? previous : undefined)
    setColumnMenu('')
  }


  function resetFilters() {
    setFilters({})
    resetSearch()
    setPage(0)
  }

  function resetSort() {
    setSorts([])
    setPage(0)
  }

  function fill(axis: WorksheetAxis) {
    if (selection?.kind !== 'cells' || !chosenRows?.length || !chosenColumns?.length ||
      (axis === 'row' ? chosenRows.length : chosenColumns.length) < 2) {
      setError('请先选中包含来源和目标单元格的矩形区域。')
      return
    }
    if (marked > batchCellLimit) { setError('选区过大，请分批填充。'); return }
    const changes: WorksheetEdit[] = []
    chosenRows.forEach((row, r) => chosenColumns.forEach(({ variable }, c) => {
      if (axis === 'row' && r === 0 || axis === 'column' && c === 0) return
      const fromRow = axis === 'row' ? chosenRows[0] : row
      const fromColumn = axis === 'column' ? chosenColumns[0].variable.id : variable.id
      changes.push({ row: row.row, variableId: variable.id, value: fromRow.values[fromColumn] ?? null })
    }))
    apply(changes, axis === 'row' ? '向下填充' : '向右填充')
  }

  const activeColumn = selectedColumn || columns.find(item => item.variable.id === active?.column) || columns[0]
  const activeRow = active && rows[rowIndices.get(active.row) ?? -1]
  const sizeColumns = selection?.kind !== 'rows' && chosenColumns?.length ? chosenColumns : activeColumn ? [activeColumn] : []
  const sizeRows = selection?.kind !== 'columns' && chosenRows?.length ? chosenRows : activeRow ? [activeRow] : []
  const previewRow = viewCell && rows[rowIndices.get(viewCell.row) ?? -1]
  const previewColumn = viewCell && columns.find(item => item.variable.id === viewCell.column)
  const previewValue = previewRow && previewColumn ? previewRow.values[previewColumn.variable.id] ?? null : null
  const shortcutKey = /mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+'

  function openSize(axis: WorksheetAxis) {
    if (axis === 'column' ? sizeColumns.length : sizeRows.length) setSizeAxis(axis)
    else setError(axis === 'column' ? '没有可调整的列。' : '没有可调整的行。')
  }

  function resizeSelection(axis: WorksheetAxis, pixels: number) {
    if (axis === 'column') sizing.changeMany(axis, sizeColumns.map(({ variable }) => [variable.id, pixels]))
    else sizing.changeMany(axis, sizeRows.map(row => [String(row.row), pixels]))
  }

  function fitHeight(row: RecordRow) {
    const lines = columns.reduce((max, { variable }, index) => {
      const available = Math.max(25, widths[index] - 21)
      const count = cellText(row.values[variable.id] ?? null, variable, labels).split(/\r\n|[\r\n]/u)
        .reduce((total, part) => total + Math.max(1, Math.ceil(estimatedTextWidth(part) / available)), 0)
      return Math.max(max, count)
    }, 1)
    return Math.max(rowHeight, 12 + 18 * lines)
  }

  function adjustRows(fit: boolean) {
    if (!sizeRows.length) return
    sizing.changeMany('row', sizeRows.map(row => [String(row.row), fit ? fitHeight(row) : undefined]))
  }

  function hideSelectedColumns() {
    if (sizeColumns.length) updateColumns([...new Set([...hidden, ...sizeColumns.map(({ variable }) => variable.id)])])
  }

  function selectEntire(kind: 'columns' | 'rows') {
    if (active) {
      mark(active, kind)
    }
  }

  function requestContext(target: HTMLElement, x: number, y: number) {
    const element = target.closest<HTMLElement>('[data-sheet-kind]')
    const kind = (element?.dataset.sheetKind ?? 'cell') as ContextTarget['kind']
    const point: SheetPoint = {
      row: Number(element?.dataset.sheetRow ?? active?.row ?? 0),
      column: element?.dataset.sheetColumn ?? (activeColumn ? activeColumn.variable.id : ''),
    }
    if (!point.column && kind !== 'corner') return
    const row = rowIndices.get(point.row) ?? -1, column = columnIndices.get(point.column) ?? -1
    const contains = !!bounds && column >= bounds.left && column <= bounds.right && row >= bounds.top && row <= bounds.bottom
    if (kind === 'cell' && !contains) mark(point)
    if (kind === 'row' && !(contains && selection?.kind === 'rows')) mark(point, 'rows')
    if (kind === 'column' && !(selection?.kind === 'columns' && bounds && column >= bounds.left && column <= bounds.right)) mark(point, 'columns')
    if (kind === 'corner' && first) mark(first, 'all')
    contextInvoker.current = target
    setContext({ kind, point, x, y })
  }

  function openContext(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element) || isTextEntry(event.target)) return
    event.preventDefault()
    const target = event.target.closest<HTMLElement>('button, [data-sheet-kind]') ?? event.currentTarget
    requestContext(target, event.clientX, event.clientY)
  }

  function closeContext(restoreFocus = false) {
    setContext(undefined)
    if (restoreFocus) {
      const target = contextInvoker.current
      if (target?.isConnected) target.focus({ preventScroll: true })
      else clipboardFocus.current?.focus({ preventScroll: true })
    }
  }

  const commands: Partial<Record<WorksheetAction, () => void>> = {
    check: () => setChecking(true),
    undo: () => undo.length ? restore(true) : setMessage('当前没有可撤销的操作。'),
    redo: () => redo.length ? restore(false) : setMessage('当前没有可重做的操作。'),
    copy: () => void copy(),
    'copy-headers': () => void copy(true),
    'copy-display': () => void copy(false, true),
    paste: () => { if (selection?.kind === 'cells' && bounds) void readClipboard(); else setError('请先选择粘贴起点。') },
    clear: () => marked ? clearCells() : setError('请先选择要清空的单元格。'),
    'fill-down': () => fill('row'),
    'fill-right': () => fill('column'),
    find: () => setDialog('find'),
    locate: () => setDialog('locate'),
    'select-all': () => first && mark(first, 'all'),
    sort: () => activeColumn && setColumnMenu(activeColumn.variable.id),
    filter: () => activeColumn && setColumnMenu(activeColumn.variable.id),
    'reset-sort': resetSort,
    'reset-filters': resetFilters,
    columns: () => setDialog('columns'),
    'hide-columns': hideSelectedColumns,
    'show-columns': () => updateColumns([]),
    freeze: () => saveLayout({ ...layout, frozen: !layout.frozen }),
    inspect: () => activeColumn && setDetailColumn(activeColumn.variable.id),
    'view-cell': () => active && setViewCell(active),
    width: () => openSize('column'),
    height: () => openSize('row'),
    'fit-width': () => sizing.changeMany('column', sizeColumns.map(column =>
      [column.variable.id, idealWidth(column, data.records, labels, 800)])),
    'fit-height': () => adjustRows(true),
    'reset-height': () => adjustRows(false),
  }

  function contextItems(target: ContextTarget): WorksheetMenuItem[] {
    const item = (label: string, action: WorksheetAction, options: Pick<WorksheetMenuItem, 'divider' | 'disabled' | 'shortcut'> = {}) =>
      ({ label, action: () => commands[action]?.(), ...options })
    const hit = columns.find(column => column.variable.id === target.point.column)
    const copyItems = [
      item('复制', 'copy', { disabled: !marked, shortcut: shortcutKey + 'C' }),
      item('复制含列名', 'copy-headers', { disabled: !chosenColumns?.length }),
      ...(labels ? [item('复制显示值', 'copy-display', { disabled: !marked })] : []),
    ]
    const actions = [item('查找和替换', 'find', { divider: true, shortcut: shortcutKey + 'F' }),
      item('定位单元格', 'locate', { shortcut: shortcutKey + 'G' })]
    if (target.kind === 'column' && hit) return [
      { label: '查看整列', action: () => setDetailColumn(hit.variable.id) }, ...copyItems,
      { label: '升序', divider: true, action: () => sortColumn(hit, 'asc', false) },
      { label: '降序', action: () => sortColumn(hit, 'desc', false) },
      { label: '列筛选', action: () => setColumnMenu(hit.variable.id) },
      item('设置列宽', 'width', { divider: true }), item('自动列宽', 'fit-width'),
      item('隐藏所选列', 'hide-columns', { disabled: sizeColumns.length >= columns.length }), item('列显示设置', 'columns'),
      item(layout.frozen ? '取消冻结首列' : '冻结首列', 'freeze'), ...actions,
    ]
    if (target.kind === 'row') return [...copyItems,
      item('设置行高', 'height', { divider: true }), item('自动行高', 'fit-height'), item('恢复默认行高', 'reset-height'),
      item('清空选区', 'clear', { divider: true, disabled: !marked }), ...actions]
    if (target.kind === 'corner') return [
      item('全选工作表', 'select-all', { shortcut: shortcutKey + 'A' }), ...copyItems,
      item('列显示设置', 'columns', { divider: true }), item('清除表格筛选', 'reset-filters', { disabled: !filterCount && !viewRestricted }),
      item('恢复原顺序', 'reset-sort', { disabled: !sorts.length }), ...actions,
    ]
    const cellSelected = selection?.kind === 'cells' && !!bounds
    const blocked = hit && formulaCells.has(hit.letter + target.point.row)
    return [
      { label: '查看单元格', action: () => setViewCell(target.point), disabled: !hit || !target.point.row },
      { label: '编辑单元格', action: () => startEditor(target.point), disabled: !!blocked || !target.point.row, shortcut: 'F2' },
      ...copyItems.map((item, index) => ({ ...item, divider: index === 0 })),
      item('粘贴', 'paste', { disabled: !cellSelected, shortcut: shortcutKey + 'V' }),
      item('向下填充', 'fill-down', { divider: true, disabled: !cellSelected || (chosenRows?.length ?? 0) < 2 }),
      item('向右填充', 'fill-right', { disabled: !cellSelected || (chosenColumns?.length ?? 0) < 2 }),
      item('清空选区', 'clear', { disabled: !marked, shortcut: 'Delete' }),
      item('撤销', 'undo', { divider: true, disabled: !undo.length, shortcut: shortcutKey + 'Z' }),
      item('重做', 'redo', { disabled: !redo.length }),
      { label: '选择整行', divider: true, disabled: !active, action: () => selectEntire('rows') },
      { label: '选择整列', disabled: !active, action: () => selectEntire('columns') },
      ...actions,
    ]
  }

  return <>
    <div className="sheet-tools" role="group" aria-label={t('工作表工具')}>
      <button type="button" title={t('变量视图')} onClick={tools.variables}><Columns3 size={16} />{t('变量')}</button>
      <button type="button" onClick={tools.append}><Plus size={15} />{t('追加记录')}</button>
      <span className="sheet-spacer" />
      <button type="button" title={t('撤销') + ' ' + shortcutKey + 'Z'} aria-label={t('撤销')} disabled={!undo.length} onClick={commands.undo}>
        <Undo2 size={16} /></button>
      <button type="button" title={t('重做')} aria-label={t('重做')} disabled={!redo.length} onClick={commands.redo}><Redo2 size={16} /></button>
      <span className="sheet-spacer" />
      <button type="button" title={t('搜索表内数据')} aria-pressed={viewRestricted} onClick={search}><Search size={15} />{t('搜索')}</button>
      <button type="button" title={t('列筛选')} aria-pressed={!!filterCount} onClick={commands.filter}><Filter size={15} />{t('列筛选')}</button>
      {(!!filterCount || viewRestricted) && <button type="button" className="reset" onClick={resetFilters}><FilterX size={15} />{t('清除表格筛选')}</button>}
      <button type="button" title={t('切换首列冻结')} aria-pressed={layout.frozen} onClick={commands.freeze}><PanelLeft size={15} />{t('冻结首列')}</button>
      <span className="sheet-spacer" />
      <button type="button" onClick={commands.check}><ListChecks size={16} />{t('检查数据')}</button>
      <button type="button" onClick={tools.compute}><Sigma size={16} />{t('计算变量')}</button>
      <button type="button" className="sheet-more" onClick={openImport}><FilePlus2 size={15} />{t('导入数据')}</button>
      <button type="button" onClick={tools.download} disabled={!tools.download}><FileDown size={16} />{t('下载 Excel')}</button>
    </div>
    {checking && <CheckDialog data={data} close={() => setChecking(false)} jump={point => { setChecking(false); goTo(point, true) }} />}
    <div className="table-scroll worksheet-scroll resizable-worksheet worksheet-grid" ref={clipboardFocus}
      tabIndex={0} role="region" aria-label={t('来源数据表')} onKeyDown={keydown} onContextMenu={event => openContext(event)}
      onCopy={handleCopy} onPaste={event => {
        if (isTextEntry(event.target)) return
        event.preventDefault()
        paste(event.clipboardData.getData('text/plain'))
      }}
      data-resizing={sizing.preview?.axis} style={{ '--worksheet-default-row-height': rowHeight + 'px', '--worksheet-gutter': gutter + 'px' } as CSSProperties}>
      <table style={{ width: widths.reduce((sum, width) => sum + width, gutter) }}>
        <colgroup><col style={{ width: gutter }} />{columns.map(({ variable }, i) => <col key={variable.id} style={{ width: widths[i] }} />)}</colgroup>
        <thead><tr>
          <th scope="col" data-sheet-kind="corner"><button type="button" data-sheet-control className="worksheet-corner" title={t('全选当前视图')}
            aria-label={t('全选工作表')} aria-pressed={selection?.kind === 'all'} onClick={() => first && mark(first, 'all')} disabled={!first}>◢</button></th>
          {columns.map((column, i) => {
            const { variable, letter } = column
            const sort = sorts.findIndex(item => item.id === variable.id)
            const direction = sort < 0 ? undefined : sorts[sort].direction
            const selected = !!bounds && !!selection && selection.kind !== 'cells' && selection.kind !== 'rows' && i >= bounds.left && i <= bounds.right
            return <th key={variable.id} scope="col" aria-sort={sort === 0 ? direction === 'asc' ? 'ascending' : 'descending' : undefined}
              className={layout.frozen && i === 0 ? 'worksheet-frozen' : undefined} data-selected={selected}
              data-sheet-kind="column" data-sheet-column={variable.id}>
              <div className="worksheet-column-header">
                <button type="button" data-sheet-control className="worksheet-column-select" title={'选择 ' + letter + ' 列 · ' + variable.name}
                  aria-label={'选择 ' + letter + ' 列 ' + variable.name} aria-pressed={selected}
                  onClick={event => mark({ row: first?.row ?? 0, column: variable.id }, 'columns', event.shiftKey)}>
                  <span className="column-letter" aria-hidden="true">{letter}</span><TechnicalText text={variable.name} passive />
                  {direction && <span title={'排序顺序 ' + (sort + 1)}>{direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</span>}
                </button>
                <button type="button" data-sheet-control className="worksheet-column-menu" title={t('排序、筛选及列操作')}
                  aria-label={letter + ' 列操作 ' + variable.name} aria-haspopup="dialog" data-filtered={!!filters[variable.id]}
                  onClick={() => setColumnMenu(variable.id)}>
                  {filters[variable.id] ? <Filter size={15} /> : <ChevronDown size={15} />}
                </button>
              </div>
              <WorksheetResizeHandle axis="column" label={`调整 ${letter} 列宽度`} size={widths[i]}
                active={sizing.preview?.axis === 'column' && sizing.preview.key === variable.id}
                preview={size => sizing.setPreview(size === undefined ? undefined : { axis:'column', key: variable.id, size })}
                save={size => sizing.change('column', variable.id, size ?? idealWidth(column, data.records, labels, 800))} />
            </th>
          })}
        </tr></thead>
        <tbody>{rows.slice(start, end).map((row, ordinal) => {
          const absolute = start + ordinal
          const height = sizing.sizeFor('row', String(row.row))
          const rowSelected = !!bounds && (selection?.kind === 'rows' || selection?.kind === 'all') && absolute >= bounds.top && absolute <= bounds.bottom
          return <tr key={row.row} data-tall-row={height !== undefined && height > rowHeight || undefined}
            style={height === undefined ? undefined : { '--worksheet-row-height': height + 'px' } as CSSProperties}>
            <td className="row-index" data-selected={rowSelected} data-sheet-kind="row" data-sheet-row={row.row}>
              <button type="button" data-sheet-control className="worksheet-row-select" aria-label={'选择来源第 ' + row.row + ' 行'}
                aria-pressed={rowSelected} onClick={event => mark({ row: row.row, column: columns[0]?.variable.id ?? '' }, 'rows', event.shiftKey)}>{row.row}</button>
              <WorksheetResizeHandle axis="row" label={`调整第 ${row.row} 行高度`} size={height ?? rowHeight}
                active={sizing.preview?.axis === 'row' && sizing.preview.key === String(row.row)}
                preview={size => sizing.setPreview(size === undefined ? undefined : { axis: 'row', key: String(row.row), size })}
                save={size => sizing.change('row', String(row.row), size)} />
            </td>
            {columns.map((column, c) => {
              const v = column.variable, point = { row: row.row, column: v.id }, address = coordinateFor(row, column)
              const isEditing = editing?.row === row.row && editing.column === v.id
              const display = cellText(row.values[v.id] ?? null, v, labels)
              const protectedValue = formulaCells.has(address)
              const marked = !!bounds && absolute >= bounds.top && absolute <= bounds.bottom && c >= bounds.left && c <= bounds.right
              const end = marked && selection?.kind === 'cells' && selection.end.row === point.row && selection.end.column === point.column
              return <td key={v.id} data-selected={marked} data-active-cell={end}
                data-sheet-kind="cell" data-sheet-row={row.row} data-sheet-column={v.id}
                className={[v.type === 'number' && 'numeric', isEditing && 'editing-cell', layout.frozen && c === 0 && 'worksheet-frozen'].filter(Boolean).join(' ')}>
                {isEditing ? <textarea aria-label={'编辑 ' + address + ' ' + v.name} autoFocus rows={1} value={draft}
                  onFocus={event => event.currentTarget.setSelectionRange(draft.length, draft.length)}
                  onChange={event => setDraft(event.target.value)} onBlur={() => finishEditor(0, false)} onKeyDown={event => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Escape') {
                      event.stopPropagation(); event.preventDefault()
                      cancelled.current = true; setEditing(undefined); goTo(point)
                    } else if (event.key === 'Tab' || event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      finishEditor(event.key === 'Tab' ? event.shiftKey ? -1 : 1 : 0)
                    }
                  }} /> :
                  <button type="button" className={'worksheet-cell' + (protectedValue ? ' formula-cell' : '')}
                    aria-label={address + ' ' + v.name + (display === '' ? ' 空单元格' : ' ' + display)}
                    title={protectedValue ? t('Excel 公式结果') : display} tabIndex={end ? 0 : -1} data-cell={address}
                    onClick={event => mark(point, 'cells', event.shiftKey)}
                    onDoubleClick={() => startEditor(point)}
                    onPointerDown={event => {
                      if (event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey) return
                      dragged.current = { point, moved: false }
                    }}
                    onPointerEnter={event => {
                      const drag = dragged.current
                      if (!drag || !(event.buttons & 1) || drag.point.row === point.row && drag.point.column === point.column && !drag.moved) return
                      drag.moved = true
                      setSelection({ kind: 'cells', start: drag.point, end: point })
                    }}>{display}</button>}
              </td>
            })}
          </tr>
        })}</tbody>
      </table>
      {!rows.length && <p className="table-empty">{t('没有符合条件的记录。')}</p>}
    </div>
    <div className="worksheet-footer" aria-label={t('工作表状态')}>
      <span className="worksheet-page-range" title={`显示第 ${start + 1} 至 ${end} 行，当前视图共 ${rows.length} 行`}>
        {numberText(rows.length ? start + 1 : 0)}–{numberText(end)} / {numberText(rows.length)}
      </span>
      {selection && bounds && <span className="worksheet-selection-status" aria-label={t('选区状态')}
        title={stats ? [`非空 ${numberText(stats.nonempty)}`, ...(stats.numeric ?
          [`合计 ${numberText(stats.sum)}`, `平均 ${numberText(stats.sum / stats.numeric)}`] : [])].join(' · ') : undefined}>
        <strong>{coordinate}</strong><span>{numberText(marked)} 格</span>
      </span>}
      {(!!filterCount || viewRestricted || !!sorts.length) && <span className="worksheet-filter-status"
        title={[`列筛选 ${filterCount} 项`, viewRestricted ? '搜索筛选已应用' : '', `${sorts.length} 级排序`].filter(Boolean).join(' · ')}>
        {filterCount || viewRestricted ? t('已筛选') : t('已排序')}
      </span>}
      {(message || workbookStatus) && <span className="worksheet-footer-message" role="status" title={message || workbookStatus}>{message || workbookStatus}</span>}
      <div className="worksheet-footer-controls">
        <button type="button" className="icon-button" title={t('工作表信息')} aria-label={t('工作表信息')} onClick={showInfo}><Info size={14} /></button>
        {lastPage > 0 && <>
          <button type="button" className="icon-button" onClick={() => setPage(visiblePage - 1)} disabled={visiblePage === 0} aria-label={t('上一页')}><ChevronLeft size={15} /></button>
          <button type="button" className="icon-button" onClick={() => setPage(visiblePage + 1)} disabled={visiblePage >= lastPage} aria-label={t('下一页')}><ChevronRight size={15} /></button>
        </>}
      </div>
    </div>
    {detailed && <ColumnDetailDialog key={detailColumn} column={detailed} rows={data.records} labels={labels} jump={goTo}
      close={() => setDetailColumn('')} />}
    {error && <p className="sheet-editor-error" role="alert">{error}</p>}
    {menuColumn && <ColumnFilterDialog key={columnMenu} column={menuColumn} records={data.records} filter={filters[columnMenu]} sorts={sorts} labels={labels}
      close={() => setColumnMenu('')} apply={value => filterColumn(columnMenu, value)}
      setSort={(value, append) => sortColumn(menuColumn, value, append)}
      removeSort={() => { setSorts(all => all.filter(rule => rule.id !== columnMenu)); setPage(0); setColumnMenu('') }}
      hide={() => { updateColumns([...hidden, columnMenu]); setColumnMenu('') }}
      fit={() => { sizing.change('column', columnMenu, idealWidth(menuColumn, data.records, labels, 800)); setColumnMenu('') }}
      inspect={() => { mark({ row: first?.row ?? 0, column: columnMenu }, 'columns'); setDetailColumn(columnMenu); setColumnMenu('') }} />}
    {dialog === 'columns' && <WorksheetColumnsDialog columns={allColumns} hidden={hidden} frozen={layout.frozen} close={() => setDialog(undefined)}
      change={updateColumns} freeze={value => saveLayout({ ...layout, frozen: value })} />}
    {dialog === 'find' && <WorksheetFindDialog rows={rows} columns={columns} selectedRows={chosenRows} selectedColumns={chosenColumns}
      close={() => setDialog(undefined)} jump={goTo} edit={(changes, label) => apply(changes, label, false)} />}
    {dialog === 'paste' && <WorksheetPasteDialog close={() => setDialog(undefined)} apply={paste} error={error} />}
    {dialog === 'locate' && <WorksheetAddressDialog initial={coordinate.includes('整张') ? '' : coordinate}
      close={() => setDialog(undefined)} locate={enterAddress} />}
    {context && <WorksheetContext x={context.x} y={context.y} label={context.kind === 'row' ? t('行操作') :
      context.kind === 'column' ? t('列操作') : context.kind === 'corner' ? t('工作表操作') : t('选区操作')}
      items={contextItems(context)} close={closeContext} />}
    {sizeAxis && <WorksheetSizeDialog axis={sizeAxis} count={sizeAxis === 'column' ? sizeColumns.length : sizeRows.length}
      initial={sizeAxis === 'column' ? widths[columnIndices.get(sizeColumns[0]?.variable.id) ?? 0] ?? 112 :
        sizing.sizeFor('row', String(sizeRows[0]?.row)) ?? rowHeight}
      close={() => setSizeAxis(undefined)} commit={value => resizeSelection(sizeAxis, value)} />}
    {previewRow && previewColumn && <WorksheetValueDialog
      address={coordinateFor(previewRow, previewColumn)} label={previewColumn.variable.name}
      value={cellText(previewValue, previewColumn.variable, labels)}
      close={() => setViewCell(undefined)} copy={() => copyToClipboard(String(previewValue ?? ''))} />}

  </>
}

function coordinateFor(row: RecordRow | undefined, column: SheetColumn) {
  return column.letter + (row?.row ?? '')
}

function isTextEntry(target: EventTarget | null) {
  return target instanceof Element && !!target.closest('textarea, input, select, [contenteditable=true]')
}

async function copyToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return } catch { /* The desktop webview can use the selection fallback. */ }
  }
  fallbackCopy(text)
}

function fallbackCopy(text: string) {
  const box = document.createElement('textarea')
  const original = document.activeElement
  box.value = text
  box.style.position = 'fixed'
  box.style.opacity = '0'
  const container = document.querySelector('dialog[open]') ?? document.body
  container.append(box)
  box.select()
  try {
    if (!document.execCommand('copy')) throw new Error('无法访问剪贴板。可在选区内使用系统复制快捷键。')
  } finally {
    box.remove()
    if (original instanceof HTMLElement) original.focus()
  }
}
