import { useTranslation } from './interface-language'
import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import type { ChartType } from './chart-data'
import type { ChartPainter } from './chart-drawing'
import { chartExample } from './chart-examples'
import { ChartPreview } from './chart-preview'
import type { Field, Role, Template } from './chart-templates'
import { glossaryExplanation } from './glossary'
import { TechnicalTerm, TechnicalText } from './technical-text'

export type GuideRole = Role | 'title' | 'cutX' | 'cutY' | 'baseline' | 'window' | 'filter' | 'focus'
type Location = 'bottom' | 'left' | 'plot' | 'heading' | 'legend' | 'source' | 'target' | 'middle' | 'second' | 'third' | 'band-top' | 'band-bottom' | 'cut-x' | 'cut-y'
export type Guide = { role: GuideRole; label: string; note: string; location: Location }

const positionGuide: Record<GuideRole, [note: string, Location]> = {
  x: ['横轴取值', 'bottom'], y: ['纵轴取值', 'left'], z: ['点的大小', 'plot'],
  series: ['区分颜色或系列', 'legend'], panel: ['每组绘成一幅图', 'plot'], other: ['第二条线或比较值', 'plot'],
  lo: ['区间的较低边界', 'band-bottom'], hi: ['区间的较高边界', 'band-top'],
  mid: ['中间阶段列', 'middle'], source: ['连线从这里流出', 'source'], target: ['连线从这里流入', 'target'],
  period: ['控制显示的时点', 'heading'], name: ['图中点或事件的名称', 'plot'],
  row: ['从上到下排列', 'left'], col: ['从左到右排列', 'bottom'], image: ['点或节点的图片', 'plot'],
  title: ['显示在图的上方', 'heading'], cutX: ['控制竖直分界线', 'cut-x'], cutY: ['控制水平分界线', 'cut-y'],
  baseline: ['计算偏离的参考值', 'cut-y'], window: ['每个均值包含的期数', 'plot'],
  filter: ['决定哪些数据进入图中', 'plot'], focus: ['图中突出显示的对象', 'plot'],
}

const horizontalBars = new Set(['horizontal', 'horizontalPercent', 'horizontalStack', 'colored', 'pyramid',
  'signed', 'signedStack', 'target', 'dumbbell', 'arrow', 'dot', 'lollipop'])

export function guideFor(role: GuideRole, label: string, template?: Template, extraStage = false): Guide {
  const { family, style } = template ?? {}
  let [note, location] = positionGuide[role]
  if (family === 'flow' && style !== 'funnel') {
    if (role === 'source') [note, location] = [style === 'network' ? '填流向起点，如第一列' : '第一列的起点', 'source']
    if (role === 'target') [note, location] = style === 'steps' && extraStage ? ['第三列的去向', 'third'] : ['右侧流入的节点', 'target']
    if (style === 'steps' && role === 'mid') [note, location] = ['第二列的中间阶段', extraStage ? 'second' : 'middle']
    if (style === 'steps' && role === 'period') [note, location] = ['末列的附加阶段', 'target']
    if (role === 'y') [note, location] = ['控制流带宽度', 'plot']
  }
  if (family === 'flow' && style === 'funnel') {
    if (role === 'x') [note, location] = ['从上到下的阶段', 'left']
    if (role === 'y') [note, location] = ['控制各层宽度', 'plot']
  }
  if (family === 'network' && (role === 'source' || role === 'target' || role === 'y')) {
    [note, location] = [role === 'y' ? '控制连接的粗细' : role === 'source' ? '连线的起点' : '连线的终点', 'plot']
  }
  if ((family === 'bars' && style && horizontalBars.has(style)) || (family === 'trend' && style === 'vertical')) {
    if (role === 'x') [note, location] = ['沿纵向排列', 'left']
    if (role === 'y') [note, location] = ['决定横向位置或长度', 'bottom']
  }
  if (family === 'bars' && style === 'symbols') {
    if (role === 'x') [note, location] = ['从左到右的类别', 'bottom']
    if (role === 'y') [note, location] = ['控制符号大小', 'plot']
  }
  if ((family === 'tiles' || family === 'radar' || family === 'parts') && (role === 'x' || role === 'y')) {
    if (family === 'radar') [note, location] = [role === 'x' ? '每个类别占一根辐轴' : '沿辐轴的距离或长度', 'plot']
    else if (family === 'parts') [note, location] = [role === 'x' ? '各组成类别' : '各组成的占比', role === 'x' ? 'legend' : 'plot']
    else [note, location] = [role === 'x' ? '每个网格内的类别或顺序' : '网格内图形的大小', 'plot']
  }
  if (family === 'heat' && role === 'y') [note, location] = ['映射为格子的颜色深浅', 'plot']
  if (family === 'distribution' && style === 'forest') {
    if (role === 'series') [note, location] = ['左侧逐行的估计项', 'left']
    if (role === 'lo' || role === 'hi') [note, location] = [role === 'lo' ? '区间线左端' : '区间线右端', 'plot']
  }
  return { role, label, note, location }
}

