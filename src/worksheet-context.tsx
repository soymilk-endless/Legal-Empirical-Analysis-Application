import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { TechnicalText } from './technical-text'

export type WorksheetMenuItem = {
  label: string; action: () => void; shortcut?: string; disabled?: boolean; divider?: boolean
}

export function WorksheetContext({ x, y, label, items, close }: {
  x: number; y: number; label: string; items: WorksheetMenuItem[]; close: (restoreFocus?: boolean) => void
}) {
  const popup = useRef<HTMLDivElement>(null)
  const dismiss = useRef(close)
  dismiss.current = close

  useLayoutEffect(() => {
    const menu = popup.current
    if (!menu) return
    const { width, height } = menu.getBoundingClientRect()
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - width - 8)) + 'px'
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - height - 8)) + 'px'
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    const outside = (event: Event) => {
      if (event.target instanceof Node && !menu.contains(event.target)) dismiss.current()
    }
    const resized = () => dismiss.current()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', outside, true)
    window.addEventListener('resize', resized)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', outside, true)
      window.removeEventListener('resize', resized)
    }
  }, [x, y])

  return createPortal(<div ref={popup} className="worksheet-context" role="menu" aria-label={label}
    onContextMenu={event => event.preventDefault()} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
      if (event.key === 'Tab') { event.preventDefault(); close(true); return }
      if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return
      event.preventDefault()
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      if (!buttons.length) return
      const active = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
        (active + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      buttons[next].focus()
    }}>
    {items.map(item => <div key={item.label} role="presentation" className={item.divider ? 'worksheet-context-divider' : undefined}>
      <button type="button" role="menuitem" aria-label={item.label} disabled={item.disabled} tabIndex={-1}
        onClick={() => { close(true); item.action() }}>
        <TechnicalText text={item.label} passive />
        {item.shortcut && <kbd aria-hidden="true">{item.shortcut}</kbd>}
      </button>
    </div>)}
  </div>, document.body)
}
