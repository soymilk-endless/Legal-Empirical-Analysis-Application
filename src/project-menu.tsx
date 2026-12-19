import { useTranslation } from './interface-language'
import { ChevronRight } from 'lucide-react'
import { TechnicalText } from './technical-text'
import { useEffect, useRef, useState } from 'react'

type MenuLabel = { label: string; divider?: boolean }
type MenuAction = MenuLabel & ({ action?: () => void; disabled?: boolean } | { href: string; download?: string })
type ProjectMenuItem = MenuAction | (MenuLabel & { items: MenuAction[] })
export type ProjectMenuGroup = { name: string; items: ProjectMenuItem[] }

export function ProjectMenu({ groups }: { groups: ProjectMenuGroup[] }) {
  const t = useTranslation()
  const [open, setOpen] = useState('')
  const [branch, setBranch] = useState('')
  const menu = useRef<HTMLElement>(null)
  const pendingFocus = useRef('')
  const branchButtons = useRef(new Map<string, HTMLButtonElement>())
  const branchLists = useRef(new Map<string, HTMLUListElement>())
  const enterList = useRef<'first' | 'last' | undefined>(undefined)

  function options(parent: HTMLElement) {
    return Array.from(parent.querySelectorAll<HTMLElement>(':scope > li > button:not(:disabled), :scope > li > a[href]'))
  }

  useEffect(() => {
    if (!open || !enterList.current) return
    const list = menu.current?.querySelector<HTMLElement>('.project-menu-list:not([hidden])')
    if (list) options(list).at(enterList.current === 'last' ? -1 : 0)?.focus()
    enterList.current = undefined
  }, [open])

  function close() {
    pendingFocus.current = ''
    enterList.current = undefined
    setOpen('')
    setBranch('')
  }

  function showBranch(id: string, focus = false) {
    if (focus && id === branch) {
      branchLists.current.get(id)?.querySelector<HTMLElement>('button:not(:disabled), a[href]')?.focus()
      return
    }
    if (focus) pendingFocus.current = id
    setBranch(id)
  }

  useEffect(() => {
    if (pendingFocus.current !== branch || !branch) return
    pendingFocus.current = ''
    branchLists.current.get(branch)?.querySelector<HTMLElement>('button:not(:disabled), a[href]')?.focus()
  }, [branch])

  useEffect(() => {
    if (!open) return
    function closeOnOutside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', closeOnOutside)
    return () => document.removeEventListener('pointerdown', closeOnOutside)
  }, [open])

  function renderAction(item: MenuAction) {
    const label = <span className="project-menu-label"><TechnicalText text={t(item.label)} passive /></span>
    return 'href' in item ? <a href={item.href} download={item.download ?? true} onClick={close}>{label}</a> :
      <button type="button" disabled={!item.action || item.disabled} onClick={() => {
        close()
        item.action?.()
      }}>{label}{!item.action && <small>{t('待开放')}</small>}</button>
  }

  return <nav ref={menu} className="project-menubar" aria-label={t('项目功能菜单')}
    onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close()
    }}
    onKeyDown={event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
      const target = event.target as HTMLElement
      const list = target.closest<HTMLElement>('ul')
      const key = event.key
      if (list && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
        event.preventDefault()
        const choices = options(list)
        const index = choices.indexOf(target)
        const next = key === 'Home' ? 0 : key === 'End' ? choices.length - 1 :
          (index + (key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length
        if (list.classList.contains('project-menu-list')) setBranch('')
        choices[next]?.focus()
        return
      }
      const group = target.closest<HTMLElement>('.project-menu-group')
      if (group && target.matches('.project-menu-trigger') && (key === 'ArrowUp' || key === 'ArrowDown')) {
        event.preventDefault()
        const items = group.querySelector<HTMLElement>('.project-menu-list')!
        if (!items.hidden) options(items).at(key === 'ArrowUp' ? -1 : 0)?.focus()
        else {
          enterList.current = key === 'ArrowUp' ? 'last' : 'first'
          target.click()
        }
        return
      }
      if (group && (key === 'ArrowLeft' || key === 'ArrowRight') && !list?.classList.contains('project-submenu')) {
        event.preventDefault()
        const triggers = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.project-menu-trigger'))
        const index = triggers.findIndex(trigger => group.contains(trigger))
        const next = triggers[(index + (key === 'ArrowLeft' ? -1 : 1) + triggers.length) % triggers.length]
        next.focus()
        if (open) {
          if (list) enterList.current = 'first'
          next.click()
        }
        return
      }
      if (event.key !== 'Escape' || !open) return
      event.preventDefault()
      event.stopPropagation()
      if (branch) {
        branchButtons.current.get(branch)?.focus()
        setBranch('')
      } else {
        menu.current?.querySelector<HTMLButtonElement>('.project-menu-trigger[aria-expanded="true"]')?.focus()
        close()
      }
    }}>
    {groups.map(({ name, items }, index) => {
      const id = `project-command-list-${index}`
      const nested = items.some(item => 'items' in item)
      return <div className="project-menu-group" key={name}>
        <button type="button" className="project-menu-trigger" aria-expanded={name === open} aria-controls={id}
          onClick={() => { if (name === open) close(); else { setBranch(''); setOpen(name) } }}>{t(name)}</button>
        <ul className="project-menu-list" id={id} hidden={open !== name} data-nested={nested}>
          {items.map((item, index) => {
            const subId = id + '-' + index
            if (!('items' in item)) return <li key={item.label} className={item.divider ? 'project-menu-divider' : undefined}
              onPointerEnter={event => { if (event.pointerType === 'mouse') setBranch('') }}>{renderAction(item)}</li>
            return <li key={item.label} className="project-menu-branch"
              onPointerEnter={event => { if (event.pointerType === 'mouse' && matchMedia('(min-width: 741px)').matches) showBranch(subId) }}>
              <button type="button" ref={element => { if (element) branchButtons.current.set(subId, element); else branchButtons.current.delete(subId) }}
                aria-expanded={branch === subId} aria-controls={subId}
                onClick={event => {
                  if (event.detail === 0) showBranch(subId, true)
                  else if (branch === subId && matchMedia('(max-width: 740px), (hover: none)').matches) setBranch('')
                  else showBranch(subId)
                }}
                onKeyDown={event => {
                  if (event.key === 'ArrowRight') {
                    event.preventDefault(); showBranch(subId, true)
                  }
                }}>
                <span className="project-menu-label"><TechnicalText text={t(item.label)} passive /></span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
              <ul className="project-submenu" id={subId} hidden={branch !== subId}
                aria-label={t(item.label)} ref={element => { if (element) branchLists.current.set(subId, element); else branchLists.current.delete(subId) }}
                onKeyDown={event => {
                  if (event.key === 'ArrowLeft') {
                    event.preventDefault()
                    branchButtons.current.get(subId)?.focus()
                    setBranch('')
                  }
                }}>
                {item.items.map(child => <li key={child.label} className={child.divider ? 'project-menu-divider' : undefined}>{renderAction(child)}</li>)}
              </ul>
            </li>
          })}
        </ul>
      </div>
    })}
  </nav>
}
