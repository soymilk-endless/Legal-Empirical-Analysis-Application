import { type AgentJob, type AgentReview, type AgentRun, type AgentStep } from './agent-types'
import { agentJobFieldIds, executeAgent, inspectAgentJob, labelAgentJob, modelFields, summaryForModel,
  type AgentScope, type Execution } from './agent-research'
import { type AgentCitation, type GroupFact, resultFinding } from './agent-evidence'
import { agentPlanLimits } from './report-workflow'
import { makeId, sampleRecords, type Dataset, type Project, type Result, type Variable } from './research'
import { projectWorksheets, worksheetName } from './project-worksheets'
import type { Checkpoint } from './assistant-resume'
import type { PairSetup } from './lab/pair-data'
import type { RoleChoice } from './agent-analysis-intent'
import type { MissingTreatment } from './report-data-review'
import { prepareCopy } from './assistant-treatment'

export type AgentBinding = {
  projectId: string; worksheetId: string; scope: 'filtered' | 'all'; revision: number; stamp: string
  projectName: string; sheetName: string; sample: number; total: number; synthetic?: boolean; contentHash?: string
}
export type AgentWorkspace = { binding: AgentBinding; scope: AgentScope; saved: Result[] }
export type TaskPhase = { label: string; done: boolean }
export type AgentRecord = {
  id: string; createdAt: string; status: AgentRun['status'] | 'question'; binding?: AgentBinding
  parentId?: string; engineId?: string; clarification?: 'fields' | 'sheet' | 'audit' | 'metric' | 'independence'
  reviews?: AgentReview[]; toolCount?: number; recoveries?: number
  treatments?: MissingTreatment[]
  selected?: Pick<Variable,'id'|'type'>[]
  checkpoint?: Checkpoint; resumed?: number; experiment?: PairSetup; roleChoice?: RoleChoice; designStamp?: string
  designProject?: Pick<Project, 'id' | 'name'>
  goal: string; local: boolean; context: string; model: string; requests: number; steps: AgentStep[]
  plan?: TaskPhase[]; audit?: boolean; citations: AgentCitation[]; findings: AgentStep[]; jobs: AgentJob[]; charts: number
}
export type TaskResult = { task: AgentRecord; answer: string; product?: Execution }
export type AgentActivity = { label: string; plan?: TaskPhase[]; steps: AgentStep[]; requests: number; stage?: AgentStep['stage']; toolCount?: number }
export type Target = Pick<AgentBinding, 'projectId' | 'worksheetId' | 'scope'>
export const staleTask = '工作表或样本规则已变化，请重新运行任务。'

export async function fingerprint(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('')
}

// Restores and external edits may preserve both a worksheet ID and a revision.
// Hash the selected values in schema order in bounded batches. The digest only
// lives in the local conversation, never in a model request or exported file.
async function sampleHash(data: Dataset, selection: ReturnType<typeof sampleRecords>, signal?: AbortSignal) {
  const chunks: string[] = []
  const ids = data.variables.map(v => v.id)
  for (let i = 0; i < selection.included.length; i += 256) {
    signal?.throwIfAborted()
    const rows = selection.included.slice(i, i + 256).map(row => [row.row, ...ids.map(id => row.values[id] ?? null)])
    chunks.push(await fingerprint(rows))
  }
  signal?.throwIfAborted()
  return fingerprint([data.unit, !!data.synthetic, selection.steps.map(s => s.count), chunks])
}

export function sameAgentScope(recorded?: AgentBinding, current?: AgentBinding) {
  // Older conversations predate contentHash. Their archived previews retain
  // the metadata check but cannot be used to resume a new model exchange.
  return !!recorded && !!current && recorded.stamp === current.stamp &&
    (recorded.contentHash === undefined || recorded.contentHash === current.contentHash)
}

