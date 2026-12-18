import { BookOpen, Check, CircleAlert, ClipboardCheck, FileChartColumn, FileText, History, LoaderCircle, Search, TableProperties, GitCompare, ChartScatter, ListChecks, RefreshCcw, Waypoints, Wrench } from 'lucide-react'
import { AssistantMenu } from './assistant-menu'
import { useTranslation } from './interface-language'
import type { AgentActivity, AgentRecord, TaskPhase } from './agent-workspace'
import type { AgentCitation } from './agent-evidence'
import type { AgentStep } from './agent-types'
import { type AiTurn } from './ai-conversations'
import { runStatuses } from './empirical-report'
import { agentLimits, stages } from './assistant-cycle'
import { AiAnswer } from './ai-answer-view'
import { metricChoices, metrics, tracks, type Track } from './lab/topics'
import { improvementGoal, validSetup } from './assistant-improvement'
import { roleReply } from './agent-analysis-intent'
import { designPrompt, designTool } from './assistant-design'

export function AgentStart() {
  const t = useTranslation()
  return <div className="task-start">
    <div className="task-emblem"><Waypoints size={28} strokeWidth={1.65} /></div>
    <h2>{t('想完成什么研究任务？')}</h2>
  </div>
}

export function AgentTools({ disabled, prepare }: {
  disabled: boolean; prepare: (goal: string, attach: boolean) => void
}) {
  const t = useTranslation()
  return <AssistantMenu className="task-more" label={t('更多研究工具')} trigger={<><Wrench size={16} />{t('工具')}</>}>
    <div className="task-starters">
      <button type="button" disabled={disabled} onClick={() => prepare('检查数据质量、缺失和重复情况', true)}>
        <ClipboardCheck size={16} />{t('检查数据')}</button>
      <button type="button" disabled={disabled} onClick={() => prepare('生成数据概览、统计图表和分析报告', true)}>
        <FileChartColumn size={16} />{t('生成分析报告')}</button>
      <button type="button" disabled={disabled} onClick={() => prepare('查找知识卡片 ', false)}>
        <BookOpen size={16} />{t('查知识卡片')}</button>
      <button type="button" disabled={disabled} onClick={() => prepare(designPrompt, true)}>
        <FileText size={16} />{t(designTool.label)}</button>
      {([['查找字段',Search], ['核对字段质量',TableProperties], ['追踪样本变化',Waypoints],
        ['复核相关性',ChartScatter], ['配对评估',GitCompare], ['复核已有结果',ListChecks]] as const).map(([label,Icon]) =>
        <button key={label} type="button" disabled={disabled} onClick={() => prepare(label + ' ', true)}>
          <Icon size={16} aria-hidden="true" />{t(label)}</button>)}
    </div>
  </AssistantMenu>
}

function Plan({ phases }: { phases?: TaskPhase[] }) {
  const t = useTranslation()
  if (!phases || phases.length < 2) return null
  return <ol className="task-plan" aria-label={t('任务计划')}>{phases.map((phase, i) =>
    <li key={phase.label} data-done={phase.done}>{phase.done ? <Check size={13} /> : i + 1} {t(phase.label)}</li>)}</ol>
}

function Trace({ steps }: { steps: AgentStep[] }) {
  const t = useTranslation()
  return <ol className="task-trace">
    {steps.map((step, i) => <li key={i} data-error={!!step.failed && !step.recovered}>
      {step.recovered ? <RefreshCcw size={15} /> : step.failed ? <CircleAlert size={15} /> : <Check size={15} />}
      <div>{!!step.round && <span className="task-round">{t('第 {n} 轮', { n: step.round })}</span>}
        <strong>{t(step.label)}</strong>{step.recovered && <span className="task-recovery">{t('已修正')}</span>} <span>{t(step.detail)}</span>
        {step.warnings?.map((text, n) => <small key={n}>{t(text)}</small>)}</div>
    </li>)}
  </ol>
}

