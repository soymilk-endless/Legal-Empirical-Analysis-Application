import { useTranslation } from './interface-language'
import { useMemo, useState } from 'react'
import { ArrowDownAZ, ArrowUpAZ, ChevronLeft, ChevronRight, Clipboard, LocateFixed, Search } from 'lucide-react'
import { isMissing, numberText } from './research'
import type { RecordRow, Variable } from './research'
import { Modal, Paginated } from './ui'
import { cellText, columnOptions, replaceText, searchText, batchCellLimit } from './worksheet-view'
import type { ColumnFilter, FilterOperation, SheetColumn, SheetPoint, SortColumn } from './worksheet-view'
import type { WorksheetEdit } from './workbook-sync'
import { worksheetSizeBounds } from "./worksheet-sizing"


const operations: { id: FilterOperation; label: string }[] = [
  { id: 'values', label: '按取值勾选' }, { id: 'contains', label: '包含' }, { id: 'excludes', label: '不包含' },
  { id: 'equals', label: '等于' }, { id: 'differs', label: '不等于' }, { id: 'starts', label: '开头是' },
  { id: 'ends', label: '结尾是' }, { id: 'gte', label: '大于或等于' }, { id: 'lte', label: '小于或等于' },
  { id: 'empty', label: '空白或缺失' }, { id: 'filled', label: '有值' },
]

export function ColumnDetailDialog({ column, rows, labels, jump, close }: {
  column: SheetColumn; rows: RecordRow[]; labels: boolean; jump: (point: SheetPoint, reveal?: boolean) => void; close: () => void
}) {
  const t = useTranslation()
  const [query, setQuery] = useState('')
  const { variable, letter } = column
  const summary = useMemo(() => {
    let missing = 0
    const values = new Set<string>()
    for (const row of rows) {
      const value = row.values[variable.id] ?? null
      if (isMissing(value, variable)) missing++
      else values.add(cellText(value, variable, labels))
    }
    return { missing, unique: values.size }
  }, [rows, variable, labels])
  const subset = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase()
    return keyword ? rows.filter(row => cellText(row.values[variable.id] ?? null, variable, labels).toLocaleLowerCase().includes(keyword) ||
      String(row.row) === keyword) : rows
  }, [rows, variable, labels, query])
  return <Modal title={letter + ' 列 · ' + variable.name} close={close} className="column-detail-dialog">
    <div className="dialog-body form-stack">
      <p className="muted">{numberText(rows.length)} 行 · {numberText(summary.unique)} 种取值 · {numberText(summary.missing)} 行缺失</p>
      <label className="search"><Search size={15} /><input type="search" aria-label={t('在整列内查看')} placeholder={t('查找取值或来源行号')}
        value={query} onChange={event => setQuery(event.target.value)} /></label>
    <Paginated key={query} count={subset.length}>{(start, end) =>
      <div className="column-value-scroll" tabIndex={0} role="region" aria-label={t('全列值')}>
        {subset.length ? <table>
          <thead><tr><th scope="col">{t('来源行')}</th><th scope="col">{t('取值')}</th></tr></thead>
          <tbody>{subset.slice(start, end).map(row => {
            const value = row.values[variable.id] ?? null
            return <tr key={row.row}>
              <td><button type="button" className="text-button" aria-label={'定位到 ' + letter + row.row}
                onClick={() => { close(); jump({ row: row.row, column: variable.id }, true) }}>{row.row}</button></td>
              <td>{cellText(value, variable, labels) || '—'}</td>
            </tr>
          })}</tbody>
        </table> : <p className="table-empty">{t('没有匹配的取值。')}</p>}
      </div>
    }</Paginated>
    </div>
  </Modal>
}

