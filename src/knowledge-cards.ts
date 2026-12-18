import { formulaCatalog } from './analysis-formulas'
import { methods, methodGroups } from './analysis-methods'
import type { AnalysisMethod, MethodGroup } from './analysis-methods'
import { concepts } from './knowledge-concepts'
import { explanations } from './knowledge-content'
import { methodGuides } from './knowledge-methods'
import type { KnowledgeEdge, KnowledgeNode } from './knowledge-network-layout'
import { conceptRelations, conceptsForMethods } from './knowledge-relations'
import { textbookConcepts } from './knowledge-textbook-concepts'
import { textbookFormulas } from './knowledge-textbook-formulas'
import { textbookMethods } from './knowledge-textbook-methods'
import { revisedCardReferences } from './knowledge-textbook-source'
import { interdisciplinaryCards } from './knowledge-cross'
import { isKnowledgeModule, subjectOf } from './knowledge-subjects'
import type { KnowledgeModule } from './knowledge-subjects'

type CardTitle = { key: string; label: string; subject?: KnowledgeModule }
export type KnowledgeCard = CardTitle & (
  | { kind: 'concept'; meaning: string; example: string; practice: string }
  | { kind: 'method'; group: MethodGroup; purpose: string; question: string; inputs: string; reading: string; context: string }
  | { kind: 'formula'; lines: string[]; note?: string; definition: string; use: string; conditions: string[]; plain: string; example: string[] }
)
export const cardKinds = { concept: '基础概念', method: '分析方法', formula: '计算公式' } as const
export const normalizeKnowledge = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[–—−]/gu, '-')

const methodIds = Object.keys(methods) as AnalysisMethod[]
const formulas = formulaCatalog()
const textbookCards = [...textbookConcepts, ...textbookMethods, ...textbookFormulas]
const textbookReferences = new Map([
  ...Object.entries(revisedCardReferences),
  ...textbookCards.map(({ key, reference }): [string, string] => [key, reference]),
])
export const textbookReferenceForCard = (key: string) => textbookReferences.get(key)
export const isTextbookMethod = (key: string) => textbookMethods.some(item => item.key === key)

const builtInCards: KnowledgeCard[] = [
  ...concepts.map(({ id, label, meaning, example, practice }): KnowledgeCard => ({
    key: 'concept:' + id, kind: 'concept', label, meaning, example, practice,
  })),
  ...methodIds.map((id): KnowledgeCard => {
    const { label, group, purpose } = methods[id]
    const { question, inputs, reading, context } = methodGuides[id]
    return { key: 'method:' + id, kind: 'method', label, group, purpose, question, inputs, reading, context }
  }),
  ...formulas.map(({ id, label, lines, note }): KnowledgeCard => ({
    key: 'formula:' + id, kind: 'formula', label, lines, note, ...explanations[id],
  })),
  ...interdisciplinaryCards.map(({ related: _related, aliases: _aliases, ...card }) => card),
  ...textbookCards.map(({ reference: _reference, related: _related, aliases: _aliases, ...card }) => card),
]

const searchAliases = new Map([
  ...concepts.map(({ id, aliases }): [string, string] => ['concept:' + id, aliases ?? '']),
  ...methodIds.map((id): [string, string] => ['method:' + id, [id, methodGuides[id].aliases].filter(Boolean).join(' ')]),
  ...formulas.map(({ id }): [string, string] => ['formula:' + id, id]),
  ...[...textbookCards, ...interdisciplinaryCards].map(({ key, aliases }): [string, string] => [key, aliases ?? '']),
])
const builtInKeys = new Set(builtInCards.map(item => item.key))
export const isBuiltInCard = (key: string) => builtInKeys.has(key)
const builtInLinks: KnowledgeEdge[] = [
  ...methodIds.flatMap(method => conceptsForMethods[method].map((id): KnowledgeEdge => ['concept:' + id, 'method:' + method])),
  ...formulas.flatMap(formula => formula.methods.map((method): KnowledgeEdge => ['method:' + method, 'formula:' + formula.id])),
  ...Object.entries(conceptRelations).flatMap(([id, targets]) => targets.map((target): KnowledgeEdge => ['concept:' + id, 'concept:' + target])),
  ...[...textbookCards, ...interdisciplinaryCards].flatMap(({ key, related }) => related.map((target): KnowledgeEdge => [key, target])),
]

