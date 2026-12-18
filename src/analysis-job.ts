import { workerTask, type TaskReply } from './worker-task'
import type { Dataset, Result, Rule, Settings } from './research'
import { methods, type MethodSpec } from './analysis-methods'

export type AnalysisInput = { data: Dataset; rules: Rule[]; settings: Settings }
export type AnalysisReply = TaskReply<Result>

// Project only the selected roles, filter inputs and original trace column.
// Keep original row numbers and order so the worker returns navigable results.
export function analysisInput(data: Dataset, rules: Rule[], settings: Settings): AnalysisInput {
  const spec: MethodSpec = methods[settings.method]
  const ids = new Set([settings.outcome, ...rules.map(r => r.variable)])
  const identifier = data.variables.find(v => v.type === 'identifier')
  if (identifier) ids.add(identifier.id)
  if (spec.second) ids.add(settings.group)
  if (spec.multiple) for (const key of settings.extra ?? []) ids.add(key)
  const variables = data.variables.filter(v => ids.has(v.id))
  const records = variables.length === data.variables.length ? data.records : data.records.map(({ row, values }) => {
    const selected: typeof values = Object.create(null)
    for (const variable of variables) selected[variable.id] = values[variable.id] ?? null
    return { row, values: selected }
  })
  const { id, revision, source, alias, unit, synthetic } = data
  return { data: { id, revision, source, alias, unit, synthetic, variables, records }, rules, settings }
}

export async function analyzeLocally(data: Dataset, rules: Rule[], settings: Settings, signal: AbortSignal): Promise<Result> {
  signal.throwIfAborted()
  const calculate = async () => {
    const { runAnalysis } = await import('./statistical-analysis')
    signal.throwIfAborted()
    return runAnalysis(data, rules, settings)
  }
  return workerTask(() => new Worker(new URL('./statistics.worker.ts', import.meta.url), { type: 'module' }),
    () => analysisInput(data, rules, settings), calculate, signal)
}
