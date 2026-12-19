import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from './interface-language'

export function disclosureKey(event: KeyboardEvent<HTMLButtonElement>, open: boolean, toggle: () => void) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  if (open !== (event.key === 'ArrowRight')) toggle()
}

export function NavigationGroup({ label, current, compact, children }: {
  label: string; current?: string; compact: boolean; children: ReactNode
}) {
  const t = useTranslation()
  const id = useId()
  const [expanded, setExpanded] = useState(true)
  const visible = expanded || compact
  const trigger = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const toggle = () => setExpanded(value => !value)
  useLayoutEffect(() => {
    if (current) setExpanded(true)
  }, [current])
  useEffect(() => {
    if (!visible && body.current?.contains(document.activeElement)) trigger.current?.focus()
  }, [visible])
  return <div className="project-nav-group">
    <button type="button" ref={trigger} className="project-nav-heading" aria-expanded={visible}
      disabled={compact} aria-controls={id} data-current={!!current} onClick={toggle}
      onKeyDown={event => disclosureKey(event, visible, toggle)}>
      <span>{t(label)}</span><ChevronDown className="project-tree-chevron" size={14} aria-hidden="true" />
    </button>
    <div className="unfold" id={id} ref={body} data-open={visible} inert={!visible}>
      <div className="nav-children">{children}</div>
    </div>
  </div>
}

// A mobile drawer is modal only at the mobile breakpoint. Release inert
// content immediately on resize, including rotation to landscape.
export function useNavigationDrawer(open: boolean, close: (value: boolean) => void) {
  const drawer = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)
  useLayoutEffect(() => {
    if (!open) {
      if (restore.current && !document.querySelector('dialog[open]')) trigger.current?.focus({ preventScroll: true })
      restore.current = false
      return
    }
    const panel = drawer.current
    if (!panel) return
    const mobile = window.matchMedia('(max-width: 740px)')
    const resize = () => { if (!mobile.matches) close(false) }
    resize()
    const buttons = () => Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled])'))
      .filter(item => !item.closest('[inert]') && item.getClientRects().length > 0)
    const focusable = buttons()
    const first = focusable.find(b => b.matches('[aria-current="page"], [data-active="true"]')) ?? focusable[0]
    first?.focus()
    function keydown(event: globalThis.KeyboardEvent) {
      if (event.isComposing || document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close(false)
        return
      }
      if (event.key !== 'Tab') return
      const all = buttons()
      if (!all.length) return
      const index = all.indexOf(document.activeElement as HTMLElement)
      if (index < 0 || (event.shiftKey ? index === 0 : index === all.length - 1)) {
        event.preventDefault()
        all[event.shiftKey ? all.length - 1 : 0].focus()
      }
    }
    mobile.addEventListener('change', resize)
    window.addEventListener('keydown', keydown, true)
    return () => {
      mobile.removeEventListener('change', resize)
      window.removeEventListener('keydown', keydown, true)
      restore.current = mobile.matches
    }
  }, [open, close])
  return { drawer, trigger }
}
