import { TechnicalText } from './technical-text'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, FolderOpen, X } from 'lucide-react'
import { PageSizeContext } from './preferences'
import { displayValue, numberText } from './research'
import type { Dataset, RecordRow } from './research'

export function PageHeading({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <header className="page-heading">
    <h1><TechnicalText text={title} /></h1>{children && <p>{typeof children === 'string' ? <TechnicalText text={children} /> : children}</p>}
    {actions && <div className="module-tools" role="group" aria-label={`${title}操作`}>{actions}</div>}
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
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return <dialog ref={dialog} className={`dialog ${className}`} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); if (!closeDisabled) close() }}>
    <header><h2 id={id}><TechnicalText text={title} passive /></h2>
      <button className="icon-button" type="button" onClick={close} disabled={closeDisabled} aria-label="关闭"><X size={20} /></button>
    </header>
    {children}
  </dialog>
}

export function Metrics({ items }: { items: { label: string; value: number; note?: string }[] }) {
  return <dl className="metrics">
    {items.map(item => <div className="metric" key={item.label}>
      <dt><TechnicalText text={item.label} /></dt><dd>{numberText(item.value)}</dd>{item.note && <small>{item.note}</small>}
    </div>)}
  </dl>
}

export function Paginated({ count, children, dense = false }: { count: number; children: (start: number, end: number) => ReactNode; dense?: boolean }) {
  const sizes = useContext(PageSizeContext)
  const pageSize = dense ? sizes.worksheetPageSize : sizes.pageSize
  const [offset, setOffset] = useState(0)
  const last = Math.max(0, Math.ceil(count / pageSize) - 1)
  const visiblePage = Math.min(last, Math.floor(offset / pageSize))
  const start = visiblePage * pageSize
  const end = Math.min(start + pageSize, count)
  return <>
    {children(start, end)}
    <div className="pagination">
      <span>{count ? `第 ${numberText(start + 1)}–${numberText(end)} 条，共 ${numberText(count)} 条` : '共 0 条'}</span>
      <div className="actions">
        <button type="button" className="icon-button" onClick={() => setOffset(start - pageSize)} disabled={visiblePage === 0} aria-label="上一页"><ChevronLeft size={17} /></button>
        <button type="button" className="icon-button" onClick={() => setOffset(start + pageSize)} disabled={visiblePage >= last} aria-label="下一页"><ChevronRight size={17} /></button>
      </div>
    </div>
  </>
}

export function RecordTable({ data, records, reasons }: {
  data: Dataset; records: RecordRow[]; reasons?: Map<RecordRow, string>
}) {
  return <Paginated count={records.length}>{(start, end) =>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="来源数据表">
      <table>
        <thead><tr><th scope="col"><TechnicalText text="来源行" /></th>{reasons && <th scope="col">排除规则</th>}
          {data.variables.map(variable => <th className={variable.type === 'number' ? 'numeric' : ''} key={variable.id} scope="col">
            <TechnicalText text={variable.name} /></th>)}
        </tr></thead>
        <tbody>{records.slice(start, end).map(row => <tr key={row.row}>
          <td className="row-index">{row.row}</td>{reasons && <td>{reasons.get(row)}</td>}
          {data.variables.map(variable => <td key={variable.id} className={variable.type === 'number' ? 'numeric' : ''}>
            {displayValue(row.values[variable.id] ?? null, variable)}</td>)}
        </tr>)}</tbody>
      </table>
      {!records.length && <p className="table-empty">没有符合条件的记录</p>}
    </div>}
  </Paginated>
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试。'
}
