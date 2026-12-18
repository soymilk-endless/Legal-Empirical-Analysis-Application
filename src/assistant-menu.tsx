import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

// Keep infrequent controls available to the keyboard without making them a
// second toolbar. Native details still works if a webview lacks Popover API.
export function AssistantMenu({ label, trigger, className = '', children }: {
  label: string; trigger: ReactNode; className?: string; children: ReactNode
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const menu = ref.current
    const panel = menu?.querySelector<HTMLElement>('.assistant-menu-content')
    if (!open || !menu || !panel || !menu.matches('.task-more,.ai-destination')) return
    function place() {
      const room = window.innerHeight - menu!.getBoundingClientRect().bottom
      menu!.toggleAttribute('data-below',room > panel!.offsetHeight + 22)
    }
    place()
    window.addEventListener('resize',place)
    return () => window.removeEventListener('resize',place)
  },[open])
  useEffect(() => {
    if (!open) return
    const menu = ref.current!
    function outside(event: Event) {
      if (!menu.contains(event.target as Node)) menu.open = false
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && menu.open) {
        event.stopPropagation()
        menu.open = false
        menu.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  return <details ref={ref} className={'assistant-menu ' + className} onToggle={e => setOpen(e.currentTarget.open)}
    onKeyDown={e => {
      if (e.key === 'Escape' && e.currentTarget.open) {
        e.stopPropagation()
        e.currentTarget.open = false
        e.currentTarget.querySelector('summary')?.focus()
      }
    }}>
    <summary aria-label={label} title={label}>{trigger}</summary>
    <div className="assistant-menu-content" onClick={e => {
      if ((e.target as Element).closest('button') && ref.current) ref.current.open = false
    }}>{children}</div>
  </details>
}
