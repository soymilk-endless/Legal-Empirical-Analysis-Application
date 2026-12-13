import { useRef, useState } from 'react'
import type { PointerEvent } from 'react'

export type WorksheetAxis = 'column' | 'row'
type Axis = WorksheetAxis
type Sizes = Record<Axis, Record<string, number>>
type Resize = { axis: Axis; key: string; size: number }

export const worksheetSizeBounds = { column: { min: 64, max: 800 }, row: { min: 26, max: 400 } }
const bounds = worksheetSizeBounds
const clamp = (axis: Axis, size: number) => Math.min(bounds[axis].max, Math.max(bounds[axis].min, Math.round(size)))
const emptySizes = (): Sizes => ({ column: {}, row: {} })

function readSizes(key?: string): Sizes {
  if (!key) return emptySizes()
  try {
    const sizes = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Sizes> | null
    const clean = (axis: Axis) => Object.fromEntries(Object.entries(sizes?.[axis] ?? {})
      .filter(([, size]) => typeof size === 'number' && Number.isFinite(size))
      .map(([key, size]) => [key, clamp(axis, size)]))
    return { column: clean('column'), row: clean('row') }
  } catch { return emptySizes() }
}

export function useWorksheetSizing(datasetId?: string) {
  const key = datasetId && `legal-empirical-workbench.worksheet-size.${datasetId}`
  const [sizes, setSizes] = useState(() => readSizes(key))
  const [preview, setPreview] = useState<Resize>()

  function change(axis: Axis, target: string, size?: number) {
    changeMany(axis, [[target, size]])
  }

  function changeMany(axis: Axis, updates: [string, number | undefined][]) {
    setPreview(undefined)
    function apply(next: Record<string, number>) {
      for (const [target, size] of updates) {
        if (size === undefined) delete next[target]
        else next[target] = clamp(axis, size)
      }
      return next
    }
    setSizes(current => ({ ...current, [axis]: apply({ ...current[axis] }) }))
    if (!key) return
    try {
      const stored = readSizes(key)
      apply(stored[axis])
      if (Object.keys(stored.column).length || Object.keys(stored.row).length) localStorage.setItem(key, JSON.stringify(stored))
      else localStorage.removeItem(key)
    } catch { /* Keep the dimensions available in the current view. */ }
  }

  function sizeFor(axis: Axis, key: string) {
    return preview?.axis === axis && preview.key === key ? preview.size : sizes[axis][key]
  }

  return { change, changeMany, sizeFor, preview, setPreview }
}

export function WorksheetResizeHandle({ axis, label, size, active, preview, save }: {
  axis: Axis; label: string; size: number; active: boolean
  preview: (size?: number) => void; save: (size?: number) => void
}) {
  const drag = useRef<{ pointer: number; coordinate: number; initial: number }>(null)
  const frame = useRef<number>(undefined)
  const vertical = axis === 'column'
  const coordinate = (event: PointerEvent<HTMLButtonElement>) => vertical ? event.clientX : event.clientY
  const readSize = (element: HTMLElement) => {
    const cell = element.parentElement?.getBoundingClientRect()
    return cell ? vertical ? cell.width : cell.height : size
  }

  function end(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const current = drag.current
    if (!current || event.pointerId !== current.pointer) return
    drag.current = null
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    frame.current = undefined
    const delta = coordinate(event) - current.coordinate
    if (commit && delta) save(clamp(axis, current.initial + delta))
    else preview(undefined)
  }

  return <button type="button" className="worksheet-resize-handle" data-axis={axis} data-active={active}
    role="separator" aria-label={label} aria-orientation={vertical ? 'vertical' : 'horizontal'}
    aria-valuemin={bounds[axis].min} aria-valuemax={bounds[axis].max} aria-valuenow={size}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return
      event.preventDefault()
      const initial = readSize(event.currentTarget)
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { pointer: event.pointerId, coordinate: coordinate(event), initial }
    }}
    onPointerMove={event => {
      const current = drag.current
      if (!current || event.pointerId !== current.pointer) return
      const next = clamp(axis, current.initial + coordinate(event) - current.coordinate)
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => { frame.current = undefined; preview(next) })
    }}
    onPointerUp={event => end(event, true)} onPointerCancel={event => end(event, false)}
    onLostPointerCapture={event => end(event, false)} onDoubleClick={() => save()}
    onKeyDown={event => {
      const step = event.shiftKey ? 24 : 8
      const delta = event.key === (vertical ? 'ArrowLeft' : 'ArrowUp') ? -step
        : event.key === (vertical ? 'ArrowRight' : 'ArrowDown') ? step : 0
      if (event.key !== 'Home' && !delta) return
      event.preventDefault()
      save(delta ? clamp(axis, readSize(event.currentTarget) + delta) : undefined)
    }} />
}
