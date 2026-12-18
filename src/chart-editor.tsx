import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, ChevronLeft } from 'lucide-react'
import { methods } from './analysis-methods'
import type { AnalysisMethod } from './analysis-methods'
import { chartTypes, makeChart } from './chart-data'
import type { ChartPainter } from './chart-drawing'
import { ChartExport } from './chart-export'
import { AdvancedChartEditor } from './chart-advanced-editor'
import { advancedTemplates } from './chart-templates'
import { plotChart } from './chart-preview'
import { basicGuide, ChartSketch, GuidedChart, GuidedSetting, guideFor } from './chart-guide'
import { basicAdvice } from './chart-advice'
import { ChartAdvicePanel } from './chart-advice-panel'
import { basicDataAdvice, unboundDataAdvice } from './chart-data-advice'
import type { GuideRole } from './chart-guide'
import { alreadySaved, chartChanges, createChartView, type ChartTarget, type ChartView, type ChartSave, type ChartSpec } from './chart-view'
import { ChartScope, SaveChart, SavedCharts } from './chart-saved'
import { ChartLibrary } from './chart-library'
import { hiddenChartTemplates, onChartTemplatesChanged } from './local-graphics'
import { numberText, sampleRecords, worksheetSource } from './research'
import type { Dataset, Project, RecordRow } from './research'
import { PageHeading } from './ui'

const programs = ['describe', 'frequencies', 'crosstab', 'welch', 'anova', 'pearson', 'linear', 'logistic'] as const

export function ChartWorkspace({ project, openData, openAnalysis, selection, select, changeViews }: {
  project: Project; openData: () => void; openAnalysis: (method: AnalysisMethod) => void
  selection?: ChartTarget; select: (target?: ChartTarget) => void; changeViews: (views: ChartView[]) => void
}) {
  const t = useTranslation()
  const data = project.dataset
  const [hidden, setHidden] = useState(hiddenChartTemplates)
  useEffect(() => onChartTemplatesChanged(() => setHidden(hiddenChartTemplates())), [])
  const visibleSelection = selection && !hidden.has(selection.name) ? selection.name : undefined
  const active = !!visibleSelection
  const [restoredView, setRestoredView] = useState<string>()
  const saved = selection?.viewId ? data?.chartViews?.find(view =>
    view.id === selection.viewId && view.template === visibleSelection) : undefined
  const restore = !!saved && restoredView === saved.id
  const changes = data && saved ? chartChanges(saved, data, project.rules) : undefined
  const rules = saved && restore && changes?.canRestore && changes.newSample ? saved.rules : project.rules
  const sample = useMemo(() => data ? sampleRecords(data, rules).included : [], [data, rules])
  const save: ChartSave = {
    view: saved,
    stored: spec => !!data && alreadySaved(spec, data, rules),
    save: spec => {
      if (data && !alreadySaved(spec, data, rules)) changeViews([createChartView(spec, data, rules), ...data.chartViews ?? []])
    },
  }
  const returnButton = useRef<HTMLButtonElement>(null)
  const previousCard = useRef<{ button: HTMLButtonElement; scroll: number }>(undefined)

  useLayoutEffect(() => {
    if (active) {
      returnButton.current?.focus({ preventScroll: true })
      window.scrollTo({ top: 0 })
    } else if (previousCard.current) {
      previousCard.current.button.focus({ preventScroll: true })
      window.scrollTo({ top: previousCard.current.scroll })
      previousCard.current = undefined
    }
  }, [active])

  function open(target: ChartTarget, button: HTMLButtonElement) {
    previousCard.current = { button, scroll: window.scrollY }
    setRestoredView(undefined)
    select(target)
  }
  const context = data ? [data.synthetic && !data.source.includes('模拟数据') && t('模拟数据'), worksheetSource(data), t('纳入 {n} 条', { n: numberText(sample.length) }),
    t('{n} 条筛选规则', { n: rules.length })].filter(Boolean).join(' · ') : t('暂无项目数据')
  const notice = saved && data && <ChartScope saved={saved} data={data} rules={project.rules} restore={restore} setRestore={on => setRestoredView(on ? saved.id : undefined)} />
  const back = <button ref={returnButton} className="button secondary" type="button" onClick={() => select()}>
    <ChevronLeft size={16} aria-hidden="true" />{t('返回图表库')}
  </button>
  const advanced = visibleSelection ? advancedTemplates[visibleSelection] : undefined
  const basic = chartTypes.find(chart => chart.label === visibleSelection)

  return <>
    <div hidden={active}>
      <PageHeading compact title={t('图表库')}>{context}</PageHeading>
      {data && <SavedCharts data={data} hidden={hidden} change={changeViews}
        open={(view, button) => open({ name: view.template, viewId: view.id }, button)} />}
      <ChartLibrary hidden={hidden} data={data} select={(name, button) => open({ name }, button)} />
    </div>
    {visibleSelection && advanced && <>
      <PageHeading compact title={t('图表设置')} actions={back}>{context}</PageHeading>
      {notice}
      <AdvancedChartEditor key={saved?.id ?? visibleSelection} save={save} name={visibleSelection} template={advanced} data={data} sample={sample} openData={openData} />
    </>}
    {basic && <BasicChartEditor key={saved?.id ?? basic.id} save={save} context={context} notice={notice} spec={basic} data={data} sample={sample}
      openData={openData} openAnalysis={openAnalysis} back={back} />}
  </>
}

