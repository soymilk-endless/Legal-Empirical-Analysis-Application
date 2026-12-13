import { useMemo, useState } from 'react'
import { BarChart3, Plus, Trash2 } from 'lucide-react'
import { agentChartFields, agentChartTypes } from './agent-chart'
import type { AgentChartType } from './agent-chart'
import { methodGroups, methods, variableFits } from './analysis-methods'
import type { AnalysisMethod, MethodSpec } from './analysis-methods'
import { agentPlanLimits, inspectAgentJob } from './agent-research'
import type { AgentJob, AgentOperation, AgentRun } from './agent-types'
import { completeCases, displayValue, makeId, numberText, ruleName, sampleRecords } from './research'
import type { Dataset, RecordRow, Rule, Variable } from './research'
import { TechnicalText } from './technical-text'
import { Modal } from './ui'

export const agentScopeLabels = { filtered: '已保存的样本规则', all: '全部记录' } as const

export function AgentPlanDialog({ projectName, worksheetName, data, rules, initial, initialScope, destination, busy, retry, requireAnalysis, close, execute }: {
  projectName: string; worksheetName: string; data: Dataset; rules: Rule[]; initial: AgentOperation[]
  initialScope: AgentRun['scope']; destination: string; busy: boolean; retry: boolean; requireAnalysis?: boolean
  close: () => void; execute: (scope: AgentRun['scope'], operations: AgentOperation[]) => void
}) {
  const [scope, setScope] = useState(initialScope)
  const [operations, setOperations] = useState(initial)
  const sample = useMemo(() => sampleRecords(data, scope === 'filtered' ? rules : []).included, [data, rules, scope])
  const previews = useMemo(() => operations.map(item =>
    item.status === 'completed' ? undefined : inspectAgentJob(item.job, data, sample)), [operations, data, sample])
  const remaining = operations.filter(item => item.status !== 'completed')
  const needsAnalysis = requireAnalysis && !operations.some(item => item.job.kind === 'analysis')
  const canRun = sample.length > 0 && remaining.length > 0 && !needsAnalysis && !previews.some(preview => preview?.issues.length)

  function add(job: AgentJob) {
    if (operations.filter(item => item.job.kind === job.kind).length >= agentPlanLimits[job.kind]) return
    setOperations(items => [...items, { id: makeId(), job, status: 'pending' }])
  }

  return <Modal title={retry ? '重试未完成步骤' : '审阅分析计划'} close={close} className="agent-plan-dialog">
    <div className="dialog-body form-stack">
      <dl className="result-meta">
        <div><dt>项目</dt><dd>{projectName}</dd></div>
        <div><dt>工作表</dt><dd>{worksheetName} · 版本 {data.revision ?? 0}</dd></div>
        <div><dt>统计单位</dt><dd>每行一个{data.unit}</dd></div>
        <div><dt>模型服务</dt><dd>{destination}</dd></div>
      </dl>
      <div className="agent-plan-scope">
        <label>样本范围<select value={scope} disabled={retry}
          onChange={event => {
            setScope(event.target.value === 'filtered' ? 'filtered' : 'all')
            setOperations(items => items.map(item => ({ ...item, rationale: undefined })))
          }}>
          <option value="all">{agentScopeLabels.all}</option>
          <option value="filtered">{agentScopeLabels.filtered}</option>
        </select></label>
        <span>{numberText(sample.length)} / {numberText(data.records.length)} 条记录</span>
      </div>
      {scope === 'filtered' && <p className="muted">{rules.length
        ? rules.map(rule => ruleName(data, rule)).join('；') : '这张工作表没有已保存的样本规则，纳入全部记录。'}</p>}
      <p className="muted">表格列筛选只影响表格显示，分析使用这里的样本范围。</p>
      {retry && <p className="muted">已完成 {operations.length - remaining.length} 项结果会保留。</p>}
      {operations.map((item, index) => {
        const preview = previews[index]
        if (!preview) return null
        const warnings = preview.conditions.filter(check => check.state === 'warning' || check.state === 'review')
        return <fieldset className="agent-plan-item" key={item.id}>
          <legend>{item.job.kind === 'analysis' ? '统计结果' : '图表'}</legend>
          <PlanJob job={item.job} data={data} sample={sample} change={job => setOperations(items =>
            items.map(value => value.id === item.id ? { ...value, job, rationale: undefined } : value))} />
          {item.rationale && <p className="muted">{item.rationale}</p>}
          {item.detail && retry && <p className="notice">上次执行：{item.detail}</p>}
          {preview.issues.length > 0 ? <p className="error">{preview.issues.join(' ')}</p>
            : <p className="muted">预计有效 {numberText(preview.included ?? 0)} / {numberText(sample.length)} 条记录</p>}
          {warnings.length > 0 && !preview.issues.length && <details><summary>方法前提与样本提醒</summary>
            <ul>{warnings.map(check => <li key={check.detail}>{check.detail}</li>)}</ul>
          </details>}
          {!retry && <button className="text-button agent-plan-remove" type="button" onClick={() =>
            setOperations(items => items.filter(value => value.id !== item.id))}><Trash2 size={15} />移除这项</button>}
        </fieldset>
      })}
      {!retry && <div className="actions wrap">
        <button className="button secondary" type="button" onClick={() => add({ kind: 'analysis', settings: { method: 'describe', outcome: '', group: '' } })}
          disabled={operations.filter(item => item.job.kind === 'analysis').length >= agentPlanLimits.analysis}><Plus size={15} />添加统计</button>
        <button className="button secondary" type="button" onClick={() => add({ kind: 'chart', chart: 'bar', x: '' })}
          disabled={operations.filter(item => item.job.kind === 'chart').length >= agentPlanLimits.chart}><BarChart3 size={15} />添加图表</button>
      </div>}
      {needsAnalysis && <p className="notice">实证报告至少需要一项统计分析。</p>}
      <p className="muted">统计和绘图在本机执行。模型依据受限的统计摘要生成解读。</p>
    </div>
    <div className="dialog-actions">
      <button type="button" className="button secondary" onClick={close}>取消</button>
      <button type="button" className="button primary" disabled={busy || !canRun} onClick={() => execute(scope, operations)}>
        {retry ? '执行未完成步骤' : '确认并执行'}
      </button>
    </div>
  </Modal>
}

