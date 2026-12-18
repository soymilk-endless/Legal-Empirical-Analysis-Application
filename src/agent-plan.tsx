import { useTranslation } from './interface-language'
import { useMemo, useState } from 'react'
import { BarChart3, Plus, Trash2 } from 'lucide-react'
import { agentChartFields, agentChartTypes } from './agent-chart'
import type { AgentChartType } from './agent-chart'
import { methodGroups, methods, variableFits } from './analysis-methods'
import type { AnalysisMethod, MethodSpec } from './analysis-methods'
import { agentJobFieldIds, inspectAgentJob, labelAgentJob } from './agent-research'
import { agentPlanLimits, tableMethods } from './report-workflow'
import type { AgentJob, AgentOperation, AgentRun } from './agent-types'
import { compareLevels, completeCases, displayValue, makeId, numberText, ruleName, sampleRecords } from './research'
import type { Dataset, RecordRow, Rule, Variable } from './research'
import { TechnicalText } from './technical-text'
import { Modal } from './ui'

export const agentScopeLabels = { filtered: '已保存的样本规则', all: '全部记录' } as const

type AgentPlanProps = {
  projectName: string; worksheetName: string; data: Dataset; preparedRows?: Dataset['records']; rules: Rule[]; initial: AgentOperation[]
  initialScope: AgentRun['scope']; local?: boolean; destination: string; busy: boolean; retry: boolean; completedFigures?: number; workflow?: boolean; treatments?: string[]; modelChanged?: boolean
  close: () => void; execute: (scope: AgentRun['scope'], operations: AgentOperation[]) => void
}

export function AgentPlanDialog(props: AgentPlanProps) {
  const t = useTranslation()
  return <Modal title={props.retry ? t('重试未完成步骤') : t('审阅分析计划')} close={props.close} className="agent-plan-dialog">
    <AgentPlanEditor {...props} />
  </Modal>
}

