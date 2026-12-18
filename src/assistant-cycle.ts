import type { AgentStep } from './agent-types'
import type { AgentActivity, AgentRecord } from './agent-workspace'
import type { AiTool } from './ai-tools-api'

export type AgentTool = AiTool & { label: string }
export const agentLimits = { requests: 10, tools: 24, duration: 240_000 }
export type Stage = NonNullable<AgentStep['stage']>
export const stages: Record<Stage, string> = {
  plan: '规划任务', act: '调用工具', observe: '核对结果', repair: '调整步骤', verify: '核对产出',
}

// Keep only user-visible operation names and observations. No reasoning traces,
// credentials, model call arguments, or remote message bodies go into a step.
export function taskCycle(task: AgentRecord, tools: AgentTool[], progress?: (activity: AgentActivity) => void) {
  const index = new Map(tools.map(t => [t.name, t.label]))
  const completed = new Set<string>()
  const failed = new Map<string, { index: number; operation?: string }[]>()
  let actions: string[] = []
  const label = (name: string) => index.get(name) ?? '未授权的工具'
  function emit(text: string, stage: Stage = 'act') {
    progress?.({ label: text, stage, plan: task.plan, steps: task.steps.slice(), requests: task.requests, toolCount: task.toolCount })
  }
  function log(step: AgentStep) {
    const value = { round: task.requests || undefined, stage: step.stage ?? (step.failed ? 'repair' : 'observe'), ...step } as AgentStep
    task.steps.push(value)
    emit(step.label, value.stage)
  }
  function plan(next: string[]) {
    if (next.some(name => !index.has(name) || name === 'plan_steps' || name === 'ask_user')) throw new Error('请选择允许的任务步骤。')
    actions = [...new Set(next)]
    task.plan = actions.map(name => ({ label: label(name), done: completed.has(name) && !failed.has(name) }))
  }
  function performed(name: string, operation?: string) {
    completed.add(name)
    const retries = failed.get(name)
    if (retries) {
      const pending = retries.filter(r => r.operation && r.operation !== operation)
      for (const retry of retries) {
        if (pending.includes(retry)) continue
        task.steps[retry.index] = { ...task.steps[retry.index], recovered: true }
      }
      if (pending.length < retries.length) task.recoveries = (task.recoveries ?? 0) + 1
      if (pending.length) failed.set(name, pending)
      else failed.delete(name)
    }
    if (actions.length) plan(actions)
  }
  function attempt(name: string) {
    if ((task.toolCount ?? 0) >= agentLimits.tools) throw new Error('已达到本轮工具调用上限。')
    task.toolCount = (task.toolCount ?? 0) + 1
    emit(label(name), name === 'plan_steps' ? 'plan' : failed.has(name) ? 'repair' : 'act')
  }
  function failure(name: string, detail: string, operation?: string) {
    failed.set(name, [...failed.get(name) ?? [], { index: task.steps.length, operation }])
    if (actions.length) plan(actions)
    log({ label: label(name), failed: true, detail, stage: 'repair' })
    const next = !index.has(name) ? '只能选择已列出的工具。' :
      name === 'draw_chart' ? '查阅图表类型，核对 x、y 的类型与顺序。' :
      name === 'run_analysis' ? '先检查方法、字段角色及共同有效样本。' :
      name === 'compare_experiments' ? '请用户核对配对数据和主指标，不得更换指标重试。' :
      name === 'plan_steps' ? '仅列出可执行的工具名，不要把文字说明当工具。' :
      '先核对工具定义与已选字段，缺少必要信息时单独调用 ask_user。'
    return { error: detail, next }
  }
  function skip(name: string, detail: string) {
    plan(actions.filter(item => item !== name))
    log({ label: '跳过无关步骤', detail, stage: 'repair' })
    return { skipped: true, reason: detail }
  }
  function adjusted(detail: string) {
    task.recoveries = (task.recoveries ?? 0) + 1
    log({ label: '调整字段顺序', detail, stage: 'repair', recovered: true })
  }
  function outstanding(required: Set<string>) {
    // Looking up a field or a template is optional once the actual artifact
    // exists. Never spend an extra model turn on an unused reference lookup.
    const produced = completed.has('run_analysis') || completed.has('draw_chart') || completed.has('compare_experiments') ||
      completed.has('profile_fields') || completed.has('trace_sample')
    const optional = new Set(['find_fields', 'list_analysis_methods', 'list_chart_templates', 'verify_outputs', 'inspect_worksheet', 'check_sample', 'check_analysis', 'prepare_report', 'read_result_table', 'compare_table_rows', 'rank_table_rows'])
    // The plan is advisory. Once a result exists, a tentative extra audit
    // or plot cannot by itself create new work the user did not ask for.
    const missing = [...required, ...actions.filter(name => !produced && !optional.has(name))]
      .filter(name => !completed.has(name))
    const outputs = ['run_analysis', 'draw_chart', 'reuse_output', 'compare_experiments', 'review_improvement', 'review_design', 'compare_correlations', 'trace_sample', 'profile_fields']
    return [...new Set([...missing, ...[...failed.keys()].filter(key => index.has(key) && outputs.includes(key))])]
  }
  function status(required: Set<string>) {
    return { completed: [...completed].filter(name => name !== 'plan_steps'), pending: outstanding(required),
      remainingTools: agentLimits.tools - (task.toolCount ?? 0), remainingRequests: agentLimits.requests - task.requests }
  }
  const extend = (next: string[]) => plan([...actions, ...next])
  return { emit, log, plan, extend, attempted: attempt, performed, failure, skip, adjusted, outstanding, status, label }
}

// Prevent key order alone from evading the repeat guard. Accepted arguments
// have one object level and arrays of strings.
export function callFingerprint(name: string, input: unknown) {
  const args = input && typeof input === 'object' && !Array.isArray(input)
    ? Object.entries(input).sort(([a], [b]) => a.localeCompare(b)) : input
  const key = JSON.stringify([name, args])
  if (key.length > 8000) throw new Error('工具请求过长，任务已暂停。')
  return key
}
