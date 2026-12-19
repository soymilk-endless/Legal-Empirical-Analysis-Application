import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, Download, FilePlus2, Plus, Upload } from 'lucide-react'
import { DisciplineArt } from './discipline-art'
import { downloadProjectTemplate } from './project-template'
import { useTranslation } from './interface-language'
import { ProjectDrop } from './project-drop'
import { categoriesFor, disciplineKeys, disciplines, profileOf, topicsFor, type Discipline } from './project-profile'

export type ProjectStart = { withFile: boolean }
export type ProjectBuilderProps = {
  request?: ProjectStart
  editing: (active: boolean) => void
  create: (name: string, profile: string) => void
  useFile: (file: File, name: string, profile: string) => void
}

export function ProjectBuilder({ request, editing, create, useFile }: ProjectBuilderProps) {
  const t = useTranslation()
  const [expanded, setExpanded] = useState(true)
  const [step, setStep] = useState(0)
  const [subject, setSubject] = useState<Discipline>()
  const [category, setCategory] = useState('')
  const [profile, setProfile] = useState('')
  const [name, setName] = useState('')
  const [withFile, setWithFile] = useState(false)
  const [focus, setFocus] = useState(0)
  const builder = useRef<HTMLElement>(null)
  const options = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const selected = profileOf(profile)
  const stage = ['选择学科', '项目大类', '细分方向']
  const crumbs = [subject && disciplines[subject], category, selected?.title]

  useEffect(() => {
    if (!request) return
    setExpanded(true)
    setWithFile(request.withFile)
    setFocus(value => value + 1)
  }, [request])
  useEffect(() => {
    if (!focus) return
    const target = expanded ? options.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      ?? options.current?.querySelector('button') : title.current
    target?.focus({ preventScroll: true })
    if (target && (target.getBoundingClientRect().top < 65 || target.getBoundingClientRect().bottom > window.innerHeight)) {
      builder.current?.scrollIntoView({ block: 'start' })
    }
  }, [focus, expanded])

  function goTo(index: number) {
    setStep(index)
    setFocus(value => value + 1)
    editing(true)
  }
  function toggle() {
    setExpanded(!expanded)
    setFocus(value => value + 1)
    editing(!!subject || !!name || !expanded)
  }
  function chooseSubject(next: Discipline) {
    if (next !== subject) { setCategory(''); setProfile('') }
    setSubject(next)
    goTo(1)
  }
  function chooseCategory(next: string) {
    if (next !== category) setProfile('')
    setCategory(next)
    goTo(2)
  }
  function chooseProfile(next: string, keyboard: boolean) {
    setProfile(next)
    if (keyboard) requestAnimationFrame(() => input.current?.focus())
  }

  return <section className="panel project-builder" ref={builder} aria-label={t('新建项目')}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || !expanded) return
      event.stopPropagation()
      if (step > 0) goTo(step - 1)
      else toggle()
    }}>
    <div className="builder-top">
      <button className="builder-toggle" type="button" ref={title} aria-controls={id} aria-expanded={expanded}
        onClick={toggle}><FilePlus2 size={18} aria-hidden="true" />{t('新建项目')}<ChevronDown size={16} /></button>
      {expanded && <ol className="project-steps" aria-label={t('新建步骤')}>
        {stage.map((label, index) => <li key={index} aria-current={index === step ? 'step' : undefined}>
          {index !== 0 && <ChevronRight size={14} aria-hidden="true" />}
          <button type="button" disabled={index >= step} onClick={() => goTo(index)}>
            <span aria-hidden="true">{index < step ? <Check size={13} /> : index + 1}</span>
            {t(index < step ? crumbs[index]! : label)}
          </button>
        </li>)}
      </ol>}
      {expanded && step > 0 && <button type="button" className="text-button builder-back" onClick={() => goTo(step - 1)}>
        <ArrowLeft size={15} />{t('上一步')}</button>}
    </div>
    <div id={id} className="unfold" data-open={expanded} inert={!expanded}>
      <div><div className="builder-content" key={step}>
        <div className="subject-choices" ref={options} data-step={step} data-subject={subject} role="group" aria-label={t(stage[step])}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
            const index = buttons.indexOf(event.target as HTMLButtonElement)
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
              (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
            buttons[next]?.focus()
          }}>
          {step === 0 && disciplineKeys.map(key => <button type="button" key={key} data-subject={key} aria-pressed={key === subject}
            onClick={() => chooseSubject(key)}><DisciplineArt subject={key} />
            <strong>{t(disciplines[key])}</strong><ArrowRight size={16} />
          </button>)}
          {step === 1 && subject && categoriesFor(subject).map(key =>
            <button type="button" key={key} aria-pressed={category === key} aria-label={t(key)} onClick={() => chooseCategory(key)}>
              <strong>{t(key)}</strong><ArrowRight size={16} />
              <span>{topicsFor(subject, key).map(p => t(p.title)).join(' · ')}</span>
            </button>)}
          {step === 2 && subject && topicsFor(subject, category).map(p =>
            <button type="button" key={p.id} aria-pressed={profile === p.id} onClick={event => chooseProfile(p.id, event.detail === 0)}>
              <strong>{t(p.title)}</strong>{profile === p.id && <Check size={17} />}
            </button>)}
        </div>
        {step === 2 && selected && <form className="project-create" onSubmit={event => {
          event.preventDefault()
          if (name.trim()) create(name.trim(), selected.id)
        }}>
          <div className="design-preview" aria-live="polite">
            {selected.outline.map((part, index) => <span key={part}>{index !== 0 && <ArrowRight size={15} />}{t(part)}</span>)}
          </div>
          <div className="create-row">
            <label>{t('项目名称')}<input ref={input} required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
            <button className="button primary" disabled={!name.trim()}><Plus size={16} />{t('创建项目')}</button>
            <button type="button" className="button secondary" aria-controls={id + '-file'} aria-expanded={withFile}
              onClick={() => setWithFile(!withFile)}><Upload size={15} />{t('同时导入数据')}<ChevronDown size={14} /></button>
          </div>
          <div className="unfold" id={id + '-file'} data-open={withFile} inert={!withFile}>
            <div><div className="builder-import">
              <ProjectDrop useFile={file => useFile(file, name.trim(), selected.id)} />
              <button type="button" className="text-button" onClick={() => downloadProjectTemplate(selected.id, t)}>
                <Download size={15} />{t('下载 Excel 模板')}</button>
            </div></div>
          </div>
        </form>}
      </div></div>
    </div>
  </section>
}
