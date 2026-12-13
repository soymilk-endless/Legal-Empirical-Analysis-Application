import { useId, useState } from 'react'
import { Search } from 'lucide-react'
import { chartCatalog } from './chart-catalog'
import { TechnicalText } from './technical-text'
import { ChartThumbnail } from './chart-thumbnail'

const normalize = (value: string) => value.normalize('NFKC').toLowerCase()
type SelectChart = (name: string, button: HTMLButtonElement) => void

function ChartCard({ name, purpose, fields, select }: {
  name: string; purpose: string; fields: string; select: SelectChart
}) {
  const id = useId()
  return <li className="chart-library-card">
    <button type="button" className="chart-library-choice" aria-label={name}
      aria-describedby={id} onClick={event => select(name, event.currentTarget)}>
      <ChartThumbnail name={name} />
      <span className="chart-library-card-title">
        <TechnicalText text={name} passive />
      </span>
      <span id={id}><TechnicalText text={purpose} passive /></span>
      <span className="muted"><strong><TechnicalText text="所需字段" passive /></strong> <TechnicalText text={fields} passive /></span>
    </button>
  </li>
}

export function ChartLibrary({ select, hidden = new Set<string>() }: { select: SelectChart; hidden?: ReadonlySet<string> }) {
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<string>()
  const words = normalize(query).trim().split(/\s+/u).filter(Boolean)
  const selected = selection ?? (words.length ? 'all' : chartCatalog[0].id)
  const groups = chartCatalog.map(group => ({ ...group,
    charts: group.charts.filter(([name, purpose, fields, options]) => {
      const searchable = normalize([group.title, name, purpose, fields, options?.aliases].join(' '))
      return !hidden.has(name) && words.every(word => searchable.includes(word))
    }),
  }))
  const visible = groups.filter(group => (selected === 'all' || selected === group.id) && group.charts.length > 0)
  const total = groups.reduce((count, group) => count + group.charts.length, 0)

  return <div className="chart-library">
    <nav className="panel chart-categories" aria-label="图表分类">
      <button type="button" aria-pressed={selected === 'all'} onClick={() => setSelection('all')}>
        全部分类 <span>{total}</span>
      </button>
      {groups.map(group => <button type="button" key={group.id} aria-pressed={selected === group.id}
        onClick={() => setSelection(group.id)}><TechnicalText text={group.title} passive /><span>{group.charts.length}</span></button>)}
    </nav>
    <section className="panel chart-library-list" aria-label="图表目录">
      <div className="panel-header wrap">
        <label className="search chart-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="搜索图表" placeholder="搜索图表名称、用途或字段" value={query} onChange={event => {
            setQuery(event.target.value)
            setSelection(undefined)
          }} />
        </label>
        <span className="muted">缩略图为结构示意</span>
      </div>
      <div className="panel-body section-stack">
        {!visible.length && <p className="muted" role="status"><TechnicalText text="没有符合筛选条件的图表。" /></p>}
        {visible.map(group => <section key={group.id} className="chart-library-group" aria-label={group.title}>
          <h2><TechnicalText text={group.title} /><small>{group.charts.length} 种</small></h2>
          <ul className="chart-library-cards">
            {group.charts.map(([name, purpose, fields]) => <ChartCard key={name}
              name={name} purpose={purpose} fields={fields} select={select} />)}
          </ul>
        </section>)}
      </div>
    </section>
  </div>
}
