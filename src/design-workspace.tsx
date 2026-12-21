import { useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Download, FilePenLine, Table2, Upload } from 'lucide-react'
import { downloadProjectTemplate } from './project-template'
import { useTranslation } from './interface-language'
import { ProjectColumns, type SheetContext } from './project-columns'
import { type Advice, profileOf, profilePath, studySteps } from './project-profile'
import { type Project, type Settings } from './research'
import { Modal } from './ui'

export type AnalysisLink = (method: Settings['method'], advice?: Advice) => void

const prompts = {
  empirical: ['想研究什么法律问题？', '记录样本范围、资料来源和变量口径', '记录主要发现与核验过程', '总结发现、适用范围和局限'],
  economics: ['想考察哪项法律制度及其影响？', '记录比较基准和成本、收益的衡量方式', '记录估计结果与替代解释', '总结制度影响和结论边界'],
  ai: ['想解决什么法律研究问题？', '记录研究思路和验证方案', '记录实验结果与误差分析', '总结研究发现和局限'],
}

function initialStep(key: string, values: string[]) {
  try {
    const stored = sessionStorage.getItem(key)
    if (stored && /^[0-3]$/.test(stored)) return Number(stored)
  } catch { /* If storage is disabled, resume at the next empty note. */ }
  const empty = values.findIndex(value => !value.trim())
  return empty < 0 ? values.length - 1 : empty
}

export function DesignWorkspace({ project, save, sheet, model, createSheet, importData, report, dataPage, results }: {
  project: Project; save: (next: Project, typing?: boolean) => void; sheet: SheetContext; model: AnalysisLink
  createSheet: () => void; importData: () => void; report: () => void; dataPage: () => void; results: () => void
}) {
  const t = useTranslation()
  const topic = profileOf(project.profile)!
  const notes = project.designNotes?.[topic.direction] ?? ['', '', '']
  const values = [project.question ?? '', ...notes]
  const position = 'legal-empirical-study-step:' + project.id + ':' + topic.direction
  const [step, setStep] = useState(() => initialStep(position, values))
  const [summary, setSummary] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const data = project.dataset
  const filled = values.filter(value => value.trim()).length
  const finalStep = studySteps.length - 1

  function change(value: string) {
    if (!step) save({ ...project, question: value }, true)
    else {
      const updated = notes.map((note, i) => i === step - 1 ? value : note)
      save({ ...project, designNotes: { ...project.designNotes, [topic.direction]: updated } }, true)
    }
  }
  function show(index: number) {
    setStep(index)
    try { sessionStorage.setItem(position, String(index)) } catch { /* Keep working in memory. */ }
    field.current?.focus({ preventScroll: true })
  }

  return <div className="design-workspace">
    <section className="panel design-notes">
      <div className="panel-header">
        <h2><FilePenLine size={17} />{t('研究流程')}</h2>
        <div className="actions">
          {!!filled && <button className="text-button" type="button" onClick={() => setSummary(true)}>{t('查看笔记')}</button>}
          <span className="muted">{filled} / {studySteps.length}</span>
        </div>
      </div>
      <div className="design-writing">
        <nav aria-label={t('研究步骤')}>
          {studySteps.map((label, index) => <button type="button" key={label} aria-current={index === step ? 'step' : undefined}
            onClick={() => show(index)}>
            <span data-done={!!values[index].trim()}>{values[index].trim() ? <Check size={13} aria-label={t('已填写')} /> : index + 1}</span>
            {t(label)}
          </button>)}
        </nav>
        <div className="design-edit">
          <label>{t(studySteps[step])}
            <textarea ref={field} value={values[step]} rows={6} maxLength={step === 0 ? 1500 : 3000}
              placeholder={t(prompts[topic.direction][step])} onChange={event => change(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing && step < finalStep) {
                  event.preventDefault(); show(step + 1)
                }
              }} />
          </label>
          <div className="actions wrap study-navigation">
            {step > 0 && <button className="text-button" onClick={() => show(step - 1)}><ChevronLeft size={14} />{t('上一步')}</button>}
            {step < finalStep && <button className="text-button next-step" onClick={() => show(step + 1)}>{t('下一步')}<ChevronRight size={14} /></button>}
          </div>
          {(step === 1 || step === 2 && !data && topic.direction !== 'ai') &&
            <div className="study-actions actions wrap">
              {data ? <button className="button secondary" onClick={dataPage}><Table2 size={15} />{t('查看数据')}</button> :
                <button className="button secondary" onClick={createSheet}><Table2 size={15} />{t('手工建表')}</button>}
              <button className="button secondary" onClick={importData}><Upload size={15} />{t('导入数据')}</button>
              <button className="text-button" onClick={() => downloadProjectTemplate(topic.id, t)}><Download size={15} />{t('下载 Excel 模板')}</button>
            </div>}
          {step === 2 && data && topic.direction !== 'ai' && <div className="study-actions study-columns">
            <ProjectColumns key={data.id} project={project} topic={topic} model={model} save={save} sheet={sheet} />
          </div>}
          {step === finalStep && (data || !!project.results.length) && <div className="study-actions actions wrap">
            {!!project.results.length && <button className="button secondary" onClick={results}>{t('查看结果')}</button>}
            {data && <button className="button primary" onClick={report}>{t('生成分析报告')}<ArrowRight size={14} /></button>}
          </div>}
        </div>
      </div>
    </section>
    {summary && <Modal title={t('研究笔记')} close={() => setSummary(false)} className="study-summary">
      <div className="dialog-body">
        <h3>{project.name}</h3><p className="muted">{profilePath(project.profile, t)}</p>
        {studySteps.map((label, i) => values[i].trim() && <section key={label}>
          <button type="button" className="text-button" onClick={() => { setSummary(false); show(i) }}>
            {t(label)}<ChevronRight size={14} /></button>
          <p>{values[i]}</p>
        </section>)}
      </div>
    </Modal>}
  </div>
}
