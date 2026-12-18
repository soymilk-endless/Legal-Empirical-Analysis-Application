import { useTranslation } from './interface-language'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { TechnicalText } from './technical-text'

export type TrailCard = { key: string; label: string }

export function advanceKnowledgeTrail(trail: string[], key: string) {
  const index = trail.indexOf(key)
  return index === trail.length - 1 && index >= 0 ? trail : index < 0 ? [...trail, key] : trail.slice(0, index + 1)
}

export function KnowledgeTrail({ entries, open, reset, current }: { entries: TrailCard[]; open: (key: string) => void; reset: () => void; current?: string }) {
  const t = useTranslation()
  if (!entries.length) return null
  const origin = entries[0]
  const steps = entries.slice(-3).filter(item => item.key !== origin.key)
  const previous = entries.at(-2)
  return <nav className="knowledge-trail" aria-label={t('知识卡片浏览路径')}>
    <button type="button" className="knowledge-trail-origin" aria-label={'返回起点 ' + origin.label} aria-current={origin.key === current ? 'location' : undefined} onClick={() => open(origin.key)}>
      <span>{t('起点')}</span><span><TechnicalText text={origin.label} passive /></span>
    </button>
    {entries.length > steps.length + 1 && <span className="knowledge-trail-overflow" aria-hidden="true">…</span>}
    {steps.map(item => <span className="knowledge-trail-step" key={item.key}>
      <ChevronRight size={13} aria-hidden="true" /><button type="button" className="text-button"
        aria-current={item.key === current ? 'location' : undefined} onClick={() => open(item.key)}>
        <TechnicalText text={item.label} passive />
      </button>
    </span>)}
    <span className="knowledge-trail-actions">
      {previous && previous.key !== origin.key && <button type="button" className="icon-button" aria-label={'返回上一步 ' + previous.label}
        title={'返回上一步 ' + previous.label} onClick={() => open(previous.key)}><ArrowLeft size={15} /></button>}
      <button type="button" className="text-button" onClick={reset}>{t('新路径')}</button>
    </span>
  </nav>
}
