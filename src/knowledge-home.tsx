import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ArrowRight, BarChart3, ChevronLeft, GitBranch, MessageSquareText, Network, Search } from 'lucide-react'
import { useTranslation } from './interface-language'
import { cardKinds, knowledgeCatalog, onKnowledgeChanged, readKnowledgeEdits } from './knowledge-cards'
import { matchKnowledgeCards } from './knowledge-search'
import { subjectNames, subjectOf } from './knowledge-subjects'
import type { KnowledgeModule } from './knowledge-subjects'
import { Empty, PageHeading } from './ui'
import './knowledge-study.css'

export type { KnowledgeModule } from './knowledge-subjects'

const SubjectCards = lazy(() => import('./knowledge-page'))

const modules = [
  { id: 'natural-language-processing', icon: MessageSquareText, hint: '类案检索、证据标注与合同核验' },
  { id: 'statistics', icon: BarChart3, hint: '从统计概念到分析方法与公式' },
  { id: 'machine-learning', icon: Network, hint: '预测时点、模型验证与误判' },
  { id: 'game-theory', icon: GitBranch, hint: '诉讼和解、策略选择与履约激励' },
] as const

export default function KnowledgeHome({ selected, select, initialCard, returnTo }: {
  selected?: KnowledgeModule
  select: (module?: KnowledgeModule) => void
  initialCard?: string
  returnTo?: { label: string; open: () => void }
}) {
  const t = useTranslation()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(10)
  const [entry, setEntry] = useState<string>()
  const [edits, setEdits] = useState(readKnowledgeEdits)
  useEffect(() => onKnowledgeChanged(() => setEdits(readKnowledgeEdits())), [])
  const cards = useMemo(() => selected ? [] : knowledgeCatalog(edits).cards, [edits, selected])
  const matches = useMemo(() => matchKnowledgeCards(cards, query, 'content').matches, [cards, query])
  const search = (text: string) => { setQuery(text); setLimit(10) }
  const open = (module?: KnowledgeModule, key?: string) => { setEntry(key); select(module) }

  if (selected) return <Suspense fallback={<p role="status">{t('正在打开知识卡片…')}</p>}>
    <SubjectCards key={selected} subject={selected} initialKey={initialCard ?? entry}
      returnTo={returnTo} moduleAction={<button type="button" className="button secondary" onClick={() => open()}>
        <ChevronLeft size={16} aria-hidden="true" />{query.trim() ? t('返回搜索结果') : t('全部模块')}
      </button>} />
  </Suspense>

  return <div className="knowledge-page knowledge-home">
    <PageHeading title={t('知识卡片')} />
    <label className="knowledge-library-search">
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label={t('搜索全部知识卡片')} placeholder={t('搜索全部模块，如类案、F1 或和解')}
        value={query} onChange={event => search(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter' && query.trim() && matches[0]) open(subjectOf(matches[0]), matches[0].key)
          if (event.key === 'Escape') search('')
        }} />
    </label>
    {query.trim() ? <>
      <div className="actions knowledge-search-count"><p className="muted" role="status">{t('{count} 张卡片', { count: matches.length })}</p>
        <button type="button" className="text-button" onClick={() => search('')}>{t('清除搜索')}</button>
      </div>
      {matches.length ? <nav className="knowledge-hits panel" aria-label={t('搜索结果')}>
        {matches.slice(0, limit).map(card => <button type="button" key={card.key} onClick={() => open(subjectOf(card), card.key)}>
          <span><small>{t(subjectNames[subjectOf(card)])} · {t(cardKinds[card.kind])}</small>
            <strong>{card.label}</strong><span>{card.summary}</span></span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>)}
        {limit < matches.length && <button className="text-button" type="button" onClick={() => setLimit(n => n + 10)}>{t('显示更多')}</button>}
      </nav> : <Empty title={t('没有匹配的知识卡片')} />}
    </> : <nav className="knowledge-modules" aria-label={t('知识模块')}>
      {modules.map(({ id, icon: Icon, hint }) => <button type="button" className="panel knowledge-module" key={id}
        onClick={() => open(id)}>
        <span className="small-tile"><Icon size={22} aria-hidden="true" /></span>
        <span className="knowledge-module-title"><strong>{t(subjectNames[id])}</strong><small>{t(hint)}</small>
          <small>{t('{count} 张卡片', { count: cards.filter(card => subjectOf(card) === id).length })}</small>
        </span>
        <ArrowRight size={18} aria-hidden="true" />
      </button>)}
    </nav>}
  </div>
}
