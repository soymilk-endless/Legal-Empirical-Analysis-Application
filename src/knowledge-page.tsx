import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, Pencil, Plus } from 'lucide-react'
import type { FormulaId } from './analysis-formulas'
import { methodGroups } from './analysis-methods'
import type { MethodGroup } from './analysis-methods'
import { KnowledgeCardEditor } from './knowledge-card-editor'
import { cardKinds, isTextbookMethod, knowledgeCatalog, onKnowledgeChanged, readKnowledgeEdits, restoreKnowledgeCard, saveKnowledgeCard, textbookReferenceForCard } from './knowledge-cards'
import type { KnowledgeCard } from './knowledge-cards'
import { KnowledgeNetwork } from './knowledge-network'
import { relatedLayers } from './knowledge-network-layout'
import type { NetworkLayoutMode } from './knowledge-network-layout'
import { networkMotion, reduceNetworkMotion } from './knowledge-network-camera'
import { advanceKnowledgeTrail, KnowledgeTrail } from './knowledge-trail'
import { KnowledgeSearch, matchKnowledgeCards, readKnowledgeSearch, saveKnowledgeSearch } from './knowledge-search'
import { textbookName } from './knowledge-textbook-source'
import { TechnicalText } from './technical-text'
import { Empty, PageHeading } from './ui'

const sections = [
  { id: 'concept', label: cardKinds.concept },
  { id: 'method', label: cardKinds.method },
  { id: 'formula', label: cardKinds.formula },
  { id: 'network', label: '知识网络' },
  { id: 'all', label: '全部' },
] as const
type Section = typeof sections[number]['id']

