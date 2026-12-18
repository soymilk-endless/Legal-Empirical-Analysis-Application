import { settingsForMethod } from './analysis-methods'
import { agentChartFields } from './agent-chart'
import type { AgentJob } from './agent-types'
import { shareChartCount } from './agent-proportions'
import { completeCases, validValue } from './research'
import type { Dataset, RecordRow, Variable } from './research'
import { agentPlanLimits, assembleWorkflow } from './report-workflow'
import type { ReportNode, SuggestedJob } from './report-workflow'

const normalized = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')

// Match column labels, including a label before a unit, without classifying
// the text of the question or using any case values as search terms.
export function mention(question: string, variable: Variable) {
  const label = normalized(variable.name)
  const short = label.replace(/\([^()]+\)$/u, '').replace(/分类$/u, '')
  const pos = question.indexOf(label)
  return pos >= 0 && label ? pos : short.length >= 2 ? question.indexOf(short) : -1
}

export function usable(field: Variable, sample: RecordRow[]) {
  if (field.type === 'number') return sample.some(row => validValue(row.values[field.id], field))
  // Don't turn long free text or high-cardinality labels into a default frequency table.
  const values = new Set<string>()
  for (const row of sample) {
    const value = row.values[field.id]
    if (!validValue(value, field)) continue
    if (String(value).length > 60) return false
    values.add(String(value))
    if (values.size > 20) return false
  }
  return values.size > 0
}

function overview(variables: Variable[], named: Set<Variable>, sample: RecordRow[], availableCharts: number): SuggestedJob[] {
  const first = variables.find(field => usable(field, sample))
  if (!first) return [{ job: { kind: 'analysis', settings: { method: 'missing', outcome: variables[0].id,
    group: '', extra: variables.slice(1, 40).map(v => v.id) } } }]
  const second = named.has(first) && variables.find(field => field !== first && named.has(field) &&
    (first.type === 'category' || field.type === 'category') && usable(field, sample) &&
    sample.some(row => validValue(row.values[first.id], first) && validValue(row.values[field.id], field)))
  if (second && first.type === 'category' && second.type === 'category') {
    const jobs: SuggestedJob[] = [
      { job: { kind: 'analysis', settings: { method: 'crosstab', outcome: second.id, group: first.id } } },
    ]
    // Keep the complete table when the comparison would need more figures
    // than the plan can hold. Do not replace a group comparison with totals.
    if (shareChartCount(completeCases(sample, [first, second]), second, first) <= availableCharts) {
      jobs.push({ job: { kind: 'chart', chart: 'grouped_share', x: second.id, y: first.id } })
    }
    return jobs
  }
  if (second) {
    const [value, group] = first.type === 'number' ? [first, second] : [second, first]
    return [
      { job: { kind: 'analysis', settings: { method: 'grouped', outcome: value.id, group: group.id } } },
      { job: { kind: 'chart', chart: 'grouped_box', x: value.id, y: group.id } },
    ]
  }
  const numeric = first.type === 'number'
  return [
    { job: { kind: 'analysis', settings: { method: numeric ? 'describe' : 'frequencies', outcome: first.id, group: '' } } },
    { job: { kind: 'chart', chart: numeric ? 'histogram' : 'bar', x: first.id } },
  ]
}

function assignFields(job: AgentJob, data: Dataset): AgentJob {
  if (job.kind === 'chart') {
    const roles = agentChartFields(job.chart)
    const x = data.variables.find(field => field.type === roles.x)?.id ?? ''
    const y = roles.y ? data.variables.find(field => field.type === roles.y && field.id !== x)?.id : undefined
    return { ...job, x, y }
  }
  const settings = settingsForMethod(data, job.settings.method, job.settings)
  if (settings.method === 'missing') settings.extra = data.variables.filter(v => v.id !== settings.outcome).slice(0, 39).map(v => v.id)
  return { kind: 'analysis', settings }
}

export function localReportPlan(nodes: ReportNode[], goal: string, data: Dataset, sample: RecordRow[]): SuggestedJob[] {
  const question = normalized(goal)
  const entries = data.variables.filter(field => field.type !== 'identifier').map(field => ({ field, index: mention(question, field) }))
  if (!entries.length) throw new Error('当前工作表只有编号。请先在变量视图设置可分析的数值或分类变量。')
  const mentioned = entries.filter(item => item.index >= 0).sort((a, b) => a.index - b.index).map(item => item.field)
  const variables = [...mentioned, ...entries.filter(item => item.index < 0).map(item => item.field)]
  const sorted = { ...data, variables }
  const otherCharts = nodes.filter(node => node.kind === 'chart' && node.chart !== 'grouped_share').length
  const automatic = nodes.some(node => node.kind === 'automatic')
    ? overview(variables, new Set(mentioned), sample, agentPlanLimits.chart - otherCharts) : []
  // Reserve explicit nodes first. If they already cover an overview item, reuse
  // its field choices in place instead of repeating that analysis or chart.
  return assembleWorkflow(nodes, automatic).map(item => {
    if (!item.required || (item.job.kind === 'chart' ? item.job.x : item.job.settings.outcome)) return item
    return { ...item, job: assignFields(item.job, sorted) }
  })
}
