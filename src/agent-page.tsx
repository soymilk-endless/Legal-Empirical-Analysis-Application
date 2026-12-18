import { useTranslation } from './interface-language'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChartNoAxesCombined, ChevronLeft, ChevronRight, CircleCheck, Download, FileText, RotateCcw } from 'lucide-react'
import { aiEndpoint, aiProfileLabel, aiReadiness, aiSecretTarget } from './ai-models'
import { AiAnswer } from './ai-answer-view'
import type { AiProfile } from './ai-models'
import { AgentPlanDialog, AgentPlanEditor, agentScopeLabels } from './agent-plan'
import { agentToolLabels, executeAgent, labelAgentJob, suggestAgentPlan } from './agent-research'
import type { AgentScope } from './agent-research'
import type { AgentOperation, AgentRun, AgentStep } from './agent-types'
import type { AgentLink } from './ai-conversations'
import { runStatuses } from './empirical-report'
import { describeTreatment, prepareReportData } from './report-data-review'
import type { DataReviewCounts, MissingTreatment } from './report-data-review'
import { localReportPlan } from './report-local'
import type { ReportNode } from './report-workflow'
import { projectWorksheets, worksheetName } from './project-worksheets'
import { dateTime, makeId, methodName, numberText, sampleRecords } from './research'
import type { Project, ProjectWorksheet, Result } from './research'
import { loadProject, saveAgentRun } from './storage'
import type { ProjectSummary } from './storage'
import { errorMessage, Modal } from './ui'

export type AgentSource = { projectId?: string; worksheetId?: string; scope: AgentRun['scope'] }
export type AgentRequest = { conversationId: string; prompt: string; goal: string }
export type ReportPlanOptions = { workflow: ReportNode[]; review: DataReviewCounts; treatments: MissingTreatment[] }
type Task<Request = unknown> = {
  projectId: string; projectName: string; sheet: ProjectWorksheet; sheetName: string
  scope: AgentRun['scope']; goal: string; request?: Request; report?: ReportPlanOptions
}
type Completed<Request> = { task: Task<Request>; run: AgentRun; results: Result[] }
type Draft<Request> = { task: Task<Request>; operations: AgentOperation[]; modelKey: string; retry?: AgentRun }

function taskRules(task: Task) {
  return task.scope === 'filtered' ? task.sheet.rules : []
}

function taskScope(task: Task): AgentScope {
  const rules = taskRules(task)
  const base = { data: task.sheet.dataset, rules, worksheetName: task.sheetName, scope: task.scope }
  if (!task.report) return base
  const { workflow, review, treatments } = task.report
  const { data, changes, sample } = prepareReportData(base.data, rules, treatments)
  return { ...base, data, preparedRows: sample, workflow, preparation: { review, treatments, changes } }
}

async function readTaskProject(task: Task) {
  const latest = await loadProject(task.projectId)
  const current = latest && projectWorksheets(latest).find(item => item.dataset.id === task.sheet.dataset.id)
  if (!latest || !current || (current.dataset.revision ?? 0) !== (task.sheet.dataset.revision ?? 0) ||
      task.scope === 'filtered' && JSON.stringify(current.rules) !== JSON.stringify(task.sheet.rules)) {
    throw new Error('工作表或样本规则已变化，请按当前版本重新生成计划。')
  }
  return latest
}

