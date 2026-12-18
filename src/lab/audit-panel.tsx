import { useMemo, useState, type ReactNode } from 'react'
import { Download, ScanSearch } from 'lucide-react'
import { downloadCsv } from '../files'
import { useTranslation } from '../interface-language'
import { errorMessage } from '../ui'
import type { Corpus } from './corpus'
import { FieldSelect, LabMetrics, LabTable } from './lab-ui'
import type { Paper } from './protocol'
import { auditSample, guessAuditFields, type AuditFields, type SampleAudit } from './sample-audit'
import type { Track } from './topics'

export type AuditSource = { corpus: Corpus; picker: ReactNode; busy: boolean }

function ReviewSample({ corpus, track, audit, apply, busy }: {
  corpus: Corpus; track: Track; audit?: SampleAudit; apply: (summary: SampleAudit) => void; busy: boolean
}) {
  const t = useTranslation()
  const matched = audit?.sourceId === corpus.dataset.id
  const [fields, setFields] = useState<AuditFields>(() => matched ? audit.fields : guessAuditFields(corpus))
  const [alias, setAlias] = useState(matched ? audit.alias : '')
  const [last, setLast] = useState<AuditFields>()
  const result = useMemo<Partial<ReturnType<typeof auditSample>> & { error?: string }>(() => {
    if (!last) return {}
    try { return auditSample(corpus, last, track) } catch (problem) { return { error: errorMessage(problem) } }
  }, [last, corpus, track])
  const role = (key: keyof AuditFields, name: string) => <FieldSelect label={name} values={corpus.dataset.variables}
    selected={fields[key]} blank="不检查" change={value => { setFields({ ...fields, [key]: value }); setLast(undefined) }} />
  const demo = corpus.dataset.synthetic
  const { summary, details } = result
  return <div className="form-stack">
    {matched && (audit.revision !== (corpus.dataset.revision ?? 0) || audit.total !== corpus.rows.length ||
      JSON.stringify(audit.filters) !== JSON.stringify(corpus.filters)) && <p className="notice">{t('当前载入的工作表或样本与已记录的审计不同，请重新核对。')}</p>}
    <div className="form-grid">
      {role('id', '评价单位编号')}{role('cluster', '同源组')}
      {role('partition', '切分标识')}{role('date', '日期或年份')}
      {role('text', track === 'predict' ? '预测输入文本' : track === 'search' ? '查询文本' : '交易需求文本')}{role('gold', '参照值或标签')}
    </div>
    <small className="muted">{t('切分列支持训练集、开发集、验证集、测试集及 train、dev、val、test。时间重叠只用于复核跨期设计。')}</small>
    <div><button className="button secondary" disabled={busy} type="button" onClick={() => setLast({ ...fields })}>
      <ScanSearch size={16} />{t('检查样本与泄漏线索')}</button></div>
    {result.error && <p role="alert" className="error">{t(result.error)}</p>}
    {summary && details && <>
      <LabMetrics items={[[t('检查行数'), summary.total], [t(fields.cluster ? '同源组数' : '编号数'), summary.groups || '—'],
        [t('待复核行'), summary.flagged]]} />
      <LabTable table={summary.table} />
      <p className="muted">{summary.method}</p>
      {summary.warnings.length > 0 && <ul className="lab-audit-notes">{summary.warnings.map(issue => <li key={issue}>{issue}</li>)}</ul>}
      {details.rows.length > 0 && <details className="lab-help">
        <summary>{t('逐行复核')} · {details.rows.length}</summary>
        <button type="button" className="text-button" onClick={() => downloadCsv('待复核来源行.csv', [details.columns, ...details.rows])}>
          <Download size={15} />{t('导出复核清单')}</button>
        <LabTable table={details} />
      </details>}
      {!demo && <>
        <label>{t('语料脱敏代号和版本')}<input maxLength={180} value={alias}
          onChange={event => setAlias(event.target.value)} /></label>
        <small className="muted">{t('写入方案的内容仅含代号、汇总与待复核事项。不会写入单条文本或案件编号。')}</small>
        <div><button type="button" className="button primary" disabled={!alias.trim() || busy}
          onClick={() => apply({ ...summary, alias: alias.trim() })}>{t(audit ? '更新审计摘要' : '将审计摘要写入方案')}</button></div>
      </>}
    </>}
  </div>
}

export function AuditPanel({ paper, source, update }: {
  paper: Paper; source: AuditSource; update: (patch: Partial<Paper>) => void
}) {
  const t = useTranslation()
  const { corpus, picker, busy } = source
  const [expanded, setExpanded] = useState(false)
  const audit = paper.audit
  return <section className="panel">
    <div className="panel-header wrap">
      <h2>{t('样本切分与泄漏审计')}</h2>
      {!paper.lockedAt && <button className="text-button" type="button" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{t(expanded ? '收起检查' : '用工作表检查')}</button>}
    </div>
    <div className="panel-body form-stack">
      {audit ? <>
        <p role="status">{t('已记录')} · {audit.alias} · {t('工作表版本')} {audit.revision}</p>
        <LabTable table={audit.table} />
        {audit.warnings.length > 0 && <ul className="lab-audit-notes">{audit.warnings.map(note => <li key={note}>{note}</li>)}</ul>}
        {!paper.lockedAt && <div><button className="text-button" onClick={() => update({ audit: undefined, measured: false })}>{t('取消纳入审计摘要')}</button></div>}
      </> : <p className="muted">{t('核对同案、查询改写或同源模板是否跨集，检查输入中疑似后验信息，回到来源行复核。')}</p>}
      {expanded && !paper.lockedAt && <>{picker}
        {!!corpus.dataset.variables.length && <ReviewSample key={corpus.dataset.id + '-' + corpus.filtered} corpus={corpus} track={paper.plan.track}
          audit={audit} busy={busy} apply={next => { update({ audit: next, measured: false }); setExpanded(false) }} />}
      </>}
    </div>
  </section>
}