export function ColumnFilterDialog({ column, records, filter, sorts, labels, close, apply, setSort, removeSort, hide, fit, inspect }: {
  column: SheetColumn; records: RecordRow[]; filter?: ColumnFilter; sorts: SortColumn[]; labels: boolean; close: () => void
  apply: (filter?: ColumnFilter) => void; setSort: (direction: SortColumn['direction'], append: boolean) => void
  removeSort: () => void; hide: () => void; fit: () => void; inspect: () => void
}) {
  const t = useTranslation()
  const { variable, letter } = column
  const [operator, setOperator] = useState<FilterOperation>(filter?.operator ?? 'values')
  const [operand, setOperand] = useState(filter?.text ?? '')
  const [appendSort, setAppendSort] = useState(false)
  const [query, setQuery] = useState('')
  const distinct = useMemo(() => columnOptions(records, variable, labels), [records, variable, labels])
  const [chosen, choose] = useState(() => new Set(filter?.operator === 'values' ? filter.values : distinct.map(item => item.key)))
  const valueMode = operator === 'values'
  const numeric = operator === 'gte' || operator === 'lte'
  const hasOperand = !valueMode && operator !== 'empty' && operator !== 'filled'
  const needle = query.trim().toLocaleLowerCase()
  const shown = needle ? distinct.filter(item => item.value.toLocaleLowerCase().includes(needle)) : distinct
  const active = sorts.findIndex(rule => rule.id === variable.id)
  function selectList(items: string[], checked: boolean) {
    choose(previous => {
      const next = new Set(previous)
      for (const item of items) { if (checked) next.add(item); else next.delete(item) }
      return next
    })
  }
  return <Modal title={letter + ' 列 · ' + variable.name} close={close} className="column-tools-dialog">
    <div className="dialog-body form-stack">
      <section aria-label={t('列操作')} className="form-stack">
        <div className="actions wrap">
          <button className="button secondary" type="button" onClick={() => setSort('asc', appendSort)}><ArrowUpAZ size={16} />{t('升序')}</button>
          <button className="button secondary" type="button" onClick={() => setSort('desc', appendSort)}><ArrowDownAZ size={16} />{t('降序')}</button>
          {active >= 0 && <button className="text-button" type="button" onClick={removeSort}>{t('移除此列排序')}</button>}
          {sorts.some(rule => rule.id !== variable.id) && <label className="checkbox">
            <input type="checkbox" checked={appendSort} onChange={event => setAppendSort(event.target.checked)} />{t('保留其他排序')}</label>}
        </div>
        <div className="actions wrap">
          <button className="text-button" type="button" onClick={inspect}>{t('查看整列')}</button>
          <button className="text-button" type="button" onClick={fit}>{t('自动列宽')}</button>
          <button className="text-button" type="button" onClick={hide}>{t('隐藏此列')}</button>
        </div>
      </section>
      <form className="form-stack" onSubmit={event => {
        event.preventDefault()
        if (hasOperand && (!operand.trim() || numeric && !Number.isFinite(Number(operand)))) return
        apply(valueMode && distinct.every(item => chosen.has(item.key)) ? undefined : { operator, text: operand.trim(), values: valueMode ? [...chosen] : [] })
      }}>
        <label>{t('筛选条件')}<select value={operator} onChange={event => setOperator(event.target.value as FilterOperation)}>
          {operations.filter(item => variable.type === 'number' || !['gte', 'lte'].includes(item.id))
            .map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        {hasOperand && <label>{t('筛选值')}<input type={numeric ? 'number' : 'text'} step={numeric ? 'any' : undefined} value={operand}
          onChange={event => setOperand(event.target.value)} required /></label>}
        {valueMode && <>
          <label className="search"><Search size={15} /><input type="search" aria-label={t('搜索筛选取值')} value={query}
            placeholder={t('搜索取值')} onChange={event => setQuery(event.target.value)} /></label>
          <div className="actions wrap">
            <button type="button" className="text-button" onClick={() => selectList(shown.map(item => item.key), true)}>{t('全选当前列表')}</button>
            <button type="button" className="text-button" onClick={() => selectList(shown.map(item => item.key), false)}>{t('清除当前列表')}</button>
            <small className="muted">已选 {numberText(chosen.size)} 项</small>
          </div>
          <Paginated key={query} count={shown.length}>{(start, end) => <div className="worksheet-option-list">
            {shown.slice(start, end).map(item => <label key={item.key} className="checkbox">
              <input type="checkbox" checked={chosen.has(item.key)} onChange={event => selectList([item.key], event.target.checked)} />
              <span>{item.value}</span><small>{numberText(item.count)} 行</small>
            </label>)}
            {!shown.length && <p className="table-empty">{t('没有匹配的取值。')}</p>}
          </div>}</Paginated>
        </>}
        <div className="actions wrap">
          <button className="button primary" type="submit">{t('应用筛选')}</button>
          {filter && <button className="button secondary" type="button" onClick={() => apply()}>{t('清除此列筛选')}</button>}
        </div>
      </form>
    </div>
  </Modal>
}

export function WorksheetColumnsDialog({ columns, hidden, frozen, close, change, freeze }: {
  columns: SheetColumn[]; hidden: string[]; frozen: boolean; close: () => void; change: (hidden: string[]) => void; freeze: (value: boolean) => void
}) {
  const t = useTranslation()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase()
  const shown = columns.filter(({ variable, letter }) => !needle || (letter + ' ' + variable.name).toLocaleLowerCase().includes(needle))
  return <Modal title={t('列显示设置')} close={close}>
    <div className="dialog-body form-stack">
      <label className="checkbox"><input type="checkbox" checked={frozen} onChange={event => freeze(event.target.checked)} />{t('冻结首个可见数据列')}</label>
      <label className="search"><Search size={15} /><input type="search" aria-label={t('查找列名')} placeholder={t('查找列名或列字母')} value={query}
        onChange={event => setQuery(event.target.value)} /></label>
      <Paginated key={query} count={shown.length}>{(start, end) => <div className="worksheet-option-list">
        {shown.slice(start, end).map(({ variable, letter }) => <label key={variable.id} className="checkbox">
          <input type="checkbox" checked={!hidden.includes(variable.id)}
            disabled={!hidden.includes(variable.id) && hidden.length >= columns.length - 1}
            onChange={event => change(event.target.checked ? hidden.filter(id => id !== variable.id) : [...hidden, variable.id])} />
          <span>{letter} · {variable.name}</span>
        </label>)}
      </div>}</Paginated>
    </div>
    <div className="dialog-actions">
      <button type="button" className="button secondary" disabled={!hidden.length} onClick={() => change([])}>{t('显示全部列')}</button>
      <button type="button" className="button primary" onClick={close}>{t('完成')}</button>
    </div>
  </Modal>
}

export function WorksheetFindDialog({ rows, columns, selectedRows, selectedColumns, close, jump, edit }: {
  rows: RecordRow[]; columns: SheetColumn[]; selectedRows?: RecordRow[]; selectedColumns?: SheetColumn[]
  close: () => void; jump: (point: SheetPoint) => void; edit: (changes: WorksheetEdit[], label: string) => string
}) {
  const t = useTranslation()
  const [text, setText] = useState('')
  const [replacement, setReplacement] = useState('')
  const [exact, setExact] = useState(false)
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [restricted, setRestricted] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const found = useMemo(() => {
    const matches: { row: number; column: SheetColumn; value: string }[] = []
    let count = 0
    if (text) for (const row of (restricted && selectedRows ? selectedRows : rows)) for (const column of (restricted && selectedColumns ? selectedColumns : columns)) {
      const value = String(row.values[column.variable.id] ?? '')
      if (searchText(value, text, exact, caseSensitive)) {
        count++
        if (matches.length < batchCellLimit) matches.push({ row: row.row, column, value })
      }
    }
    return { matches, count }
  }, [rows, columns, selectedRows, selectedColumns, text, exact, caseSensitive, restricted])
  const match = found.matches[Math.min(cursor, found.matches.length - 1)]
  function reset() { setCursor(0); setNotice(''); setError('') }
  function replace(all: boolean) {
    if (!match) return
    const chosen = all ? found.matches : [match]
    const changes = chosen.map(item => ({ row: item.row, variableId: item.column.variable.id,
      value: replaceText(item.value, text, replacement, exact, caseSensitive) }))
    const issue = edit(changes, '替换')
    setError(issue)
    setNotice(issue ? '' : (all ? '已处理 ' + numberText(changes.length) + ' 个匹配单元格。' : '已处理当前匹配单元格。'))
  }
  return <Modal title={t('查找和替换')} close={close}>
    <div className="dialog-body form-stack">
      <div className="form-grid">
        <label>{t('查找内容')}<input autoFocus value={text} onChange={event => { setText(event.target.value); reset() }} /></label>
        <label>{t('替换为')}<input value={replacement} onChange={event => { setReplacement(event.target.value); setNotice(''); setError('') }} /></label>
      </div>
      <div className="actions wrap">
        <label className="checkbox"><input type="checkbox" checked={exact} onChange={event => { setExact(event.target.checked); reset() }} />{t('匹配整个单元格')}</label>
        <label className="checkbox"><input type="checkbox" checked={caseSensitive} onChange={event => { setCaseSensitive(event.target.checked); reset() }} />{t('区分大小写')}</label>
        <label className="checkbox"><input type="checkbox" checked={restricted} disabled={!selectedRows}
          onChange={event => { setRestricted(event.target.checked); reset() }} />{t('仅在选区查找')}</label>
      </div>
      {text && <div className="worksheet-match">
        <p className="muted">{numberText(found.count)} 处匹配</p>
        {match && <>
          <p><strong>{match.column.letter}{match.row}</strong>　{match.value.slice(0, 600)}</p>
          <div className="actions wrap">
            <button className="icon-button" type="button" aria-label={t('上一个匹配')} disabled={found.matches.length <= 1}
              onClick={() => setCursor((Math.min(cursor, found.matches.length - 1) + found.matches.length - 1) % found.matches.length)}><ChevronLeft size={16} /></button>
            <span className="muted">{Math.min(cursor + 1, found.matches.length)} / {numberText(found.matches.length)}</span>
            <button className="icon-button" type="button" aria-label={t('下一个匹配')} disabled={found.matches.length <= 1}
              onClick={() => setCursor((cursor + 1) % found.matches.length)}><ChevronRight size={16} /></button>
            <button type="button" className="text-button" onClick={() => jump({ row: match.row, column: match.column.variable.id })}>
              <LocateFixed size={16} />{t('定位匹配')}</button>
          </div>
        </>}
      </div>}
      {notice && <p className="success" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="dialog-actions">
      <button className="button secondary" type="button" disabled={!match} onClick={() => replace(false)}>{t('替换当前匹配')}</button>
      <button className="button primary" type="button" disabled={!match || found.count > batchCellLimit} onClick={() => replace(true)}>{t('全部替换')}</button>
    </div>
  </Modal>
}

export function WorksheetPasteDialog({ close, apply, error = '' }: { close: () => void; apply: (text: string) => boolean; error?: string }) {
  const t = useTranslation()
  const [text, setText] = useState('')
  return <Modal title={t('粘贴到单元格')} close={close}>
    <form onSubmit={event => { event.preventDefault(); if (apply(text)) close() }}>
      <div className="dialog-body">
        {error && <p className="error" role="alert">{error}</p>}
        <label><Clipboard size={15} aria-hidden="true" />{t('从 Excel 复制的数据')}<textarea autoFocus rows={6} value={text}
          onChange={event => setText(event.target.value)} required /></label>
      </div>
      <div className="dialog-actions">
        <button className="button secondary" type="button" onClick={close}>{t('取消')}</button>
        <button type="submit" className="button primary">{t('粘贴')}</button>
      </div>
    </form>
  </Modal>
}

export function WorksheetAddressDialog({ initial, close, locate }: { initial: string; close: () => void; locate: (value: string) => string }) {
  const t = useTranslation()
  const [address, setAddress] = useState(initial)
  const [error, setError] = useState('')
  return <Modal title={t('定位单元格或选区')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      const issue = locate(address)
      if (issue) setError(issue)
      else close()
    }}>
      <div className="dialog-body form-stack">
        <label>{t('单元格或区域地址')}<input autoFocus value={address} maxLength={32} placeholder={t('B8、A2:C9 或 B:C')}
          onFocus={event => event.currentTarget.select()} onChange={event => { setAddress(event.target.value); setError('') }} required /></label>
        <p className="muted">{t('使用来源行号。输入 B:C 可选中两列，输入 2:4 可选中三行。')}</p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="dialog-actions"><button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button type="submit" className="button primary">{t('定位')}</button></div>
    </form>
  </Modal>
}

export function WorksheetSizeDialog({ axis, count, initial, close, commit }: {
  axis: 'column' | 'row'; count: number; initial: number; close: () => void; commit: (value: number) => void
}) {
  const t = useTranslation()
  const [value, setValue] = useState(String(initial))
  const title = axis === 'column' ? '列宽' : '行高'
  const { min, max } = worksheetSizeBounds[axis]
  return <Modal title={'设置' + title} close={close}>
    <form onSubmit={event => { event.preventDefault(); commit(Number(value)); close() }}>
      <div className="dialog-body form-stack">
        <label>{title}{t('（像素）')}<input type="number" autoFocus value={value} step={1} min={min} max={max} required
          onFocus={event => event.currentTarget.select()} onChange={event => setValue(event.target.value)} /></label>
        <p className="muted">应用到所选{axis === 'column' ? t('列') : '行'}，共 {numberText(count)} 项。</p>
      </div>
      <div className="dialog-actions"><button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button type="submit" className="button primary">{t('应用')}</button></div>
    </form>
  </Modal>
}

export function WorksheetValueDialog({ address, label, value, close, copy }: {
  address: string; label: string; value: string; close: () => void; copy: () => Promise<void>
}) {
  const t = useTranslation()
  const [status, setStatus] = useState('')
  return <Modal title={address + ' · ' + label} close={close}>
    <div className="dialog-body form-stack">
      <pre tabIndex={0} className="worksheet-cell-content" aria-label={t('完整单元格内容')}>{value || t('空单元格')}</pre>
      {status && <p className="muted" role="status">{status}</p>}
    </div>
    <div className="dialog-actions">
      <button type="button" className="button secondary" disabled={!value} onClick={async () => {
        try { await copy(); setStatus('已复制单元格内容。') }
        catch { setStatus('请选中文本后复制。') }
      }}>{t('复制内容')}</button>
      <button type="button" className="button primary" onClick={close}>{t('关闭内容')}</button>
    </div>
  </Modal>
}
