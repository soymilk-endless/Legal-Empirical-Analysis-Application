import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { useContext, useLayoutEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, FolderOpen, X } from 'lucide-react'
import { PageSizeContext } from './preferences'
import { displayValue, numberText } from './research'
import type { Dataset, RecordRow } from './research'

export function PageHeading({ title, children, actions, compact }: { title: string; children?: ReactNode; actions?: ReactNode; compact?: boolean }) {
  const t = useTranslation()
  if (compact) return <header className="work-title">
    <div><h1>{title}</h1>{children && <p>{children}</p>}</div>
    {actions && <div className="actions wrap" role="group" aria-label={t('{title}操作', { title })}>{actions}</div>}
  </header>
  return <header className="page-heading">
    <h1><TechnicalText text={title} /></h1>{children && <p>{typeof children === 'string' ? <TechnicalText text={children} /> : children}</p>}
    {actions && <div className="module-tools" role="group" aria-label={t('{title}操作', { title })}>{actions}</div>}
  </header>
}

export function Empty({ title, children, action, icon }: {
  title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode
}) {
  return <div className="empty panel">
    <span className="empty-icon">{icon ?? <FolderOpen size={29} />}</span>
    <h2><TechnicalText text={title} /></h2>{children && <p>{typeof children === 'string' ? <TechnicalText text={children} /> : children}</p>}{action}
  </div>
}

export function Modal({ title, children, close, closeDisabled = false, className = '' }: {
  title: string; children: ReactNode; close: () => void; closeDisabled?: boolean; className?: string
}) {
  const t = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const trigger = document.activeElement
    element.showModal()
    return () => {
      element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected && document.activeElement === document.body) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [])
  return <dialog ref={dialog} className={`dialog ${className}`} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); if (!closeDisabled) close() }}>
    <header><h2 id={id}><TechnicalText text={title} passive /></h2>
      <button className="icon-button" type="button" onClick={close} disabled={closeDisabled} aria-label={t('关闭')}><X size={20} /></button>
    </header>
    {children}
  </dialog>
}

export function Metrics({ items }: { items: { label: string; value: number; note?: string }[] }) {
  const t = useTranslation()
  return <dl className="metrics">
    {items.map(item => <div className="metric" key={item.label}>
      <dt><TechnicalText text={t(item.label)} /></dt><dd>{numberText(item.value)}</dd>{item.note && <small>{t(item.note)}</small>}
    </div>)}
  </dl>
}

export function Paginated({ count, children, dense = false }: { count: number; children: (start: number, end: number) => ReactNode; dense?: boolean }) {
  const t = useTranslation()
  const sizes = useContext(PageSizeContext)
  const pageSize = dense ? sizes.worksheetPageSize : sizes.pageSize
  const [offset, setOffset] = useState(0)
  const last = Math.max(0, Math.ceil(count / pageSize) - 1)
  const visiblePage = Math.min(last, Math.floor(offset / pageSize))
  const start = visiblePage * pageSize
  const end = Math.min(start + pageSize, count)
  if (!last) return <>{children(start, end)}</>
  return <>
    {children(start, end)}
    <div className="pagination">
      <span role="status">{t('第 {start}–{end} 条，共 {count} 条',
        { start: numberText(start + 1), end: numberText(end), count: numberText(count) })}</span>
      <div className="actions">
        <button type="button" className="icon-button" onClick={() => setOffset(start - pageSize)} disabled={visiblePage === 0} aria-label={t('上一页')}><ChevronLeft size={17} /></button>
        <label className="page-jump">
          <input key={visiblePage} aria-label={t('跳至页码')} title={t('输入页码，按回车跳转')} inputMode="numeric"
            defaultValue={visiblePage + 1} enterKeyHint="go" onFocus={e => e.target.select()} onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.value = String(visiblePage + 1); e.currentTarget.blur() }
              if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
            }} onBlur={e => {
              const text = e.target.value.normalize('NFKC').trim()
              const page = /^\d+$/u.test(text) ? Math.min(last + 1, Math.max(1, Number(text))) : visiblePage + 1
              e.target.value = String(page)
              setOffset((page - 1) * pageSize)
            }} />
          <span>/ {numberText(last + 1)}</span>
        </label>
        <button type="button" className="icon-button" onClick={() => setOffset(start + pageSize)} disabled={visiblePage >= last} aria-label={t('下一页')}><ChevronRight size={17} /></button>
      </div>
    </div>
  </>
}

export function RecordTable({ data, records, reasons, jump }: {
  data: Dataset; records: RecordRow[]; reasons?: Map<RecordRow, string>; jump?: (row: number) => void
}) {
  const t = useTranslation()
  return <Paginated count={records.length}>{(start, end) =>
    <div className="table-scroll" tabIndex={0} role="region" aria-label={t('来源数据表')}>
      <table>
        <thead><tr><th scope="col"><TechnicalText text={t('来源行')} /></th>{reasons && <th scope="col">{t('排除规则')}</th>}
          {data.variables.map(variable => <th className={variable.type === 'number' ? 'numeric' : ''} key={variable.id} scope="col">
            <TechnicalText text={variable.name} /></th>)}
        </tr></thead>
        <tbody>{records.slice(start, end).map(row => <tr key={row.row}>
          <td className="row-index">{jump ? <button type="button" className="text-button"
            aria-label={t('定位来源行 {row}', { row: row.row })} onClick={() => jump(row.row)}>{row.row}</button> : row.row}</td>{reasons && <td>{reasons.get(row)}</td>}
          {data.variables.map(variable => <td key={variable.id} className={variable.type === 'number' ? 'numeric' : ''}>
            {displayValue(row.values[variable.id] ?? null, variable)}</td>)}
        </tr>)}</tbody>
      </table>
      {!records.length && <p className="table-empty">{t('没有符合条件的记录')}</p>}
    </div>}
  </Paginated>
}

export function errorMessage(error: unknown) {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return '本机可用存储空间不足。请先导出数据，释放空间后再试。'
  return error instanceof Error ? error.message : typeof error === 'string' && error ? error : '操作失败，请重试。'
}
