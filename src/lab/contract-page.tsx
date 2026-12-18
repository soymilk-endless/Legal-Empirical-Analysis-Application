import { useState } from 'react'
import { Copy, FileText, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useTranslation } from '../interface-language'
import { downloadFile } from '../files'
import { errorMessage, Modal } from '../ui'
import { contractText, blankTerms, templates, validateTerms, reviewContract, maskedContract, contractInstruction } from './contract'
import type { ContractTerms, ContractKind } from './contract'
import { LabMetrics, StudyActions } from './lab-ui'
import { ModelReview } from './model-review'
import type { ModelAccess } from './model-review'
import type { ClauseCheck, Study } from './notebook'
import type { Metric } from './topics'

type Trial = Extract<Study, { kind: 'contract' }>
const blankCheck = (name: string): ClauseCheck => ({ name, a: '', b: '', note: '' })

export function ContractPage({ access, initial, dirty, metric }: {
  access: ModelAccess; initial?: Trial; dirty: (value: boolean) => void; metric: Metric
}) {
  const t = useTranslation()
  const [terms, setTerms] = useState(initial?.terms ?? blankTerms)
  const [draft, setDraft] = useState(initial?.draft ?? '')
  const [alternative, setAlternative] = useState(initial?.alternative ?? '')
  const [author, setAuthor] = useState(initial?.author ?? '')
  const [task, setTask] = useState(initial?.task ?? '')
  const [checks, setChecks] = useState<ClauseCheck[]>(initial?.checks ?? [blankCheck('')])
  const [dialog, setDialog] = useState<'model' | 'generate' | 'apply'>()
  const [candidate, setCandidate] = useState<{ answer: string; model: string }>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const template = templates[terms.kind]
  const fee = terms.kind === 'sale' || terms.kind === 'service'
  const complete = !!draft.trim() && !!alternative.trim() && checks.length > 0 && checks.every(c => c.name.trim() && c.a && c.b)
  const approved = (which: 'a' | 'b') => checks.filter(c => c[which] === 'pass').length
  const changed = () => { setNotice(''); setError(''); dirty(true) }
  function editTerms(patch: Partial<ContractTerms>) {
    changed(); setTerms({ ...terms, ...patch })
    setChecks(checks.map(c => blankCheck(c.name)))
  }
  function text(id: Exclude<keyof ContractTerms, 'kind'>, name: string, type = 'text', hint = '') {
    const props = { value: terms[id], maxLength: type === 'area' ? 1500 : 160, placeholder: hint,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => editTerms({ [id]: e.target.value }) }
    return <label>{t(name)}{type === 'area' ? <textarea rows={2} {...props} /> : <input type={type} {...props} />}</label>
  }
  function editDraft(which: 'a' | 'b', value: string, source = '手工录入') {
    changed()
    if (which === 'a') setDraft(value)
    else { setAlternative(value); setAuthor(source) }
    setChecks(checks.map(c => ({ ...c, [which]: '', note: '' })))
  }
  function generate() {
    try { editDraft('a', contractText(terms)); setDialog(undefined) } catch (error) { setError(errorMessage(error)) }
  }
  function update(index: number, patch: Partial<ClauseCheck>) {
    changed()
    setChecks(checks.map((c, i) => i === index ? { ...c, ...patch } : c))
  }
  async function copyResult() {
    const count = (arm: 'a' | 'b') => metric === 'violation' ? checks.length - approved(arm) : approved(arm)
    const line = [task.trim(), checks.length, count('a'), count('b')].join('\t')
    try {
      await navigator.clipboard.writeText(line)
      setNotice(t('已复制一行配对结果，可粘贴到合同生成的结果验证表。'))
    } catch { setNotice(line) }
  }
  function build(): Trial {
    return { kind: 'contract', title: (task.trim() || template.title) + ' · 约束核验', author, terms, checks, task, draft, alternative,
      summary: complete ? '满足数 A ' + approved('a') + ' / ' + checks.length + '，B ' + approved('b') + ' / ' + checks.length : '约束评审进行中',
      notes: ['版本 B 来源　' + (author || '待录入')], tables: [
        { title: '原子约束核验', columns: ['约束', 'A', 'B', '证据位置与备注'],
          rows: checks.map(c => [c.name, c.a, c.b, c.note]) },
        { title: '两版文本', columns: ['A', 'B'], rows: [[draft, alternative]] },
      ] }
  }
  async function exportDraft(which: 'a' | 'b') {
    try {
      const { docxType, reportDocx } = await import('../report-docx')
      const lines = (which === 'a' ? draft : alternative).trim().split(/\n+/u)
      const title = template.title + '-研究稿-' + which.toUpperCase()
      const file = reportDocx({ title, filename: title, blocks: lines.map(text => ({ kind: 'paragraph' as const, text })) })
      downloadFile(title + '.docx', [file], docxType)
    } catch (error) { setError(errorMessage(error)) }
  }
  function arm(which: 'a' | 'b') {
    const value = which === 'a' ? draft : alternative
    const review = reviewContract(value, terms.kind)
    return <div className="form-stack">
      <label>{t(which === 'a' ? 'A · 基线稿' : 'B · 改进稿')}
        <textarea rows={13} maxLength={60000} placeholder={t(which === 'a' ? '粘贴基线稿或从需求生成模板' : '粘贴改进稿，或调用模型生成候选版本')}
          value={value} onChange={e => editDraft(which, e.target.value)} />
      </label>
      {value && <>
        <small>{t('待确认')} {review.pending.length} · {t('待复查的主题')} {review.missing.join('、') || t('无')}</small>
        {review.warnings.map(note => <small className="save-failed" key={note}>{t(note)}</small>)}
        <button className="text-button" onClick={() => void exportDraft(which)}><FileText size={15} />{t('导出 Word')} {which.toUpperCase()}</button>
      </>}
    </div>
  }
  return <div className="section-stack">
    <section className="panel">
      <div className="panel-header wrap"><h2>{t('合同生成预实验')}</h2><small>{t('同一交易需求 · 两个版本 · 逐项核验')}</small></div>
      <div className="panel-body form-stack">
        <div className="form-grid">
          <label>{t('任务编号')}<input maxLength={100} value={task} onChange={event => { changed(); setTask(event.target.value) }} /></label>
          <label>{t('场景')}<select value={terms.kind} onChange={event => editTerms({ kind: event.target.value as ContractKind })}>
            {Object.entries(templates).map(([key, option]) => <option value={key} key={key}>{t(option.title)}</option>)}
          </select></label>
        </div>
        <details className="lab-help">
          <summary>{t('定义交易需求并生成本机草稿')}</summary>
          <div className="form-stack">
            <div className="form-grid">{text('partyA', template.roles[0])}{text('partyB', template.roles[1])}</div>
            {text('scope', template.scope, 'area', template.hint)}
            {text('delivery', template.delivery, 'area')}
            <div className="form-grid">{text('start', '开始日期', 'date')}{text('end', '截止日期', 'date')}</div>
            {fee && text('payment', '价款与支付条件')}
            {text('rights', fee ? terms.kind === 'sale' ? '质量与风险承担' : '成果权属' : '资料返还与删除')}
            {text('breach', '违约责任与解除')}{text('dispute', '争议解决')}{text('notes', '其他约定', 'area')}
            {validateTerms(terms) && <p className="error" role="alert">{t(validateTerms(terms))}</p>}
            <button className="button secondary" disabled={!!validateTerms(terms)} onClick={() => draft ? setDialog('generate') : generate()}>
              {t('生成基线模板')}</button>
          </div>
        </details>
        <p className="muted">{t('自动检查只提示关键词和待填项。正式实验需独立盲审、等预算对照。修改需求会清除评分，修改文本会清除对应版本的评分。')}</p>
        <div className="form-grid lab-drafts">{arm('a')}{arm('b')}</div>
        <div className="actions wrap">
          <button className="button secondary" disabled={!draft.trim()} onClick={() => setDialog('model')}>
            <Sparkles size={15} />{t('用模型修订 A 稿')}</button>
          {author && <small className="muted">{t('版本 B 来源')} · {author}</small>}
          {error && <p className="error" role="alert">{t(error)}</p>}
        </div>
      </div>
    </section>
    <section className="panel">
      <div className="panel-header wrap"><h2>{t('约束核验表')}</h2>
        <button className="text-button" disabled={checks.length >= 50} onClick={() => { changed(); setChecks([...checks, blankCheck('')]) }}>
          <Plus size={16} />{t('添加约束')}</button>
      </div>
      <div className="panel-body form-stack">
        {checks.map((c, i) => <div className="lab-clause" key={i}>
          <input value={c.name} maxLength={180} aria-label={t('约束 {n}', { n: i + 1 })}
            onChange={e => update(i, blankCheck(e.target.value))} />
          {(['a', 'b'] as const).map(arm => <label key={arm}>{arm.toUpperCase()}
            <select value={c[arm]} aria-label={t('约束 {n}', { n: i + 1 }) + ' ' + arm.toUpperCase()} disabled={!(arm === 'a' ? draft : alternative).trim()}
              onChange={e => update(i, { [arm]: e.target.value })}>
              <option value="">{t('未评')}</option><option value="pass">{t('满足')}</option><option value="fail">{t('违反')}</option>
            </select></label>)}
          <input value={c.note} maxLength={500} placeholder={t('证据位置与备注')} aria-label={t('证据位置与备注') + (i + 1)}
            onChange={e => update(i, { note: e.target.value })} />
          <button type="button" className="icon-button" disabled={checks.length === 1} aria-label={t('删除约束') + (i + 1)}
            onClick={() => { changed(); setChecks(checks.filter((_, j) => j !== i)) }}><Trash2 size={15} /></button>
        </div>)}
        {complete && <LabMetrics items={[['适用约束', checks.length], ['A 满足数', approved('a')], ['B 满足数', approved('b')]]} />}
        <StudyActions build={build} disabled={!draft.trim() && !alternative.trim() && !terms.scope.trim()} onSaved={() => dirty(false)} />
        <button className="button secondary" disabled={!complete || !task.trim() || /[\t\r\n]/u.test(task)} onClick={() => void copyResult()}>
          <Copy size={15} />{t(metric === 'violation' ? '复制违反数配对行' : '复制满足数配对行')}</button>
        {notice && <p className="success" role="status">{notice}</p>}
      </div>
    </section>
    {dialog === 'model' && <ModelReview title="修订合同研究稿" access={access} instruction={contractInstruction}
      initial={maskedContract(terms, draft)} close={() => setDialog(undefined)}
      accept={item => { setCandidate(item); setDialog('apply') }} />}
    {(dialog === 'generate' || dialog === 'apply') && <Modal title={t(dialog === 'apply' ? '核对改进稿' : '替换基线稿')} close={() => setDialog(undefined)}
      className="lab-library">
      <div className="dialog-body form-stack">
        {dialog === 'apply' && <div className="lab-long-text">{candidate?.answer}</div>}
        <p>{t('确认后会替换该版本的原文并清除对应评分。')}</p>
      </div>
      <footer className="dialog-actions">
        <button className="button secondary" onClick={() => setDialog(undefined)}>{t('取消')}</button>
        <button className="button primary" onClick={() => {
          if (dialog === 'generate') generate()
          else if (candidate) { editDraft('b', candidate.answer, candidate.model); setDialog(undefined) }
        }}>{t(dialog === 'apply' ? '作为 B 稿' : '确认替换')}</button>
      </footer>
    </Modal>}
  </div>
}
