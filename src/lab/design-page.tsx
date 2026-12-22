import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { StudyTool } from '../study-ai'
import { ArrowLeft, ArrowRight, CheckCircle2, Copy, Download, FileText, LockKeyhole, MessageSquareText, Plus, Save, Target } from 'lucide-react'
import { downloadFile } from '../files'
import { useTranslation } from '../interface-language'
import { dateTime } from '../research'
import { errorMessage, Modal } from '../ui'
import { AuditPanel, type AuditSource } from './audit-panel'
import { DesignFields } from './design-fields'
import { EvaluationPage } from './evaluation-page'
import { LabTable, ResearchProject } from './lab-ui'
import { mechanismProblem } from './mechanism'
import { ModelReview } from './model-review'
import type { ModelAccess } from './model-review'
import { saveStudy } from './notebook'
import { designStudy, paperMarkdown, paperReport, reviewerInstruction, reviewInput } from './paper-export'
import { disposition, hypothesis, invalidParameter, metricTitle, paperSections, designChecks, steps } from './protocol'
import type { CheckField, DesignStep, Paper, Protocol } from './protocol'
import { revisePaper, type Suggestion } from './next-round'
import { Outline } from './outline'

function PaperPreview({ paper, change }: { paper: Paper; change: (patch: Partial<Paper>) => void }) {
  const t = useTranslation()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function download(word: boolean) {
    setBusy(true); setError('')
    try {
      const report = paperReport(paper)
      if (word) {
        const { reportDocx, docxType } = await import('../report-docx')
        downloadFile(report.filename + '.docx', [reportDocx(report)], docxType)
      } else downloadFile(report.filename + '.md', [paperMarkdown(paper)], 'text/markdown;charset=utf-8')
    } catch (issue) { setError(errorMessage(issue)) }
    finally { setBusy(false) }
  }
  return <section className="panel">
    <div className="panel-header wrap">
      <h2>{t('论文研究方案')}</h2>
      <div className="actions wrap">
        <button className="button secondary" disabled={busy} onClick={() => void download(false)}><Download size={15} />Markdown</button>
        <button className="button primary" disabled={busy} onClick={() => void download(true)}><FileText size={15} />{t('导出 Word')}</button>
      </div>
    </div>
    <div className="panel-body form-stack">
      {error && <p className="error" role="alert">{t(error)}</p>}
      <label>{t('我对方案质疑的回应')}<textarea rows={3} value={paper.response} maxLength={5000}
        placeholder={t('记录替代解释、额外验证和仍然存在的限制。模型评审仅供参考，不会自动写入正文。')}
        onChange={e => change({ response: e.target.value })} /></label>
      <article className="lab-manuscript">
        <h2>{paper.plan.title}</h2>
        {paperSections(paper).map(section => <section key={section.title}>
          <h3>{section.title}</h3>
          {section.lines.map((line, i) => <p key={i}>{line}</p>)}
          {section.tables?.map(table => <LabTable table={table} key={table.title} />)}
        </section>)}
      </article>
    </div>
  </section>
}

