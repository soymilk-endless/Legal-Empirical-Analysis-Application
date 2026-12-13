import { useEffect, useEffectEvent, useRef } from 'react'
import type { RefObject } from 'react'
import { boundNetworkPan } from './knowledge-network-camera'
import type { Position, Size, View } from './knowledge-network-layout'

export type WheelBehavior = 'zoom' | 'pan'
type Camera = { freeze: (fallback: View) => View; pan: (view: View) => void; flushPan: () => void }
type TrackpadGesture = Event & { clientX?: number; clientY?: number; scale: number }

export function scaleAround(view: View, factor: number, anchor: Position, min: number, max: number) {
  const scale = Math.min(max, Math.max(min, view.scale * factor))
  const ratio = scale / view.scale
  return { scale, x: anchor.x + (view.x - anchor.x) * ratio, y: anchor.y + (view.y - anchor.y) * ratio }
}

function localAnchor(element: HTMLElement, x?: number, y?: number): Position | undefined {
  if (x === undefined || y === undefined) return
  const rect = element.getBoundingClientRect()
  const local = { x: x - rect.left - element.clientLeft, y: y - rect.top - element.clientTop }
  if (local.x >= 0 && local.y >= 0 && local.x <= element.clientWidth && local.y <= element.clientHeight) return local
}

export function useNetworkGestures({ viewport, camera, position, size, world, minScale, maxScale, wheel, dragging, endDrag, commit }: {
  viewport: RefObject<HTMLDivElement | null>; camera: Camera; position: View; size: Size; world: Size
  minScale: number; maxScale: number; wheel: WheelBehavior; dragging: RefObject<unknown>; endDrag: () => void; commit: (view: View) => void
}) {
  const pending = useRef<View>(undefined)
  const idle = useRef<number>(undefined)
  const gesture = useRef<{ origin: View; anchor: Position }>(undefined)
  const touchPinch = useRef<{ origin: View; anchor: Position; distance: number }>(undefined)
  const pointer = useRef<Position>(undefined)

  function finish() {
    window.clearTimeout(idle.current)
    gesture.current = undefined
    touchPinch.current = undefined
    const value = pending.current
    pending.current = undefined
    if (value) {
      camera.flushPan()
      commit(value)
    }
    return value
  }

  const onWheel = useEffectEvent((event: WheelEvent) => {
    const element = viewport.current
    if (!element || !size.width || event.altKey || event.metaKey || dragging.current) return
    event.preventDefault()
    if (gesture.current || touchPinch.current) return
    const anchor = localAnchor(element, event.clientX, event.clientY) ?? { x: size.width / 2, y: size.height / 2 }
    const start = pending.current ?? camera.freeze(position)
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1
    const dx = event.deltaX * units, dy = event.deltaY * units
    const shouldPan = !event.ctrlKey && (wheel === 'pan' || event.shiftKey || Math.abs(dx) > Math.abs(dy))
    const next = shouldPan ? { ...start, x: start.x - dx - (event.shiftKey && !dx ? dy : 0),
      y: start.y - (event.shiftKey && !dx ? 0 : dy) } :
      scaleAround(start, Math.exp(Math.min(1, Math.max(-1, -dy * (event.ctrlKey ? .007 : .0024)))), anchor, minScale, maxScale)
    pending.current = boundNetworkPan(next, size, world)
    camera.pan(pending.current)
    window.clearTimeout(idle.current)
    idle.current = window.setTimeout(finish, 115)
  })

  const onTrackpad = useEffectEvent((event: TrackpadGesture) => {
    const element = viewport.current
    if (!element || !size.width || dragging.current) return
    event.preventDefault()
    if (touchPinch.current) return
    if (event.type === 'gesturestart') {
      const origin = finish() ?? camera.freeze(position)
      const anchor = localAnchor(element, event.clientX, event.clientY) ?? pointer.current ?? { x: size.width / 2, y: size.height / 2 }
      gesture.current = { origin, anchor }
    } else if (event.type === 'gestureend') {
      finish()
    } else if (gesture.current && Number.isFinite(event.scale) && event.scale > 0) {
      const { origin, anchor } = gesture.current
      pending.current = boundNetworkPan(scaleAround(origin, event.scale, anchor, minScale, maxScale), size, world)
      camera.pan(pending.current)
    }
  })

  const onTouch = useEffectEvent((event: TouchEvent) => {
    const element = viewport.current
    if (!element || !size.width) return
    const [first, second] = Array.from(event.touches).filter(touch => touch.target instanceof Node && element.contains(touch.target))
    if (!second || event.type === 'touchcancel') {
      if (touchPinch.current) finish()
      return
    }
    if (event.cancelable) event.preventDefault()
    const distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)
    const rect = element.getBoundingClientRect()
    const midpoint = { x: (first.clientX + second.clientX) / 2 - rect.left - element.clientLeft,
      y: (first.clientY + second.clientY) / 2 - rect.top - element.clientTop }
    if (!touchPinch.current) {
      endDrag()
      touchPinch.current = { origin: camera.freeze(finish() ?? position), anchor: midpoint, distance: Math.max(1, distance) }
      return
    }
    const start = touchPinch.current
    const next = scaleAround(start.origin, distance / start.distance, start.anchor, minScale, maxScale)
    pending.current = boundNetworkPan({ ...next, x: next.x + midpoint.x - start.anchor.x,
      y: next.y + midpoint.y - start.anchor.y }, size, world)
    camera.pan(pending.current)
  })

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const track = (event: Event) => onTrackpad(event as TrackpadGesture)
    const scroll = (event: WheelEvent) => onWheel(event)
    const touch = (event: TouchEvent) => onTouch(event)
    const remember = (event: PointerEvent) => { pointer.current = localAnchor(element, event.clientX, event.clientY) }
    const gestureEvents = ['gesturestart', 'gesturechange', 'gestureend']
    const touchEvents = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const
    element.addEventListener('wheel', scroll, { passive: false })
    element.addEventListener('pointermove', remember, { passive: true })
    for (const name of gestureEvents) element.addEventListener(name, track, { passive: false })
    for (const name of touchEvents) element.addEventListener(name, touch, { passive: false })
    return () => {
      window.clearTimeout(idle.current)
      element.removeEventListener('wheel', scroll)
      element.removeEventListener('pointermove', remember)
      for (const name of gestureEvents) element.removeEventListener(name, track)
      for (const name of touchEvents) element.removeEventListener(name, touch)
    }
  }, [viewport])

  return { finish, isPinching: () => !!touchPinch.current }
}