function FieldChoice({ label, value, fields, change }: {
  label: string; value?: string; fields: Variable[]; change: (id: string) => void
}) {
  return <label><TechnicalText text={label} passive /><select value={fields.some(field => field.id === value) ? value : ''} onChange={event => change(event.target.value)}>
    <option value="">请选择</option>
    {fields.map(field => <option key={field.id} value={field.id}>{field.name}</option>)}
  </select></label>
}

function PlanJob({ job, data, sample, change }: {
  job: AgentJob; data: Dataset; sample: RecordRow[]; change: (job: AgentJob) => void
}) {
  const fields = data.variables
  if (job.kind === 'chart') {
    const { x, y } = agentChartFields(job.chart)
    const template = agentChartTypes.find(item => item.id === job.chart)!
    return <div className="form-grid">
      <label>图表类型<select data-tip-options value={job.chart} onChange={event => {
        const chart = event.target.value as AgentChartType
        const roles = agentChartFields(chart)
        change({ kind: 'chart', chart, x: roles.x === x ? job.x : '', y: roles.y === y ? job.y : undefined })
      }}>{agentChartTypes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <FieldChoice label={template.inputs[0]} value={job.x} fields={fields.filter(field => field.type === x && (y !== x || field.id !== job.y))}
        change={value => change({ ...job, x: value })} />
      {y && <FieldChoice label={template.inputs[1] ?? '第二个字段'} value={job.y} fields={fields.filter(field => field.type === y && field.id !== job.x)}
        change={value => change({ ...job, y: value })} />}
    </div>
  }
  return <PlanAnalysis job={job} fields={fields} sample={sample} change={change} />
}

function PlanAnalysis({ job, fields, sample, change }: {
  job: Extract<AgentJob, { kind: 'analysis' }>; fields: Variable[]; sample: RecordRow[]; change: (job: AgentJob) => void
}) {
  const { settings } = job
  const spec: MethodSpec = methods[settings.method]
  const outcome = fields.find(field => field.id === settings.outcome)
  const eventOptions = useMemo(() => {
    if (!spec.event || !outcome) return []
    const variables = [outcome, ...fields.filter(field => settings.extra?.includes(field.id))]
    const levels = new Set<string>()
    for (const row of completeCases(sample, variables)) levels.add(String(row.values[outcome.id]))
    if (levels.size !== 2) return []
    return [...levels].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }))
  }, [sample, outcome, spec.event, fields, settings.extra])
  const extra = settings.extra ?? []
  return <>
    <div className="form-grid">
      <label>统计方法<select data-tip-options value={settings.method} onChange={event => {
        const method = event.target.value as AnalysisMethod
        const next: MethodSpec = methods[method]
        change({ kind: 'analysis', settings: { method,
          outcome: outcome && variableFits(outcome, next.outcome[1]) ? outcome.id : '', group: '' } })
      }}>{methodGroups.map(group => <optgroup key={group} label={group}>
        {Object.entries(methods).filter(([, spec]) => spec.group === group)
          .map(([id, spec]) => <option key={id} value={id}>{spec.label}</option>)}
      </optgroup>)}</select></label>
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
      {spec.event && <label><TechnicalText text="事件类别" passive /><select value={eventOptions.includes(settings.event ?? '') ? settings.event : ''}
        onChange={event => change({ ...job, settings: { ...settings, event: event.target.value || undefined } })}>
        <option value="">{eventOptions.length ? '请选择' : '需要有效的二分类字段'}</option>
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
