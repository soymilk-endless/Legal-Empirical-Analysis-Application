export type KnowledgeNode = { key: string; label: string; kind: 'concept' | 'method' | 'formula'; summary: string; search: string }
export type KnowledgeEdge = [string, string]
export type NetworkLayoutMode = 'spider' | 'columns'
export type Position = { x: number; y: number }
export type Size = { width: number; height: number }
export type View = Position & { scale: number }
type LayoutNode = KnowledgeNode & Position & { ring?: number }

export const networkKinds = [
  { kind: 'concept', label: '基础概念' },
  { kind: 'method', label: '分析方法' },
  { kind: 'formula', label: '计算公式' },
] as const

const laneWidth = 396
const laneGap = 49

function columnsLayout(nodes: KnowledgeNode[]) {
  const nodeSize = { width: 174, height: 49 }
  const lanes = networkKinds.map((kind, index) => ({ ...kind, x: 18 + index * (laneWidth + laneGap), width: laneWidth }))
  const placed: LayoutNode[] = lanes.flatMap(lane => nodes.filter(node => node.kind === lane.kind).map((node, index) => ({
    ...node, x: lane.x + 16 + index % 2 * 190 + nodeSize.width / 2,
    y: 62 + Math.floor(index / 2) * 64 + nodeSize.height / 2,
  })))
  const width = lanes[lanes.length - 1].x + laneWidth + 18
  const height = Math.ceil(Math.max(0, ...placed.map(node => node.y)) + nodeSize.height / 2 + 36)
  return { placed, nodeSize, lanes, rings: [], width, height, center: { x: width / 2, y: height / 2 } }
}

export function relatedLayers<Node extends { key: string }>(neighbors: ReadonlyMap<string, Node[]>, key: string) {
  const seen = new Set([key])
  function add(nodes: readonly Node[]) {
    return nodes.filter(node => {
      if (seen.has(node.key)) return false
      seen.add(node.key)
      return true
    })
  }
  const direct = add(neighbors.get(key) ?? [])
  const indirect = add(direct.flatMap(node => neighbors.get(node.key) ?? []))
  return { direct, indirect }
}

