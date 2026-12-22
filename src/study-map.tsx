import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { ArrowRight, Check, CircleDot, CornerDownLeft, Focus, Link2, Minus, Plus, Star } from 'lucide-react'
import { useTranslation } from './interface-language'
import { drawConnections } from './study-geometry'
import { Landmark, MapBackdrop } from './study-landscape'
import {
  mapPositions, nodeHeight, nodeRoles, nodeWidth, type Connection, type Point, type StudyBoard, type StudyNode,
} from './study-board'

export const landmarks = { study: 0, material: 1, branch: 6, technology: 4, model: 5, measure: 2, conclusion: 3 }
export function nodeTitle(node: StudyNode, board: StudyBoard, t: ReturnType<typeof useTranslation>) {
  return node.name.trim() || t(nodeRoles[node.role]) + ' ' + (board.nodes.findIndex(n => n.id === node.id) + 1)
}
type Camera = Point & { zoom: number }
type Drag = { start: Point; original: Point; id?: string; port?: boolean; moved: boolean; pointer: number }
const limit = (number: number, lower: number, upper: number) => Math.max(lower, Math.min(upper, number))
const coordinate = (n: number) => limit(Math.round(n), -1e6, 1e6)

export function StudyMap({ board, current, edge, work, linking, select, setLinking, join, pickEdge, move, start }: {
  board: StudyBoard; current?: StudyNode; edge?: Connection; work: boolean; linking?: string
  select: (id?: string) => void; setLinking: (id?: string) => void; join: (from: string, to: string) => void
  pickEdge: (edge: Connection) => void; move: (node: StudyNode, point: Point) => void; start: () => void
}) {
  const t = useTranslation()
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | undefined>(undefined)
  const suppressClick = useRef(false)
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 })
  const [moving, setMoving] = useState<{ id: string; at: Point }>()
  const [wire, setWire] = useState<{ start: Point; at: Point }>()
  const layout = board.nodes.map(n => n.id + ',' + n.position?.x + ',' + n.position?.y).join('/')
  const topology = board.links.map(e => e.from + e.to + !!e.feedback).join('/')
  const points = useMemo(() => {
    const map = mapPositions(board)
    if (moving) map.set(moving.id, moving.at)
    return map
  }, [layout, topology, moving])
  const nodes = new Map(board.nodes.map(n => [n.id, n]))
  const routes = useMemo(() => drawConnections(board, points), [points, board.links])
  const shape = board.nodes.map(n => n.id).join('-') + '/' + board.links.length
  const latest = useRef({ points, current, camera })
  latest.current = { points, current, camera }
  function fit(all = true) {
    const host = viewport.current
    if (!host) return
    const { points, current } = latest.current
    const p = [...points.values()]
    if (!p.length) return
    const left = Math.min(...p.map(v => v.x)) - 34, right = Math.max(...p.map(v => v.x)) + nodeWidth + 34
    const top = Math.min(...p.map(v => v.y)) - 65, bottom = Math.max(...p.map(v => v.y)) + nodeHeight + 52
    const ratio = Math.min(1.1, host.clientWidth / (right - left), (host.clientHeight - 20) / (bottom - top))
    const zoom = Math.max(all ? .01 : host.clientWidth > 570 ? .4 : .57, ratio)
    const focus = current && points.get(current.id)
    let x = (host.clientWidth - (left + right) * zoom) / 2
    let y = (host.clientHeight - (top + bottom) * zoom) / 2 - 12
    if (focus && zoom > ratio) {
      x = limit(x, 24 - focus.x * zoom, host.clientWidth - 24 - (focus.x + nodeWidth) * zoom)
      y = limit(y, 24 - focus.y * zoom, host.clientHeight - 54 - (focus.y + nodeHeight) * zoom)
    }
    setCamera({ x, y, zoom })
  }
  function zoomBy(ratio: number, at?: Point) {
    const host = viewport.current
    if (!host) return
    const { x, y } = at ?? { x: host.clientWidth / 2, y: host.clientHeight / 2 }
    setCamera(old => {
      const zoom = limit(old.zoom * ratio, .03, 2.1)
      return { x: x - (x - old.x) * zoom / old.zoom, y: y - (y - old.y) * zoom / old.zoom, zoom }
    })
  }
  useLayoutEffect(() => {
    const host = viewport.current!
    if (!host) return
    const resize = new ResizeObserver(() => fit(false))
    resize.observe(host)
    function wheel(event: WheelEvent) {
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      const bounds = host.getBoundingClientRect()
      zoomBy(Math.exp(-event.deltaY / 250), { x: event.clientX - bounds.x, y: event.clientY - bounds.y })
    }
    host.addEventListener('wheel', wheel, { passive: false })
    return () => { resize.disconnect(); host.removeEventListener('wheel', wheel) }
  }, [])
  useLayoutEffect(() => fit(false), [shape])
  useLayoutEffect(() => {
    const host = viewport.current
    const point = current && latest.current.points.get(current.id)
    if (!host || !point) return
    const { x, y, zoom } = latest.current.camera
    if (point.x * zoom + x < 0 || (point.x + nodeWidth) * zoom + x > host.clientWidth ||
      point.y * zoom + y < 0 || (point.y + nodeHeight) * zoom + y > host.clientHeight - 39) {
      setCamera({ zoom, x: (host.clientWidth - nodeWidth * zoom) / 2 - point.x * zoom,
        y: (host.clientHeight - nodeHeight * zoom) / 2 - point.y * zoom })
    }
  }, [current?.id])
  function down(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false
    if (event.button !== 0 || !event.isPrimary) return
    const target = event.target as Element
    const card = target.closest<HTMLElement>('[data-flow-id]')
    if (!card && target.closest('button,select,[data-edge]')) return
    const id = card?.dataset.flowId
    if (id && work) return
    const original = id ? points.get(id)! : camera
    drag.current = { pointer: event.pointerId, id, port: !!target.closest('.flow-port'), moved: false, original,
      start: { x: event.clientX, y: event.clientY } }
  }
  function motion(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || event.pointerId !== d.pointer) return
    const dx = event.clientX - d.start.x, dy = event.clientY - d.start.y
    if (!d.moved && Math.hypot(dx,dy) < 5) return
    if (!d.moved) event.currentTarget.setPointerCapture(event.pointerId)
    d.moved = true
    suppressClick.current = true
    if (!d.id) setCamera({ x: d.original.x + dx, y: d.original.y + dy, zoom: camera.zoom })
    else if (d.port) {
      const rect = event.currentTarget.getBoundingClientRect()
      setWire({ start: { x: d.original.x + nodeWidth, y: d.original.y + nodeHeight / 2 },
        at: { x: (event.clientX - rect.x - camera.x)/camera.zoom, y: (event.clientY - rect.y - camera.y)/camera.zoom } })
    } else setMoving({ id: d.id, at: { x: coordinate(d.original.x + dx / camera.zoom), y: coordinate(d.original.y + dy / camera.zoom) } })
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || event.pointerId !== d.pointer) return
    drag.current = undefined
    if (d.id && d.moved && event.type !== 'pointercancel') {
      if (d.port) {
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-flow-id]')
        if (target?.dataset.flowId) join(d.id, target.dataset.flowId)
      } else if (moving && nodes.has(d.id)) move(nodes.get(d.id)!, moving.at)
    }
    setWire(undefined)
    setMoving(undefined)
  }
  const label = (id: string) => nodeTitle(nodes.get(id)!, board, t)
  return <div className="flow-map" ref={viewport} aria-label={t('流程画布')} role="group"
    onPointerDown={down} onPointerMove={motion} onPointerUp={up} onPointerCancel={up}
    onClick={e => {
      if (!suppressClick.current && !(e.target as Element).closest('button,select,[data-edge]') && !work) {
        select(undefined); setLinking(undefined)
      }
    }} onKeyDown={e => { if (e.key === 'Escape') setLinking(undefined) }}>
    <MapBackdrop/>
    {!board.nodes.length && <div className="map-welcome">
      <Landmark step={0}/>
      <button type="button" className="button primary" onClick={start}><Plus size={17}/>{t('添加第一个节点')}</button>
      <p>{t('从任意环节开始，随时分支、汇合或加入技术。')}</p>
    </div>}
    {!!board.nodes.length && <>
    <div className="flow-world" data-far={camera.zoom < .74 || undefined} style={{ transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.zoom + ')' }}>
      <svg className="flow-roads" width="1" height="1" aria-hidden="true">
        <defs>
          {['default','feedback','active','done'].map(name => <marker key={name} id={'flow-tip-' + name}
            markerWidth="7" markerHeight="7" viewBox="0 0 10 10" refX="10" refY="5" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10 2.5 5Z" className={'tip-' + name}/></marker>)}
        </defs>
        {routes.map(({ link, path }) => {
          const { from, to } = link
          const active = edge?.from === from && edge?.to === to
          const state = active ? 'active' : link.feedback ? 'feedback' : work && nodes.get(from)?.status === 'done' ? 'done' : 'default'
          return <g key={from + to} data-edge={state}>
            <path className="flow-road-shadow" d={path}/>
            <path className="flow-road" d={path} markerEnd={'url(#flow-tip-' + state + ')'}/>
            {!work && <path className="flow-edge-hit" d={path} onClick={() => pickEdge(link)}/>}
          </g>
        })}
        {wire && <path className="flow-wire" d={'M' + wire.start.x + ' ' + wire.start.y + ' L' + wire.at.x + ' ' + wire.at.y}/>}
      </svg>
      {routes.map(({ link, mid }) => {
        const { from, to } = link
        const text = link.label?.trim() || (link.feedback ? t('反馈') : '')
        if (!text && work) return null
        const edit = t('编辑连线 {from} → {to}', { from: label(from), to: label(to) })
        return <button type="button" key={from + to} aria-label={edit} title={work ? text : edit}
          className="flow-edge" disabled={work} data-feedback={link.feedback} data-label={!!text}
          data-active={edge?.from === from && edge?.to === to}
          onClick={() => pickEdge(link)} style={{ left: mid.x, top: mid.y }}>
          {link.feedback && <CornerDownLeft size={13}/>}{text ? <span>{text}</span> : <Plus size={15}/>}
        </button>
      })}
      {board.nodes.map(node => {
        const point = points.get(node.id)!
        const title = label(node.id)
        const goals = node.effects?.map(effect => effect.expected?.trim()).filter(Boolean) ?? []
        const description = goals[0] ||
          node.action?.trim() || t(nodeRoles[node.role])
        const done = work && node.status === 'done'
        return <div key={node.id} data-flow-id={node.id} data-role={node.role} className="flow-card"
          data-selected={current === node} data-target={linking && linking !== node.id || undefined}
          data-status={work ? node.status : undefined}
          style={{ width: nodeWidth, height: nodeHeight, left: point.x, top: point.y }}>
          <button type="button" className="flow-body" title={title} aria-label={title} aria-pressed={current === node}
            onClick={event => {
              if (event.detail && suppressClick.current) return
              if (linking && linking !== node.id) join(linking, node.id)
              else { select(node.id); setLinking(undefined) }
            }} onKeyDown={event => {
              if (work || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return
              event.preventDefault()
              const step = event.shiftKey ? 40 : 10
              move(node, { x: coordinate(point.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0)),
                y: coordinate(point.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0)) })
            }}>
            <span className="flow-caption"><Landmark step={landmarks[node.role]}/><strong>{title}</strong></span>
            <span className="flow-effect">{node.effects?.some(e => e.expected?.trim()) && <ArrowRight size={13}/>}
              <span>{description}</span>{goals.length > 1 && <b>+{goals.length - 1}</b>}</span>
            {done ? <Star className="flow-star" size={23}/> : work && node.status === 'review' ?
              <span className="flow-review">{t('待复核')}</span> : work && node.status === 'active' && <CircleDot className="flow-active" size={16}/>}
          </button>
          {!work && <button type="button" className="flow-port" aria-label={t('从「{name}」连线', { name: title })}
            title={t('拖到另一个节点，或点击后选择终点')} onClick={event => {
              if (event.detail && suppressClick.current) return
              select(node.id); setLinking(linking === node.id ? undefined : node.id)
            }}>{linking === node.id ? <Check size={13}/> : <Link2 size={13}/>}</button>}
        </div>
      })}
    </div>
    {board.nodes.length > 1 && <select className="flow-find" aria-label={t('定位节点')} value={current?.id ?? ''}
      onChange={event => {
        const id = event.target.value
        if (linking && id && linking !== id) join(linking, id)
        else select(id || undefined)
        const point = points.get(id)
        const host = viewport.current
        if (point && host) {
          const zoom = Math.max(camera.zoom, .88)
          setCamera({ zoom, x: host.clientWidth / 2 - (point.x + nodeWidth / 2) * zoom,
            y: (host.clientHeight - 32) / 2 - (point.y + nodeHeight / 2) * zoom })
        }
      }}>
      <option value="">{t(linking ? '选择终点' : '定位节点')}</option>
      {board.nodes.map(node => <option key={node.id} value={node.id}>{label(node.id)}</option>)}
    </select>}
    <div className="flow-zoom">
      <button type="button" aria-label={t('缩小')} title={t('缩小')} onClick={() => zoomBy(1/1.22)}><Minus size={15}/></button>
      <button type="button" className="flow-percent" aria-label={t('重置缩放')} onClick={() => zoomBy(1/camera.zoom)}>{Math.round(camera.zoom*100)}%</button>
      <button type="button" aria-label={t('放大')} title={t('放大')} onClick={() => zoomBy(1.22)}><Plus size={15}/></button>
      <button type="button" aria-label={t('显示完整流程')} title={t('显示完整流程')} onClick={() => fit()}><Focus size={15}/></button>
    </div>
    </>}
  </div>
}