export default function KnowledgePage({ initialCard, returnTo }: {
  initialCard?: FormulaId; returnTo?: { label: string; open: () => void }
}) {
  const [query, setQuery] = useState('')
  const [searchPreferences, setSearchPreferences] = useState(readKnowledgeSearch)
  const [section, setSection] = useState<Section>()
  const [group, setGroup] = useState<MethodGroup | ''>('')
  const [selected, setSelected] = useState(initialCard && 'formula:' + initialCard)
  const [networkSelection, setNetworkSelection] = useState<string>()
  const [trailKeys, setTrailKeys] = useState<string[]>(initialCard ? ['formula:' + initialCard] : [])
  const [networkMode, setNetworkMode] = useState<NetworkLayoutMode>('spider')
  const [edits, setEdits] = useState(readKnowledgeEdits)
  const [editor, setEditor] = useState<{ key?: string }>()
  const title = useRef<HTMLHeadingElement>(null)
  const article = useRef<HTMLElement>(null)
  const { cards, byKey, neighbors, nodes, links } = useMemo(() => knowledgeCatalog(edits), [edits])
  useEffect(() => onKnowledgeChanged(() => setEdits(readKnowledgeEdits())), [])
  const { matches, suggestions } = useMemo(() => matchKnowledgeCards(cards, query, searchPreferences.scope), [cards, query, searchPreferences.scope])
  const activeSection = section ?? (query.trim() ? 'all' : initialCard ? 'formula' : 'concept')
  const visible = matches.filter(card => (activeSection === 'all' || card.kind === activeSection) && (!group || card.groups.includes(group)))
  const hiddenEntry = !section && initialCard && selected === 'formula:' + initialCard && !byKey.has(selected) ? selected : undefined
  const card = hiddenEntry ? undefined : visible.find(item => item.key === selected) ?? visible[0]
  const { direct: related, indirect } = card ? relatedLayers(neighbors, card.key) : { direct: [], indirect: [] }
  const trail = trailKeys.flatMap(key => byKey.get(key) ?? [])
  const reference = card && textbookReferenceForCard(card.key)
  const editorCard = editor?.key ? byKey.get(editor.key) : undefined

  useLayoutEffect(() => {
    if (!article.current || reduceNetworkMotion() || activeSection === 'network') return
    const motion = article.current.animate([{ opacity: .58, transform: 'translateY(7px)' },
      { opacity: 1, transform: 'translateY(0)' }], { ...networkMotion, duration: 225 })
    return () => motion.cancel()
  }, [card?.key, activeSection])

  function remember(key: string) {
    setTrailKeys(previous => advanceKnowledgeTrail(previous, key))
  }

  function resetTrail() {
    setTrailKeys([])
  }

  function focusCard() {
    requestAnimationFrame(() => {
      const heading = title.current
      if (!heading) return
      heading.focus({ preventScroll: true })
      const { top } = heading.getBoundingClientRect()
      if (top < 80 || top > window.innerHeight - 80) {
        article.current?.scrollIntoView({ block: 'start', behavior: reduceNetworkMotion() ? 'auto' : 'smooth' })
      }
    })
  }

  function chooseCard(key: string) {
    setSelected(key)
    remember(key)
    focusCard()
  }

  function follow(item: KnowledgeCard) {
    setQuery('')
    setGroup('')
    setSection(item.kind)
    chooseCard(item.key)
  }

  function returnToCard(key: string) {
    const item = byKey.get(key)
    if (item) follow(item)
  }

  return <div className="knowledge-page">
    <PageHeading title="知识卡片" actions={<>
      {returnTo && <button type="button" className="button secondary" onClick={returnTo.open}>
        <ChevronLeft size={16} aria-hidden="true" />返回{returnTo.label}
      </button>}
      <button type="button" className="button primary" onClick={() => setEditor({})}><Plus size={16} aria-hidden="true" />新建卡片</button>
    </>} />
    <nav className="knowledge-sections segmented" aria-label="知识卡片类别">
      {sections.map(item => <button type="button" key={item.id} aria-pressed={activeSection === item.id}
        onClick={() => {
          if (item.id === 'network' && trail.length) setNetworkSelection(trail.at(-1)?.key)
          setSection(item.id)
          setGroup('')
        }}>{item.label}</button>)}
    </nav>
    {activeSection === 'network' ? nodes.length > 0 ? <KnowledgeNetwork nodes={nodes} links={links} selected={networkSelection}
      mode={networkMode} changeMode={setNetworkMode}
      trail={trail} resetTrail={resetTrail}
      select={key => { setNetworkSelection(key); remember(key) }} openCard={returnToCard} editCard={key => setEditor({ key })} /> : <Empty title="暂无可显示的知识节点" /> : <div className="knowledge-workspace">
      <section className="panel knowledge-directory" aria-label="知识卡片目录">
        <div className="knowledge-filters form-stack">
          <KnowledgeSearch query={query} matches={suggestions} choose={follow} preferences={searchPreferences}
            change={value => {
              setQuery(value)
              setSection(undefined)
              setGroup('')
              setSelected(undefined)
            }} configure={next => { setSearchPreferences(next); saveKnowledgeSearch(next) }} />
          {(activeSection === 'method' || activeSection === 'formula') &&
            <select aria-label="分析方法分类" data-tip-options value={group} onChange={event => setGroup(event.target.value as MethodGroup | '')}>
              <option value="">全部分析方法</option>
              {methodGroups.map(method => <option key={method}>{method}</option>)}
            </select>}
          <p className="muted knowledge-count" role="status">{visible.length} 张卡片</p>
          {card && <select className="knowledge-mobile-select" aria-label="选择知识卡片" value={card.key}
            onChange={event => chooseCard(event.target.value)}>
            {visible.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>}
        </div>
        <nav className="knowledge-card-list" aria-label="知识卡片列表">
          {visible.map(item => <button type="button" key={item.key} aria-current={item.key === card?.key ? 'true' : undefined}
            onClick={() => chooseCard(item.key)}><TechnicalText text={item.label} passive />
            {activeSection === 'all' && <small>{cardKinds[item.kind]}</small>}</button>)}
        </nav>
      </section>
      {card ? <article ref={article} className="panel knowledge-card" aria-labelledby="knowledge-card-title">
        <KnowledgeTrail entries={trail} open={returnToCard} reset={resetTrail} current={card.key} />
        <div className="knowledge-card-title">
          <div>
            <h2 ref={title} id="knowledge-card-title" tabIndex={-1}><TechnicalText text={card.label} /></h2>
            {card.kind === 'method' && <p className="muted"><TechnicalText text={card.group} />{isTextbookMethod(card.key) && ' · 教材方法参考'}</p>}
            {card.kind === 'formula' && related.some(item => item.kind === 'method') && <p className="muted">
              <TechnicalText text={related.filter(item => item.kind === 'method').map(item => item.label).join('、')} />
            </p>}
          </div>
          <button type="button" className="button secondary" onClick={() => setEditor({ key: card.key })}>
            <Pencil size={15} aria-hidden="true" />编辑卡片
          </button>
        </div>
        <div className="knowledge-card-body">
          {card.kind === 'concept' && <>
            <CardSection title="是什么" text={card.meaning} />
            <CardSection title="举个例子" text={card.example} />
            <CardSection title="在分析中怎么用" text={card.practice} />
          </>}
          {card.kind === 'method' && <>
            <CardSection title="方法作用" text={card.purpose} />
            <CardSection title="能回答什么问题" text={card.question} />
            <CardSection title="需要什么数据" text={card.inputs} />
            <CardSection title="结果怎么看" text={card.reading} />
            <CardSection title="使用要点" text={card.context} />
          </>}
          {card.kind === 'formula' && <>
            <section>
              <h3>公式本体</h3>
              <div className="knowledge-equations">
                {card.lines.map((line, index) => <p className="analysis-equation" key={index}><TechnicalText text={line} /></p>)}
              </div>
              {card.note && <p className="muted"><TechnicalText text={card.note} /></p>}
            </section>
            <CardSection title="公式定义" text={card.definition} />
            <CardSection title="公式用法" text={card.use} />
            {!!card.conditions.length && <section><h3>适用前提</h3><ul>{card.conditions.map((condition, index) =>
              <li key={index}><TechnicalText text={condition} /></li>)}</ul></section>}
            <CardSection title="通俗讲解" text={card.plain} />
            {!!card.example.length && <section className="knowledge-example"><h3>举例运用
              {!edits.cards.some(item => item.key === card.key) && <small>虚构算例</small>}</h3>
              <ol>{card.example.map((step, index) => <li key={index}><TechnicalText text={step} /></li>)}</ol>
            </section>}
          </>}
          <RelatedCards title={card.kind === 'method' ? '对应公式' : '相关公式'} items={related.filter(item => item.kind === 'formula')} follow={follow} />
          <RelatedCards title="相关分析方法" items={related.filter(item => item.kind === 'method')} follow={follow} />
          <RelatedCards title="相关概念" items={related.filter(item => item.kind === 'concept')} follow={follow} />
          <RelatedCards title="间接关联（第二层）" items={indirect} follow={follow} />
          {reference && <p className="knowledge-card-source muted">教材参阅 · {textbookName}。{reference}。</p>}
        </div>
      </article> : hiddenEntry ? <Empty title="此知识卡片已隐藏"><button className="button secondary" type="button"
        onClick={() => setEdits(restoreKnowledgeCard(hiddenEntry))}>恢复卡片</button></Empty>
        : <Empty title="没有匹配的知识卡片" action={<button className="button secondary" type="button" onClick={() => {
          setQuery('')
          setGroup('')
        }}>清除筛选</button>} />}
    </div>}
    {editor && <KnowledgeCardEditor card={editorCard} defaultKind={activeSection === 'method' || activeSection === 'formula' ? activeSection : 'concept'}
      cards={cards} connected={editorCard ? neighbors.get(editorCard.key) ?? [] : []} close={() => setEditor(undefined)}
      save={(saved, previousLinks, nextLinks) => {
        setEdits(saveKnowledgeCard(saved, previousLinks, nextLinks))
        setEditor(undefined)
        if (activeSection === 'network') setNetworkSelection(saved.key)
        if (activeSection !== 'network' || !editorCard) follow(saved)
      }} />}
  </div>
}

function CardSection({ title, text }: { title: string; text: string }) {
  return text ? <section><h3>{title}</h3><p className="knowledge-card-text"><TechnicalText text={text} /></p></section> : null
}

function RelatedCards({ title, items, follow }: {
  title: string; items: KnowledgeCard[]; follow: (item: KnowledgeCard) => void
}) {
  return items.length > 0 && <section className="knowledge-example">
    <h3>{title}</h3>
    <div className="actions wrap">
      {items.map(item => <button type="button" className="button secondary knowledge-jump" key={item.key}
        onClick={() => follow(item)}><span><TechnicalText text={item.label} passive /></span></button>)}
    </div>
  </section>
}
