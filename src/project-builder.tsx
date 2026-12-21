import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronDown, Download, FilePlus2, Plus, Upload } from 'lucide-react'
import { DirectionArt } from './discipline-art'
import { downloadProjectTemplate } from './project-template'
import { useTranslation } from './interface-language'
import { Modal } from './ui'
import { ProjectDrop } from './project-drop'
import { directionKeys, directionName, type ProjectDirection } from './project-direction'

export type ProjectStart = { withFile: boolean }
// Only keep the path and name while switching views in this window. Never
// retain a file handle or persist an uncreated project to user storage.
export type ProjectDraft = { category: ProjectDirection; name: string }
export type ProjectBuilderProps = {
  draft?: ProjectDraft
  changeDraft: (next?: ProjectDraft) => void
  request?: ProjectStart
  editing: (active: boolean) => void
  create: (name: string, profile: string) => void
  useFile: (file: File, name: string, profile: string) => void
}

export function ProjectBuilder({ request, draft, changeDraft, editing, create, useFile }: ProjectBuilderProps) {
  const t = useTranslation()
  const [expanded, setExpanded] = useState(true)
  const category = draft?.category
  const name = draft?.name ?? ''
  const [discard, setDiscard] = useState(false)
  const [withFile, setWithFile] = useState(false)
  const [focus, setFocus] = useState<{ target: 'category' | 'name' }>()
  const builder = useRef<HTMLElement>(null)
  const options = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const subtitles = {
    empirical: '用数据研究法律问题和裁判规律',
    economics: '研究制度成本、激励与行为选择',
    ai: '设计法律智能实验，比较和验证结果',
  }

  useLayoutEffect(() => {
    if (!request) return
    setExpanded(true)
    setWithFile(request.withFile)
    setFocus({ target: 'category' })
  }, [request])
  useLayoutEffect(() => {
    if (!focus) return
    if (focus.target === 'name') {
      input.current?.focus()
      return
    }
    const target = expanded ? options.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      ?? options.current?.querySelector('button') : title.current
    target?.focus({ preventScroll: true })
    if (target && (target.getBoundingClientRect().top < 65 || target.getBoundingClientRect().bottom > window.innerHeight)) {
      builder.current?.scrollIntoView({ block: 'start' })
    }
  }, [focus, expanded])

  function resetDraft() {
    setDiscard(false)
    changeDraft()
    setWithFile(false)
    setFocus({ target: 'category' })
    editing(false)
  }
  function toggle() {
    setExpanded(!expanded)
    setFocus({ target: 'category' })
    editing(!!category || !expanded)
  }
  function choose(next: ProjectDirection, keyboard: boolean) {
    changeDraft({ category: next, name })
    editing(true)
    if (keyboard) setFocus({ target: 'name' })
  }

  return <section className="panel project-builder" ref={builder} aria-label={t('新建项目')}
    onKeyDown={event => {
      if (discard || event.key !== 'Escape' || event.nativeEvent.isComposing || !expanded) return
      event.stopPropagation()
      if (withFile && category) {
        setWithFile(false)
        input.current?.focus()
      } else toggle()
    }}>
    <div className="builder-top">
      <button className="builder-toggle" type="button" ref={title} aria-controls={id} aria-expanded={expanded}
        onClick={toggle}><FilePlus2 size={18} aria-hidden="true" />{t('新建项目')}<ChevronDown size={16} /></button>
      <span className="primary-discipline" title={t('学科')}>{t('法学')}</span>
      {expanded && category && <button type="button" className="text-button builder-reset"
        onClick={() => name.trim() ? setDiscard(true) : resetDraft()}>{t('重置选择')}</button>}
    </div>
    {discard && <Modal title={t('重置选择')} close={() => setDiscard(false)}>
      <div className="dialog-body">{t('清除本次选择和已填写的项目名称？')}</div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => setDiscard(false)}>{t('取消')}</button>
        <button type="button" className="button primary" onClick={resetDraft}>{t('确认重置')}</button>
      </div>
    </Modal>}
    <div id={id} className="unfold" data-open={expanded} inert={!expanded}>
      <div><div className="builder-content">
        <div className="subject-choices" ref={options} role="group" aria-label={t('项目大类')}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
            const index = buttons.indexOf(event.target as HTMLButtonElement)
            if (index < 0) return
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              const current = buttons[index]
              const offset = event.key === 'ArrowUp' ? -1 : 1
              const nearby = buttons.filter(b => (b.offsetTop - current.offsetTop) * offset > 0)
              if (!nearby.length) return
              event.preventDefault()
              const row = offset < 0 ? nearby.at(-1)! : nearby[0]
              const sameColumn = nearby.find(b => b.offsetTop === row.offsetTop && b.offsetLeft === current.offsetLeft)
              const target = sameColumn ?? row
              target.focus()
              return
            }
            event.preventDefault()
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
              (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
            buttons[next]?.focus()
          }}>
          {directionKeys.map(key =>
            <button type="button" key={key} data-direction={key} aria-pressed={category === key}
              aria-label={t(directionName(key))} onClick={event => choose(key, event.detail === 0)}>
              <DirectionArt direction={key} />
              <strong>{t(directionName(key))}</strong>
              {category === key ? <Check size={18} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
              <span>{t(subtitles[key])}</span>
            </button>)}
        </div>
        <div className="unfold" data-open={!!category} inert={!category}>
          <div>
          {category && <form className="project-create" onSubmit={event => {
            event.preventDefault()
            if (name.trim()) create(name.trim(), category)
          }}>
            <div className="create-row">
              <label>{t('项目名称')}<input ref={input} required maxLength={80} value={name} onChange={e => changeDraft({ category, name: e.target.value })} /></label>
              <button className="button primary" disabled={!name.trim()}><Plus size={16} />{t('创建项目')}</button>
              <button type="button" className="button secondary" aria-controls={id + '-file'} aria-expanded={withFile}
                onClick={() => setWithFile(!withFile)}><Upload size={15} />{t('同时导入数据')}<ChevronDown size={14} /></button>
            </div>
            <div className="unfold" id={id + '-file'} data-open={withFile} inert={!withFile}>
              <div><div className="builder-import">
                <ProjectDrop useFile={file => useFile(file, name.trim(), category)} />
                <button type="button" className="text-button" onClick={() => downloadProjectTemplate(category, t)}>
                  <Download size={15} />{t('下载 Excel 模板')}</button>
              </div></div>
            </div>
          </form>}
          </div>
        </div>
      </div></div>
    </div>
  </section>
}