export function useProjectAgent<Request extends { goal: string; report?: ReportPlanOptions }>({ projects, currentProjectId, profile, secret, sourceBusy, changed, enabled, source, changeSource,
  answered, saved, inlinePlan = false, local = false, toolLabels = agentToolLabels }: {
  projects: ProjectSummary[]; currentProjectId?: string; profile?: AiProfile; secret: string; sourceBusy: boolean; enabled: boolean
  source: AgentSource; changeSource: (source: AgentSource) => void; changed: (project: Project) => void
  answered: (request: Request, question: string) => void
  saved: (project: Project, run: AgentRun, request?: Request) => void
  inlinePlan?: boolean; local?: boolean; toolLabels?: string[]
}) {
  const t = useTranslation()
  const [project, setProject] = useState<Project>()
  const [draft, setDraft] = useState<Draft<Request>>()
  const [stage, setStage] = useState<'planning' | 'running' | 'summarizing' | 'saving'>()
  const [steps, setSteps] = useState<AgentStep[]>([])
  const [recovery, setRecovery] = useState<Completed<Request>>()
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const pending = useRef<AbortController>(undefined)
  const alive = useRef(true)
  const id = source.projectId ?? projects.find(item => item.id === currentProjectId)?.id ?? projects[0]?.id
  const loaded = id && project?.id === id ? project : undefined
  const sheets = useMemo(() => loaded ? projectWorksheets(loaded) : [], [loaded])
  const index = sheets.findIndex(item => item.dataset.id === (source.worksheetId ?? loaded?.dataset?.id))
  const sheet = index >= 0 ? sheets[index] : source.worksheetId ? undefined : sheets[0]
  const sample = useMemo(() => sheet ? sampleRecords(sheet.dataset,
    source.scope === 'filtered' ? sheet.rules : []).included.length : 0, [sheet, source.scope])
  const readiness = profile ? aiReadiness(profile, secret) : '请先配置模型。'
  const toolsWarning = !profile?.toolsVerified ? '请在模型设置中测试工具调用，或选择已验证的模型。' : ''
  const modelKey = local ? 'local' : profile ? JSON.stringify([profile.id, profile.model.trim(), aiSecretTarget(profile)]) : ''
  const modelChanged = !!draft && draft.modelKey !== modelKey
  const modelBlocked = !local && !!(readiness || toolsWarning)
  const blocked = modelBlocked || !!(sourceBusy || stage || draft || recovery)
  const canPlan = !blocked && !!sheet && sample > 0
  const destination = local ? t('本机分析') : profile && !readiness ? `${aiProfileLabel(profile)} · ${aiEndpoint(profile.endpoint.trim()).host}` : ''

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; pending.current?.abort() }
  }, [])

  useEffect(() => {
    if (!id || stage || !enabled) return
    let active = true
    void loadProject(id).then(item => {
      if (!active) return
      setProject(item)
      if (!item) setProblem('该项目已不存在，请选择其他项目。')
    }, error => {
      if (active) { setProject(undefined); setProblem(errorMessage(error)) }
    })
    return () => { active = false }
  }, [id, projects, enabled, stage])

  function clearFeedback() {
    setProblem('')
    setNotice('')
    setSteps([])
  }

  function stop() {
    if (stage === 'planning') setNotice('已停止生成计划。')
    pending.current?.abort()
  }

  async function plan(request: Request) {
    if (!canPlan || !id || !loaded || !sheet || pending.current) return
    const task: Task<Request> = { projectId: id, projectName: loaded.name, sheet, sheetName: worksheetName(sheet.dataset, Math.max(index, 0)),
      scope: source.scope, goal: request.goal, request, report: request.report }
    const controller = new AbortController()
    pending.current = controller
    setStage('planning')
    clearFeedback()
    try {
      await readTaskProject(task)
      if (controller.signal.aborted) return
      const scope = taskScope(task)
      let response: Awaited<ReturnType<typeof suggestAgentPlan>>
      if (local && scope.workflow && scope.preparedRows) {
        response = { jobs: localReportPlan(scope.workflow, task.goal, scope.data, scope.preparedRows) }
      } else if (!local && profile) response = await suggestAgentPlan(profile, secret, task.goal, scope, controller.signal)
      else return
      if (!alive.current || controller.signal.aborted) return
      if ('question' in response) answered(request, response.question)
      else setDraft({ task, modelKey, operations: response.jobs.map(({ job, rationale, required }) =>
        ({ id: makeId(), job, rationale, required, status: 'pending' })) })
    } catch (error) {
      if (alive.current && !controller.signal.aborted) setProblem(errorMessage(error))
    } finally {
      pending.current = undefined
      if (alive.current) setStage(undefined)
    }
  }

  function reviewRetry(project: Project, run: AgentRun) {
    if (!run.operations || blocked || !!run.local !== local) return
    clearFeedback()
    const sheets = projectWorksheets(project)
    const index = sheets.findIndex(item => item.dataset.id === run.worksheetId)
    const sheet = sheets[index]
    if (!sheet || (sheet.dataset.revision ?? 0) !== run.revision ||
        run.scope === 'filtered' && JSON.stringify(sheet.rules) !== JSON.stringify(run.rules ?? [])) {
      setProblem('这次任务对应的工作表或样本规则已变化，请按当前数据重新生成计划。')
      return
    }
    const report = run.workflow && run.preparation && {
      workflow: run.workflow, review: run.preparation.review, treatments: run.preparation.treatments,
    }
    setDraft({ task: { projectId: project.id, projectName: project.name, sheet,
      sheetName: worksheetName(sheet.dataset, index), scope: run.scope, goal: run.goal, report }, operations: run.operations, modelKey, retry: run })
  }

  async function store(completed: Completed<Request>) {
    const { task, run, results } = completed
    setStage('saving')
    setProblem('')
    try {
      const updated = await saveAgentRun(task.projectId, task.sheet.dataset, taskRules(task), run, results)
      changed(updated)
      if (alive.current) {
        if (id === updated.id) setProject(updated)
        saved(updated, run, task.request)
        setNotice(`${runStatuses[run.status]}，任务记录已保存。`)
        setRecovery(undefined)
        setSteps([])
      }
    } catch (error) {
      if (alive.current) { setProblem(errorMessage(error)); setRecovery(completed) }
    } finally { if (alive.current) setStage(undefined) }
  }

  async function start(nextScope: AgentRun['scope'], operations: AgentOperation[]) {
    if (!draft || modelBlocked || (!local && !profile) || modelChanged || pending.current || stage || sourceBusy) return
    const { retry } = draft
    const task = { ...draft.task, scope: nextScope }
    const controller = new AbortController()
    pending.current = controller
    setDraft(undefined)
    setStage('running')
    clearFeedback()
    try {
      const latest = await readTaskProject(task)
      const previous = retry ? latest.agentRuns?.find(item => item.id === retry.id) : undefined
      if (retry && (!previous || previous.attempt !== retry.attempt)) {
        throw new Error('任务记录已在其他窗口更新，请重新打开。')
      }
      controller.signal.throwIfAborted()
      const complete = await executeAgent(local ? undefined : profile, local ? '' : secret, task.goal, taskScope(task), operations, controller.signal,
        step => { if (alive.current) setSteps(all => [...all, step]) },
        () => { if (alive.current) setStage('summarizing') }, previous && {
          run: previous, results: latest.results.filter(result => previous.resultIds.includes(result.id)),
        })
      if (alive.current) await store({ task, ...complete })
    } catch (error) {
      if (alive.current) {
        if (controller.signal.aborted) setNotice('任务已停止。')
        else setProblem(errorMessage(error))
      }
    } finally {
      pending.current = undefined
      if (alive.current) setStage(undefined)
    }
  }

  const sourceControls = enabled && <div className="ai-project-source">
    <div className="agent-targets">
      <label>{t('项目')}<select disabled={inlinePlan && projects.length <= 1 || !!stage || !!recovery} value={id ?? ''} onChange={event => {
        clearFeedback()
        changeSource({ scope: source.scope, projectId: event.target.value })
      }}>
        {!projects.some(item => item.id === id) && <option value={id ?? ''}>{id ? t('项目已不存在') : t('暂无项目')}</option>}
        {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>{t('工作表')}<select disabled={!!stage || !sheets.length || !!recovery} value={sheet?.dataset.id ?? ''}
        onChange={event => changeSource({ ...source, projectId: id, worksheetId: event.target.value })}>
        {!sheet && <option value="">{sheets.length ? t('请重新选择工作表') : id && !loaded && !problem ? t('正在读取项目…') : t('暂无工作表')}</option>}
        {sheets.map(({ dataset }, i) => <option key={dataset.id} value={dataset.id}>{worksheetName(dataset, i)}</option>)}
      </select></label>
      <label>{t('范围')}<select value={source.scope} disabled={!sheet || !!stage || !!recovery}
        onChange={event => changeSource({ ...source, projectId: id, scope: event.target.value === 'all' ? 'all' : 'filtered' })}>
        <option value="filtered">{t(agentScopeLabels.filtered)}</option><option value="all">{t(agentScopeLabels.all)}</option>
      </select></label>
    </div>
    {sheet && <div className="agent-scope-summary">
      <span>{t('{used} / {total} 条记录', { used: numberText(sample), total: numberText(sheet.dataset.records.length) })}</span>
      {toolLabels.length > 0 && source.scope === 'filtered' && !sheet.rules.length && <span>{t('没有已保存的样本规则')}</span>}
      {!inlinePlan && toolLabels.length > 0 && <details className="agent-tools"><summary>{t('可调用工具')}</summary>
        <ul>{toolLabels.map(label => <li key={label}>{t(label)}</li>)}</ul>
      </details>}
    </div>}
    {!projects.length && <p className="notice">{t('请先在「项目」导入一张工作表。')}</p>}
    {!local && !readiness && toolsWarning && <p className="notice">{toolsWarning}</p>}
    {sourceBusy && <p className="muted">{t('请等待项目保存完成。')}</p>}
  </div>

  const progress = stage === 'planning' ? '正在生成分析计划…' : stage === 'running' ? '正在本机执行已确认的步骤…' :
    stage === 'summarizing' ? '正在请求模型解读…' : stage === 'saving' ? '正在保存任务…' : ''
  const feedback = <>
    {progress && <p className="muted" role="status">{t(progress)}</p>}
    {problem && <p className="error" role="alert">{t(problem)}</p>}
    {notice && <p className="success" role="status">{t(notice)}</p>}
    {recovery && <div className="actions wrap">
      <button type="button" className="button primary" disabled={!!stage || sourceBusy} onClick={() => void store(recovery)}>{t('重试保存任务')}</button>
      <button type="button" className="button secondary" disabled={!!stage} onClick={() => { setRecovery(undefined); clearFeedback() }}>{t('结束本次任务')}</button>
    </div>}
    {!!steps.length && <details className="agent-steps-preview"><summary>{t('本次执行记录')}</summary><StepList steps={steps} /></details>}
  </>

  const draftScope = useMemo(() => draft && taskScope(draft.task), [draft])
  const treatments = draftScope?.preparation?.changes.map(describeTreatment)
  const planProps = draft && draftScope && {
    projectName: draft.task.projectName, worksheetName: draft.task.sheetName, data: draftScope.data, preparedRows: draftScope.preparedRows, rules: draft.task.sheet.rules,
    initial: draft.operations, initialScope: draft.task.scope, destination, workflow: !!draft.task.report, treatments, modelChanged,
    busy: sourceBusy || modelBlocked, local, retry: !!draft.retry, completedFigures: draft.retry?.charts.length, close: () => setDraft(undefined),
    execute: (scope: AgentRun['scope'], operations: AgentOperation[]) => void start(scope, operations),
  }
  const dialog = planProps && (inlinePlan ? <AgentPlanEditor {...planProps} inline /> : <AgentPlanDialog {...planProps} />)

  return { stage, sample, sourceName: sheet ? worksheetName(sheet.dataset, Math.max(index, 0)) : '', busy: !!(stage || draft || recovery), canPlan, canRetry: !blocked, plan, stop, clearFeedback,
    reviewRetry, sourceControls, feedback, dialog, sourceSheet: id && sheet ? { projectId: id, question: loaded?.question, ...sheet } : undefined }
}