export function AgentProgress({ activity }: { activity: AgentActivity }) {
  const t = useTranslation()
  return <div className="task-running">
    <div className="task-running-header" role="status">
      <LoaderCircle className="spinning" size={17} />
      <strong>{t(activity.label)}</strong>
      {activity.stage && stages[activity.stage] !== activity.label && <span className="task-phase">{t(stages[activity.stage])}</span>}
    </div>
    {activity.steps.length > 0 && <details className="task-evidence">
      <summary>{t('执行过程（{n} 步）', { n: activity.steps.length })}</summary>
      {activity.requests > 0 && <span>{t('模型调用 {n} / {limit}', { n: activity.requests, limit: agentLimits.requests })}</span>}
      <Plan phases={activity.plan} /><Trace steps={activity.steps} />
    </details>}
  </div>
}

export function AgentOutcome({ turn, task, disabled, hasDraft, preview, retry, history, followUp, checkSource, openCard }: {
  turn: AiTurn; task: AgentRecord; disabled: boolean; hasDraft: boolean; preview: () => void; retry: (mode: 'retry' | 'local' | 'resume') => void; history: () => void
  openCard: (citation: AgentCitation) => void
  followUp: (goal: string) => void; checkSource: (projectId: string, id: string) => void
}) {
  const t = useTranslation()
  const stats = task.jobs.filter(j => j.kind === 'analysis').length
  const analysis = task.jobs.find(j => j.kind === 'analysis')?.settings
  const plot = !analysis?.extra?.length || analysis.method === 'linear' && analysis.extra.length === 1
  const choiceLabel = task.roleChoice?.role === 'event' ? '选择预测事件' : task.roleChoice?.role === 'outcome' ? '选择因变量' : '选择控制变量'
  const data = task.binding
  const status = task.status === 'question' ? '待补充信息' : runStatuses[task.status]
  const warnings = [...new Set(task.steps.flatMap(step => step.warnings ?? []))]
  const repeatable = ['failed', 'partial', 'stopped'].includes(task.status)
  return <>
    {task.status !== 'completed' && <div className="task-meta"><span data-status={task.status}>{t(status)}</span></div>}
    {data?.synthetic && <span className="task-synthetic">{t('模拟数据')}</span>}
    {task.local ? <p>{turn.answer}</p> : <AiAnswer text={turn.answer} style={turn.tableStyle} />}
    {task.findings.length > 0 && !task.steps.length && <details className="task-evidence">
      <summary>{t('本机核对结果（{n}）', { n: task.findings.length })}</summary>
      <ul>{task.findings.map((entry, i) => <li key={i}><strong>{entry.label}</strong><p>{entry.detail}</p></li>)}</ul>
    </details>}
    {task.citations.length > 0 && <details className="task-evidence">
      <summary>{t('查阅的知识卡片（{n}）', { n: task.citations.length })}</summary>
      <ul>{task.citations.map(c => <li key={c.key}><strong>{c.title}</strong> <small>{c.source}</small>
        <p>{c.summary}</p>{c.note && <p>{c.note}</p>}
        <button type="button" className="text-button" onClick={() => openCard(c)}><BookOpen size={14} />{t('打开知识卡片')}</button></li>)}</ul>
    </details>}
    {task.steps.length > 0 && <details className="task-evidence">
      <summary>{t('执行过程（{n} 步）', { n: task.steps.length })}
        {warnings.length ? t(' · {n} 条方法提醒', { n: warnings.length }) : ''}</summary>
      <div className="task-meta">
        {data && <span>{data.projectName} / {data.sheetName} · {t('{n} 条', { n: data.sample })}</span>}
        {task.designProject && <span>{task.designProject.name} · {t('论文提纲')}</span>}
        {task.requests > 0 && <span>{t('模型调用 {n} 次', { n: task.requests })}</span>}
        {!!task.toolCount && <span>{t('工具调用 {n} 次', { n: task.toolCount })}</span>}
        {!!task.recoveries && <span>{t('已修正 {n} 项', { n: task.recoveries })}</span>}
        {!!task.resumed && <span>{t('已复核上轮 {n} 项', { n: task.resumed })}</span>}
      </div>
      <Plan phases={task.plan} />
      {task.findings.length > 0 && <ul>{task.findings.map((entry, i) =>
        <li key={i}><strong>{entry.label}</strong><p>{entry.detail}</p></li>)}</ul>}
      <Trace steps={task.steps} />
    </details>}
    {(!!task.jobs.length || !!task.reviews?.length) && <div className="task-output">
      {!turn.documents?.length && !(task.local && !task.reviews?.length && turn.answer.startsWith('已生成')) && <div><strong>{[stats && t('{n} 项统计', { n: stats }),task.charts && t('{n} 幅图', { n: task.charts }),
        task.reviews?.length && t('{n} 张核对表', { n: task.reviews.length })].filter(Boolean).join(' · ')}</strong>
      </div>}
      <button className="text-button" disabled={disabled} type="button" onClick={preview}><FileText size={16} />{t('预览报告')}</button>
      {turn.analysis && <button type="button" className="text-button" disabled={disabled} onClick={history}>
        <History size={15} />{t('查看分析结果')}</button>}
    </div>}
    {task.status === 'question' && (data || task.clarification === 'sheet') && <div className="task-next">
      {task.roleChoice && <select className="task-metric" aria-label={t(choiceLabel)}
        value="" disabled={disabled || hasDraft} onChange={event => followUp(roleReply(event.target.value, task.roleChoice))}>
        <option value="" disabled>{t(choiceLabel)}</option>
        {task.roleChoice.labels.map((label, i) => <option key={i} value={label}>{label}</option>)}
      </select>}
      {task.clarification === 'metric' && turn.answer.includes('主指标') &&
        <select className="task-metric" aria-label={t('选择主指标')} value="" disabled={disabled || hasDraft}
          onChange={event => followUp(event.target.value)}>
          <option value="" disabled>{t('选择主指标')}</option>
          {(Object.keys(tracks) as Track[]).map(track => <optgroup key={track} label={t(tracks[track])}>
            {metricChoices[track].map(id => <option key={id} value={metrics[id].name.replace('@K', '@')}>{t(metrics[id].name)}</option>)}
          </optgroup>)}
        </select>}
      <button type="button" className="text-button" disabled={disabled || hasDraft}
        onClick={() => followUp(data ? '' : turn.prompt)}>{t(data ? '补充信息' : '选表继续')}</button>
    </div>}
    {(repeatable || data && task.status === 'completed') && <div className="task-next">
      {repeatable && task.checkpoint && <button className="text-button" type="button" disabled={disabled || hasDraft}
        onClick={() => retry('resume')}><Waypoints size={14} />{t('继续未完成步骤')}</button>}
      {repeatable && <button className="text-button" type="button" disabled={disabled || hasDraft} onClick={() => retry('retry')}>
        <RefreshCcw size={14} />{t('重新填入任务')}</button>}
      {repeatable && !task.local && <button className="text-button" type="button" disabled={disabled || hasDraft}
        onClick={() => retry('local')}>{t('改用本机工具')}</button>}
      {data && task.audit && <button type="button" className="text-button" disabled={disabled}
        onClick={() => checkSource(data.projectId, data.worksheetId)}>{t('打开原表检查')}</button>}
      {stats === 1 && plot && !task.charts && !repeatable && <button type="button" className="text-button" disabled={disabled || hasDraft}
        onClick={() => followUp(task.local ? '继续补充图表' : '复用上轮统计，并用相同字段和样本补充一幅合适的图表。')}>{t('补充图表')}</button>}
      {!repeatable && data && validSetup(task.experiment) && task.reviews?.some(item => item.title === '配对评估') &&
        !task.reviews.some(item => item.title === '改进依据') && <button type="button" className="text-button" disabled={disabled || hasDraft}
          onClick={() => followUp(improvementGoal(task.experiment!))}>{t('复核改进依据')}</button>}
      {!repeatable && data && !task.jobs.length && !task.reviews?.length && <button type="button" className="text-button" disabled={disabled || hasDraft}
        onClick={() => followUp('生成数据概览、统计图表和分析报告')}>{t('继续生成报告')}</button>}
      {!repeatable && data && (!!task.jobs.length || !!task.reviews?.length) && !turn.documents?.length &&
        <button type="button" className="text-button" disabled={disabled || hasDraft}
          onClick={() => followUp('')}>{t('继续分析此表')}</button>}
    </div>}
  </>
}