export function AgentPlanEditor({ projectName, worksheetName, data, preparedRows, rules, initial, initialScope, local, destination, busy, retry,
  workflow, treatments, modelChanged, completedFigures = 0, close, execute, inline = false }: AgentPlanProps & { inline?: boolean }) {
  const t = useTranslation()
  const [scope, setScope] = useState(initialScope)
  const [operations, setOperations] = useState(initial)
  const sample = useMemo(() => preparedRows ?? sampleRecords(data, scope === 'filtered' ? rules : []).included, [preparedRows, data, rules, scope])
  const previews = useMemo(() => operations.map(item =>
    item.status === 'completed' ? undefined : inspectAgentJob(item.job, data, sample)), [operations, data, sample])
  const [editing, setEditing] = useState<string | undefined>(() => operations[previews.findIndex(preview => preview?.issues.length)]?.id)
  const remaining = operations.filter(item => item.status !== 'completed')
  const figures = previews.reduce((sum, preview) => sum + (preview?.figures ?? 0), completedFigures)
  const tooMany = figures > agentPlanLimits.chart
  const figureIssue = tooMany && <p role="alert" className="notice">
    {t('分组后共需 {n} 幅图，超过本次上限 {limit} 幅。请调整变量或移除部分图表，也可以用交叉表查看全部类别。', { n: figures, limit: agentPlanLimits.chart })}
  </p>
  const canRun = !tooMany && sample.length > 0 && remaining.length > 0 && !previews.some(preview => preview?.issues.length)
  const editJob = (id: string, job: AgentJob) => setOperations(items =>
    items.map(item => item.id === id ? { ...item, job, rationale: undefined } : item))
  const remove = (id: string) => setOperations(items => items.filter(item => item.id !== id))
  const executeButton = <button type="button" className="button primary" disabled={busy || modelChanged || !canRun}
    onClick={() => execute(scope, operations)}>{retry ? t('执行未完成步骤') : t('确认并执行')}</button>
  const modelNotice = modelChanged && <p className="notice" role="status">{t('调用模型已更改。请取消当前方案后重新生成。')}</p>

  function add(job: AgentJob) {
    if (operations.filter(item => item.job.kind === job.kind).length >= agentPlanLimits[job.kind]) return
    setOperations(items => [...items, { id: makeId(), job, status: 'pending' }])
  }

  if (inline) return <div className="inline-agent-plan form-stack" aria-label={t('审阅分析计划')}>
    <p className="muted">{projectName} · {worksheetName} · {numberText(sample.length)} 条 · {destination}
      {retry ? ' · 仅执行未完成的节点' : ''}</p>
    {modelNotice}
    <ol className="plan-timeline">
      {operations.map((item, index) => {
        const { job } = item
        const table = item.required === 'table' && job.kind === 'analysis' ? tableMethods[job.settings.method as keyof typeof tableMethods] : undefined
        const definition = job.kind === 'analysis' ? methods[job.settings.method].purpose :
          agentChartTypes.find(chart => chart.id === job.chart)?.purpose
        const preview = previews[index]
        const warnings = preview?.conditions.filter(check => check.state === 'warning' || check.state === 'review') ?? []
        const fields = agentJobFieldIds(job).flatMap(id => data.variables.find(field => field.id === id)?.name ?? [])
        const opened = editing === item.id
        return <li className="plan-timeline-node" key={item.id}>
          <article className="inline-plan-card">
            <div className="inline-plan-header">
              <div><h4>{t(table ?? labelAgentJob(job))}</h4>
                <span className="muted">{item.required ? t('必选') : local ? t('本机概览') : t('AI 推荐')}
                  {item.status === 'completed' ? ' · 已完成' : preview?.included !== undefined ?
                    ' · 预计有效 ' + numberText(preview.included) + ' / ' + numberText(sample.length) + ' 条' : ''}</span>
              </div>
              {preview && <div className="actions wrap">
                <button type="button" className="button secondary compact" aria-expanded={opened}
                  onClick={() => setEditing(opened ? undefined : item.id)}>{opened ? t('收起参数') : t('调整参数')}</button>
                {!retry && !item.required && <button type="button" className="icon-button" aria-label={'移除' + labelAgentJob(job)}
                  title={t('移除节点')} onClick={() => remove(item.id)}><Trash2 size={16} /></button>}
              </div>}
            </div>
            <p className="muted">{definition}</p>
            {preview && preview.figures > 1 && <p className="muted">{t('分组后将生成 {n} 幅图。', { n: preview.figures })}</p>}
            {!!fields.length && !opened && <p className="inline-plan-fields">{fields.join('、')}</p>}
            {!!preview?.issues.length && <p className="error">{preview.issues.map(issue => t(issue)).join(' ')}</p>}
            {item.detail && retry && <p className="muted">上次执行 · {item.detail}</p>}
            {preview && opened && <PlanJob job={job} data={data} sample={sample} locked={!!item.required} inline change={next => editJob(item.id, next)} />}
            {(!!warnings.length || item.rationale) && <details>
              <summary>{warnings.length ? item.rationale ? t('适用条件与选法理由') : t('适用条件') : t('AI 选法理由')}</summary>
              {item.rationale && <p className="muted">{item.rationale}</p>}
              {!!warnings.length && <ul>{warnings.map(check => <li key={check.detail}>{check.detail}</li>)}</ul>}
            </details>}
          </article>
        </li>
      })}
    </ol>
    {figureIssue}
    {!remaining.length && <p className="notice">{t('至少保留一个待执行节点。')}</p>}
    <div className="actions wrap">
      {executeButton}<button type="button" className="button secondary" onClick={close}>{t('取消方案')}</button>
    </div>
  </div>

  return <>
    <div className="dialog-body form-stack">
      {modelNotice}
      <dl className="result-meta">
        <div><dt>{t('项目')}</dt><dd>{projectName}</dd></div>
        <div><dt>{t('工作表')}</dt><dd>{worksheetName} · 版本 {data.revision ?? 0}</dd></div>
        <div><dt>{t('统计单位')}</dt><dd>每行一个{data.unit}</dd></div>
        <div><dt>{t('模型服务')}</dt><dd>{destination}</dd></div>
      </dl>
      <div className="agent-plan-scope">
        <label>{t('样本范围')}<select value={scope} disabled={retry || workflow}
          onChange={event => {
            setScope(event.target.value === 'filtered' ? 'filtered' : 'all')
            setOperations(items => items.map(item => ({ ...item, rationale: undefined })))
          }}>
          <option value="all">{t(agentScopeLabels.all)}</option>
          <option value="filtered">{t(agentScopeLabels.filtered)}</option>
        </select></label>
        <span>{numberText(sample.length)} / {numberText(data.records.length)} 条记录</span>
      </div>
      {scope === 'filtered' && <p className="muted">{rules.length
        ? rules.map(rule => ruleName(data, rule)).join('；') : t('这张工作表没有已保存的样本规则，纳入全部记录。')}</p>}
      <p className="muted">{t('表格列筛选只影响表格显示，分析使用这里的样本范围。')}</p>
      {!!treatments?.length && <ul className="analysis-notes">{treatments.map(text => <li key={text}>{text}</li>)}</ul>}
      {retry && <p className="muted">{t('已完成')} {operations.length - remaining.length} 项结果会保留。</p>}
      {operations.map((item, index) => {
        const preview = previews[index]
        if (!preview) return null
        const warnings = preview.conditions.filter(check => check.state === 'warning' || check.state === 'review')
        return <fieldset className="agent-plan-item" key={item.id}>
          <legend>{item.required === 'table' ? t('必选表格') : item.required === 'chart' ? t('必选图表') :
            item.required === 'analysis' ? t('必选统计方法') : item.job.kind === 'analysis' ? t('统计结果') : t('图表')}</legend>
          <PlanJob job={item.job} data={data} sample={sample} locked={!!item.required} change={job => editJob(item.id, job)} />
          {item.rationale && <p className="muted">{item.rationale}</p>}
          {item.detail && retry && <p className="notice">上次执行：{item.detail}</p>}
          {preview.issues.length > 0 ? <p className="error">{preview.issues.map(issue => t(issue)).join(' ')}</p>
            : <p className="muted">{t('预计有效')} {numberText(preview.included ?? 0)} / {numberText(sample.length)} 条记录</p>}
          {preview.figures > 1 && <p className="muted">{t('分组后将生成 {n} 幅图。', { n: preview.figures })}</p>}
          {warnings.length > 0 && !preview.issues.length && <details><summary>{t('方法前提与样本提醒')}</summary>
            <ul>{warnings.map(check => <li key={check.detail}>{check.detail}</li>)}</ul>
          </details>}
          {!retry && !item.required && <button className="text-button agent-plan-remove" type="button" onClick={() =>
            remove(item.id)}><Trash2 size={15} />{t('移除这项')}</button>}
        </fieldset>
      })}
      {figureIssue}
      {!retry && !workflow && <div className="actions wrap">
        <button className="button secondary" type="button" onClick={() => add({ kind: 'analysis', settings: { method: 'describe', outcome: '', group: '' } })}
          disabled={operations.filter(item => item.job.kind === 'analysis').length >= agentPlanLimits.analysis}><Plus size={15} />{t('添加统计')}</button>
        <button className="button secondary" type="button" onClick={() => add({ kind: 'chart', chart: 'bar', x: '' })}
          disabled={operations.filter(item => item.job.kind === 'chart').length >= agentPlanLimits.chart}><BarChart3 size={15} />{t('添加图表')}</button>
      </div>}
      <p className="muted">{t('统计和绘图在本机执行。模型依据受限的统计摘要生成解读。')}</p>
    </div>
    <div className="dialog-actions">
      <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
      {executeButton}
    </div>
  </>
}