export function AgentHistoryDialog({ projects, link, projectId, close, openResult, openReport, retry, retryDisabled, local = false }: {
  local?: boolean; projects: ProjectSummary[]; link?: AgentLink; projectId?: string; close: () => void
  openResult: (projectId: string, id: string) => void; retry: (project: Project, run: AgentRun) => void; retryDisabled: boolean
  openReport?: (project: Project, run: AgentRun) => void
}) {
  const t = useTranslation()
  const [id, setId] = useState(link?.projectId ?? projectId ?? projects[0]?.id ?? '')
  const [loaded, setLoaded] = useState<{ id: string; project?: Project; error?: string }>()
  const [chosen, setChosen] = useState('')
  useEffect(() => {
    if (!id) return
    let active = true
    void loadProject(id).then(project => { if (active) setLoaded({ id, project }) },
      error => { if (active) setLoaded({ id, error: errorMessage(error) }) })
    return () => { active = false }
  }, [id, projects])
  const current = loaded?.id === id ? loaded : undefined
  const project = current?.project
  const runs = project?.agentRuns ?? []
  const run = link ? runs.find(item => item.id === link.runId) : runs.find(item => item.id === chosen) ?? runs[0]
  return <Modal title={link ? t('分析结果') : t('项目分析记录')} close={close} className="agent-plan-dialog">
    <div className="dialog-body form-stack">
      {!link && <label>{t('项目')}<select value={id} onChange={event => { setId(event.target.value); setChosen('') }}>
        {!projects.some(item => item.id === id) && <option value={id}>{id ? t('项目已不存在') : t('暂无项目')}</option>}
        {projects.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select></label>}
      {id && !current && <p className="muted" role="status">{t('正在读取项目…')}</p>}
      {current?.error && <p className="error" role="alert">{current.error}</p>}
      {current && !current.error && !project && <p className="muted">{t('原项目已移除。')}</p>}
      {project && !run && <p className="muted">{link ? t('项目中找不到这项任务。') : t('此项目暂无分析记录。')}</p>}
      {project && run && <>
        {!link && <label>{t('任务')}<select value={run.id} onChange={event => setChosen(event.target.value)}>
          {runs.map(item => <option value={item.id} key={item.id}>{dateTime(item.createdAt)} · {item.goal.slice(0, 56)}</option>)}
        </select></label>}
        <RunDetail key={run.id} run={run} results={project.results} openResult={result => {
          close()
          openResult(project.id, result)
        }} openReport={openReport && (run.charts.length > 0 || run.reviews?.length || project.results.some(result => run.resultIds.includes(result.id)))
          ? () => { close(); openReport(project, run) } : undefined}
          retry={!!run.local === local && run.operations?.some(item => item.status !== 'completed') ? () => { close(); retry(project, run) } : undefined}
          retryDisabled={retryDisabled} />
        {!!run.local !== local && run.operations?.some(item => item.status !== 'completed') && <p className="muted">
          {t(run.local ? '在一站式实证分析中选择本机分析后，可重试这项任务。' : '选择 AI 辅助后，可重试这项任务。')}
        </p>}
      </>}
    </div>
  </Modal>
}

function StepList({ steps }: { steps: AgentStep[] }) {
  return <ol className="agent-steps">
    {steps.map((step, index) => <li key={index}>
      <div><strong>{step.label}</strong><span className={step.failed ? 'agent-step-error' : 'muted'}>{step.detail}</span></div>
      {!!step.warnings?.length && <details><summary>{step.warnings.length} 条适用条件或提醒</summary>
        <ul>{step.warnings.map((message, i) => <li key={i}>{message}</li>)}</ul>
      </details>}
    </li>)}
  </ol>
}

function RunDetail({ run, results, openResult, openReport, retry, retryDisabled }: {
  run: AgentRun; results: Result[]; openResult: (id: string) => void; openReport?: () => void; retry?: () => void; retryDisabled: boolean
}) {
  const t = useTranslation()
  const [page, setPage] = useState(0)
  const chartPage = Math.min(page, Math.max(0, run.charts.length - 1))
  const current = run.charts[chartPage]
  const found = run.resultIds.flatMap(id => {
    const result = results.find(item => item.id === id)
    return result ? [result] : []
  })
  return <div className="agent-run-detail">
    <div className="agent-run-heading">
      <strong>{run.goal}</strong>
      <span className="muted">{run.worksheetName} · {run.model} · {numberText(run.sample)} 条 · 工作表版本 {run.revision}</span>
      <span className={run.status === 'completed' ? 'success' : run.status === 'failed' ? 'error' : 'muted'}>{runStatuses[run.status]}</span>
    </div>
    {run.operations?.length ? <ul className="agent-run-outputs" aria-label={t('计划产出')}>
      {run.operations.map(item => <li key={item.id}>
        <strong>{item.required ? '必选 · ' : ''}{labelAgentJob(item.job)}{item.fields?.length ? ' · ' + item.fields.join(' × ') : ''}</strong>
        <span className={item.status === 'failed' ? 'error' : 'muted'}>
          {item.status === 'completed' ? item.detail ?? t('已完成') : item.status === 'failed' ? item.detail ?? t('执行失败') : t('未执行')}
        </span>
      </li>)}
    </ul> : null}
    {(openReport || retry) && <div className="actions wrap">
      {openReport && <button type="button" className="button primary" onClick={openReport}><FileText size={15} />{t('预览报告')}</button>}
      {retry && <button type="button" className="button secondary" disabled={retryDisabled} onClick={retry}>
        <RotateCcw size={15} />{t('重试未完成步骤')}</button>}
    </div>}
    {run.interpretationIssue && <p className="notice">{run.interpretationIssue}</p>}
    {!!run.reviews?.length && <ul className="agent-run-outputs">{run.reviews.map((review, i) =>
      <li key={i}><strong>{t(review.title)}</strong> <span>{review.detail}</span></li>)}</ul>}
    {run.answer && <div className="agent-answer"><AiAnswer text={run.answer} /></div>}
    {found.length > 0 && <ul className="agent-result-links" aria-label={t('本次统计结果')}>
      {found.map(result => <li key={result.id}><button type="button" className="text-button" onClick={() => openResult(result.id)}>
        <CircleCheck size={15} />{methodName(result.settings.method)} · {result.variableNames.join(' × ')}
      </button></li>)}
    </ul>}
    {current && <div className="agent-chart">
      <div className="agent-chart-toolbar">
        <strong><ChartNoAxesCombined size={17} />{current.title}</strong>
        <div className="actions wrap">
          {run.charts.length > 1 && <>
            <button type="button" className="icon-button" aria-label={t('上一幅图')} disabled={chartPage === 0}
              onClick={() => setPage(chartPage - 1)}><ChevronLeft size={16} /></button>
            <span className="muted">{chartPage + 1} / {run.charts.length}</span>
            <button type="button" className="icon-button" aria-label={t('下一幅图')} disabled={chartPage + 1 >= run.charts.length}
              onClick={() => setPage(chartPage + 1)}><ChevronRight size={16} /></button>
          </>}
          <a className="button secondary" href={current.image} download={(current.title.replace(/[<>:"/\\|?*]/g, '_')).slice(0, 85) + '.png'}>
            <Download size={15} />{t('下载图表')}
          </a>
        </div>
      </div>
      <img src={current.image} alt={current.title} />
    </div>}
    {run.steps.length > 0 && <details><summary>执行步骤（{run.steps.length}）</summary><StepList steps={run.steps} /></details>}
  </div>
}
