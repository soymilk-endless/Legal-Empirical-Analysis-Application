import { isDirection, type ProjectDirection } from './project-direction'
import { toolsFor, type StudyAction } from './study-ai'
export type { StudyTool } from './study-ai'

export type StudyView = 'design' | 'plan' | 'work' | 'notes'
export const nodeRoles = {
  study: '研究节点', material: '材料', branch: '方案', technology: '技术',
  model: '模型', measure: '评价', conclusion: '结论',
} as const
export type NodeRole = keyof typeof nodeRoles
export const judgments = { supported: '符合预期', mixed: '部分符合', opposite: '方向相反', unchanged: '未见变化', uncertain: '证据不足' } as const
export type Effect = {
  expected?: string
  test?: string
  observed?: string
  control?: string
  measured?: string
  unit?: string
  verdict?: keyof typeof judgments
}
export type StudyNode = {
  id: string
  role: NodeRole
  name: string
  action?: string
  effects?: Effect[]
  tool?: StudyAction
  due?: string
  status?: 'active' | 'done' | 'review'
  record?: string
  position?: Point
}
export type Connection = { from: string; to: string; label?: string; feedback?: boolean }
export type StudyBoard = { nodes: StudyNode[]; links: Connection[] }
export type StudyBoards = Partial<Record<ProjectDirection, StudyBoard>>
export type Point = { x: number; y: number }
export const nodeWidth = 204
export const nodeHeight = 112
export const columnGap = nodeWidth + 95
export const rowGap = nodeHeight + 50
export const maxNodes = 200
export const maxLinks = 700
export const maxEffects = 24
export const blankBoard: StudyBoard = { nodes: [], links: [] }

export function validStudyDate(date: string) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false
  const value = new Date(date + 'T00:00:00Z')
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date
}

export function makeStudyNode(id: string, role: NodeRole = 'study'): StudyNode {
  return { id, name: '', role }
}

// Only forward links set the work order. Feedback is drawn, saved and
// exported too, but can never trap navigation in a loop.
export function layersOf(board: StudyBoard) {
  const incoming = new Map(board.nodes.map(node => [node.id, 0]))
  const out = new Map<string, string[]>()
  for (const { from, to, feedback } of board.links) {
    if (feedback) continue
    incoming.set(to, (incoming.get(to) ?? 0) + 1)
    out.set(from, [...out.get(from) ?? [], to])
  }
  const layers: StudyNode[][] = []
  let layer = board.nodes.filter(node => !incoming.get(node.id))
  while (layer.length) {
    layers.push(layer)
    const next = new Set<string>()
    for (const node of layer) {
      for (const child of out.get(node.id) ?? []) {
        const remaining = incoming.get(child)! - 1
        incoming.set(child, remaining)
        if (!remaining) next.add(child)
      }
    }
    layer = board.nodes.filter(node => next.has(node.id))
  }
  return layers
}

export function mapPositions(board: StudyBoard) {
  const layers = layersOf(board)
  const height = Math.max(1, ...layers.map(layer => layer.length))
  const positions = new Map<string, Point>()
  for (const node of board.nodes) if (node.position) positions.set(node.id, node.position)
  layers.forEach((layer, i) => layer.forEach((node, j) => {
    if (node.position) return
    const x = i * columnGap
    let y = ((height - layer.length) / 2 + j) * rowGap
    const occupied = [...positions.values()].filter(p => Math.abs(p.x - x) < nodeWidth + 10)
    while (occupied.some(point => Math.abs(point.y - y) < nodeHeight + 10)) y += rowGap
    positions.set(node.id, { x, y })
  }))
  return positions
}

export function descendants(board: StudyBoard, sources: string[]) {
  const visited = new Set(sources)
  for (const id of visited) {
    for (const link of board.links) if (link.from === id && !link.feedback) visited.add(link.to)
  }
  return visited
}

function review(board: StudyBoard, changed: string[]) {
  const affected = descendants(board, changed)
  return { ...board, nodes: board.nodes.map((node): StudyNode =>
    affected.has(node.id) && node.status === 'done' ? { ...node, status: 'review' } : node) }
}

export function changeNode(board: StudyBoard, id: string, patch: Partial<Omit<StudyNode,'id'>>) {
  const original = board.nodes.find(node => node.id === id)
  if (!original) return board
  const updated = { ...original, ...patch }
  const next = { ...board, nodes: board.nodes.map(node => node.id === id ? updated : node) }
  // Observations remain distinct from intended effects. A change in either
  // may need review. A name can be the whole specification of a technique
  // or model. Layout, scheduling and ordinary title edits are cosmetic.
  const replaceMethod = (original.role === 'technology' || original.role === 'model') &&
    original.name.trim() !== updated.name.trim()
  if (replaceMethod || (['role', 'tool', 'action', 'effects'] as const).some(key => updated[key] !== original[key]))
    return review(next, [id])
  if (original.status === 'done' && 'status' in patch && patch.status !== 'done' || 'record' in patch)
    return review(next, board.links.filter(edge => edge.from === id && !edge.feedback).map(edge => edge.to))
  return next
}

