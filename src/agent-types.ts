import type { AgentChartType } from './agent-chart'
import type { AnalysisTable, Rule, Settings } from './research'
import type { DataReviewCounts, MissingTreatment, TreatmentEffect } from './report-data-review'
import type { ReportNode } from './report-workflow'

export type AgentStep = {
  label: string; detail: string; failed?: boolean; warnings?: string[]
  round?: number; stage?: 'plan' | 'act' | 'observe' | 'repair' | 'verify'; recovered?: boolean
}
export type AgentReview = { title: string; detail: string; note?: string; table: AnalysisTable }
export type AgentChart = { id: string; title: string; image: string; included: number
  vector?: import('./report-vector').ReportVector; reading?: string; note?: string }
export type AgentJob = { kind: 'analysis'; settings: Settings } |
  { kind: 'chart'; chart: AgentChartType; x: string; y?: string }
export type AgentOperation = {
  id: string; job: AgentJob; status: 'pending' | 'completed' | 'failed'; detail?: string; fields?: string[]; rationale?: string
  required?: 'analysis' | 'table' | 'chart'
}
export type ReportPreparation = { review: DataReviewCounts; treatments: MissingTreatment[]; changes: TreatmentEffect[] }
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
  local?: boolean
  synthetic?: boolean
  answer: string
  status: 'completed' | 'partial' | 'stopped' | 'failed'
  attempt?: number
  attemptId?: string
  assistant?: { fields?: Pick<import('./research').Variable, 'id'|'type'>[] }
  operations?: AgentOperation[]
  workflow?: ReportNode[]
  preparation?: ReportPreparation
  rules?: Rule[]
  interpretationIssue?: string
  steps: AgentStep[]
  resultIds: string[]
  charts: AgentChart[]
  reviews?: AgentReview[]
}
