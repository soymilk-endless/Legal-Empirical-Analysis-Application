import type { AnalysisTable } from '../research'
import type { Paper } from './protocol'

export type PrecisionPlan = {
  groups: string; se: string; gain: string; target: '80' | '90'; loss: string
  available: string; basis: string
}

const critical = 1.959963984540054
const powerZ = { '80': .8416212335729143, '90': 1.2815515655446004 }

export function blankPrecision(): PrecisionPlan {
  return { groups: '', se: '', gain: '', target: '80', loss: '0', available: '', basis: '' }
}

export function pilotFromPaper(paper: Paper) {
  const result = paper.evidence
  if (!result?.standardError || result.example || paper.demonstration || !paper.measured || !paper.dataNote.trim()) return
  return { ...blankPrecision(), groups: String(result.clusters), se: Number((100 * result.standardError).toPrecision(6)).toString(),
    basis: '' }
}

function decimal(v: string) {
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/u.test(v.trim()) ? Number(v) : NaN
}
export function precisionProblem(p: PrecisionPlan, margin: number) {
  const n = decimal(p.groups), se = decimal(p.se), gain = decimal(p.gain), loss = decimal(p.loss)
  if (!Number.isInteger(n) || n < 2 || n > 100_000_000) return '试点需至少两个独立组，请填写独立组数。'
  if (!(se > 0 && se <= 100)) return '请填写试点中配对增益的标准误，单位为百分点。'
  if (!(margin > 0 && margin < 100)) return '最小改进幅度须在 0 与 100 之间，请在优化与对照中调整。'
  if (!(gain > margin && gain <= 100)) return '预期真实增益应高于最小改进幅度，且不超过 100 个百分点。'
  if (!(loss >= 0 && loss < 100)) return '无法评价比例应在 0 至 100% 之间，且不能为 100%。'
  if (p.available.trim() && (!Number.isSafeInteger(decimal(p.available)) || decimal(p.available) < 1)) return '预计可收集的独立组数应为正整数。'
  return ''
}

// Planning approximation for the probability that a two-sided 95% interval's
// lower endpoint exceeds the prespecified margin, with SE scaling as 1/sqrt(G).
export function precisionEstimate(p: PrecisionPlan, margin: number) {
  if (precisionProblem(p, margin)) return
  const groupCount = decimal(p.groups), se = decimal(p.se), gain = decimal(p.gain)
  const retention = (100 - decimal(p.loss)) / 100
  const criticalSum = critical + powerZ[p.target]
  function scenario(scale: number) {
    const complete = Math.max(2, Math.ceil(groupCount * (criticalSum * se * scale / (gain - margin)) ** 2))
    return { scale, complete, recruit: Math.ceil(complete / retention), halfWidth: critical * se * scale * Math.sqrt(groupCount / complete) }
  }
  const levels = [.75, 1, 1.25, 1.5].map(scenario)
  if (levels.some(item => !Number.isSafeInteger(item.recruit))) return
  const selected = levels[1]
  const available = p.available.trim() ? decimal(p.available) : undefined
  const usable = available !== undefined ? Math.floor(available * retention) : 0
  const detectable = usable >= 2 ? margin + criticalSum * se * Math.sqrt(groupCount / usable) : undefined
  const table: AnalysisTable = { title: '样本量对试点波动的敏感性',
    columns: ['标准误倍数', '所需有效组', '计划收集组', '预计区间半宽（百分点）'],
    rows: levels.map(item => [item.scale, item.complete, item.recruit, item.halfWidth.toFixed(2)]) }
  const lines = [
    '试点有 ' + groupCount + ' 个独立组，配对增益标准误为 ' + se + ' 个百分点。假设真实增益为 ' + gain +
      ' 个百分点，希望有约 ' + p.target + '% 的概率使双侧 95% 区间下限超过 ' + margin + ' 个百分点。',
    '正态近似下需 ' + selected.complete + ' 个有效独立组。按 ' + decimal(p.loss) + '% 无法评价预留，计划收集 ' + selected.recruit + ' 组。',
  ]
  if (available !== undefined) {
    lines.push(available >= selected.recruit ? '现有收集上限可覆盖这一情景。' : '预计还差 ' + (selected.recruit - available) + ' 个独立组。可增加来源或缩小问题范围，在看结果前重做规划。')
    if (detectable !== undefined) lines.push('按当前上限 ' + available + ' 组，达到上述把握度所需的真实增益约为 ' + detectable.toFixed(2) +
      ' 个百分点。' + (detectable > 100 ? '该增益超出指标范围，现有设计不可行。' : ''))
  }
  if (groupCount < 20 || selected.complete < 20) lines.push('试点或推算组数较少，应扩大独立试点并用模拟核验近似。')
  lines.push('假设独立组的构成与试点相近，标准误按组数平方根的倒数变化。估算针对总体主指标，分层差、消融与稀有类别需要单独规划。')
  return { ...selected, available, detectable, table, lines }
}

export function precisionReport(paper: Paper) {
  if (!paper.planning) return
  const plan = paper.planning
  const estimate = precisionEstimate(plan, paper.plan.threshold)
  if (!estimate || !plan.basis.trim()) return
  return { lines: ['样本量测算依据　' + plan.basis.trim(), ...estimate.lines], table: estimate.table }
}
