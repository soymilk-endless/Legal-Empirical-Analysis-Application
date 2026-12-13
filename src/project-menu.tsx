import { ChevronRight } from 'lucide-react'
import { TechnicalText } from './technical-text'
import { useEffect, useRef, useState } from 'react'

type MenuLabel = { label: string; divider?: boolean }
type MenuAction = MenuLabel & ({ action?: () => void; disabled?: boolean } | { href: string; filename?: string })
type ProjectMenuItem = MenuAction | (MenuLabel & { items: MenuAction[] })
export type ProjectMenuGroup = { name: string; items: ProjectMenuItem[] }

export function ProjectMenu({ groups }: { groups: ProjectMenuGroup[] }) {
  const [open, setOpen] = useState('')
  const [branch, setBranch] = useState('')
  const menu = useRef<HTMLElement>(null)
  const pendingFocus = useRef('')
  const branchButtons = useRef(new Map<string, HTMLButtonElement>())
  const branchLists = useRef(new Map<string, HTMLUListElement>())

  function close() {
    pendingFocus.current = ''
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
    const label = <span className="project-menu-label"><TechnicalText text={item.label} passive /></span>
    return 'href' in item ? <a href={item.href} download={item.filename ?? true} onClick={close}>{label}</a> :
      <button type="button" disabled={!item.action || item.disabled} onClick={() => {
        close()
        item.action?.()
      }}>{label}{!item.action && <small>待开放</small>}</button>
  }

  return <nav ref={menu} className="project-menubar" aria-label="项目功能菜单"
    onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close()
    }}
    onKeyDown={event => {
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
          onClick={() => { if (name === open) close(); else { setBranch(''); setOpen(name) } }}>{name}</button>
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
                  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                    event.preventDefault(); showBranch(subId, true)
                  }
                }}>
                <span className="project-menu-label"><TechnicalText text={item.label} passive /></span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
              <ul className="project-submenu" id={subId} hidden={branch !== subId}
                aria-label={item.label} ref={element => { if (element) branchLists.current.set(subId, element); else branchLists.current.delete(subId) }}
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