function BasicChartEditor({ spec, data, sample, openData, openAnalysis, back, save, context, notice }: {
  save: ChartSave; context: string; notice: ReactNode
  spec: typeof chartTypes[number]; data: Dataset | null; sample: RecordRow[]
  openData: () => void; openAnalysis: (method: AnalysisMethod) => void; back: ReactNode
}) {
  const t = useTranslation()
  const [title, setTitle] = useState(save.view?.title ?? '')
  const [xId, setXId] = useState(save.view?.fields.x ?? '')
  const [yId, setYId] = useState(save.view?.fields.y ?? '')
  const [activeGuide, setActiveGuide] = useState<GuideRole>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const type = spec.id
  const needsPair = spec.inputs.length === 2
  const categorical = type === 'bar' || type === 'pie'
  const available = data?.variables.filter(variable => variable.type === (categorical ? 'category' : 'number')) ?? []
  const x = xId ? available.find(variable => variable.id === xId) : available[0]
  const yChoices = needsPair ? available.filter(variable => variable.id !== x?.id) : []
  const y = yId && yId !== x?.id ? yChoices.find(variable => variable.id === yId) : yChoices[0]
  const chart = useMemo(() => x ? makeChart(type, sample, x, y) : undefined, [type, sample, x, y])
  const notices = useMemo(() => chart ? basicDataAdvice(type, chart, sample.length) : unboundDataAdvice(sample, { x, y }), [type, chart, sample, x, y])
  const advice = <ChartAdvicePanel conditions={basicAdvice[type]} notices={notices} />
  const chartTitle = title.trim() || (x ? `${x.name}${y ? ' × ' + y.name : ''} · ${spec.label}` : spec.label)
  const current: ChartSpec = { template: spec.label, title: chartTitle, fields: { ...(x && { x: x.id }), ...(y && { y: y.id }) } }
  const xLabel = x?.name ?? ''
  const yLabel = y ? y.name + (type === 'line' ? '（均值）' : '') : ''
  const paint = useMemo<ChartPainter | undefined>(() => chart ? (ctx, width, height) =>
    plotChart(ctx, width, height, chart.plot, (data?.synthetic ? t('模拟数据') + ' · ' : '') + chartTitle, xLabel, yLabel) : undefined,
    [chart, chartTitle, xLabel, yLabel, data?.synthetic, t])
  const titleGuide = guideFor('title', '图表标题')
  const xGuide = basicGuide(type, 'x', spec.inputs[0])
  const yGuide = needsPair ? basicGuide(type, 'y', spec.inputs[1]) : undefined
  const guide = [titleGuide, xGuide, yGuide].find(item => item?.role === activeGuide)
  const reason = !data ? '导入项目数据后即可选择绘图字段。' : !x || (needsPair && !y)
    ? (save.view && (xId && !x || yId && !y)) ? '原绘图字段的类型已变更，请重新选择匹配的字段。' : `该图需要${needsPair ? '两个不同的数值变量' : categorical ? '一个分类变量' : '一个数值变量'}。`
    : '当前样本没有可绘图的有效取值。'

  return <>
    <PageHeading compact title={t('图表设置')} actions={<>
      {back}
      {chart && <SaveChart context={save} spec={current} />}
      <ChartExport canvas={canvas} title={chartTitle} paint={paint} primary />
    </>}>{context}</PageHeading>
    {notice}
    <div className="section-stack">
      <div className="chart-editor-grid">
        <section className="panel chart-config">
          <div className="panel-header"><h2><TechnicalText text={spec.label} />{t('设置')}</h2></div>
          <div className="panel-body form-stack">
            <GuidedSetting guide={titleGuide} active={activeGuide} activate={setActiveGuide}>{hint =>
              <input aria-label={t('图表标题')} aria-describedby={hint} value={title} maxLength={120} placeholder={chartTitle}
                onChange={event => setTitle(event.target.value)} />}</GuidedSetting>
            <GuidedSetting guide={xGuide} active={activeGuide} activate={setActiveGuide}>{hint =>
              <select aria-label={xGuide.label} aria-describedby={hint} value={x?.id ?? ''} disabled={!available.length} onChange={event => setXId(event.target.value)}>
              {!x && <option value="">{t(available.length ? '请选择字段' : '暂无可用变量')}</option>}
              {available.map(variable => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
            </select>}</GuidedSetting>
            {yGuide && <GuidedSetting guide={yGuide} active={activeGuide} activate={setActiveGuide}>{hint =>
              <select aria-label={yGuide.label} aria-describedby={hint} value={y?.id ?? ''} disabled={!yChoices.length} onChange={event => setYId(event.target.value)}>
              {!y && <option value="">{t(yChoices.length ? '请选择字段' : '暂无可用变量')}</option>}
              {yChoices.map(variable => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
            </select>}</GuidedSetting>}
          </div>
        </section>
        {chart && paint ? <figure className="panel chart-figure">
          <GuidedChart canvas={canvas} paint={paint} title={chartTitle} guide={guide} mode="basic" />
          <figcaption><div className="table-note">
            {t('参与绘图')} {numberText(chart.included)} <TechnicalText text="条 · 排除缺失或无效取值" /> {numberText(chart.omitted)} 条
            {'combined' in chart.plot && chart.plot.combined && ' · 频数最高的九类单独显示，其余合并'}
          </div>{advice}</figcaption>
        </figure> : <ChartSketch name={spec.label} guide={guide} reason={reason} openData={!data ? openData : undefined} advice={advice} />}
      </div>
      <section className="panel">
        <div className="panel-header"><h2>{t('常用分析程序')}</h2></div>
        <div className="chart-programs">
          {programs.map(id => <button key={id} type="button" className="button secondary" onClick={() => openAnalysis(id)}>
            <TechnicalText text={methods[id].label} passive /><ArrowUpRight size={14} />
          </button>)}
        </div>
      </section>
    </div>
  </>
}