export function connect(board: StudyBoard, from: string, to: string, label?: string) {
  if (from === to || board.links.length >= maxLinks || !board.nodes.some(node => node.id === from) ||
    !board.nodes.some(node => node.id === to) || board.links.some(edge => edge.from === from && edge.to === to)) return board
  const feedback = descendants(board, [to]).has(from)
  const next = { ...board, links: [...board.links, { from, to, ...(feedback && { feedback }), ...(label && { label }) }] }
  return feedback ? next : review(next, [to])
}

export function describeLink(board: StudyBoard, edge: Connection, label: string) {
  const match = board.links.find(link => link.from === edge.from && link.to === edge.to)
  if (!match || label === (match.label ?? '')) return board
  const next = { ...board, links: board.links.map(link => link === match ? { ...link, label } : link) }
  return match.feedback ? next : review(next, [match.to])
}

export function disconnect(board: StudyBoard, edge: Connection) {
  const match = board.links.find(link => link.from === edge.from && link.to === edge.to)
  if (!match) return board
  const next = { ...board, links: board.links.filter(link => link !== match) }
  return match.feedback ? next : review(next, [match.to])
}

export function addNode(board: StudyBoard, node: StudyNode, from?: string, insert?: Connection, keepOriginal = false) {
  if (board.nodes.length >= maxNodes || board.nodes.some(n => n.id === node.id) ||
    (from || insert) && board.links.length >= maxLinks) return board
  if (from && !board.nodes.some(n => n.id === from)) return board
  let next = { ...board, nodes: [...board.nodes, node] }
  if (insert) {
    const edge = board.links.find(e => e.from === insert.from && e.to === insert.to)
    if (!edge) return board
    if (keepOriginal && board.links.length > maxLinks - 2) return board
    if (!keepOriginal) next = disconnect(next, edge)
    next = connect(next, edge.from, node.id, edge.label)
    if (edge.feedback)
      return { ...next, links: [...next.links, { from: node.id, to: edge.to, feedback: true }] }
    return connect(next, node.id, edge.to)
  }
  return from ? connect(next, from, node.id) : next
}

// A simple segment can be spliced out unambiguously. At a fork or a join
// the researcher decides how to reconnect the inputs and outputs manually.
export function routeChoices(board: StudyBoard, id: string) {
  if (!board.nodes.some(n => n.id === id)) return
  const into = board.links.filter(e => e.to === id)
  const out = board.links.filter(e => e.from === id)
  if (into.length > 1 || out.length > 1 || into[0]?.feedback || out[0]?.feedback) return
  const targets = board.links.filter(e => !e.feedback && e.from !== id && e.to !== id)
  const bypass: Connection | undefined = into[0] && out[0] &&
    !targets.some(e => e.from === into[0].from && e.to === out[0].to)
      ? { from: into[0].from, to: out[0].to, ...(into[0].label && {label: into[0].label}) } : undefined
  return { input: into[0], output: out[0], bypass,
    targets: targets.filter(e => e.from !== into[0]?.from || e.to !== out[0]?.to) }
}

export function moveToLink(board: StudyBoard, id: string, destination: Connection) {
  const choice = routeChoices(board, id)
  const target = choice?.targets.find(e => e.from === destination.from && e.to === destination.to)
  if (!choice || !target) return board
  const { input, output, bypass } = choice
  let next = disconnect(board, target)
  if (input) next = disconnect(next, input)
  if (output) next = disconnect(next, output)
  if (next.links.length + (bypass ? 3 : 2) > maxLinks) return board
  if (bypass) next = connect(next, bypass.from, bypass.to, bypass.label)
  next = connect(next, target.from, id, target.label)
  next = connect(next, id, target.to, output?.label)
  return changeNode(next, id, { position: undefined })
}

export function removeNode(board: StudyBoard, id: string) {
  if (!board.nodes.some(node => node.id === id)) return board
  const changed = board.links.filter(edge => edge.from === id && !edge.feedback).map(edge => edge.to)
  return review({ nodes: board.nodes.filter(node => node.id !== id),
    links: board.links.filter(edge => edge.from !== id && edge.to !== id) }, changed)
}

// A parallel condition receives the same inputs and rejoins the same outputs.
// Copy its specification only. An untested alternative has no observations.
export function parallelNode(board: StudyBoard, original: StudyNode, id: string, name: string) {
  if (!board.nodes.some(n => n.id === original.id)) return board
  const links = board.links.filter(e => !e.feedback && (e.from === original.id || e.to === original.id))
  if (board.links.length + links.length > maxLinks) return board
  let next = addNode(board, { id, name, role: original.role, action: original.action, tool: original.tool,
    effects: original.effects?.map(({ expected, test }) => ({ expected, test })) })
  if (next === board) return board
  for (const edge of links) next = edge.from === original.id
    ? connect(next, id, edge.to, edge.label) : connect(next, edge.from, id, edge.label)
  return next
}

