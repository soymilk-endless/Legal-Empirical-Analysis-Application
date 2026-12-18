import type { AnalysisMethod } from './analysis-methods'
import type { AgentChartType } from './agent-chart'
import type { AgentJob, AgentOperation } from './agent-types'

export const tableMethods = {
  describe: '描述统计表', frequencies: '频数与比例表', crosstab: '交叉表',
  grouped: '分组描述表', missing: '缺失值概况表', matrix: '相关矩阵表',
} as const satisfies Partial<Record<AnalysisMethod, string>>

export type ReportNode =
  | { id: string; kind: 'automatic' }
  | { id: string; kind: 'analysis'; method: AnalysisMethod }
  | { id: string; kind: 'table'; method: keyof typeof tableMethods }
  | { id: string; kind: 'chart'; chart: AgentChartType }

type RequiredNode = Exclude<ReportNode, { kind: 'automatic' }>
export type SuggestedJob = Pick<AgentOperation, 'job' | 'rationale' | 'required'> & { node?: string }
export const agentPlanLimits = { analysis: 8, chart: 6 }
const nodeAlias = (index: number) => 'n' + (index + 1)

export function workflowForModel(nodes: ReportNode[]) {
  return nodes.map((node, index) => {
    const { id: _id, ...instruction } = node
    return { node: nodeAlias(index), ...instruction }
  })
}

function requiredJob(node: RequiredNode): AgentJob {
  if (node.kind === 'chart') return { kind: 'chart', chart: node.chart, x: '' }
  return { kind: 'analysis', settings: { method: node.method, outcome: '', group: '' } }
}

function matchesNode(job: AgentJob, node: RequiredNode) {
  if (node.kind === 'chart') return job.kind === 'chart' && job.chart === node.chart
  return job.kind === 'analysis' && job.settings.method === node.method
}

export function assembleWorkflow(nodes: ReportNode[], suggestions: SuggestedJob[]): SuggestedJob[] {
  const assigned = new Set<SuggestedJob>()
  const reserved = nodes.map((node, index): SuggestedJob[] => {
    if (node.kind === 'automatic') return []
    const matching = (item: SuggestedJob) => !assigned.has(item) && matchesNode(item.job, node)
    const suggestion = suggestions.find(item => item.node === nodeAlias(index) && matching(item)) ??
      suggestions.find(item => !item.node && matching(item))
    if (suggestion) assigned.add(suggestion)
    return [{ job: suggestion?.job ?? requiredJob(node), rationale: suggestion?.rationale, required: node.kind }]
  })
  const available = { ...agentPlanLimits }
  for (const [job] of reserved) {
    if (job) available[job.job.kind]--
  }
  return nodes.flatMap((node, index) => {
    if (node.kind !== 'automatic') return reserved[index]
    return suggestions.filter(item => {
      if (assigned.has(item) || item.node && item.node !== nodeAlias(index) || available[item.job.kind] <= 0) return false
      available[item.job.kind]--
      assigned.add(item)
      return true
    })
  })
}
