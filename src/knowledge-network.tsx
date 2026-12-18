import { useTranslation } from './interface-language'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { Expand, Focus, Minus, Mouse, Pencil, Plus, Search } from 'lucide-react'
import { boundNetworkPan, networkMotion, reduceNetworkMotion, useNetworkCamera } from './knowledge-network-camera'
import { scaleAround, useNetworkGestures } from './knowledge-network-gestures'
import type { WheelBehavior } from './knowledge-network-gestures'
import { centered, networkKinds, networkLayout } from './knowledge-network-layout'
import type { KnowledgeEdge, KnowledgeNode, NetworkLayoutMode, Position, Size, View } from './knowledge-network-layout'
import { TechnicalText } from './technical-text'
import { KnowledgeTrail } from './knowledge-trail'
import type { TrailCard } from './knowledge-trail'
import './knowledge-network.css'

type Drag = {
  pointer: number; start: Position; origin: View; view: View; moved: boolean
  lastTime: number; velocity: Position
}

const layoutChoices = [{ id: 'spider', label: '蛛网布局' }, { id: 'columns', label: '分栏布局' }] as const
const maxScale = 2.8
const wheelPreference = 'legal-empirical-workbench.network-wheel'
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/[–—−]/gu, '-')

export function KnowledgeNetwork({ nodes, links, selected, select, openCard, editCard, mode, changeMode, trail, resetTrail }: {
  nodes: KnowledgeNode[]; links: KnowledgeEdge[]; selected?: string; select: (key: string) => void; openCard: (key: string) => void
  editCard: (key: string) => void; mode: NetworkLayoutMode; changeMode: (mode: NetworkLayoutMode) => void
  trail: TrailCard[]; resetTrail: () => void
}) {
  const t = useTranslation()
  const layout = useMemo(() => networkLayout(nodes, links, mode, selected), [nodes, links, mode, selected])
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [view, setView] = useState<View>()
  const [focused, setFocused] = useState(!!selected)
  const [query, setQuery] = useState('')
  const [dragging, setDragging] = useState(false)
  const [wheel, setWheel] = useState<WheelBehavior>(() => {
    try { return localStorage.getItem(wheelPreference) === 'pan' ? 'pan' : 'zoom' }
    catch { return 'zoom' }
  })
  const viewport = useRef<HTMLDivElement>(null)
  const nodesAt = useRef(new Map<string, HTMLButtonElement>())
  const previousPositions = useRef<typeof layout.positions>(undefined)
  const moving = useRef<Animation[]>([])
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<Drag>(undefined)
  const active = layout.hub
  const origin = trail[0]?.key
  const { direct, indirect, depth, neighborhood, nodeSize } = layout
  const searchTerm = normalize(query)
  const searchWords = searchTerm.split(/\s+/u)
  const matches = searchTerm ? nodes.filter(node => searchWords.every(word => node.search.includes(word)))
    .sort((a, b) => Number(normalize(b.label).includes(searchTerm)) - Number(normalize(a.label).includes(searchTerm))) : nodes

  const overviewScale = Math.max(.06, Math.min(1, (size.width - 22) / layout.width, (size.height - 22) / layout.height))
  const fit = centered(layout.center, size, overviewScale)
  const detailScale = Math.max(overviewScale, Math.min(1.2, (size.width - 35) / neighborhood.width, (size.height - 35) / neighborhood.height))
  const position = view ?? (focused ? centered(neighborhood.center, size, detailScale) : fit)
  const camera = useNetworkCamera(position, size.width > 0 && size.height > 0)
  const { finish: finishGesture, isPinching } = useNetworkGestures({ viewport, camera, position, size, world: layout,
    minScale: overviewScale, maxScale, wheel, dragging: drag, commit: setView, endDrag: () => {
      drag.current = undefined
      setDragging(false)
    } })

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    element.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const previous = previousPositions.current
    previousPositions.current = layout.positions
    if (!previous || reduceNetworkMotion()) return
    const offsets = [...nodesAt.current].flatMap(([key, element]) => {
      const from = previous.get(key), to = layout.positions.get(key)
      if (!from || !to) return []
      const transform = getComputedStyle(element).transform
      const matrix = transform === 'none' ? undefined : new DOMMatrixReadOnly(transform)
      return [{ element, x: from.x - to.x + (matrix?.e ?? 0), y: from.y - to.y + (matrix?.f ?? 0) }]
    })
    moving.current.forEach(animation => animation.cancel())
    moving.current = offsets.filter(({ x, y }) => Math.hypot(x, y) > .5).map(({ element, x, y }) =>
      element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'translate(0, 0)' }], networkMotion))
    if (moving.current.length && canvas.current) {
      moving.current.push(canvas.current.animate([{ opacity: .09 }, { opacity: .15, offset: .54 }, { opacity: 1 }], networkMotion))
    }
  }, [layout.positions])
  useEffect(() => () => moving.current.forEach(animation => animation.cancel()), [])

  useLayoutEffect(() => {
    const path = canvas.current
    if (!path) return
    // Keep large user-defined networks within WebKit's canvas pixel and dimension limits.
    const ratio = Math.min(devicePixelRatio || 1, 1.5, 4096 / Math.max(layout.width, layout.height),
      Math.sqrt(12_000_000 / (layout.width * layout.height)))
    path.width = Math.floor(layout.width * ratio)
    path.height = Math.floor(layout.height * ratio)
    const ctx = path.getContext('2d')
    if (!ctx) return
    ctx.scale(ratio, ratio)
    ctx.strokeStyle = '#958a7770'
    ctx.lineWidth = 1
    ctx.setLineDash([4, 7])
    for (const { radiusX, radiusY } of layout.rings) {
      ctx.beginPath()
      ctx.ellipse(layout.center.x, layout.center.y, radiusX, radiusY, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.setLineDash([])
    const draw = ({ source, target }: typeof layout.edges[number], layer: 0 | 1 | 2) => {
      ctx.strokeStyle = layer === 1 ? '#936218' : layer === 2 ? '#387468c9' : '#756c5c12'
      ctx.lineWidth = layer === 1 ? 2.5 : layer === 2 ? 1.65 : .65
      ctx.beginPath()
      if (mode === 'columns') {
        const direction = source.x <= target.x ? 1 : -1
        const from = source.x + direction * nodeSize.width / 2
        const to = target.x - direction * nodeSize.width / 2
        const bend = (from + to) / 2
        ctx.moveTo(from, source.y)
        ctx.bezierCurveTo(bend, source.y, bend, target.y, to, target.y)
      } else {
        const dx = target.x - source.x, dy = target.y - source.y
        const trim = Math.min(nodeSize.width / (2 * Math.abs(dx)), nodeSize.height / (2 * Math.abs(dy)))
        ctx.moveTo(source.x + dx * trim, source.y + dy * trim)
        ctx.lineTo(target.x - dx * trim, target.y - dy * trim)
      }
      ctx.stroke()
    }
    const edges = layout.edges.map(edge => {
      const a = depth.get(edge.source.key), b = depth.get(edge.target.key)
      const layer = a === 0 || b === 0 ? 1 : a !== undefined && b !== undefined && a !== b ? 2 : 0
      return { edge, layer } as const
    })
    for (const { edge, layer } of edges) if (!layer) draw(edge, layer)
    for (const { edge, layer } of edges) if (layer === 2) draw(edge, layer)
    for (const { edge, layer } of edges) if (layer === 1) draw(edge, layer)
  }, [layout, mode, nodeSize, depth])

  function focusNode(node: KnowledgeNode) {
    finishGesture()
    setFocused(true)
    setView(undefined)
    select(node.key)
  }

  function switchMode(next: NetworkLayoutMode) {
    if (next === mode) return
    finishGesture()
    setView(undefined)
    changeMode(next)
  }

  function zoom(factor: number) {
    const start = finishGesture() ?? position
    const next = scaleAround(start, factor, { x: size.width / 2, y: size.height / 2 }, overviewScale, maxScale)
    setView(next.scale === overviewScale ? fit : next)
  }

  function shortcuts(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey || (event.target instanceof HTMLElement &&
      event.target.closest('input, select, textarea, [contenteditable]'))) return
    if (['+', '='].includes(event.key) || event.code === 'NumpadAdd') { event.preventDefault(); zoom(1.25) }
    else if (['-', '−'].includes(event.key) || event.code === 'NumpadSubtract') { event.preventDefault(); zoom(1 / 1.25) }
    else if (event.target === viewport.current && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault()
      const shifts = { ArrowUp: [0, 40], ArrowDown: [0, -40], ArrowLeft: [40, 0], ArrowRight: [-40, 0] }
      const [x, y] = shifts[event.key as keyof typeof shifts]
      const current = finishGesture() ?? position
      setView(boundNetworkPan({ ...current, x: current.x + x, y: current.y + y }, size, layout))
    }
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current || isPinching() || event.button !== 0 || (event.target instanceof Element && event.target.closest('button'))) return
    const start = { x: event.clientX, y: event.clientY }
    const origin = camera.freeze(finishGesture() ?? position)
    drag.current = { pointer: event.pointerId, start, origin, view: origin, moved: false,
      lastTime: event.timeStamp, velocity: { x: 0, y: 0 } }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.focus({ preventScroll: true })
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || event.pointerId !== current.pointer) return
    const dx = event.clientX - current.start.x, dy = event.clientY - current.start.y
    if (!current.moved) {
      if (Math.hypot(dx, dy) < 3) return
      current.moved = true
      setDragging(true)
    }
    const next = boundNetworkPan({ ...current.origin, x: current.origin.x + dx, y: current.origin.y + dy }, size, layout)
    const elapsed = Math.max(1, event.timeStamp - current.lastTime)
    current.velocity = elapsed > 80 ? { x: 0, y: 0 } : {
      x: .4 * current.velocity.x + .6 * (next.x - current.view.x) / elapsed,
      y: .4 * current.velocity.y + .6 * (next.y - current.view.y) / elapsed,
    }
    current.lastTime = event.timeStamp
    current.view = next
    camera.pan(next)
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || event.pointerId !== current.pointer) return
    drag.current = undefined
    setDragging(false)
    camera.flushPan()
    const momentum = current.moved && event.type === 'pointerup' && event.timeStamp - current.lastTime < 85 && !reduceNetworkMotion()
    const glide = (speed: number) => momentum ? Math.min(170, Math.max(-170, 112 * speed)) : 0
    setView(boundNetworkPan({ ...current.view, x: current.view.x + glide(current.velocity.x),
      y: current.view.y + glide(current.velocity.y) }, size, layout))
  }

  function locate(key: string | undefined) {
    const node = key && layout.positions.get(key)
    if (!node) return
    focusNode(node)
    viewport.current?.focus({ preventScroll: true })
  }

  return <div className="knowledge-network-layout" data-mode={mode} onKeyDown={shortcuts}>
    <section className="panel knowledge-network-map" aria-label={t('知识网络图')}>
      <div className="knowledge-network-toolbar">
        <div className="knowledge-network-controls">
          <div className="segmented knowledge-network-modes" role="group" aria-label={t('网络布局')}>
            {layoutChoices.map(item => <button type="button" key={item.id} aria-pressed={mode === item.id}
              onClick={() => switchMode(item.id)}>{t(item.label)}</button>)}
          </div>
          <div className="knowledge-network-zoom actions" role="group" aria-label={t('网络图缩放')}>
            <div className="knowledge-network-zoom-stepper">
              <button className="icon-button" type="button" aria-label={t('缩小')} aria-keyshortcuts="-"
                disabled={position.scale <= overviewScale} onClick={() => zoom(1 / 1.25)}><Minus size={16} /></button>
              <output aria-label={t('缩放比例')} aria-live="polite">{Math.round(position.scale * 100)}%</output>
              <button className="icon-button" type="button" aria-label={t('放大')} aria-keyshortcuts="+"
                disabled={position.scale >= maxScale} onClick={() => zoom(1.25)}><Plus size={16} /></button>
            </div>
            <button className="button secondary" type="button" title={t('聚焦当前卡片的两层关联')}
              onClick={() => focusNode(active)}><Focus size={15} />{t('两层关联')}</button>
            <button className="button secondary" type="button" onClick={() => {
              finishGesture()
              setView(undefined)
              setFocused(false)
            }}><Expand size={15} />{t('全图')}</button>
          </div>
        </div>
        <div className="knowledge-network-locate">
          <label className="search knowledge-network-search"><Search size={15} aria-hidden="true" />
            <input type="search" aria-label={t('查找节点')} placeholder={t('搜索节点')} value={query} onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && searchTerm && !event.nativeEvent.isComposing) locate(matches[0]?.key)
              }} />
          </label>
          <select aria-label={t('定位节点')} value={matches.some(node => node.key === active.key) ? active.key : ''}
            disabled={!matches.length} onChange={event => locate(event.target.value)}>
            <option value="">{matches.length ? `定位节点（${matches.length}）` : t('没有匹配节点')}</option>
            {matches.map(node => <option key={node.key} value={node.key}>{node.label}</option>)}
          </select>
          <label className="knowledge-network-wheel"><Mouse size={15} aria-hidden="true" />
            <select aria-label={t('滚轮操作')} value={wheel} onChange={event => {
              finishGesture()
              const next = event.target.value === 'pan' ? 'pan' : 'zoom'
              setWheel(next)
              try { localStorage.setItem(wheelPreference, next) } catch { /* Storage is optional for input preferences. */ }
            }}><option value="zoom">{t('滚轮缩放')}</option><option value="pan">{t('滚轮平移')}</option></select>
          </label>
        </div>
      </div>
      <KnowledgeTrail entries={trail} open={locate} reset={resetTrail} current={active.key} />
      <div ref={viewport} className="knowledge-network-viewport" role="region" tabIndex={0} data-dragging={dragging}
        aria-label={t('可缩放的知识节点图')} aria-describedby="knowledge-network-help"
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
        <div ref={camera.world} className="knowledge-network-world" style={{ width: layout.width, height: layout.height }}>
          <div className="knowledge-network-scene">
            {layout.lanes.map(lane => <div className="knowledge-network-lane" key={lane.kind} data-kind={lane.kind}
              aria-hidden="true" style={{ left: lane.x, width: lane.width, height: layout.height - 30 }}>{t(lane.label)}</div>)}
            <canvas className="knowledge-network-edges" ref={canvas} aria-hidden="true" />
            {layout.placed.map(node => <button type="button" className="knowledge-network-node" data-kind={node.kind} key={node.key} data-ring={node.ring}
              ref={element => { if (element) nodesAt.current.set(node.key, element); else nodesAt.current.delete(node.key) }}
              tabIndex={node.key === active.key ? 0 : -1} aria-pressed={node.key === active.key} aria-label={node.label}
              data-depth={depth.get(node.key)} data-origin={node.key === origin}
              data-dim={!depth.has(node.key) && node.key !== origin} style={{
                left: node.x - nodeSize.width / 2, top: node.y - nodeSize.height / 2,
                width: nodeSize.width, height: nodeSize.height,
              }} onClick={() => focusNode(node)}><i aria-hidden="true" /><span className="knowledge-network-node-label">{node.label}</span>
                {node.key === origin && <span className="knowledge-node-origin" aria-hidden="true">{t('起点')}</span>}
              </button>)}
          </div>
        </div>
      </div>
      <div className="knowledge-network-footer">
        <p id="knowledge-network-help" className="knowledge-network-help">{wheel === 'zoom' ? t('滚轮缩放') : t('滚轮平移')}，双指捏合缩放，拖动空白平移。<kbd>+</kbd> / <kbd>-</kbd> 缩放。</p>
        <ul className="knowledge-network-legend" aria-label={t('节点类型')}>{networkKinds.map(item =>
          <li key={item.kind} data-kind={item.kind}>{t(item.label)}</li>)}</ul>
      </div>
    </section>
    <aside className="panel knowledge-network-inspector" aria-label={t('节点详情')}>
      <h2><TechnicalText text={active.label} /></h2>
      <p><TechnicalText text={active.summary} /></p>
      <div className="actions wrap">
        <button type="button" className="button primary" onClick={() => openCard(active.key)}>{t('打开完整卡片')}</button>
        <button type="button" className="button secondary" onClick={() => editCard(active.key)}><Pencil size={15} aria-hidden="true" />{t('编辑卡片')}</button>
      </div>
      {[
        { title: '第一层 · 直接关联', nodes: direct },
        { title: '第二层 · 间接关联', nodes: indirect },
      ].map(({ title, nodes }, index) => <section className="knowledge-network-related" key={title} data-layer={index + 1}>
        <h3>{title}<small>{nodes.length}</small></h3>
        {nodes.length ? <ul>{nodes.map(node => <li key={node.key}><button type="button" className="text-button" data-kind={node.kind}
          onClick={() => focusNode(node)}><span>{node.label}</span></button></li>)}</ul> : <p className="muted">{t('暂无这一层的关联。')}</p>}
      </section>)}
    </aside>
  </div>
}