export function DesignPage({ detailed, paper, access, change, saved, fork, create, discard, source, projectQuestion, evaluation }: {
  evaluation?: StudyTool
  detailed: boolean; paper: Paper; access: ModelAccess
  change: (next: Paper) => void
  saved: (item: Paper) => void; fork: (item: Paper) => void
  create: () => void; discard?: () => void; source: AuditSource; projectQuestion?: string
}) {
  const t = useTranslation()
  const { plan, lockedAt } = paper
  const [step, setStep] = useState<DesignStep>(steps[0])
  useLayoutEffect(() => { if (evaluation) setStep(steps[3]) }, [evaluation])
  const [dialog, setDialog] = useState<'lock' | 'review' | 'fork' | 'critique'>()
  const [suggestion, setSuggestion] = useState<Suggestion>()
  const seen = !!paper.pairs.trim() || !!paper.examined
  const testProblem = paper.mechanismTest && mechanismProblem(paper.mechanismTest)
  const lockProblem = !seen && dialog === 'lock' && (invalidParameter(plan) || testProblem)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const current = useRef(paper)
  current.current = paper
  const checks = detailed ? designChecks(paper) : []
  const position = steps.indexOf(step)
  const projectId = useContext(ResearchProject)
  const close = () => { setDialog(undefined); setError(''); setSuggestion(undefined) }
  function go(next: DesignStep, field?: CheckField) {
    setStep(next)
    requestAnimationFrame(() => {
      const target = document.getElementById(field === 'planning' ? 'design-precision' : field === 'check' ? 'design-mechanism-test' : field === 'treatment' && paper.development ? 'development-design' : field ? 'design-' + field : 'lab-design')
      target?.scrollIntoView({ block: field ? 'center' : 'start' })
      if (field) target?.focus({ preventScroll: true })
    })
  }
  function update(patch: Partial<Paper>) {
    setNotice(''); setError(''); change({ ...paper, ...patch })
  }
  function edit(patch: Partial<Protocol>) {
    if (lockedAt) return
    const invalidate = patch.metric !== undefined || patch.seed !== undefined || patch.k !== undefined
    const development = paper.development
    update({ plan: { ...plan, ...patch }, measured: false, ...(invalidate && { evidence: undefined }),
      ...(development?.confirmed && !paper.pairs.trim() && { development: { ...development, confirmed: false } }) })
  }
  async function store(action: 'lock' | 'save' | 'fork') {
    if (saving) return
    const item = action === 'lock' ? { ...paper, lockedAt: new Date().toISOString() } : paper
    setSaving(true); setError(''); setNotice('')
    try {
      const parent = await saveStudy(designStudy(item, !detailed), projectId)
      if (current.current !== paper) { setNotice('已保存点击时的版本，后续改动待保存。'); return }
      saved(item)
      close()
      if (action === 'fork') {
        fork(revisePaper(item, parent, suggestion))
      } else setNotice(action === 'lock' ? '方案已锁定并保存。' : '版本已保存，可在研究记录中打开。')
    } catch (issue) { setError(errorMessage(issue)) }
    finally { setSaving(false) }
  }
  return <div className="section-stack">
    <div className="lab-topic-line">
      <div className="actions wrap">
        <button type="button" className="text-button" disabled={saving} onClick={create}>
          <Plus size={15} />{t('新建空白方案')}</button>
        {discard && <button type="button" className="text-button" disabled={saving} onClick={discard}>{t('关闭当前方案')}</button>}
      </div>
      <div className="actions wrap">
        {lockedAt && <small className="muted">{t('锁定于') + ' ' + dateTime(lockedAt)}</small>}
        {detailed && (lockedAt || seen || !!paper.development?.input.trim()) && <button className="button secondary" disabled={saving} onClick={() => setDialog('fork')}>
          <Copy size={15} />{t('另起修订版')}</button>}
        {detailed && !lockedAt &&
          <button className="button secondary" disabled={saving} onClick={() => setDialog('lock')}>
            <LockKeyhole size={15} />{t('锁定方案')}</button>}
        <button className="button primary" disabled={saving} onClick={() => void store('save')}><Save size={15} />{t('保存版本')}</button>
      </div>
    </div>
    {detailed && paper.revision?.aim && <section className="notice lab-revision">
      <strong>{t('复验目标')} · {paper.revision.aim}</strong>
      <p>{paper.revision.motive}</p><p>{paper.revision.action}</p>
      <small>{t('上轮方案')} · {paper.revision.title} · {dateTime(paper.revision.date)}</small>
    </section>}
    {notice && <p className="success" role="status">{t(notice)}</p>}
    {error && !dialog && <p className="error" role="alert">{t(error)}</p>}
    {!detailed ? <Outline paper={paper} edit={edit} projectQuestion={projectQuestion} /> : <>
    <nav id="lab-steps" className="lab-progress" aria-label={t('论文设计步骤')}>
      {steps.map((name, index) => <button key={name} type="button" aria-current={step === name ? 'step' : undefined}
        onClick={() => go(name)}><span>{index + 1}</span>{t(name)}</button>)}
    </nav>
    <div className="lab-design-grid" id="lab-design">
      <div className="section-stack">
        {step === steps[0] && projectQuestion && !paper.plan.question.includes(projectQuestion) && !lockedAt &&
          <section className="panel panel-body form-stack">
            <h2>{t('当前项目的研究问题')}</h2><p>{projectQuestion}</p>
            <div><button type="button" className="text-button" disabled={paper.plan.question.length + projectQuestion.length + 1 > 4000}
              onClick={() => edit({ question: [paper.plan.question, projectQuestion].filter(Boolean).join('\n') })}>
              {t('追加到研究问题')}</button></div>
          </section>}
        {step === steps[1] && <AuditPanel source={source} paper={paper} update={update} />}
        {step === steps[3] ? <EvaluationPage paper={paper} source={source} change={update}
          choose={idea => { setSuggestion(idea); setDialog('fork') }} /> :
          step === steps[4] ? <PaperPreview paper={paper} change={update} /> :
          <DesignFields paper={paper} update={update} change={edit} locked={!!lockedAt} step={step} />}
        <div className="lab-step-footer">
          <button className="button secondary" disabled={position === 0} onClick={() => go(steps[position - 1])}>
            <ArrowLeft size={15} />{t('上一步')}</button>
          {position < steps.length - 1 && <button className="button primary" onClick={() => go(steps[position + 1])}>
            {t(steps[position + 1])}<ArrowRight size={15} /></button>}
        </div>
      </div>
      <aside className="section-stack lab-aside">
        <section className="panel lab-hypothesis">
          <h2><Target size={18} /> {t('主假设')}</h2><p>{hypothesis(plan)}</p>
          <dl><div><dt>{t('主指标')}</dt><dd>{t(metricTitle(plan))}</dd></div>
            <div><dt>{t('实验组')}</dt><dd>{t('基线 / 改进 / 消融')}</dd></div></dl>
          <h3>{t('如何反驳')}</h3><p>{plan.falsifier}</p>
          <button type="button" className="text-button" onClick={() => go(steps[2], 'treatment')}>{t('查看优化与对照')} <ArrowRight size={14} /></button>
        </section>
        <section className="panel panel-body form-stack">
          <details className="design-review-checks">
            <summary>{t('设计复核')} · {checks.length}</summary>
          {checks.length ? <ul className="lab-checklist">{checks.map(item => <li key={item.field}>
            <button type="button" onClick={() => go(item.step, item.field)}>{t(item.message)}</button>
          </li>)}</ul> : <p className="success"><CheckCircle2 size={15} /> {t('关键字段已填写，仍需核对实际可行性。')}</p>}
          </details>
          <button type="button" className="button secondary" onClick={() => setDialog('review')}>
            <MessageSquareText size={16} />{t('请模型评审方案')}</button>
          {paper.reviewer && <button type="button" className="text-button" onClick={() => setDialog('critique')}>{t('查看上次模型评审')}</button>}
        </section>
        <section className="panel panel-body form-stack">
          <h2>{t('实证进度')}</h2>
          <p className="muted">{disposition(paper)}</p>
          <button type="button" className="text-button" onClick={() => go(steps[3])}>{t('打开结果验证')} <ArrowRight size={14} /></button>
        </section>
      </aside>
    </div>
    </>}
    {dialog === 'review' && <ModelReview title="评审论文研究设计" initial={reviewInput(paper)} instruction={reviewerInstruction}
      access={access} close={close} accept={reviewer => { update({ reviewer }); setDialog('critique') }} />}
    {dialog === 'critique' && paper.reviewer && <Modal title={t('方案评审意见')} close={close} className="lab-library">
      <div className="dialog-body form-stack">
        <small className="muted">{paper.reviewer.model} · {dateTime(paper.reviewer.date)} · {t('针对发送时的方案')}</small>
        <div className="lab-long-text">{paper.reviewer.answer}</div>
        <button className="button primary" onClick={() => { close(); go(steps[4]) }}>{t('撰写回应')}</button>
      </div>
    </Modal>}
    {(dialog === 'lock' || dialog === 'fork') && <Modal title={t(dialog === 'lock' ? '锁定方案' : '另起修订版')} close={close} closeDisabled={saving}>
      <div className="dialog-body form-stack">
        {dialog === 'lock' ? <>
          <p>{t('保存本机时间和方案快照，固定研究问题、样本规则、指标和对照条件。之后仍可录入结果。此时间仅用于本机版本追踪。')}</p>
          {checks.length > 0 && <p className="notice">{t('尚有 {n} 项设计需要复核。锁定后，修改设计需另起修订版。', { n: checks.length })}</p>}
          {lockProblem && <p className="error" role="alert">{t(lockProblem)} {t('请在优化与对照中修正后再锁定。')}</p>}
          {seen && <p className="error">{t('已经录入或查看配对结果。请保留当前探索性结果，另起修订版后再锁定后续验证方案。')}</p>}
        </> : <p>{t('先保存当前版本。新版本继承设计和文献，清空开发记录、配对表、评审意见和结果，便于独立复验。')}</p>}
        {suggestion && <div className="notice lab-revision">
          <strong>{suggestion.aim}</strong><p>{suggestion.motive}</p><p>{suggestion.action}</p>
          <small>{t('本轮测试样本须与上轮隔离。新方案将保留这条修订依据。')}</small>
        </div>}
        {error && <p className="error" role="alert">{t(error)}</p>}
      </div>
      <footer className="dialog-actions">
        <button className="button secondary" onClick={close} disabled={saving}>{t('取消')}</button>
        <button className="button primary" disabled={saving || !!lockProblem} onClick={() => void store(dialog === 'lock' && !seen ? 'lock' : 'fork')}>
          {t(dialog === 'lock' && !seen ? '保存并锁定' : '保存并另起修订版')}</button>
      </footer>
    </Modal>}
  </div>
}