export function nextMission(board: StudyBoard, current?: string) {
  const ordered = layersOf(board).flat()
  const done = new Set(ordered.filter(n => n.status === 'done').map(n => n.id))
  const open = ordered.filter(n => !done.has(n.id) && n.id !== current)
  const ready = open.filter(n => board.links.every(e => e.to !== n.id || e.feedback || done.has(e.from)))
  return ready.find(n => board.links.some(e => !e.feedback && e.from === current && e.to === n.id)) ?? ready[0] ?? open[0]
}

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const fields = (obj: object, keys: string[]) => Object.keys(obj).every(key => keys.includes(key))
const short = (value: unknown, n: number) => value === undefined || typeof value === 'string' && value.length <= n
// Values are stored as typed, including incomplete drafts. Subtract decimal
// strings at a shared scale to avoid binary rounding and false changes.
export function effectDifference(effect: Effect) {
  const pair = [effect.control, effect.measured].map(s => s?.normalize('NFKC').trim().replace(/^−/, '-') ?? '')
  if (!pair.every(s => s.length <= 30 && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s))) return
  const parts = pair.map(s => s.split('.'))
  const scale = Math.max(...parts.map(([,fraction]) => fraction?.length ?? 0))
  const [control, measured] = parts.map(([whole,fraction='']) => BigInt(whole + fraction.padEnd(scale, '0')))
  const difference = measured - control
  if (difference === 0n) return '0'
  const digits = (difference < 0n ? -difference : difference).toString().padStart(scale+1, '0')
  const fractional = scale ? digits.slice(-scale).replace(/0+$/, '') : ''
  return (difference < 0n ? '−' : '+') + digits.slice(0,digits.length-scale) + (fractional ? '.' + fractional : '')
}

export function hasEffect(effect: Effect) {
  return !!(effect.expected?.trim() || effect.test?.trim() || effect.observed?.trim() || effect.verdict ||
    effect.control?.trim() || effect.measured?.trim() || effect.unit?.trim())
}

function validEffect(item: Effect) {
  return object(item) && fields(item, ['expected','test','observed','verdict','control','measured','unit']) && short(item.expected, 800) &&
    short(item.test, 800) && short(item.observed, 1500) &&
    short(item.control, 30) && short(item.measured, 30) && short(item.unit, 24) &&
    (item.verdict === undefined || typeof item.verdict === 'string' && Object.hasOwn(judgments, item.verdict))
}
function validBoard(board: StudyBoard, direction: ProjectDirection) {
  if (!object(board) || !fields(board, ['nodes','links']) || !Array.isArray(board.nodes) ||
    board.nodes.length > maxNodes || !Array.isArray(board.links) || board.links.length > maxLinks) return false
  const ids = new Set<string>()
  const pairs = new Set<string>()
  for (const node of board.nodes as StudyNode[]) {
    if (!object(node) || !fields(node, ['id','role','name','action','effects','tool','due','status','record','position']) ||
      typeof node.id !== 'string' || !/^[a-f0-9]{32}$/.test(node.id) || ids.has(node.id) ||
      typeof node.role !== 'string' || !Object.hasOwn(nodeRoles, node.role) ||
      typeof node.name !== 'string' || node.name.length > 100 || !short(node.action, 2000) || !short(node.record, 3000) ||
      node.due !== undefined && !validStudyDate(node.due) || node.tool !== undefined && !toolsFor[direction].includes(node.tool) ||
      node.status !== undefined && !['active','done','review'].includes(node.status) ||
      node.effects !== undefined && (!Array.isArray(node.effects) || node.effects.length > maxEffects ||
        !node.effects.every(validEffect)) || node.position !== undefined && (!object(node.position) ||
        !fields(node.position, ['x','y']) || ![node.position.x, node.position.y].every(n => Number.isFinite(n) && Math.abs(n) <= 1e6))) return false
    ids.add(node.id)
  }
  for (const edge of board.links as Connection[]) {
    if (!object(edge) || !fields(edge, ['from','to','label','feedback']) ||
      !ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to || !short(edge.label, 100) ||
      edge.feedback !== undefined && typeof edge.feedback !== 'boolean' || pairs.has(edge.from + edge.to)) return false
    pairs.add(edge.from + edge.to)
  }
  return layersOf(board).flat().length === board.nodes.length
}

export function validStudyBoards(value: StudyBoards | undefined) {
  return value === undefined || object(value) &&
    Object.entries(value).every(([key, board]) => isDirection(key) && validBoard(board, key))
}
