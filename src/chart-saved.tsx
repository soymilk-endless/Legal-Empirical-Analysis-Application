import { Bookmark, Check, ChevronRight, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { chartChanges, type ChartSave, type ChartSpec, type ChartView } from './chart-view'
import { useTranslation } from './interface-language'
import { dateTime, numberText, ruleName, variableById, type Dataset, type Rule } from './research'
import { Paginated, Modal } from './ui'

export function SaveChart({ context, spec }: { context: ChartSave; spec: ChartSpec }) {
  const t = useTranslation()
  const saved = context.stored(spec)
  return <button type="button" className="button secondary" disabled={saved}
    onClick={() => context.save(spec)}>
    {saved ? <Check size={16} /> : <Bookmark size={16} />}
    {t(saved ? '已保存绘图设置' : '保存绘图设置')}
  </button>
}

export function SavedCharts({ data, hidden, open, change }: {
  data: Dataset; hidden: Set<string>; open: (view: ChartView, button: HTMLButtonElement) => void
  change: (views: ChartView[]) => void
}) {
  const t = useTranslation()
  const [target, setTarget] = useState<ChartView>()
  const views = data.chartViews ?? []
  if (!views.length) return null
  return <details className="panel saved-charts">
    <summary><Bookmark size={16} />{t('本表的绘图设置')} <span className="pill">{numberText(views.length)}</span>
      <ChevronRight size={17} /></summary>
    <Paginated count={views.length}>{(start, end) => views.slice(start, end).map(view => {
      const fields = Object.values(view.fields).map(id => variableById(data, id)?.name).filter(Boolean).join(' × ')
      const blocked = hidden.has(view.template)
      return <div key={view.id} className="saved-chart">
        <button type="button" disabled={blocked} onClick={e => open(view, e.currentTarget)}>
          <strong>{view.title}</strong>
          <small>{[t(view.template), fields, dateTime(view.createdAt), blocked && t('图表模板已隐藏')].filter(Boolean).join(' · ')}</small>
        </button>
        <button type="button" className="icon-button" aria-label={t('删除绘图设置 {name}', { name: view.title })}
          onClick={() => setTarget(view)}><Trash2 size={16} /></button>
      </div>
    })}</Paginated>
    {target && <Modal title={t('删除绘图设置')} close={() => setTarget(undefined)}>
      <div className="dialog-body"><p>{t('确认删除「{name}」的绘图设置？已导出的图片和工作表会保留。', { name: target.title })}</p></div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => setTarget(undefined)}>{t('取消')}</button>
        <button type="button" className="button danger" onClick={() => {
          change(views.filter(view => view.id !== target.id))
          setTarget(undefined)
        }}>{t('确认删除')}</button>
      </footer>
    </Modal>}
  </details>
}

export function ChartScope({ data, saved, rules, restore, setRestore }: {
  data: Dataset; saved: ChartView; rules: Rule[]; restore: boolean; setRestore: (restore: boolean) => void
}) {
  const t = useTranslation()
  const { newData, newSample, canRestore } = chartChanges(saved, data, rules)
  if (!newData && !newSample && !saved.fields.image) return null
  return <section className="notice chart-scope">
    {newData && <p>{t('保存时为版本 {saved}。现在使用版本 {current}，请核对字段和取值。', {
      saved: saved.revision, current: data.revision ?? 0,
    })}</p>}
    {newSample && <>
      <p>{t('保存时的筛选条件')} · {saved.rules.length ? saved.rules.map(rule => ruleName(data, rule)).join('、') : t('全部记录')}</p>
      {canRestore ? <label className="checkbox">
        <input type="checkbox" checked={restore} onChange={e => setRestore(e.target.checked)} />
        {t('仅此图使用保存时的筛选条件')}</label> : <p>{t('原条件与当前变量不兼容，已使用当前样本。')}</p>}
    </>}
    {saved.fields.image && <p>{t('本地图片需重新载入。')}</p>}
  </section>
}
