import { useTranslation } from './interface-language'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Search } from 'lucide-react'
import { methodGroups } from './analysis-methods'
import type { MethodGroup } from './analysis-methods'
import { cardKinds, emptyCard, normalizeKnowledge } from './knowledge-cards'
import type { KnowledgeCard } from './knowledge-cards'
import { subjectNames, subjectOf } from './knowledge-subjects'
import type { KnowledgeModule } from './knowledge-subjects'
import { makeId } from './research'
import { TechnicalText } from './technical-text'
import { Modal } from './ui'

type LinkChoice = Pick<KnowledgeCard, 'key' | 'label' | 'kind' | 'subject'> & { titleSearch: string }

export function KnowledgeCardEditor({ subject, card, defaultKind, cards, connected, close, save }: {
  subject?: KnowledgeModule
  card?: KnowledgeCard; defaultKind: KnowledgeCard['kind']; cards: LinkChoice[]; connected: KnowledgeCard[]; close: () => void
  save: (card: KnowledgeCard, previousLinks: ReadonlySet<string>, nextLinks: ReadonlySet<string>) => void
}) {
  const t = useTranslation()
  const [kind, setKind] = useState(card?.kind ?? defaultKind)
  const [module, setModule] = useState(subject ?? subjectOf(card ?? {}))
  const [query, setQuery] = useState('')
  const [originalLinks] = useState(() => new Set(connected.map(item => item.key)))
  const [links, setLinks] = useState(originalLinks)
  const [error, setError] = useState('')
  const current = card ?? emptyCard(kind)
  const words = normalizeKnowledge(query).trim().split(/\s+/u).filter(Boolean)
  const choices = cards.filter(item => subjectOf(item) === module && item.key !== card?.key && words.every(word => item.titleSearch.includes(word)))
    .sort((a, b) => Number(originalLinks.has(b.key)) - Number(originalLinks.has(a.key)))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (name: string) => String(data.get(name) ?? '').trim()
    const lines = (name: string) => value(name).split(/\r?\n/u).map(line => line.trim()).filter(Boolean)
    const title = { subject: module, key: current.key || `${kind}:custom-${makeId()}`, label: value('label') }
    const saved: KnowledgeCard = kind === 'concept' ? {
      ...title, kind, meaning: value('meaning'), example: value('example'), practice: value('practice'),
    } : kind === 'method' ? {
      ...title, kind, group: value('group') as MethodGroup, purpose: value('purpose'), question: value('question'),
      inputs: value('inputs'), reading: value('reading'), context: value('context'),
    } : {
      ...title, kind, lines: lines('lines'), note: value('note'), definition: value('definition'), use: value('use'),
      conditions: lines('conditions'), plain: value('plain'), example: lines('example'),
    }
    if (!title.label) { setError('请填写卡片名称。'); return }
    if (saved.kind === 'concept' ? !saved.meaning : saved.kind === 'method' ? !saved.purpose : !saved.lines.length) {
      setError('请填写带星号的内容。')
      return
    }
    try { save(saved, originalLinks, links) }
    catch { setError('无法保存知识卡片，请检查当前应用是否允许本地存储。') }
  }

  function toggle(key: string) {
    setLinks(previous => {
      const next = new Set(previous)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }

  return <Modal title={card ? t('编辑卡片') : t('新建卡片')} close={close} className="knowledge-editor">
    <form onSubmit={submit}>
      <div className="knowledge-editor-body">
        <div className="dialog-body form-stack knowledge-editor-fields">
          {!card && !subject && <label>{t('知识模块')}<select value={module} onChange={event => {
            setModule(event.target.value as KnowledgeModule)
            setLinks(new Set())
            if (kind === 'method') setKind('concept')
          }}>{Object.entries(subjectNames).map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}</select></label>}
          <div className="form-grid">
            <label>{t('卡片名称')} <span aria-hidden="true">*</span><input name="label" defaultValue={current.label} required autoFocus /></label>
            {!card && <label>{t('卡片类别')}<select value={kind} data-tip-options onChange={event => setKind(event.target.value as KnowledgeCard['kind'])}>
              {Object.entries(cardKinds).filter(([key]) => module === 'statistics' || key !== 'method').map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
            </select></label>}
          </div>
          <div className="form-stack" key={kind}>
            {current.kind === 'concept' && <>
              <CardField name="meaning" label={t('是什么')} value={current.meaning} required />
              <CardField name="example" label={t('举个例子')} value={current.example} />
              <CardField name="practice" label={t('在分析中怎么用')} value={current.practice} />
            </>}
            {current.kind === 'method' && <>
              <label><TechnicalText text={t('分析方法分类')} /><select name="group" data-tip-options defaultValue={current.group}>
                {methodGroups.map(group => <option key={group}>{group}</option>)}
              </select></label>
              <CardField name="purpose" label={t('方法作用')} value={current.purpose} required />
              <CardField name="question" label={t('能回答什么问题')} value={current.question} />
              <CardField name="inputs" label={t('需要什么数据')} value={current.inputs} />
              <CardField name="reading" label={t('结果怎么看')} value={current.reading} />
              <CardField name="context" label={t('使用要点')} value={current.context} />
            </>}
            {current.kind === 'formula' && <>
              <CardField name="lines" label={t('公式本体')} value={current.lines.join('\n')} placeholder={t('每行一条公式')} required />
              <CardField name="note" label={t('公式注释')} value={current.note} />
              <CardField name="definition" label={t('公式定义')} value={current.definition} />
              <CardField name="use" label={t('公式用法')} value={current.use} />
              <CardField name="conditions" label={t('适用前提')} value={current.conditions.join('\n')} placeholder={t('每行一项前提')} />
              <CardField name="plain" label={t('通俗讲解')} value={current.plain} />
              <CardField name="example" label={t('举例运用')} value={current.example.join('\n')} placeholder={t('每行一个步骤')} />
            </>}
          </div>
        </div>
        <section className="knowledge-editor-links dialog-body" aria-labelledby="knowledge-links-title">
          <div className="knowledge-editor-links-heading">
            <h3 id="knowledge-links-title">{t('连接节点')}</h3>
            <span className="muted" role="status">已选 {links.size} 个</span>
          </div>
          <label className="search knowledge-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label={t('搜索可连接卡片')} placeholder={t('搜索可连接卡片')} value={query}
              onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault() }}
              onChange={event => setQuery(event.target.value)} />
          </label>
          <div className="knowledge-link-list">
            {choices.map(item => <label key={item.key} data-connected={links.has(item.key)}>
              <input type="checkbox" checked={links.has(item.key)} onChange={() => toggle(item.key)} />
              <span><TechnicalText text={item.label} passive /><small>{t(cardKinds[item.kind])}</small></span>
            </label>)}
            {!choices.length && <p className="muted">{t('没有匹配的卡片')}</p>}
          </div>
        </section>
      </div>
      {error && <p className="error knowledge-editor-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button type="submit" className="button primary">{t('保存卡片')}</button>
      </div>
    </form>
  </Modal>
}

function CardField({ name, label, value, placeholder, required = false }: {
  name: string; label: string; value?: string; placeholder?: string; required?: boolean
}) {
  return <label><TechnicalText text={label} />{required && <span aria-hidden="true"> *</span>}
    <textarea name={name} rows={2} defaultValue={value} placeholder={placeholder} required={required} />
  </label>
}
