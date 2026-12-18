import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// A project switch must not discard an unfinished draft or expose another
// project's input fields. Keep only sessions with work in progress off screen.
export function useProjectSessions() {
  const [active, setActive] = useState<string>()
  const [retained, setRetained] = useState<string[]>([])
  const retain = useCallback((id: string, keep: boolean) => {
    setRetained(ids => ids.includes(id) === keep ? ids : keep ? [...ids, id] : ids.filter(key => key !== id))
  }, [])
  function close(keepId?: string) {
    setActive(current => current === keepId ? current : undefined)
  }
  function remove(id: string) {
    setActive(current => current === id ? undefined : current)
    retain(id, false)
  }
  return {
    ids: active && !retained.includes(active) ? [...retained, active] : retained,
    open: setActive, close, remove, retain, retained, pending: !!retained.length,
  }
}

export function ProjectSession({ visible, children }: { visible: boolean; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const [content] = useState(() => document.createElement('div'))
  useLayoutEffect(() => {
    if (visible) host.current?.appendChild(content)
    return () => content.remove()
  }, [visible, content])
  return <div ref={host} hidden={!visible}>{createPortal(children, content)}</div>
}
