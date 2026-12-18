import { useTranslation } from './interface-language'
import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import { cardKinds, normalizeKnowledge } from './knowledge-cards'
import type { KnowledgeCard } from './knowledge-cards'

type SearchScope = 'content' | 'keywords'
type SearchPreferences = { scope: SearchScope; suggestions: boolean }
type SearchCard = KnowledgeCard & { titleSearch: string; search: string }
const settingsKey = 'legal-empirical-workbench.knowledge-search'

export function readKnowledgeSearch(): SearchPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(settingsKey) ?? 'null') as Partial<SearchPreferences> | null
    return { scope: stored?.scope === 'keywords' ? 'keywords' : 'content', suggestions: stored?.suggestions !== false }
  } catch { return { scope: 'content', suggestions: true } }
}

export function matchKnowledgeCards<T extends SearchCard>(cards: T[], query: string, scope: SearchScope) {
  const text = normalizeKnowledge(query).trim().replace(/\s+/gu, ' ')
  if (!text) return { matches: cards, suggestions: [] as T[] }
  const words = text.split(' ')
  const ranked = cards.map(card => {
    const title = normalizeKnowledge(card.label)
    const score = title === text ? 0 : title.startsWith(text) ? 1 : title.includes(text) ? 2
      : words.every(word => card.titleSearch.includes(word)) ? 3
        : scope === 'content' && words.every(word => card.search.includes(word)) ? 4 : 5
    return { card, score }
  }).filter(item => item.score < 5).sort((a, b) => a.score - b.score)
  return { matches: ranked.map(item => item.card), suggestions: ranked.filter(item => item.score < 4).slice(0, 8).map(item => item.card) }
}

export function KnowledgeSearch({ query, change, matches, choose, preferences, configure }: {
  query: string; change: (query: string) => void; matches: KnowledgeCard[]; choose: (card: KnowledgeCard) => void
  preferences: SearchPreferences; configure: (preferences: SearchPreferences) => void
}) {
  const t = useTranslation()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const id = useId()
  const options = useRef<HTMLUListElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const showMatches = preferences.suggestions && suggesting && !settingsOpen && matches.length > 0
  const active = showMatches && highlight >= 0 ? matches[highlight] : undefined
  const optionId = (index: number) => `${id}-option-${index}`

  useEffect(() => {
    const list = options.current
    const option = list?.children[highlight] as HTMLElement | undefined
    if (!active || !list || !option) return
    const { top, bottom } = option.getBoundingClientRect()
    const bounds = list.getBoundingClientRect()
    if (top < bounds.top) list.scrollTop += top - bounds.top
    else if (bottom > bounds.bottom) list.scrollTop += bottom - bounds.bottom
  }, [active, highlight])

  function select(card: KnowledgeCard) {
    setSuggesting(false)
    setHighlight(-1)
    choose(card)
  }

  function keys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (preferences.suggestions && matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      setSettingsOpen(false)
      setSuggesting(true)
      const index = active ? highlight + (event.key === 'ArrowDown' ? 1 : -1) : event.key === 'ArrowDown' ? 0 : matches.length - 1
      setHighlight((index + matches.length) % matches.length)
    } else if (event.key === 'Enter' && showMatches) {
      event.preventDefault()
      if (active) select(active)
      else setSuggesting(false)
    } else if (event.key === 'Escape' && showMatches) {
      event.preventDefault()
      setSuggesting(false)
      setHighlight(-1)
    }
  }

  return <div className="knowledge-search-controls" onKeyDown={event => {
    if (settingsOpen && event.key === 'Escape') {
      setSettingsOpen(false)
      settingsButton.current?.focus()
    }
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setSuggesting(false)
      setSettingsOpen(false)
      setHighlight(-1)
    }
  }}>
    <label className="search knowledge-search">
      <Search size={16} aria-hidden="true" />
      <input type="search" role="combobox" aria-label={t('搜索知识卡片')} placeholder={t('搜索知识卡片')} value={query}
        autoComplete="off" aria-autocomplete={preferences.suggestions ? 'list' : 'none'} aria-expanded={showMatches}
        aria-controls={showMatches ? `${id}-matches` : undefined} aria-activedescendant={active ? optionId(highlight) : undefined}
        onFocus={() => { setSuggesting(true); setSettingsOpen(false) }} onKeyDown={keys}
        onChange={event => { change(event.target.value); setSuggesting(true); setHighlight(-1) }} />
    </label>
    <button type="button" ref={settingsButton} className="icon-button knowledge-search-settings" aria-label={t('检索设置')} title={t('检索设置')}
      aria-expanded={settingsOpen} aria-controls={settingsOpen ? `${id}-settings` : undefined}
      onClick={() => { setSettingsOpen(!settingsOpen); setSuggesting(false); setHighlight(-1) }}><SlidersHorizontal size={16} aria-hidden="true" /></button>
    {showMatches && <ul ref={options} id={`${id}-matches`} className="knowledge-search-popup knowledge-suggestions" role="listbox" aria-label={t('检索联想')}>
      {matches.map((item, index) => <li key={item.key} role="option" id={optionId(index)} aria-selected={index === highlight}
        onMouseDown={event => event.preventDefault()} onClick={() => select(item)}>
        <span>{item.label}</span><small>{t(cardKinds[item.kind])}</small>
      </li>)}
    </ul>}
    {settingsOpen && <div id={`${id}-settings`} className="knowledge-search-popup knowledge-search-options" role="group" aria-label={t('检索设置')}>
      <label>{t('检索范围')}<select value={preferences.scope} onChange={event => configure({ ...preferences, scope: event.target.value as SearchScope })}>
        <option value="content">{t('标题、关键词和正文')}</option><option value="keywords">{t('仅标题与关键词')}</option>
      </select></label>
      <label className="checkbox"><input type="checkbox" checked={preferences.suggestions}
        onChange={event => configure({ ...preferences, suggestions: event.target.checked })} />{t('显示联想词')}</label>
    </div>}
  </div>
}

export function saveKnowledgeSearch(preferences: SearchPreferences) {
  try { localStorage.setItem(settingsKey, JSON.stringify(preferences)) } catch { /* The current session still honors the setting. */ }
}