// Scope is always chosen by the user. A model cannot supply a path, project ID,
// sheet ID, filter expression, revision, or previously saved result identifier.
export async function bindAgent(project: Project | undefined, target: Target, signal?: AbortSignal): Promise<AgentWorkspace> {
  signal?.throwIfAborted()
  if (!project || project.id !== target.projectId) throw new Error('原项目已移除，请选择其他项目。')
  const sheets = projectWorksheets(project)
  const index = sheets.findIndex(item => item.dataset.id === target.worksheetId)
  if (index < 0) throw new Error(staleTask)
  const sheet = sheets[index]
  const data = sheet.dataset
  const revision = data.revision ?? 0
  const rules = target.scope === 'filtered' ? sheet.rules : []
  const selection = sampleRecords(data, rules)
  const sample = selection.included.length
  const contentHash = await sampleHash(data, selection, signal)
  const stamp = await fingerprint([project.id, data.id, revision, data.records.length, data.variables, target.scope, rules])
  const sheetName = worksheetName(data, index)
  const binding: AgentBinding = { projectId: project.id, worksheetId: data.id, scope: target.scope, revision, stamp, contentHash,
    projectName: project.name, sheetName, sample, total: data.records.length, synthetic: data.synthetic }
  const saved = project.results.filter(row => row.dataId === data.id && (row.dataRevision ?? 0) === revision &&
    !row.preparation?.length && (row.ruleSnapshot ? JSON.stringify(row.ruleSnapshot) === JSON.stringify(rules) :
      !rules.length && !row.rules.length) && row.eligible === sample)
  return { binding, scope: { data, rules, scope: target.scope, worksheetName: sheetName }, saved }
}

export function describeOutput(result: Result, scope: AgentScope, sample: AgentScope['data']['records']) {
  const fields = modelFields(scope.data)
  const keys = new Map([...fields].map(([key, field]) => [field.id, key]))
  const roles = agentJobFieldIds({ kind: 'analysis', settings: result.settings }).filter(Boolean).map(id => keys.get(id))
  // The caller never sends this result object, column values, chart data or traces.
  const summary = summaryForModel(result, fields, sample)
  return { ...summary, fields: roles }
}

function verifyResult(result: Result, binding: AgentBinding) {
  if (result.dataId !== binding.worksheetId || (result.dataRevision ?? 0) !== binding.revision ||
    result.eligible !== binding.sample || result.included.length + result.missing !== result.eligible ||
    result.missing < 0 || result.included.length > binding.sample) throw new Error('统计结果与当前样本口径不一致。')
  if (result.detail.kind === 'crosstab' && (result.detail.series.some(row => row.total !== row.counts.reduce((a,b) => a+b,0)) ||
      result.detail.series.reduce((n, row) => n + row.total, 0) !== result.included.length)) {
    throw new Error('交叉表的行合计与样本量不一致。')
  }
}

function planKey(job: AgentJob) {
  return job.kind === 'analysis' ? JSON.stringify([job.kind, job.settings.method, job.settings.outcome, job.settings.group,
    job.settings.extra ?? [], job.settings.testValue, job.settings.event]) : JSON.stringify([job.kind, job.chart, job.x, job.y])
}