function FieldChoice({ label, value, fields, change }: {
  label: string; value?: string; fields: Variable[]; change: (id: string) => void
}) {
  const t = useTranslation()
  return <label><TechnicalText text={t(label)} passive /><select value={fields.some(field => field.id === value) ? value : ''} onChange={event => change(event.target.value)}>
    <option value="">{t('请选择')}</option>
    {fields.map(field => <option key={field.id} value={field.id}>{field.name}</option>)}
  </select></label>
}

function PlanJob({ job, data, sample, locked, inline, change }: {
  job: AgentJob; data: Dataset; sample: RecordRow[]; locked: boolean; inline?: boolean; change: (job: AgentJob) => void
}) {
  const t = useTranslation()
  const fields = data.variables
  if (job.kind === 'chart') {
    const { x, y } = agentChartFields(job.chart)
    const template = agentChartTypes.find(item => item.id === job.chart)!
    return <div className="form-grid">
      {!(locked && inline) && <label>{t('图表类型')}<select data-tip-options disabled={locked} value={job.chart} onChange={event => {
        const chart = event.target.value as AgentChartType
        const roles = agentChartFields(chart)
        change({ kind: 'chart', chart, x: roles.x === x ? job.x : '', y: roles.y === y ? job.y : undefined })
      }}>{agentChartTypes.map(item => <option key={item.id} value={item.id}>{t(item.label)}</option>)}</select></label>}
      <FieldChoice label={template.inputs[0]} value={job.x} fields={fields.filter(field => field.type === x && (y !== x || field.id !== job.y))}
        change={value => change({ ...job, x: value })} />
      {y && <FieldChoice label={template.inputs[1] ?? t('第二个字段')} value={job.y} fields={fields.filter(field => field.type === y && field.id !== job.x)}
        change={value => change({ ...job, y: value })} />}
    </div>
  }
  return <PlanAnalysis job={job} fields={fields} sample={sample} locked={locked} inline={inline} change={change} />
}

