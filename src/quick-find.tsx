import { ArrowDown, ArrowUp, CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from './interface-language'
import { Modal } from './ui'

export type Destination = {
  section: string; label: string; command?: string; detail?: string; keywords?: string; run: () => void
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase()
export function findDestinations(all: Destination[], query: string) {
  if (!query.trim()) return all
  const tokens = normalize(query).trim().split(/\s+/u)
  const choices: { item: Destination; score: number }[] = []
  for (const item of all) {
    const title = normalize(item.label)
    const phrase = [title, item.section, item.detail, item.keywords].join(' ').toLowerCase().normalize('NFKC')
    if (tokens.every(token => phrase.includes(token))) {
      const score = tokens.reduce((sum, token) => sum + (title === token ? 3 : title.startsWith(token) ? 2 : title.includes(token) ? 1 : 0), 0)
      choices.push({ item, score })
    }
  }
  return choices.sort((a, b) => b.score - a.score).map(item => item.item)
}

export default function QuickFind({ items, close }: { items: Destination[]; close: () => void }) {
  const t = useTranslation()
  const id = useId()
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const choices = useMemo(() => findDestinations(items, query), [items, query])
  const row = Math.min(cursor, choices.length - 1)
  const [limit, setLimit] = useState(60)
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    document.getElementById(id + '-' + row)?.scrollIntoView({ block: 'nearest' })
  }, [row, query, id])
  function choose(choice?: Destination) {
    if (choice) { close(); choice.run() }
  }
  return <Modal title={t('快速查找')} close={close} className="quick-find">
    <div className="quick-query">
      <Search size={18} aria-hidden="true" />
      <input ref={input} type="search" placeholder={t('输入功能、方法或项目名称')} role="combobox" aria-label={t('查找功能或项目')}
        aria-expanded="true" aria-autocomplete="list" aria-controls={id} aria-activedescendant={row < 0 ? undefined : id + '-' + row}
        value={query} autoComplete="off" onChange={e => {
          setQuery(e.target.value); setCursor(0); setLimit(60)
          document.getElementById(id)?.scrollTo(0, 0)
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') { event.preventDefault(); choose(choices[row]); return }
          if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); setCursor(0); return }
          if (!choices.length || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
          event.preventDefault()
          const next = (row + choices.length + (event.key === 'ArrowUp' ? -1 : 1)) % choices.length
          if (next >= limit) setLimit(next + 60)
          setCursor(next)
        }} />
    </div>
    <div role="listbox" id={id} className="quick-results" aria-label={t('查找结果')}
      onScroll={e => {
        const target = e.currentTarget
        if (limit < choices.length && target.scrollHeight - target.scrollTop - target.clientHeight < 120) setLimit(limit + 60)
      }}>
      {choices.slice(0, limit).map((item, index) =>
        <div key={index} id={id + '-' + index} role="option" aria-selected={row === index}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>
          <small>{item.section}</small>
          <span><strong>{item.label}</strong>{item.detail && <small>{item.detail}</small>}</span>
          {row === index && <CornerDownLeft size={16} />}
        </div>)}
    </div>
    {!choices.length && <p className="panel-body muted" role="status">{t('没有匹配项，请换一个词。')}</p>}
    <footer><span role="status">{t('共 {count} 条', { count: choices.length })}</span>
      <ArrowUp size={13} /><ArrowDown size={13} />{t('选择')}<CornerDownLeft size={14} />{t('打开')}</footer>
  </Modal>
}
