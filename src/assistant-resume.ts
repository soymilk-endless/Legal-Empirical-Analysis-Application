import { sameAgentScope, type AgentRecord, type AgentWorkspace } from './agent-workspace'
import type { AiTurn } from './ai-conversations'
import type { AiProfile } from './ai-models'
import type { AgentJob } from './agent-types'
import type { PairSetup } from './lab/pair-data'
import { agentJobFieldIds } from './agent-research'
import { agentLimits } from './assistant-cycle'

// Store the minimum data needed to recompute a result. Neither the transcript
// nor any stored table is trusted as input to a resumed model exchange.
export type ReviewRecipe =
  | { name: 'audit_data' | 'review_improvement' | 'review_design' }
  | { name: 'profile_fields' | 'trace_sample'; fields?: string[] }
  | { name: 'compare_correlations'; x: string; y: string }
  | { name: 'compare_experiments'; metric: string; k?: number }
export type Checkpoint = { reviews: ReviewRecipe[]; pending: string[] }

export function recordReview(list: ReviewRecipe[], name: string, input: Record<string, unknown>, setup?: PairSetup) {
  let recipe: ReviewRecipe | undefined
  if (name === 'audit_data' || name === 'review_improvement' || name === 'review_design') recipe = { name }
  if (name === 'trace_sample' || name === 'profile_fields') {
    recipe = Array.isArray(input.fields) ? { name, fields: input.fields.map(String) } : { name }
  }
  if (name === 'compare_correlations') recipe = { name, x: String(input.x), y: String(input.y) }
  if (name === 'compare_experiments' && setup) {
    recipe = setup.track === 'search' ? { name, metric: setup.metric, k: setup.k } : { name, metric: setup.metric }
  }
  if (recipe && !list.some(prior => JSON.stringify(prior) === JSON.stringify(recipe))) list.push(recipe)
}

export function resumable(turn: AiTurn | undefined, profile: AiProfile | undefined, workspace: AgentWorkspace | undefined,
  context: string, goal: string, designId?: string) {
  const old = turn?.task
  const sameSource = designId ? old?.designProject?.id === designId && old.designStamp && !old.jobs.length :
    old?.binding?.contentHash && sameAgentScope(old.binding, workspace?.binding)
  if (!profile || !old || !old.checkpoint || old.local || !['partial','stopped','failed'].includes(old.status) ||
      !sameSource || old.engineId !== profile.id || old.context !== context ||
      old.goal.trim() !== goal.trim()) {
    throw new Error('续做需要相同的模型、工作表、样本和任务目标。请重新核对后开始。')
  }
  if (old.jobs.length + old.checkpoint.reviews.length > agentLimits.tools) throw new Error('待核对的项目过多，请拆分任务。')
  return { id: turn.id, task: old, checkpoint: old.checkpoint }
}

// Roles are the public worksheet keys, never internal column IDs, labels,
// Logistic event text or an image. Drop invalid or superseded references.
export function outputDescriptor(job: AgentJob, keys: Map<string, string>, index: number) {
  const id = (value?: string) => value ? keys.get(value) : undefined
  const roles = job.kind === 'chart' ? { x: id(job.x), y: id(job.y) } :
    { outcome: id(job.settings.outcome), group: id(job.settings.group), extra: job.settings.extra?.map(id) }
  const fields = agentJobFieldIds(job).filter(Boolean).map(id)
  if (!fields.length || fields.some(v => !v)) throw new Error('原任务的字段不再可用，请重新选表。')
  return { index: index + 1, type: job.kind === 'chart' ? job.chart : job.settings.method, fields, roles }
}

export function checkpointFor(task: AgentRecord, reviews: ReviewRecipe[], pending: string[]): Checkpoint | undefined {
  if (task.local || !task.binding && !task.designStamp || !['partial','stopped','failed'].includes(task.status) ||
      !task.jobs.length && !reviews.length) return
  return { reviews, pending }
}
