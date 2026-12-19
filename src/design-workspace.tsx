import { useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, Download, FilePenLine, Table2, Upload } from 'lucide-react'
import { downloadProjectTemplate } from './project-template'
import { useTranslation } from './interface-language'
import { type Advice, profileOf, suggestedSettings } from './project-profile'
import { methodName, type Project, type Settings } from './research'
import { variableTypes } from './variable-dictionary'

export type AnalysisLink = (method: Settings['method'], advice?: Advice) => void

export function DesignWorkspace({ project, save, model, createSheet, importData, research, report }: {
  project: Project; save: (next: Project) => void; model: AnalysisLink; createSheet: () => void
  importData: () => void; research: () => void; report: () => void
}) {
  const t = useTranslation()
  const topic = profileOf(project.profile)!
  const notes = project.designNotes?.[topic.id] ?? ['', '', '']
  const labels = ['研究问题', ...topic.outline]
  const values = [project.question ?? '', ...notes]
  const [step, setStep] = useState(() => Math.max(0, values.findIndex(v => !v.trim())))
  const field = useRef<HTMLTextAreaElement>(null)
  const data = project.dataset

  function change(value: string) {
    if (!step) save({ ...project, question: value })
    else {
      const updated = notes.map((note, i) => i === step - 1 ? value : note)
      save({ ...project, designNotes: { ...project.designNotes, [topic.id]: updated } })
    }
  }
  function show(index: number) {
    setStep(index)
    field.current?.focus({ preventScroll: true })
  }
  return <div className="design-workspace">
    <section className="panel design-notes">
      <div className="panel-header">
        <h2><FilePenLine size={17} />{t('研究设计')}</h2>
        <span className="muted">{values.filter(value => value.trim()).length} / {labels.length}</span>
      </div>
      <div className="design-writing">
        <nav aria-label={t('研究步骤')}>
          {labels.map((label, index) => <button type="button" key={label} aria-current={index === step ? 'step' : undefined}
            onClick={() => show(index)}>
            <span data-done={!!values[index].trim()}>{values[index].trim() ? <Check size={13} aria-label={t('已填写')} /> : index + 1}</span>
            {t(label)}
          </button>)}
        </nav>
        <div className="design-edit">
          <label>{t(labels[step])}
            <textarea ref={field} value={values[step]} rows={6} maxLength={step === 0 ? 1500 : 3000}
              onChange={event => change(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing && step < 3) {
                  event.preventDefault(); show(step + 1)
                }
              }} />
          </label>
          <div className="actions wrap">
            {step > 0 && <button className="text-button" onClick={() => show(step - 1)}><ChevronLeft size={14} />{t('上一项')}</button>}
            {step < 3 && <button className="text-button" onClick={() => show(step + 1)}>{t('下一项')}<ChevronRight size={14} /></button>}
            {step === 3 && topic.track && <button className="text-button" onClick={research}>{t('打开论文设计')}<ArrowRight size={14} /></button>}
            {step === 3 && !topic.track && <button className="text-button" onClick={data ? report : createSheet}>
              {t(data ? '生成分析报告' : '按此结构建表')}<ArrowRight size={14} /></button>}
          </div>
        </div>
      </div>
    </section>
    <section className="panel design-template">
      <div className="panel-header"><h2><Table2 size={17} />{t('分析结构')}</h2>
        <span>{t('观察单位')} · {t(topic.unit)}</span>
      </div>
      <div className="panel-body">
        <ul className="design-fields">{topic.fields.map(f => <li key={f.name} title={t(variableTypes[f.type])}>
          <span aria-hidden="true">{f.type === 'number' ? '#' : f.type === 'identifier' ? 'ID' : '≡'}</span>{t(f.name)}
        </li>)}</ul>
        {topic.track ? <button type="button" className="button primary" onClick={research}>{t(topic.title)}<ArrowRight size={15} /></button> :
          <div className="design-methods">
            {topic.analyses.map(advice => {
              const [method, ...names] = advice
              const matched = data && suggestedSettings(data, advice, t)
              return data ? <button key={method} type="button" onClick={() => model(method, advice)}>
                <span><strong>{t(methodName(method))}</strong>
                  <small>{matched ? names.map(name => t(name)).join(' · ') : t('打开后核对变量')}</small>
                </span><ArrowUpRight size={15} />
              </button> : <span key={method}>{t(methodName(method))}</span>
            })}
          </div>}
        <div className="actions wrap">
          <button className={data || topic.track ? 'button secondary' : 'button primary'} onClick={createSheet}>
            <Table2 size={15} />{t('按此结构建表')}</button>
          {!data && <button className="button secondary" onClick={importData}><Upload size={15} />{t('导入数据')}</button>}
          <button className="text-button" onClick={() => downloadProjectTemplate(topic.id, t)}><Download size={15} />{t('下载 Excel 模板')}</button>
        </div>
      </div>
    </section>
  </div>
}
