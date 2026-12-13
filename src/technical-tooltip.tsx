import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { glossaryMatches } from './glossary'

const termSelector = '[data-tip-definition]'
const controls = 'button, a, summary, label, input, select, textarea, [role="button"]'
const tooltipId = 'technical-glossary-tooltip'
type Hint = { anchor: HTMLElement; entries: { term: string; explanation: string }[]; described?: HTMLElement }

function findHint(target: EventTarget | null, keyboard: boolean): Hint | undefined {
  if (!(target instanceof Element)) return
  const exact = target.closest<HTMLElement>(termSelector)
  if (exact) return { anchor: exact, entries: [{ term: exact.dataset.tipTerm!, explanation: exact.dataset.tipDefinition! }],
    described: keyboard ? exact : undefined }
  const control = target.closest<HTMLElement>(controls)
  if (!control) return
  if (control instanceof HTMLSelectElement && control.hasAttribute('data-tip-options')) {
    const term = control.selectedOptions[0]?.label.trim() ?? ''
    const entries = glossaryMatches(term)
    if (entries.length) return { anchor: control, entries, described: keyboard ? control : undefined }
  }
  if (!keyboard) return
  const label = control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement
    ? control.labels?.[0] : control
  const entries = Array.from(label?.querySelectorAll<HTMLElement>(termSelector) ?? [])
    .map(item => ({ term: item.dataset.tipTerm!, explanation: item.dataset.tipDefinition! }))
  if (entries.length) return { anchor: control, entries: Array.from(new Map(entries.map(entry => [entry.term, entry])).values()), described: control }
}

export function TechnicalTooltip() {
  const [hint, setHint] = useState<Hint>()
  const visible = useRef<Hint>(undefined)
  const popup = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let pending: number | undefined
    let hide: number | undefined
    function cancelTimers() {
      window.clearTimeout(pending)
      window.clearTimeout(hide)
    }
    function show(next?: Hint) {
      cancelTimers()
      visible.current = next
      setHint(next)
    }
    function pointerOver(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      if (event.target instanceof Node && popup.current?.contains(event.target)) { cancelTimers(); return }
      const next = findHint(event.target, false)
      if (!next) return
      cancelTimers()
      if (visible.current?.anchor === next.anchor) return
      pending = window.setTimeout(() => { if (next.anchor.isConnected) show(next) }, 240)
    }
    function pointerOut(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      const leaving = event.target instanceof Node && popup.current?.contains(event.target) || findHint(event.target, false)
      if (!leaving) return
      const entering = findHint(event.relatedTarget, false)
      if (entering?.anchor === visible.current?.anchor && entering) return
      cancelTimers()
      hide = window.setTimeout(() => show(), 150)
    }
    function focusIn(event: FocusEvent) {
      if (!(event.target instanceof HTMLElement) || !event.target.matches(':focus-visible')) return
      show(findHint(event.target, true))
    }
    function focusOut(event: FocusEvent) {
      if (event.target === visible.current?.described) show()
    }
    function pointerDown(event: PointerEvent) {
      const next = findHint(event.target, false)
      if (event.pointerType === 'touch' && next && !next.anchor.closest(controls)) {
        show(visible.current?.anchor === next.anchor ? undefined : next)
      } else show()
    }
    function change(event: Event) {
      if (event.target instanceof HTMLSelectElement && event.target.hasAttribute('data-tip-options') &&
        (event.target.matches(':focus-visible') || visible.current?.anchor === event.target)) show(findHint(event.target, true))
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !visible.current) return
      event.preventDefault()
      event.stopPropagation()
      show()
    }
    document.addEventListener('pointerover', pointerOver)
    document.addEventListener('pointerout', pointerOut)
    document.addEventListener('pointerdown', pointerDown)
    document.addEventListener('focusin', focusIn)
    document.addEventListener('focusout', focusOut)
    document.addEventListener('change', change)
    document.addEventListener('keydown', dismiss, true)
    return () => {
      cancelTimers()
      document.removeEventListener('pointerover', pointerOver)
      document.removeEventListener('pointerout', pointerOut)
      document.removeEventListener('pointerdown', pointerDown)
      document.removeEventListener('focusin', focusIn)
      document.removeEventListener('focusout', focusOut)
      document.removeEventListener('change', change)
      document.removeEventListener('keydown', dismiss, true)
    }
  }, [])

  useLayoutEffect(() => {
    const element = popup.current
    if (!hint || !element) return
    const { anchor, described } = hint
    function position() {
      const box = anchor.getBoundingClientRect()
      if (!anchor.isConnected || !anchor.getClientRects().length || box.bottom < 0 || box.top > innerHeight) {
        visible.current = undefined
        setHint(undefined)
        return
      }
      const { width, height } = element!.getBoundingClientRect()
      const left = Math.max(8, Math.min(box.left, document.documentElement.clientWidth - width - 8))
      const top = box.bottom + height + 15 < innerHeight || box.top < height + 15 ? box.bottom + 6 : box.top - height - 6
      element!.style.left = `${left}px`
      element!.style.top = `${Math.max(8, Math.min(top, innerHeight - height - 8))}px`
    }
    position()
    const prior = described?.getAttribute('aria-describedby')?.split(/\s+/u).filter(Boolean) ?? []
    described?.setAttribute('aria-describedby', [...new Set([...prior, tooltipId])].join(' '))
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    const observer = new MutationObserver(() => {
      if (!anchor.isConnected || !anchor.getClientRects().length) position()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      const terms = described?.getAttribute('aria-describedby')?.split(/\s+/u).filter(item => item && item !== tooltipId) ?? []
      if (terms.length) described?.setAttribute('aria-describedby', terms.join(' '))
      else described?.removeAttribute('aria-describedby')
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
    }
  }, [hint])

  return hint ? createPortal(<div className="technical-tooltip" id={tooltipId} role="tooltip" ref={popup}>
    {hint.entries.map(({ term, explanation }) => <div key={term}><strong>{term}</strong><p>{explanation}</p></div>)}
  </div>, hint.anchor.closest('dialog[open]') ?? document.body) : null
}
