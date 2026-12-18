import { useTranslation } from './interface-language'
import { useId, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ChartPreview, plotChart } from './chart-preview'
import type { ChartPainter } from './chart-drawing'
import { numberText } from './research'
import { TechnicalText } from './technical-text'
import type { KnowledgeFigure as Figure } from './knowledge-figures'

export function KnowledgeFigure({ figure }: { figure: Figure }) {
  const t = useTranslation()
  const title = useId()
  return <figure className="knowledge-figure" aria-labelledby={title}>
    <header className="knowledge-figure-heading">
      <h3 id={title}><TechnicalText text={figure.title} /></h3>
      <span className="muted">{t('虚构数据')}</span>
    </header>
    {figure.kind === 'bars' ? <BarFigure figure={figure} /> : figure.kind === 'intervals' ?
      <IntervalFigure figure={figure} /> : <PlotFigure figure={figure} />}
  </figure>
}

function BarFigure({ figure }: { figure: Extract<Figure, { kind: 'bars' }> }) {
  const t = useTranslation()
  const [selected, setSelected] = useState(0)
  const view = figure.views[selected]
  const showUnit = (value: number) => numberText(value) + (figure.unit === '%' ? '%' : ' ' + figure.unit)
  return <>
    {figure.views.length > 1 && <div className="segmented knowledge-figure-switch" role="group" aria-label={t('比较范围')}>
      {figure.views.map(({ label }, index) => <button type="button" key={label} aria-pressed={selected === index}
        onClick={() => setSelected(index)}>{label}</button>)}
    </div>}
    <ul className="knowledge-bars" aria-label={view.label}>
      {view.bars.map(({ label, value, detail }, index) => <li key={label} className="knowledge-figure-row">
        <span>{label}{detail && <small>{detail}</small>}</span>
        <span className="knowledge-bar-track" aria-hidden="true"><span className={index % 2 ? 'comparison-bar' : ''}
          style={{ width: `${value / figure.limit * 100}%` }} /></span>
        <strong>{showUnit(value)}</strong>
      </li>)}
      <li className="knowledge-figure-row" aria-hidden="true"><span />
        <span className="knowledge-figure-scale"><span>0</span><span>{numberText(figure.limit / 2)}</span><span>{showUnit(figure.limit)}</span></span>
      </li>
    </ul>
    <figcaption aria-live="polite"><strong>{t('读图')}</strong> <TechnicalText text={view.reading} /></figcaption>
  </>
}

function IntervalFigure({ figure }: { figure: Extract<Figure, { kind: 'intervals' }> }) {
  const t = useTranslation()
  const min = Math.min(0, ...figure.intervals.map(item => item.low)) - 1
  const max = Math.max(0, ...figure.intervals.map(item => item.high)) + 1
  const at = (value: number) => (value - min) / (max - min) * 100
  const axis = { '--knowledge-zero': `${at(0)}%` } as CSSProperties
  return <>
    <p className="knowledge-figure-legend muted"><TechnicalText text={t('点表示均值差，线表示 95% 置信区间。')} /></p>
    <ul className="knowledge-bars" style={axis} aria-label={t('均值差与区间')}>
      {figure.intervals.map(({ label, estimate, low, high }) => <li key={label} className="knowledge-figure-row">
        <span>{label}</span>
        <span className="knowledge-interval-track" aria-hidden="true">
          <span className="knowledge-interval-line" style={{ left: `${at(low)}%`, width: `${at(high) - at(low)}%` }} />
          <span className="knowledge-interval-dot" style={{ left: `${at(estimate)}%` }} />
        </span>
        <strong>{numberText(estimate)} {figure.unit}<small>{numberText(low)} 至 {numberText(high)}</small></strong>
      </li>)}
      <li className="knowledge-figure-row" aria-hidden="true"><span />
        <span className="knowledge-figure-scale knowledge-interval-scale"><span>{min}</span><span>0</span><span>{max} {figure.unit}</span></span>
      </li>
    </ul>
    <figcaption><strong>{t('读图')}</strong> <TechnicalText text={figure.reading} /></figcaption>
  </>
}

function PlotFigure({ figure }: { figure: Extract<Figure, { kind: 'plot' }> }) {
  const t = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const paint = useMemo<ChartPainter>(() => (context, width, height) =>
    plotChart(context, width, height, figure.plot, figure.title, figure.xLabel, figure.yLabel, true), [figure])
  return <>
    <ChartPreview canvas={canvas} paint={paint} title={`${figure.title}。横轴${figure.xLabel}，纵轴${figure.yLabel}。`}
      className="knowledge-canvas" />
    <details className="knowledge-figure-data">
      <summary>{t('查看示意数值')}</summary>
      <table>
        <thead><tr>{figure.table.columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{figure.table.rows.map(([left, right], index) => <tr key={index}><td>{left}</td><td>{right}</td></tr>)}</tbody>
      </table>
    </details>
    <figcaption><strong>{t('读图')}</strong> <TechnicalText text={figure.reading} /></figcaption>
  </>
}