export function agentBench(workspace: AgentWorkspace, signal: AbortSignal) {
  const { scope, binding } = workspace
  const { included, steps } = sampleRecords(scope.data, scope.rules)
  const sample = scope.preparedRows ?? included
  const filterCounts = steps.map(step => ({ excluded: step.excluded.length, count: step.count }))
  const saved = new Map<string, { output: unknown; detail: string; warnings?: string[]; finding?: AgentStep }>()
  let product: Execution | undefined
  let grouped: GroupFact[] = []
  const jobs: AgentJob[] = []
  async function perform(job: AgentJob) {
    signal.throwIfAborted()
    const key = planKey(job)
    const previous = saved.get(key)
    if (previous) return { ...previous, reused: true }
    if (jobs.filter(prev => prev.kind === job.kind).length >= agentPlanLimits[job.kind]) throw new Error('这次任务的统计或图表数量已达上限。')
    const check = inspectAgentJob(job, scope.data, sample)
    if (check.issues.length) throw new Error(check.issues.join(' '))
    if (!check.included) throw new Error('所选字段没有共同有效样本。请检查缺失情况。')
    if ((product?.run.charts.length ?? 0) + check.figures > agentPlanLimits.chart) throw new Error('分组后的图表数量超出上限，请改用表格。')
    const part = await executeAgent(undefined, '', '', { ...scope, preparedRows: sample }, [{ id: makeId(), job, status: 'pending' }],
      signal, () => {}, () => {})
    signal.throwIfAborted()
    const step = part.run.steps[0]
    if (!step || step.failed || part.run.status !== 'completed') throw new Error(step?.detail || '本机计算未完成。')
    const result = part.results[0]
    if (result) verifyResult(result, binding)
    if (job.kind === 'analysis' && !result || job.kind === 'chart' && (!part.run.charts.length ||
      part.run.charts.some(chart => chart.included > binding.sample || chart.included < 1))) throw new Error('产出与工作表范围不一致。')
    const label = labelAgentJob(job)
    const summary = result ? describeOutput(result, scope, sample) : undefined
    if (summary?.method === 'grouped') {
      const table = summary.tables?.find(t => t.title === '分组描述')
      grouped = table?.rows.flatMap(([alias, count, mean]) => typeof alias === 'string' && typeof count === 'number'
        ? [{ alias, count, mean: typeof mean === 'number' ? mean : undefined }] : []) ?? []
    }
    const item = { output: summary ?? { figures: part.run.charts.length, included: check.included },
      detail: step.detail, warnings: step.warnings,
      finding: result ? resultFinding(result, grouped) : { label, detail: step.detail } }
    if (!product) product = part
    else {
      product.results.push(...part.results)
      product.run.resultIds.push(...part.run.resultIds)
      product.run.charts.push(...part.run.charts)
      product.run.operations!.push(...part.run.operations!)
      product.run.steps.push(step)
    }
    jobs.push(job)
    saved.set(key, item)
    return { ...item, reused: false }
  }
  async function finish(reviews?: AgentReview[]) {
    if (reviews?.length && !product) {
      // Only assemble previously observed summaries here. No further method or
      // model is invoked after cancellation.
      product = await executeAgent(undefined, '', '', { ...scope, preparedRows: sample }, [], signal, () => {}, () => {})
    }
    if (product && reviews?.length) product.run.reviews = reviews
    return product
  }
  return { perform, sample, jobs, filterCounts, output: () => product, groups: () => grouped, finish }
}

// Conversation storage contains a small reproducible recipe, not a second copy
// of source rows, identifiers, chart images, or result traces. Saving uses a
// stable attempt ID so a retried write cannot duplicate a set of results.
export function tagProduct(product: Execution, task: AgentRecord, prompt: string, answer: string) {
  Object.assign(product.run, {
    assistant: { fields: task.selected }, id: task.id, attemptId: task.id, createdAt: task.createdAt, model: task.model,
    local: task.local, goal: task.goal || prompt, answer: !task.local && task.status === 'completed' ? answer : '',
    interpretationIssue: task.status === 'completed' ? undefined : '本轮任务未全部完成。报告只列出已经核对的统计和图表。',
    status: task.status === 'completed' ? 'completed' : 'partial', steps: task.steps,
  })
  return product
}

export async function replayTask(workspace: AgentWorkspace, task: AgentRecord, prompt: string, answer: string, signal: AbortSignal) {
  if (!sameAgentScope(task.binding, workspace.binding)) throw new Error(staleTask)
  const bench = agentBench(task.treatments?.length ? prepareCopy(workspace, task.treatments) : workspace, signal)
  for (const job of task.jobs) await bench.perform(job)
  const product = await bench.finish(task.reviews)
  if (!product || product.run.charts.length !== task.charts || bench.jobs.length !== task.jobs.length) throw new Error(staleTask)
  return tagProduct(product, task, prompt, answer)
}