function PlanAnalysis({ job, fields, sample, locked, inline, change }: {
  job: Extract<AgentJob, { kind: 'analysis' }>; fields: Variable[]; sample: RecordRow[]; locked: boolean; inline?: boolean; change: (job: AgentJob) => void
}) {
  const t = useTranslation()
  const { settings } = job
  const spec: MethodSpec = methods[settings.method]
  const outcome = fields.find(field => field.id === settings.outcome)
  const eventOptions = useMemo(() => {
    if (!spec.event || !outcome) return []
    const variables = [outcome, ...fields.filter(field => settings.extra?.includes(field.id))]
    const levels = new Set<string>()
    for (const row of completeCases(sample, variables)) levels.add(String(row.values[outcome.id]))
    if (levels.size !== 2) return []
    return [...levels].sort(compareLevels)
  }, [sample, outcome, spec.event, fields, settings.extra])
  const extra = settings.extra ?? []
  return <>
    <div className="form-grid">
      {!(locked && inline) && <label>{t('统计方法')}<select data-tip-options disabled={locked} value={settings.method} onChange={event => {
        const method = event.target.value as AnalysisMethod
        const next: MethodSpec = methods[method]
        change({ kind: 'analysis', settings: { method,
          outcome: outcome && variableFits(outcome, next.outcome[1]) ? outcome.id : '', group: '' } })
      }}>{methodGroups.map(group => <optgroup key={group} label={t(group)}>
        {Object.entries(methods).filter(([, spec]) => spec.group === group)
          .map(([id, spec]) => <option key={id} value={id}>{t(spec.label)}</option>)}
      </optgroup>)}</select></label>}
      <FieldChoice label={spec.outcome[0]} value={settings.outcome}
        fields={fields.filter(field => variableFits(field, spec.outcome[1]) && field.id !== settings.group && !extra.includes(field.id))}
        change={value => change({ ...job, settings: { ...settings, outcome: value, event: undefined } })} />
      {spec.second && <FieldChoice label={spec.second[0]} value={settings.group}
        fields={fields.filter(field => variableFits(field, spec.second![1]) && field.id !== settings.outcome && !extra.includes(field.id))}
        change={value => change({ ...job, settings: { ...settings, group: value } })} />}
      {spec.parameter && <label><TechnicalText text={spec.parameter} passive /><input type="number" step="any" value={settings.testValue ?? ''}
        onChange={event => {
          const value = event.target.valueAsNumber
          change({ ...job, settings: { ...settings, testValue: Number.isFinite(value) ? value : undefined } })
        }} /></label>}
      {spec.event && <label><TechnicalText text={t('事件类别')} passive /><select value={eventOptions.includes(settings.event ?? '') ? settings.event : ''}
        onChange={event => change({ ...job, settings: { ...settings, event: event.target.value || undefined } })}>
        <option value="">{eventOptions.length ? t('请选择') : t('需要有效的二分类字段')}</option>
        {outcome && eventOptions.map(value => <option key={value} value={value}>{displayValue(value, outcome)}</option>)}
      </select></label>}
    </div>
    {spec.multiple && <details className="agent-plan-extra" open={extra.length < spec.multiple.min || undefined}>
      <summary>{spec.multiple.label}（已选 {extra.length} 项）</summary>
      <div className="agent-plan-checks">
        {fields.filter(field => field.id !== settings.outcome && field.id !== settings.group && variableFits(field, spec.multiple!.kind))
          .map(field => <label className="checkbox" key={field.id}>
            <input type="checkbox" checked={extra.includes(field.id)} disabled={!extra.includes(field.id) && extra.length >= spec.multiple!.max}
              onChange={event => change({ ...job, settings: { ...settings,
                extra: event.target.checked ? [...extra, field.id] : extra.filter(id => id !== field.id) } })} />{field.name}
          </label>)}
      </div>
    </details>}
  </>
}
