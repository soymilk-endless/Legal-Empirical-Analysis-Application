import { directionName, directionKeys } from './project-direction'
import { useEffect, useMemo, useState } from 'react'
import { FilePenLine, Folder, FolderOpen, Search, Star, Trash2 } from 'lucide-react'
import { useTranslation } from './interface-language'
import { dateTime, numberText } from './research'
import { projectGroup, profilePath, studySteps } from './project-profile'
import { readStudyView, savedStudyStep } from './study-position'
import type { ProjectSummary } from './storage'
import { Paginated } from './ui'

type Ordering = 'recent' | 'name' | 'size' | 'results'
const byTitle = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const favoriteKey = 'legal-empirical-favorite-projects'
function readFavorites() {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(favoriteKey) || '[]')
    if (Array.isArray(ids) && ids.every(id => typeof id === 'string')) return new Set<string>(ids)
  } catch { /* A project can be opened even if local preferences are unavailable. */ }
  return new Set<string>()
}

export function ProjectCatalog({ projects, unfinished, opening, select, askToDelete }: {
  unfinished: { research: string[]; report: string[] }
  projects: ProjectSummary[]; opening: string; select: (id: string, destination?: 'overview') => void; askToDelete: (summary: ProjectSummary) => void
}) {
  const t = useTranslation()
  const [category, setCategory] = useState('')
  const groups = [...directionKeys, 'legacy' as const].filter(key => projects.some(p => projectGroup(p) === key))
  const selectedGroup = groups.some(key => key === category) ? category : ''
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<Ordering>('recent')
  const [favorites, setFavorites] = useState(readFavorites)
  const [onlyStars, setOnlyStars] = useState(false)
  const [starIssue, setStarIssue] = useState(false)
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === favoriteKey || event.key === null) setFavorites(readFavorites())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const starred = projects.some(p => favorites.has(p.id))
  const filterStars = onlyStars && starred
  function star(id: string) {
    const updated = starIssue ? new Set(favorites) : readFavorites()
    if (updated.has(id)) updated.delete(id)
    else updated.add(id)
    setFavorites(updated)
    if (!projects.some(p => updated.has(p.id))) setOnlyStars(false)
    try {
      localStorage.setItem(favoriteKey, JSON.stringify([...updated].slice(-10000)))
      setStarIssue(false)
    } catch { setStarIssue(true) }
  }
  const items = useMemo(() => {
    const keywords = query.trim().normalize('NFKC').toLowerCase().split(/\s+/u)
    const filtered = projects.filter(item => {
      if (filterStars && !favorites.has(item.id)) return false
      if (selectedGroup && projectGroup(item) !== selectedGroup) return false
      const name = [item.name, profilePath(item.profile) || directionName(item.direction), profilePath(item.profile, t) || t(directionName(item.direction))].join(' ').normalize('NFKC').toLowerCase()
      return keywords.every(keyword => name.includes(keyword))
    })
    return filtered.sort((a, b) => {
      if (order === 'name') return byTitle.compare(a.name, b.name)
      if (order === 'recent' && favorites.has(a.id) !== favorites.has(b.id)) return favorites.has(b.id) ? 1 : -1
      const difference = order === 'size' ? (b.recordCount ?? 0) - (a.recordCount ?? 0)
        : order === 'results' ? b.resultCount - a.resultCount : 0
      return difference || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || byTitle.compare(a.name, b.name)
    })
  }, [projects, query, order, favorites, filterStars, selectedGroup, t])
  return <section className="panel project-list" aria-label={t('项目列表')}>
    <div className="panel-header wrap catalog-tools">
      <h2>{t('项目列表')} <span className="muted" role="status">{items.length}{(query.trim() || filterStars || selectedGroup) && ' / ' + projects.length}</span></h2>
      {!!projects.length && <div className="actions wrap">
        {starred && <button className="text-button favorites-filter" aria-pressed={filterStars} onClick={() => setOnlyStars(!filterStars)}>
          <Star size={14} fill={filterStars ? 'currentColor' : 'none'} />{t('只看星标')}</button>}
        <div className="catalog-search"><Search size={16} aria-hidden="true" />
          <input type="search" aria-label={t('搜索项目名称')} placeholder={t('名称或项目大类')} value={query} maxLength={100}
            onChange={event => setQuery(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && items.length === 1) select(items[0].id)
            }} />
        </div>
        {groups.length > 1 && <select aria-label={t('按项目大类筛选')} value={selectedGroup} onChange={e => setCategory(e.target.value)}>
          <option value="">{t('全部大类')}</option>
          {groups.map(key => <option key={key} value={key}>{t(key === 'legacy' ? '旧版项目' : directionName(key))}</option>)}
        </select>}
        <select aria-label={t('项目排序')} value={order} onChange={e => setOrder(e.target.value as Ordering)}>
          <option value="recent">{t('最近更新')}</option>
          <option value="name">{t('项目名称')}</option>
          <option value="size">{t('记录数最多')}</option>
          <option value="results">{t('结果数最多')}</option>
        </select>
      </div>}
    </div>
    {starIssue && <p className="notice">{t('浏览器未保存星标，本次仍可使用。')}</p>}
    {!!items.length && <div className="catalog-grid catalog-head" aria-hidden="true">
      <span>{t('项目名称')}</span><span>{t('工作表')}</span><span>{t('记录数')}</span><span>{t('分析结果')}</span><span>{t('最近更新')}</span>
    </div>}
    {items.length ? <Paginated key={query + ':' + order + filterStars + selectedGroup} count={items.length}>{(start, end) => items.slice(start, end).map(item => {
      const step = savedStudyStep(item.id, item.direction ?? 'empirical')
      const position = readStudyView(item.id, item.direction ?? 'empirical')
      const resume = position.view === 'work' ? t('研究实施') : position.view === 'plan' ? t('研究计划') :
        position.view === 'design' && position.saved ? t('研究沙盘') : step !== undefined ? t(studySteps[step]) :
          position.view === 'notes' && t('研究笔记')
      return <div className="project-row" key={item.id}>
        {resume && <button type="button" className="catalog-resume" aria-label={t('继续「{name}」的{step}', { name: item.name, step: resume })}
          title={t('继续「{name}」的{step}', { name: item.name, step: resume })} disabled={opening === item.id}
          onClick={() => select(item.id, 'overview')}><FilePenLine size={18} aria-hidden="true" /></button>}
        <button className="project-item catalog-grid" onClick={() => select(item.id)} disabled={opening === item.id}>
          <span className="catalog-name">{!resume && <span className="small-tile"><Folder size={19} /></span>}
            <span className="catalog-identity"><strong>{item.name}</strong><small>{profilePath(item.profile, t) || t(directionName(item.direction))}
            {resume && <span className="catalog-current-step"> · {resume}</span>}
            {unfinished.research.includes(item.id) && <span className="project-unsaved"> · {t('研究草稿待保存')}</span>}
            {unfinished.report.includes(item.id) && <span className="project-unsaved"> · {t('分析未完成')}</span>}
          </small></span>
            {opening === item.id && <small role="status">{t('正在打开…')}</small>}</span>
          <span className="catalog-count">{item.worksheetCount ?? '—'}<span>{t('工作表')}</span></span>
          <span className="catalog-count">{item.recordCount === null ? '—' : <>{numberText(item.recordCount)}<span>{t('条记录')}</span></>}</span>
          <span className="catalog-count">{item.resultCount}<span>{t('项结果')}</span></span>
          <time dateTime={item.updatedAt}>{item.updatedAt ? dateTime(item.updatedAt) : '—'}</time>
        </button>
        <button type="button" className="icon-button catalog-star" aria-pressed={favorites.has(item.id)}
          title={t(favorites.has(item.id) ? '取消星标' : '添加星标')} aria-label={t('星标项目 {name}', { name: item.name })}
          onClick={() => star(item.id)}><Star size={17} fill={favorites.has(item.id) ? 'currentColor' : 'none'} /></button>
        <button type="button" className="icon-button project-delete" title={t('删除项目')} aria-label={t('删除项目 {name}', { name: item.name })}
          onClick={() => askToDelete(item)}><Trash2 size={17} /></button>
      </div>
    })}</Paginated> : !projects.length ? <div className="catalog-empty">
        <FolderOpen size={30} strokeWidth={1.5} />
        <p>{t('本机暂无保存的项目。')}</p>
        <small>{t('选择项目大类，或打开示例项目。')}</small>
      </div> : <div className="panel-body actions wrap">
        <span>{t('没有符合条件的项目。')}</span>
        <button type="button" className="text-button" onClick={() => { setQuery(''); setOnlyStars(false); setCategory('') }}>{t('清空搜索')}</button>
      </div>}
  </section>
}
