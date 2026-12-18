import { Fragment, useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { numberText } from './research'
import './result-table.css'

// A trackpad may hide the scrollbar even when a table has more columns.
// Use the actual table and viewport widths, including after resizing the sidebar.
export function TableViewport({ label, columns, children }: { label: string; columns: number; children: ReactNode }) {
  const t = useTranslation()
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  const measure = useCallback(() => {
    const view = ref.current
    if (!view) return
    const left = view.scrollLeft > 1
    const right = view.scrollWidth - view.clientWidth - view.scrollLeft > 1
    setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right })
  }, [])
  useLayoutEffect(() => {
    const view = ref.current!
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    if (view.firstElementChild) observer.observe(view.firstElementChild)
    view.addEventListener('scroll', measure, { passive: true })
    return () => {
      view.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [columns, label, measure])
  function move(direction: number) {
    const view = ref.current!
    const pinned = view.querySelector<HTMLElement>('.cross-result .row-label')?.offsetWidth ?? 0
    view.scrollBy({ left: direction * Math.max(64, view.clientWidth - pinned - 32) })
    measure()
  }
  return <div className="result-viewport">
    {(edges.left || edges.right) && <div className="table-shift">
      <span>{t('共 {n} 列，可横向查看', { n: columns })}</span>
      <button type="button" className="icon-button" aria-controls={id} aria-label={t('向左查看表格')} disabled={!edges.left}
        onClick={() => move(-1)}><ChevronLeft size={16} /></button>
      <button type="button" className="icon-button" aria-controls={id} aria-label={t('向右查看表格')} disabled={!edges.right}
        onClick={() => move(1)}><ChevronRight size={16} /></button>
    </div>}
    <div id={id} ref={ref} className="table-scroll" tabIndex={0} role="region" aria-label={label}>{children}</div>
  </div>
}

export function CrossResultTable({ first, levels, rows, active }: {
  first: string; levels: string[]; rows: (number | string)[][]; active: number
}) {
  const t = useTranslation()
  return <table className="result-table cross-result">
    <colgroup span={2} />
    {levels.map((_, i) => <colgroup key={i} span={2} />)}
    <thead>
      <tr>
        <th scope="col" rowSpan={2} className="row-label">{first}</th>
        <th scope="col" rowSpan={2} className="numeric"><TechnicalText text={t('分母')} /></th>
        {levels.map((level, i) => <th key={i} scope="colgroup" colSpan={2} data-current={i === active}>{level}</th>)}
      </tr>
      <tr>{levels.map((level, i) => <Fragment key={i}>
        <th scope="col" className="numeric group-start" aria-label={t('「{level}」计数', { level })} data-current={i === active}>{t('计数')}</th>
        <th scope="col" className="numeric" aria-label={t('「{level}」组内比例', { level })} data-current={i === active}>
          <TechnicalText text={t('组内比例')} /></th>
      </Fragment>)}</tr>
    </thead>
    <tbody>{rows.map(([label, total, ...values], index) => <tr key={index}>
      <th scope="row" className="row-label">{label}</th>
      <td className="numeric">{numberText(Number(total))}</td>
      {values.map((value, i) => <td key={i} className={'numeric' + (i % 2 ? '' : ' group-start')}
        data-current={Math.floor(i / 2) === active}>{typeof value === 'number' ? numberText(value) : value}</td>)}
    </tr>)}</tbody>
  </table>
}
