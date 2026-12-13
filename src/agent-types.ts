import type { AgentChartType } from './agent-chart'
import type { Rule, Settings } from './research'

export type AgentStep = { label: string; detail: string; failed?: boolean; warnings?: string[] }
export type AgentChart = { id: string; title: string; image: string; included: number }
export type AgentJob = { kind: 'analysis'; settings: Settings } |
  { kind: 'chart'; chart: AgentChartType; x: string; y?: string }
export type AgentOperation = {
  id: string; job: AgentJob; status: 'pending' | 'completed' | 'failed'; detail?: string; fields?: string[]; rationale?: string
}
export type AgentRun = {
  id: string
  createdAt: string
  worksheetId: string
  worksheetName: string
  revision: number
  dataSource?: { name: string; unit: string; population: number; filters: string[] }
  scope: 'filtered' | 'all'
  sample: number
  goal: string
  model: string
  answer: string
  status: 'completed' | 'partial' | 'stopped' | 'failed'
  attempt?: number
  attemptId?: string
  operations?: AgentOperation[]
  rules?: Rule[]
  interpretationIssue?: string
  steps: AgentStep[]
  resultIds: string[]
  charts: AgentChart[]
}
