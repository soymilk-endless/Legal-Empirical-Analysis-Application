import Papa from 'papaparse'
import type { AnalysisTable } from '../research'
import type { Protocol } from './protocol'
import { metrics } from './topics'

export type Development = {
  factor: string; levels: string[]; rival: string; probe: string
  risk: string; ceiling: string; cost: string; budget: string; tolerance: string
  input: string; source: string; confirmed: boolean
}

export function developmentFor(plan: Protocol): Development {
  return { factor: plan.treatment, levels: ['', ''], rival: '', probe: '', risk: '', ceiling: '',
    cost: '', budget: '', tolerance: '0', input: '', source: '', confirmed: false }
}

export const runColumns = ['组别', '轮次', '主指标', '风险率', '成本']
const codes = (dev: Development) => ['A', ...dev.levels.map((_, i) => 'B' + (i + 1))]
export function runTemplate(dev: Development) {
  return [runColumns, ...['1', '2', '3'].flatMap(batch => codes(dev).map(code => [code, batch, '', '', '']))]
}

type Run = { metric: number; risk: number; cost: number }
type Candidate = {
  code: string; label: string; score: number; gain: number; worst: number; best: number
  averageCost: number; peakCost: number; peakRisk: number; reasons: string[]
}
export type Decision = { rows: Candidate[]; winner?: Candidate; count: number }
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
const eps = 1e-9

function numeric(value: string, name: string, max = 100) {
  const n = Number(value)
  if (!/^(?:[0-9]+\.?[0-9]*|\.[0-9]+)$/u.test(value.trim()) || !Number.isFinite(n) || n > max) {
    throw new Error(name + (max === 100 ? '应为 0 到 100 的数值。' : '应为非负数值。'))
  }
  return n
}

export function developmentDecision(plan: Protocol, dev: Development): Decision {
  if (![dev.factor, dev.cost, dev.risk, dev.rival, dev.probe].every(v => v.trim())) throw new Error('请补全优化因素、风险、成本和排除其他解释的对照。')
  const names = dev.levels.map(v => v.trim().replace(/\s+/gu, '').toLowerCase())
  if (dev.levels.length < 2 || dev.levels.length > 8 || names.includes('') || new Set(names).size !== names.length) {
    throw new Error('请填写 2 到 8 个有区别的候选条件。')
  }
  const ceiling = numeric(dev.ceiling, '风险上限')
  const budget = numeric(dev.budget, '预算上限', Number.MAX_SAFE_INTEGER)
  const tolerance = numeric(dev.tolerance, '近似持平范围')
  if (budget <= 0) throw new Error('预算上限须大于零。')
  if (!(plan.threshold > 0 && plan.threshold <= 100)) throw new Error('请先设置有效的最小改进幅度。')
  const text = dev.input.trim()
  if (text.length > 500_000) throw new Error('开发记录超过 50 万字符。请只粘贴每轮汇总。')
  const parsed = Papa.parse<string[]>(text, { delimiter: text.split(/\r?\n/u, 1)[0].includes('\t') ? '\t' : ',', skipEmptyLines: 'greedy' })
  const [header, ...rows] = parsed.data
  if (parsed.errors.length || !header || header.length !== runColumns.length || header.some((v, i) => v.trim() !== runColumns[i])) {
    throw new Error('请按模板填写组别、轮次、主指标、风险率和成本。')
  }
  if (!rows.length || rows.length > 9000) throw new Error('请粘贴 1 至 9,000 条开发集运行记录。')
  const groups = codes(dev)
  const batches = new Map<string, Map<string, Run>>()
  for (const [i, row] of rows.entries()) {
    const [code, batch, score, risk, cost] = row.map(v => v.trim())
    const where = '第 ' + (i + 1) + ' 条记录的'
    if (row.length !== 5 || !groups.includes(code) || !batch || batch.length > 100) throw new Error(where + '列数、组别或轮次无效。')
    const entries = batches.get(batch) ?? new Map<string, Run>()
    if (entries.has(code)) throw new Error(where + '组别与轮次重复。')
    entries.set(code, { metric: numeric(score, where + '主指标'), risk: numeric(risk, where + '风险率'),
      cost: numeric(cost, where + '成本', Number.MAX_SAFE_INTEGER) })
    batches.set(batch, entries)
  }
  for (const [batch, entries] of batches) if (entries.size !== groups.length) {
    throw new Error('轮次 ' + batch + ' 缺少 ' + groups.filter(id => !entries.has(id)).join('、') + '。每一轮都要运行基线和全部候选。')
  }
  const sign = metrics[plan.metric].higher ? 1 : -1
  const evaluations: Candidate[] = groups.map((code, i) => {
    const runs = [...batches.values()].map(entries => entries.get(code)!)
    const gains = [...batches.values()].map(entries => sign * (entries.get(code)!.metric - entries.get('A')!.metric))
    const peakRisk = Math.max(...runs.map(r => r.risk))
    const costs = runs.map(r => r.cost)
    const peakCost = Math.max(...costs)
    const gain = mean(gains)
    const reasons: string[] = []
    if (peakRisk > ceiling + eps) reasons.push('超风险上限')
    if (peakCost > budget + eps) reasons.push('超预算')
    if (i && gain + eps < plan.threshold) reasons.push('增益未达标')
    return { code, label: i ? dev.levels[i - 1] : '基线', gain, score: mean(runs.map(r => r.metric)),
      worst: Math.min(...gains), best: Math.max(...gains), averageCost: mean(costs), peakCost, peakRisk, reasons }
  })
  if (evaluations[0].peakCost > budget + eps) throw new Error('基线超过共同预算。请先在预算内重跑基线。')
  const feasible = evaluations.slice(1).filter(row => !row.reasons.length)
  const best = Math.max(...feasible.map(row => row.gain))
  const winner = feasible.filter(row => row.gain + tolerance + eps >= best)
    .sort((a, b) => a.averageCost - b.averageCost || b.gain - a.gain || a.code.localeCompare(b.code))[0]
  return { rows: evaluations, winner, count: batches.size }
}

export function decisionTable(decision: Decision): AnalysisTable {
  const f = (n: number) => n.toFixed(2)
  return { title: '开发集择优记录', columns: ['组别', '主指标均值', '平均增益', '增益范围', '最高风险率', '平均成本', '最高成本', '判定'],
    rows: decision.rows.map(row => [row.code, f(row.score), f(row.gain), f(row.worst) + ' 至 ' + f(row.best),
      f(row.peakRisk) + '%', f(row.averageCost), f(row.peakCost),
      row.reasons.join('、') || (row.code === 'A' ? '参照' : row === decision.winner ? '入选' : '备选')]) }
}

export function decisionRule(dev: Development, threshold: number) {
  return '每轮的' + dev.risk + '不超过 ' + (dev.ceiling.trim() || '【待填】') + '%，' + dev.cost +
    '不超过 ' + (dev.budget.trim() || '【待填】') + '。先排除任一轮越限或平均增益低于 ' + threshold +
    ' 个百分点的候选。在距最优增益 ' + (dev.tolerance.trim() || '【待填】') + ' 个百分点以内，优先选平均成本最低者，仍相同则按增益、组别编号排序。'
}

export function confirmedDecision(plan: Protocol, dev?: Development) {
  if (!dev?.confirmed || !dev.source.trim()) return
  try { return developmentDecision(plan, dev) } catch { return }
}
