import { useTranslation } from './interface-language'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { chartPanels, compatibleField, drawAdvanced, frameRows, prepareChart } from './chart-advanced'
import type { Bindings } from './chart-advanced'
import type { ChartPainter } from './chart-drawing'
import { SaveChart } from './chart-saved'
import type { ChartSave, ChartSpec } from './chart-view'
import { ChartExport } from './chart-export'
import { ChartSketch, GuidedChart, GuidedSetting, guideFor, guideForField } from './chart-guide'
import { advancedAdvice } from './chart-advice'
import { ChartAdvicePanel } from './chart-advice-panel'
import { advancedDataAdvice } from './chart-data-advice'
import type { GuideRole } from './chart-guide'
import { TechnicalText } from './technical-text'
import { label, levels, short } from './chart-graphics'
import type { ChartOptions } from './chart-graphics'
import type { Role, Template } from './chart-templates'
import { numberText } from './research'
import type { Dataset, RecordRow } from './research'

const emptyImages = new Map<string, HTMLImageElement>()
const frameDelay = 750

export function AdvancedChartEditor({ name, template, data, sample, openData, save }: {
  save: ChartSave
  name: string; template: Template; data: Dataset | null; sample: RecordRow[]; openData: () => void
}) {
  const t = useTranslation()
  const previous = save.view?.controls
  const [selections, setSelections] = useState<Partial<Record<Role, string>>>(save.view?.fields ?? {})
  const [title, setTitle] = useState(save.view?.title ?? '')
  const [focus, setFocus] = useState(previous?.focus ?? '')
  const [filter, setFilter] = useState(previous?.filter ?? '')
  const [position, setPosition] = useState<number>()
  const [playing, setPlaying] = useState(false)
  const [facet, setFacet] = useState(previous?.facet)
  const [cutX, setCutX] = useState(previous?.cutX ?? '')
  const [cutY, setCutY] = useState(previous?.cutY ?? '')
  const [baseline, setBaseline] = useState(previous?.baseline ?? '')
  const [windowSize, setWindowSize] = useState(previous?.windowSize ?? 3)
  const [images, setImages] = useState(emptyImages)
  const [imageStatus, setImageStatus] = useState('')
  const [activeGuide, setActiveGuide] = useState<GuideRole>()
  const imageRequest = useRef(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const hasImage = template.fields.some(field => field.role === 'image')
  const controls = template.controls

  const bindings = useMemo(() => {
    const bound: Bindings = {}
    for (const field of template.fields) {
      const variable = data?.variables.find(variable => variable.id === selections[field.role])
      if (variable && compatibleField(variable, field)) bound[field.role] = variable
    }
    return bound
  }, [data?.variables, selections, template.fields])
  const { rows, omitted, invalid, error, frames = [], filters = [] } = useMemo(() =>
    prepareChart(template, sample, bindings), [template, sample, bindings])
  const initialFrame = previous?.period === undefined ? 0 : Math.max(0, frames.indexOf(previous.period))
  const activePosition = Math.min(position ?? initialFrame, Math.max(0, frames.length - 1))
  const period = frames[activePosition]
  const activeFilter = filters.includes(filter) ? filter : ''
  const filtered = useMemo(() => frameRows(rows, period, activeFilter), [rows, period, activeFilter])
  const global = controls.includes('time') ? rows : filtered
  const panels = useMemo(() => chartPanels(template, filtered), [template, filtered])
  const activePage = Math.max(0, panels.findIndex(([name]) => name === facet))
  const panel = panels[activePage]
  const facetName = panel?.[0]
  const multiPage = panels.length > 1
  const notices = useMemo(() => advancedDataAdvice(template, bindings, panel?.[1] ?? filtered, rows, frames.length,
    sample, omitted, invalid, windowSize), [template, bindings, panel, filtered, rows, frames.length, sample, omitted, invalid, windowSize])
  const advice = <ChartAdvicePanel conditions={advancedAdvice(template)} notices={notices} />
  const drawn = !error && !!panel && filtered.length > 0
  const extraStage = template.style === 'steps' && (!drawn || !!bindings.period)
  const fieldGuides = template.fields.map(field => guideForField(field, template, extraStage))
  const controlsGuides = {
    title: guideFor('title', '图表标题'), filter: guideFor('filter', '筛选取值'), focus: guideFor('focus',
      controls.includes('search') ? '查找序列或观测' : '高亮对象'),
    cutX: guideFor('cutX', '横轴分界值'), cutY: guideFor('cutY', '纵轴分界值'),
    baseline: guideFor('baseline', '比较基准'), window: guideFor('window', '移动平均窗口'),
  }
  const guide = [...fieldGuides, ...Object.values(controlsGuides)].find(item => item.role === activeGuide)
  const chartTitle = title.trim() || name
  const exportTitle = [facetName && `${activePage + 1} ${facetName}`, chartTitle,
    period === undefined ? '' : short(period), activeFilter].filter(Boolean).join(' - ')
  const current: ChartSpec = {
    template: name, title: chartTitle,
    fields: Object.fromEntries(Object.entries(bindings).map(([role, v]) => [role, v.id])),
    controls: { focus, filter: activeFilter, period, facet: facetName, cutX, cutY, baseline, windowSize },
  }
  const note = [period === undefined ? '' : `时期 ${short(period)}`, activeFilter && `筛选 ${activeFilter}`,
    focus && `${controls.includes('search') ? '搜索' : '高亮'} ${focus}`].filter(Boolean).join(' · ')

  const options = useMemo<ChartOptions>(() => ({
    focus, exactFocus: controls.includes('highlight'),
    cutX: cutX === '' ? undefined : Number(cutX),
    cutY: cutY === '' ? undefined : Number(cutY),
    baseline: baseline === '' ? undefined : Number(baseline),
    window: windowSize, images,
    labels: Object.fromEntries(Object.entries(bindings).map(([role, variable]) => [role, variable.name])),
  }), [focus, controls, cutX, cutY, baseline, windowSize, images, bindings])
  const focusChoices = useMemo(() => {
    if (!controls.includes('highlight')) return []
    if (template.family === 'flow') return [...new Set(rows.flatMap(row => [label(row,'source'),label(row,'target')]))].sort()
    return levels(rows, bindings.series ? 'series' : 'x').map(String)
  }, [rows, template.family, controls, bindings.series])

  useEffect(() => {
    if (!playing || frames.length < 2) return
    const timer = window.setInterval(() => setPosition(active => ((active ?? initialFrame) + 1) % frames.length), frameDelay)
    return () => window.clearInterval(timer)
  }, [playing, frames.length, initialFrame])

  const paint = useMemo<ChartPainter>(() => (ctx, width, height) =>
    drawAdvanced(ctx, width, height, (data?.synthetic ? t('模拟数据') + ' · ' : '') + chartTitle,
      template, options, panel ? [panel] : [], global, note),
    [chartTitle, template, options, panel, global, note, data?.synthetic, t])

  function moveTo(index: number) {
    if (panels[index]) setFacet(panels[index][0])
  }

  async function loadImages(files: FileList | null) {
    if (!files?.length) return
    const request = ++imageRequest.current
    setImageStatus('正在读取图片…')
    const results = await Promise.all(Array.from(files, async file => {
      const url = URL.createObjectURL(file)
      try {
        const asset = new Image()
        asset.src = url
        await asset.decode()
        return [file.name.toLowerCase(), asset] as const
      } catch {
        return undefined
      } finally { URL.revokeObjectURL(url) }
    }))
    if (imageRequest.current !== request) return
    const valid = results.filter(result => result !== undefined)
    setImages(current => new Map([...current, ...valid]))
    setImageStatus(`已读取 ${valid.length} 张图片${valid.length === results.length ? '。' : `，${results.length - valid.length} 张读取失败。`}`)
  }

  const numericControl = (role: 'cutX' | 'cutY' | 'baseline', current: string, update: (value: string) => void, placeholder: string) =>
    <GuidedSetting guide={controlsGuides[role]} active={activeGuide} activate={setActiveGuide}>{hint =>
      <input type="number" aria-label={controlsGuides[role].label} aria-describedby={hint} value={current} placeholder={placeholder} step="any"
        onChange={event => update(event.target.value)} />}</GuidedSetting>
  const reason = !data ? '导入项目数据后即可选择绘图字段。' : error || (invalid > 0
    ? `有 ${numberText(invalid)} 条记录不符合此图要求。请核对权重、区间或网格位置。`
    : '当前样本没有可绘制的记录。')

  return <div className="chart-editor-grid chart-editor-advanced">
    <section className="panel chart-config">
      <div className="panel-header"><h2><TechnicalText text={name} />{t('设置')}</h2></div>
      <div className="panel-body form-stack">
        <GuidedSetting guide={controlsGuides.title} active={activeGuide} activate={setActiveGuide}>{hint =>
          <input aria-label={t('图表标题')} aria-describedby={hint} value={title} maxLength={120} placeholder={name}
            onChange={event => setTitle(event.target.value)} />}</GuidedSetting>
        {template.fields.map((field, index) => {
          const candidates = data?.variables.filter(variable => compatibleField(variable,field)) ?? []
          return <GuidedSetting key={field.role} guide={fieldGuides[index]} active={activeGuide} activate={setActiveGuide}>{hint =>
            <select data-chart-role={field.role} aria-label={field.label} aria-describedby={hint}
            value={bindings[field.role]?.id ?? ''} disabled={!candidates.length} onChange={event => {
              setSelections(current => ({ ...current, [field.role]: event.target.value }))
              setFilter(''); setFocus(''); setPosition(0); setFacet(undefined); setPlaying(false)
            }}>
            <option value="">{candidates.length ? field.optional ? t('留空') : t('请选择字段') : t('暂无可用字段')}</option>
            {candidates.map(variable => <option value={variable.id} key={variable.id}>{variable.name}</option>)}
          </select>}</GuidedSetting>
        })}
        {controls.includes('filter') && <GuidedSetting guide={controlsGuides.filter} active={activeGuide} activate={setActiveGuide}>{hint =>
          <select aria-label={t('筛选取值')} aria-describedby={hint} value={activeFilter} disabled={!filters.length} onChange={event => {
          setFilter(event.target.value)
          setFacet(undefined)
        }}>
          <option value="">{t('全部数据')}</option>
          {filters.map(item => <option key={item} value={item}>{item}</option>)}
        </select>}</GuidedSetting>}
        {controls.includes('search') && <GuidedSetting guide={controlsGuides.focus} active={activeGuide} activate={setActiveGuide}>{hint =>
          <input type="search" aria-label={t('查找序列或观测')} aria-describedby={hint} value={focus}
            placeholder={t('输入名称')} onChange={event => setFocus(event.target.value)} />}</GuidedSetting>}
        {controls.includes('highlight') && <GuidedSetting guide={controlsGuides.focus} active={activeGuide} activate={setActiveGuide}>{hint =>
          <select aria-label={t('高亮对象')} aria-describedby={hint} value={focusChoices.includes(focus) ? focus : ''}
          disabled={!focusChoices.length} onChange={event => setFocus(event.target.value)}>
          <option value="">{t('全部显示')}</option>
          {focusChoices.map(item => <option key={item} value={item}>{item}</option>)}
        </select>}</GuidedSetting>}
        {controls.includes('cutoffs') && <>
          {numericControl('cutX', cutX, setCutX, '留空使用中位数')}
          {numericControl('cutY', cutY, setCutY, '留空使用中位数')}
        </>}
        {controls.includes('baseline') && numericControl('baseline', baseline, setBaseline,
          template.family === 'heat' ? '留空使用均值' : '留空使用 0')}
        {controls.includes('window') && <GuidedSetting guide={controlsGuides.window} active={activeGuide} activate={setActiveGuide}>{hint =>
          <input type="number" aria-label={t('移动平均窗口')} aria-describedby={hint} min={1} step={1} value={windowSize}
            onChange={event => setWindowSize(Math.max(1, Math.trunc(event.target.valueAsNumber || 1)))} />}</GuidedSetting>}
        {hasImage && <div className="form-stack">
          <label>{t('载入本地图片')}<input type="file" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.avif"
            onChange={event => { void loadImages(event.target.files); event.target.value = '' }} /></label>
          <p className="muted">{t('按文件名匹配图片。未匹配的点显示名称缩写。')}</p>
          {imageStatus && <p role="status" className="muted">{imageStatus}</p>}
        </div>}
      </div>
    </section>
    {drawn && panel ? <figure className="panel chart-figure advanced-chart-figure">
      <div className="panel-header wrap">
        {frames.length > 0 && <div className="actions wrap">
            <button type="button" className="button secondary" disabled={frames.length < 2}
              onClick={() => setPlaying(value => !value)}>{playing ? t('暂停') : t('播放')}</button>
            <label className="actions wrap"><span><TechnicalText text={t('时间帧')} passive /> {period === undefined ? '' : short(period)}</span>
              <input type="range" aria-label={t('时间帧')} min={0} max={frames.length - 1} value={activePosition}
                disabled={frames.length < 2} onChange={event => { setPosition(event.target.valueAsNumber); setPlaying(false) }} />
            </label>
        </div>}
        {multiPage && <div className="chart-facet-pager" role="group" aria-label={t('分面翻页')}>
          <button type="button" className="icon-button" aria-label={t('上一幅图')} disabled={activePage === 0}
            onClick={() => moveTo(activePage - 1)}><ChevronLeft size={20} aria-hidden="true" /></button>
          <select aria-label={t('选择分面')} value={activePage} onChange={event => moveTo(Number(event.target.value))}>
            {panels.map(([name], index) => <option key={name} value={index}>{name}</option>)}
          </select>
          <span role="status" aria-label={`第 ${activePage + 1} 幅，共 ${panels.length} 幅`}>{activePage + 1} / {panels.length}</span>
          <button type="button" className="icon-button" aria-label={t('下一幅图')} disabled={activePage === panels.length - 1}
            onClick={() => moveTo(activePage + 1)}><ChevronRight size={20} aria-hidden="true" /></button>
        </div>}
        <div className="actions wrap">
          <SaveChart context={save} spec={current} />
          <ChartExport canvas={canvas} title={exportTitle} paint={paint} currentPage={multiPage} />
        </div>
      </div>
      <GuidedChart canvas={canvas} paint={paint} title={[chartTitle, facetName].filter(Boolean).join(' · ')} guide={guide} mode="advanced" />
      <figcaption><div className="table-note">
        {multiPage && `本幅 ${numberText(panel[1].length)} 条 · `}
        <TechnicalText text={multiPage ? t('各分面合计') : t('参与绘图')} /> {numberText(filtered.length)} 条
        <TechnicalText text={' · 样本中缺失或无贡献 '} />{numberText(omitted)} 条
        {!!invalid && ` · 样本中与图形要求不符 ${numberText(invalid)} 条`}
      </div>{advice}</figcaption>
    </figure> : <ChartSketch name={name} advanced guide={guide} reason={reason} openData={!data ? openData : undefined} advice={advice} />}
  </div>
}
