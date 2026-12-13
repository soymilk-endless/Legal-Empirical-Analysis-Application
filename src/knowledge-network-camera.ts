import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Size, View } from './knowledge-network-layout'

const motionPreference = '(prefers-reduced-motion: reduce)'
export const networkMotion = { duration: 300, easing: 'cubic-bezier(.2,.68,.25,1)' }
export const reduceNetworkMotion = () => window.matchMedia(motionPreference).matches
const transform = ({ x, y, scale }: View) => `translate3d(${x}px, ${y}px, 0) scale(${scale})`

export function boundNetworkPan(view: View, viewport: Size, world: Size): View {
  const limit = (value: number, area: number, length: number) => {
    const inset = Math.min(96, area / 2)
    return Math.min(area - inset, Math.max(inset - length * view.scale, value))
  }
  return { ...view, x: limit(view.x, viewport.width, world.width), y: limit(view.y, viewport.height, world.height) }
}

export function useNetworkCamera(target: View, measured: boolean) {
  const world = useRef<HTMLDivElement>(null)
  const animation = useRef<Animation>(undefined)
  const queued = useRef<View>(undefined)
  const frame = useRef<number>(undefined)

  function flushPan() {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    frame.current = undefined
    if (world.current && queued.current) world.current.style.transform = transform(queued.current)
    queued.current = undefined
  }

  function pan(view: View) {
    queued.current = view
    if (frame.current === undefined) frame.current = requestAnimationFrame(flushPan)
  }

  function freeze(fallback: View): View {
    const element = world.current
    if (!element) return fallback
    flushPan()
    const rendered = getComputedStyle(element).transform
    animation.current?.cancel()
    animation.current = undefined
    if (rendered === 'none') return fallback
    const matrix = new DOMMatrixReadOnly(rendered)
    const view = { x: matrix.e, y: matrix.f, scale: matrix.a }
    element.style.transform = transform(view)
    return view
  }

  const { x, y, scale } = target
  useLayoutEffect(() => {
    const element = world.current
    if (!element || !measured) return
    const hadView = !!element.style.transform
    const end = { x, y, scale }
    const start = freeze(end)
    element.style.transform = transform(end)
    if (!hadView || reduceNetworkMotion() || Math.hypot(x - start.x, y - start.y, (scale - start.scale) * 100) < .35) return
    animation.current = element.animate([{ transform: transform(start) }, { transform: transform(end) }], networkMotion)
  }, [x, y, scale, measured])

  useEffect(() => () => {
    animation.current?.cancel()
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
  }, [])

  return { world, freeze, pan, flushPan }
}