export function guideForField(field: Field, template: Template, extraStage: boolean) {
  return guideFor(field.role, field.label, template, extraStage)
}

export function basicGuide(type: ChartType, role: 'x' | 'y', label: string): Guide {
  if (type === 'bar') return { role, label, note: '左侧纵向排列的类别', location: 'left' }
  if (type === 'pie') return { role, label, note: '每个类别占一块扇形', location: 'plot' }
  return guideFor(role, label)
}

export function GuidedSetting({ guide, active, activate, children }: {
  guide: Guide; active?: GuideRole; activate: (role?: GuideRole) => void
  children: (description: string) => ReactNode
}) {
  const id = useId()
  const [, label, qualifier] = /^(.*?)（([^（）]+)）$/u.exec(guide.label) ?? ['', guide.label, '']
  const definition = glossaryExplanation(guide.label) ?? glossaryExplanation(label) ?? guide.note
  return <label className="chart-guided-setting" data-guided={active === guide.role}
    onPointerEnter={() => activate(guide.role)} onFocus={() => activate(guide.role)} onChange={() => activate(guide.role)}
    onPointerLeave={() => activate(undefined)} onBlur={() => activate(undefined)}>
    <TechnicalTerm text={label} explanation={definition} passive />
    <span id={id} className="chart-setting-hint">（{guide.note}{qualifier && `，${qualifier === '可选' ? '可留空' : qualifier}`}）</span>
    {children(id)}
  </label>
}

export function GuidedChart({ canvas, paint, title, guide, mode }: {
  canvas: RefObject<HTMLCanvasElement | null>; paint: ChartPainter; title: string; guide?: Guide
  mode: 'basic' | 'advanced' | 'basic-sketch' | 'advanced-sketch'
}) {
  return <div className="chart-guided-preview" data-chart-mode={mode}>
    <ChartPreview canvas={canvas} paint={paint} title={title} />
    {guide && <div className="chart-position-marker" data-location={guide.location} data-chart-guide={guide.role}>
      <span role="status">{guide.label.replace(/（.*）$/u, '')}</span>
    </div>}
  </div>
}

const blankPaint: ChartPainter = () => {}

export function ChartSketch({ name, guide, advanced = false, reason, openData, advice }: {
  name: string; guide?: Guide; advanced?: boolean; reason: string; openData?: () => void; advice: ReactNode
}) {
  const t = useTranslation()
  const [paint, setPaint] = useState<ChartPainter>()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let active = true
    void chartExample(name).then(draw => { if (active) setPaint(() => draw) }).catch(() => {})
    return () => { active = false }
  }, [name])
  return <figure className="panel chart-figure chart-sketch" aria-label={name + '草图'}>
    <div className="panel-header"><h3>{t('图表草图')}</h3>{openData &&
      <button type="button" className="button secondary" onClick={openData}>{t('导入项目数据')}</button>}</div>
    <GuidedChart canvas={canvas} paint={paint ?? blankPaint} title={name + '结构示意'} guide={guide}
      mode={advanced ? 'advanced-sketch' : 'basic-sketch'} />
    <figcaption><div className="table-note"><TechnicalText text={reason} /></div>{advice}</figcaption>
  </figure>
}