function spiderLayout(nodes: KnowledgeNode[], neighbors: Map<string, KnowledgeNode[]>, hub: KnowledgeNode,
  direct: KnowledgeNode[], indirect: KnowledgeNode[]) {
  const nodeSize = { width: 148, height: 46 }
  const visit = [hub, ...direct, ...indirect]
  const reached = new Set(visit.map(node => node.key))
  for (const node of visit) {
    for (const related of neighbors.get(node.key) ?? []) {
      if (reached.has(related.key)) continue
      reached.add(related.key)
      visit.push(related)
    }
  }
  const remaining = [...visit.slice(1 + direct.length + indirect.length), ...nodes.filter(node => !reached.has(node.key))]
  const raw: LayoutNode[] = [{ ...hub, x: 0, y: 0, ring: 0 }]
  const rootAngle = new Map<string, number>()
  const count = direct.length
  const weights = direct.map((_, index) => .76 + ((index * 5 + 2) % 7) / 9)
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1
  let angle = -Math.PI / 2
  direct.forEach((node, index) => {
    const radius = 258 + (index % 3) * 31
    rootAngle.set(node.key, angle)
    raw.push({ ...node, x: radius * Math.cos(angle), y: radius * Math.sin(angle), ring: 1 })
    angle += Math.PI * 2 * (weights[index] ?? 1) / totalWeight
  })

  const angularDistance = (from: number, to: number) => (to - from + Math.PI * 2) % (Math.PI * 2)
  const orderedParents = direct.map(node => ({ node, angle: rootAngle.get(node.key) ?? 0 }))
    .sort((a, b) => a.angle - b.angle)
  const clusters = new Map<string, KnowledgeNode[]>(direct.map(node => [node.key, []]))
  for (const node of indirect) {
    const parents = direct.filter(parent => (neighbors.get(parent.key) ?? []).some(related => related.key === node.key))
    const parent = (parents.length ? parents : direct).reduce<KnowledgeNode | undefined>((chosen, candidate) => {
      const chosenCount = chosen ? clusters.get(chosen.key)?.length ?? 0 : Infinity
      const candidateCount = clusters.get(candidate.key)?.length ?? 0
      return candidateCount < chosenCount ? candidate : chosen
    }, undefined)
    if (parent) clusters.get(parent.key)?.push(node)
  }

  for (const [parentIndex, parent] of direct.entries()) {
    const parentAngle = rootAngle.get(parent.key) ?? 0
    const angleIndex = orderedParents.findIndex(entry => entry.node.key === parent.key)
    const previous = orderedParents[(angleIndex - 1 + count) % count]
    const next = orderedParents[(angleIndex + 1) % count]
    const previousGap = count > 1 ? angularDistance(previous?.angle ?? parentAngle, parentAngle) : Math.PI * 2
    const nextGap = count > 1 ? angularDistance(parentAngle, next?.angle ?? parentAngle) : Math.PI * 2
    const halfSpan = count > 1 ? Math.min(previousGap, nextGap) * .39 : .64
    const members = clusters.get(parent.key) ?? []
    let offset = 0
    let row = 0
    while (offset < members.length) {
      const radius = 474 + row * 172
      const capacity = Math.max(1, Math.floor(2 * halfSpan * radius / (nodeSize.width + 30)) + 1)
      const rowMembers = members.slice(offset, offset + capacity)
      rowMembers.forEach((node, column) => {
        const spread = rowMembers.length > 1 ? (column / (rowMembers.length - 1) * 2 - 1) * halfSpan * .86
          : (parentIndex % 2 ? .12 : -.12) * (row % 2 ? -1 : 1)
        const angle = parentAngle + spread + (row ? (parentIndex % 2 ? .055 : -.055) : 0)
        const distance = radius + ((column + parentIndex) % 3 - 1) * 13
        raw.push({ ...node, x: distance * Math.cos(angle), y: distance * Math.sin(angle), ring: 2 })
      })
      offset += rowMembers.length
      row += 1
    }
  }

  const outermostRadius = raw.reduce((furthest, node) => Math.max(furthest, Math.hypot(node.x, node.y)), 0)
  // Keep the rest of the graph visible as a loose, staggered constellation beyond the two focused layers.
  remaining.forEach((node, index) => {
    const angle = -Math.PI / 2 + index * 2.399963229728653
    const radius = Math.max(870, outermostRadius + 180) + 39 * Math.sqrt(index + 1)
    raw.push({ ...node, x: radius * Math.cos(angle), y: radius * Math.sin(angle), ring: 3 })
  })

  const minX = Math.min(...raw.map(node => node.x)), maxX = Math.max(...raw.map(node => node.x))
  const minY = Math.min(...raw.map(node => node.y)), maxY = Math.max(...raw.map(node => node.y))
  const offsetX = nodeSize.width / 2 + 34 - minX
  const offsetY = nodeSize.height / 2 + 34 - minY
  const placed = raw.map(node => ({ ...node, x: node.x + offsetX, y: node.y + offsetY }))
  const center = { x: offsetX, y: offsetY }
  const width = maxX - minX + nodeSize.width + 68
  const height = maxY - minY + nodeSize.height + 68
  return { placed, nodeSize, lanes: [], rings: [], center, width, height }
}

export function networkLayout(nodes: KnowledgeNode[], links: KnowledgeEdge[], mode: NetworkLayoutMode, selected?: string) {
  const byKey = new Map(nodes.map(node => [node.key, node]))
  const hub = byKey.get(selected ?? 'concept:covariate') ?? nodes[0]
  const neighbors = new Map<string, KnowledgeNode[]>()
  for (const [left, right] of links) {
    const source = byKey.get(left), target = byKey.get(right)
    if (!source || !target) continue
    neighbors.set(left, [...(neighbors.get(left) ?? []), target])
    neighbors.set(right, [...(neighbors.get(right) ?? []), source])
  }
  const { direct, indirect } = relatedLayers(neighbors, hub.key)
  const depth = new Map<string, number>([[hub.key, 0], ...direct.map(node => [node.key, 1] as const), ...indirect.map(node => [node.key, 2] as const)])
  const geometry = mode === 'spider' ? spiderLayout(nodes, neighbors, hub, direct, indirect) : columnsLayout(nodes)
  const positions = new Map(geometry.placed.map(node => [node.key, node]))
  const edges = links.flatMap(([left, right]) => {
    const source = positions.get(left), target = positions.get(right)
    return source && target ? [{ source, target }] : []
  })
  const local = [...depth.keys()].flatMap(key => positions.get(key) ?? [])
  const x = local.map(node => node.x)
  const y = local.map(node => node.y)
  const left = Math.min(...x), right = Math.max(...x), top = Math.min(...y), bottom = Math.max(...y)
  const neighborhood = {
    center: { x: (left + right) / 2, y: (top + bottom) / 2 },
    width: right - left + geometry.nodeSize.width + 35,
    height: bottom - top + geometry.nodeSize.height + 35,
  }
  return { ...geometry, positions, edges, hub, direct, indirect, depth, neighborhood }
}

export function centered(world: Position, size: Size, scale: number): View {
  return { scale, x: size.width / 2 - world.x * scale, y: size.height / 2 - world.y * scale }
}