export function emptyCard(kind: KnowledgeCard['kind']): KnowledgeCard {
  const title = { key: '', label: '' }
  if (kind === 'concept') return { ...title, kind, meaning: '', example: '', practice: '' }
  if (kind === 'method') return { ...title, kind, group: methodGroups[0], purpose: '', question: '', inputs: '', reading: '', context: '' }
  return { ...title, kind, lines: [], note: '', definition: '', use: '', conditions: [], plain: '', example: [] }
}

const edgeKey = ([left, right]: KnowledgeEdge) => JSON.stringify(left < right ? [left, right] : [right, left])
const baseEdges = new Map(builtInLinks.map(edge => [edgeKey(edge), edge]))
type LinkOverride = { edge: KnowledgeEdge; connected: boolean }
type KnowledgeEdits = { cards: KnowledgeCard[]; links: LinkOverride[]; hidden?: string[] }
export const knowledgeStorageKey = 'legal-empirical-workbench.knowledge-cards.v1'
const knowledgeChange = 'workbench-knowledge-change'

function writeKnowledgeEdits(edits: KnowledgeEdits) {
  localStorage.setItem(knowledgeStorageKey, JSON.stringify(edits))
  window.dispatchEvent(new Event(knowledgeChange))
  return edits
}

export function onKnowledgeChanged(refresh: () => void) {
  function receive(event: StorageEvent) {
    if (event.key === knowledgeStorageKey || event.key === null) refresh()
  }
  window.addEventListener(knowledgeChange, refresh)
  window.addEventListener('storage', receive)
  return () => {
    window.removeEventListener(knowledgeChange, refresh)
    window.removeEventListener('storage', receive)
  }
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function isCard(value: unknown): value is KnowledgeCard {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  const { kind, key, label } = item
  if (item.subject !== undefined && !isKnowledgeModule(item.subject)) return false
  if (kind === 'method' && item.subject && item.subject !== 'statistics') return false
  if (typeof key !== 'string' || !key.startsWith(`${kind}:`) || typeof label !== 'string' || !label.trim()) return false
  if (kind === 'concept') return typeof item.meaning === 'string' && typeof item.example === 'string' && typeof item.practice === 'string'
  if (kind === 'method') return methodGroups.some(group => group === item.group) &&
    [item.purpose, item.question, item.inputs, item.reading, item.context].every(field => typeof field === 'string')
  return kind === 'formula' && isTextList(item.lines) && isTextList(item.conditions) && isTextList(item.example) &&
    (item.note === undefined || typeof item.note === 'string') &&
    [item.definition, item.use, item.plain].every(field => typeof field === 'string')
}

function isLinkOverride(value: unknown): value is LinkOverride {
  if (!value || typeof value !== 'object') return false
  const { edge, connected } = value as Partial<LinkOverride>
  return isTextList(edge) && edge.length === 2 && edge[0] !== edge[1] && typeof connected === 'boolean'
}

export function readKnowledgeEdits(): KnowledgeEdits {
  try {
    const stored = JSON.parse(localStorage.getItem(knowledgeStorageKey) ?? 'null') as Partial<KnowledgeEdits> | null
    return {
      cards: Array.isArray(stored?.cards) ? stored.cards.filter(isCard) : [],
      links: Array.isArray(stored?.links) ? stored.links.filter(isLinkOverride) : [],
      hidden: isTextList(stored?.hidden) ? stored.hidden.filter(isBuiltInCard) : [],
    }
  } catch { return { cards: [], links: [] } }
}

export function saveKnowledgeCard(card: KnowledgeCard, previousLinks: ReadonlySet<string>, nextLinks: ReadonlySet<string>) {
  const stored = readKnowledgeEdits()
  const overrides = new Map(stored.links.map(link => [edgeKey(link.edge), link]))
  const validKeys = new Set([...builtInKeys, ...stored.cards.map(item => item.key)])
  for (const target of new Set([...previousLinks, ...nextLinks])) {
    if (target === card.key || !validKeys.has(target)) continue
    const connected = nextLinks.has(target)
    if (connected === previousLinks.has(target)) continue
    const edge: KnowledgeEdge = [card.key, target]
    const id = edgeKey(edge)
    if (connected === baseEdges.has(id)) overrides.delete(id)
    else overrides.set(id, { edge, connected })
  }
  const cards = new Map(stored.cards.map(item => [item.key, item]))
  cards.set(card.key, card)
  return writeKnowledgeEdits({ ...stored, cards: [...cards.values()], links: [...overrides.values()] })
}

export function removeKnowledgeCard(key: string) {
  const stored = readKnowledgeEdits()
  if (isBuiltInCard(key)) {
    return writeKnowledgeEdits({ ...stored, hidden: [...new Set([...(stored.hidden ?? []), key])] })
  }
  return writeKnowledgeEdits({ ...stored, cards: stored.cards.filter(item => item.key !== key),
    links: stored.links.filter(link => !link.edge.includes(key)) })
}

export function restoreKnowledgeCard(key: string) {
  const stored = readKnowledgeEdits()
  return writeKnowledgeEdits({ ...stored, hidden: stored.hidden?.filter(item => item !== key) })
}

export function knowledgeCatalog(edits: KnowledgeEdits, includeHidden = false, subject?: KnowledgeModule) {
  const byKey = new Map(builtInCards.map(item => [item.key, item]))
  for (const card of edits.cards) byKey.set(card.key, card)
  if (!includeHidden) for (const key of edits.hidden ?? []) byKey.delete(key)
  if (subject) for (const [key, card] of byKey) if (subjectOf(card) !== subject) byKey.delete(key)
  const edges = new Map(baseEdges)
  for (const { edge, connected } of edits.links) {
    if (connected) edges.set(edgeKey(edge), edge)
    else edges.delete(edgeKey(edge))
  }
  const links = [...edges.values()].filter(([left, right]) => byKey.has(left) && byKey.has(right))
  const neighbors = new Map<string, KnowledgeCard[]>()
  for (const [left, right] of links) {
    neighbors.set(left, [...(neighbors.get(left) ?? []), byKey.get(right)!])
    neighbors.set(right, [...(neighbors.get(right) ?? []), byKey.get(left)!])
  }
  const cards = [...byKey.values()].map(card => {
    const methods = neighbors.get(card.key)?.filter(item => item.kind === 'method') ?? []
    const groups = card.kind === 'method' ? [card.group] : card.kind === 'formula' ? methods.map(item => item.group) : []
    const summary = card.kind === 'concept' ? card.meaning : card.kind === 'method' ? card.purpose : card.definition || card.lines[0] || ''
    const titleSearch = normalizeKnowledge([card.label, searchAliases.get(card.key)].join(' '))
    const details = card.kind === 'concept' ? [card.meaning, card.example, card.practice]
      : card.kind === 'method' ? [card.group, card.purpose, card.question, card.inputs, card.reading, card.context]
        : [...card.lines, card.note, card.definition, card.use, ...card.conditions, card.plain, ...card.example,
          ...methods.flatMap(item => [item.label, item.group])]
    return { ...card, groups, summary, titleSearch, search: titleSearch + ' ' + normalizeKnowledge(details.join(' ')) }
  })
  const nodes: KnowledgeNode[] = cards.map(({ key, label, kind, summary, search }) => ({ key, label, kind, summary, search }))
  return { cards, byKey, links, neighbors, nodes }
}
