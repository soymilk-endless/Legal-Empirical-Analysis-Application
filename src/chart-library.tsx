import { useTranslation } from './interface-language'
import { useId, useState } from 'react'
import { Search } from 'lucide-react'
import { chartCatalog } from './chart-catalog'
import { chartTypes } from './chart-data'
import { advancedTemplates } from './chart-templates'
import type { Dataset } from './research'
import { TechnicalText } from './technical-text'
import { ChartThumbnail } from './chart-thumbnail'

const normalize = (value: string) => value.normalize('NFKC').toLowerCase()
type SelectChart = (name: string, button: HTMLButtonElement) => void

function ChartCard({ name, purpose, fields, select }: {
  name: string; purpose: string; fields: string; select: SelectChart
}) {
  const t = useTranslation()
  const id = useId()
  return <li className="chart-library-card">
    <button type="button" className="chart-library-choice" aria-label={t(name)}
      aria-describedby={id} onClick={event => select(name, event.currentTarget)}>
      <ChartThumbnail name={name} />
      <span className="chart-library-card-title">
        <TechnicalText text={t(name)} passive />
      </span>
      <span id={id}><TechnicalText text={t(purpose)} passive /></span>
      <span className="muted"><strong><TechnicalText text={t('所需字段')} passive /></strong> <TechnicalText text={t(fields)} passive /></span>
    </button>
  </li>
}

export function ChartLibrary({ select, hidden, data }: { select: SelectChart; hidden: ReadonlySet<string>; data: Dataset | null }) {
  const t = useTranslation()
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<string>()
  const words = normalize(query).trim().split(/\s+/u).filter(Boolean)
  const [compatibleOnly, setCompatibleOnly] = useState(false)
  const counts = { category: 0, number: 0, identifier: 0 }
  for (const field of data?.variables ?? []) counts[field.type]++
  function fits(name: string) {
    if (!data || !compatibleOnly) return true
    const basic = chartTypes.find(c => c.label === name)
    if (basic) return basic.id === 'bar' || basic.id === 'pie' ? counts.category > 0 : counts.number >= basic.inputs.length
    const template = advancedTemplates[name]
    const required = template.fields.filter(field => !field.optional)
    const numeric = required.filter(field => field.kind === 'number').length + Number(template.style === 'projection')
    return counts.number >= numeric && data.variables.length >= required.length + Number(template.style === 'projection')
  }
  const groups = chartCatalog.map(group => ({ ...group,
    charts: group.charts.filter(([name, purpose, fields, options]) => {
      if (hidden.has(name) || !fits(name)) return false
      if (!words.length) return true
      const searchable = normalize([group.title, name, purpose, fields, options?.aliases, t(name), t(purpose), t(fields), t(group.title)].join(' '))
      return words.every(word => searchable.includes(word))
    }),
  }))
  const all = groups.flatMap(group => group.charts)
  const common = chartTypes.flatMap(spec => all.filter(row => row[0] === spec.label))
  const selected = selection ?? (words.length || !common.length ? 'all' : 'common')
  const visible = selected === 'common' ? [{ id: 'common', title: '常用图表', charts: common }] :
    groups.filter(group => (selected === 'all' || selected === group.id) && group.charts.length > 0)
  const total = all.length

  return <div className="chart-library">
    <nav className="panel chart-categories" aria-label={t('图表分类')}>
      <button type="button" aria-pressed={selected === 'common'} onClick={() => setSelection('common')}>
        {t('常用图表')} <span>{common.length}</span>
      </button>
      <button type="button" aria-pressed={selected === 'all'} onClick={() => setSelection('all')}>
        {t('全部分类')} <span>{total}</span>
      </button>
      {groups.map(group => <button type="button" key={group.id} aria-pressed={selected === group.id}
        onClick={() => setSelection(group.id)}><strong>{t(group.title)}</strong><span>{group.charts.length}</span></button>)}
    </nav>
    <section className="panel chart-library-list" aria-label={t('图表目录')}>
      <div className="panel-header wrap">
        <label className="search chart-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label={t('搜索图表')} placeholder={t('搜索图表名称、用途或字段')} value={query} onChange={event => {
            setQuery(event.target.value)
            setSelection(undefined)
          }} />
        </label>
        {data && <label className="checkbox"><input type="checkbox" checked={compatibleOnly}
          onChange={e => { setCompatibleOnly(e.target.checked); setSelection(undefined) }} />
          {t('按本表字段类型筛选')}</label>}
      </div>
      <div className="panel-body section-stack">
        {(!visible.length || !visible[0].charts.length) && <p className="muted" role="status"><TechnicalText text={t('没有符合筛选条件的图表。')} /></p>}
        {visible.filter(group => group.charts.length).map(group => <section key={group.id} className="chart-library-group" aria-label={t(group.title)}>
          <h2><TechnicalText text={t(group.title)} /><small>{t('{n} 种', { n: group.charts.length })}</small><small className="thumbnail-note">{t('缩略图使用示例数据')}</small></h2>
          <ul className="chart-library-cards">
            {group.charts.map(([name, purpose, fields]) => <ChartCard key={name}
              name={name} purpose={purpose} fields={fields} select={select} />)}
          </ul>
        </section>)}
      </div>
    </section>
  </div>
}
