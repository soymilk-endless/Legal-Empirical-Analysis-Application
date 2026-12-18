import type { AgentReview } from './agent-types'
import { toolInput } from './ai-tools-api'
import type { Evidence } from './lab/paired'
import type { PairSetup } from './lab/pair-data'
import { metricChoices, metrics, tracks } from './lab/topics'

export const improvementTool = {
  name: 'review_improvement', label: '复核改进依据',
  description: '在本轮 compare_experiments 成功后，复核主指标增益的区间、退步数量、分层方向及消融对照，给出与本次数据对应的下一步验证建议。无需再次计算或更换指标。',
  input: toolInput({}),
}

export function improvementRequested(text: string) {
  const q = text.normalize('NFKC').replace(/\s+/gu, '')
  return /(?:复核|核对|检查|诊断|分析)(?:上轮|这次|本次|模型|方案|的)*(?:改进|优化)(?:依据|证据|效果|方向|环节)|(?:基于|根据).{0,12}配对(?:结果|评估).{0,16}(?:复验|下一轮|改进|优化)/u.test(q) &&
    !/(?:不要|不用|不必|无需|不需要|跳过|取消).{0,12}(?:优化|改进)/u.test(q)
}

export function improvementGoal(setup: PairSetup) {
  return tracks[setup.track] + '配对评估，复核改进依据，主指标为' + metrics[setup.metric].name.replace('@K', '@' + setup.k)
}

export function validSetup(value?: PairSetup): value is PairSetup {
  return !!value && Object.hasOwn(metricChoices, value.track) && metricChoices[value.track].includes(value.metric) &&
    (value.track === 'search' ? Number.isInteger(value.k) && value.k >= 1 && value.k <= 100 : value.k === 0)
}

type Range = [number, number] | null
function direction(interval: Range) {
  if (!interval) return '独立组不足'
  if (interval[1] - interval[0] < 1e-12) return '区间退化为单点'
  if (interval[0] > 0) return '区间整体为正'
  if (interval[1] < 0) return '区间整体为负'
  return '区间包含零'
}

export function improvementEvidence(setup: PairSetup, evidence: Evidence, signed: (n: number) => string) {
  const { comparison, interval, mechanismInterval, clusters, slices } = evidence
  const { n, wins: gains, losses, ties: same } = comparison
  const label = metrics[setup.metric].name.replace('@K', '@' + setup.k)
  const evidenceType = direction(interval)
  const ablation = comparison.mechanismGain
  const ablationType = ablation === undefined ? '缺少消融对照' : direction(mechanismInterval)
  const wide = evidenceType === '独立组不足' || evidenceType === '区间退化为单点'
  const unit = { predict: '案件族', search: '查询组', contract: '交易或模板组' }[setup.track]
  const outcome = { predict: '错判', search: '排序退步', contract: '约束核验退步' }[setup.track]
  const priority = wide ? '增加独立' + unit + '，重新估计抽样波动。' :
    evidenceType === '区间整体为负' || comparison.gain < 0 ? '先在开发集定位' + outcome + '的环节，固定其他条件后复验。' :
    evidenceType === '区间包含零' ? '保持主指标和方案不变，增加独立' + unit + '复验改进方向。' :
    ablation === undefined ? '加入配对消融对照，检查关键改动能否解释增益。' :
    ablationType !== '区间整体为正' ? '固定数据和预算，单独核对被移除的组件是否贡献增益。' :
    '在未用于调参的新样本上复验主指标，同时核对风险和成本。'
  const rows: AgentReview['table']['rows'] = [
    ['主指标增益', signed(comparison.gain) + '，' + evidenceType, wide || evidenceType === '区间包含零'
      ? '当前证据不足以判定稳定改善' : '核对预先设定的最小改进幅度'],
    ['逐项结果', '改善 ' + gains + '，退步 ' + losses + '，持平 ' + same,
      losses ? '在开发集核对' + outcome + '的共同特征' : '用未参与开发的样本复验'],
    ['消融对照', (ablation === undefined ? '' : signed(ablation) + '，') + ablationType,
      ablation === undefined ? '仅凭两版差值无法确认组件贡献' : '检查两版是否只相差目标组件'],
  ]
  // Never persist names or construct rankings of subgroups. A slice contrast
  // is descriptive and cannot establish a between-slice interaction.
  const directions = slices.filter(s => s.comparison.n >= 5).map(s => Math.sign(s.comparison.gain))
  const mixed = directions.includes(-1) && directions.includes(1)
  if (slices.length) rows.push(['分层方向', directions.length < 2 ? '可比较的分层不足' :
    mixed ? '存在方向相反的分层' : '未观察到正负方向并存', '仅作探索，另用独立样本验证层间差异'])
  const detail = label + '增益为 ' + signed(comparison.gain) + '（百分制），' + evidenceType + '。' +
    n + ' 个配对单位中有 ' + losses + ' 个退步。' + priority
  const warnings = [
    ...(clusters < 20 ? ['仅有 ' + clusters + ' 个独立组，区间可能不稳定。'] : []),
    ...(mixed ? ['总体增益未反映各层的全部差异。'] : []),
  ]
  const note = (setup.metric === 'macroF1' ? '逐项改善与退步按预测是否正确计算，宏平均 F1 在整批数据上重新计算。' : '') +
    (slices.length ? '分层方向仅汇总每层至少 5 个配对单位的分层。' : '') +
    '增益统一按改善方向和百分制报告。若已依据这批结果调整方案，后续检验应使用独立样本。' + warnings.join('')
  const review: AgentReview = { title: '改进依据', detail, note, table: { title: '改进依据与复验安排', columns: ['核对项','本机结果','复验要点'], rows } }
  const output = n < 5 || clusters < 5 ? { limited: true, n, clusters, metric: label } :
    { metric: label, evidenceType, ablationType, gain: comparison.gain, mechanismGain: ablation, unit: '0–1',
      ...(directions.length > 1 && { mixedSliceDirections: mixed }), priority,
      ...(Math.min(gains, losses, same) >= 5 && { gains, losses, same }), warnings }
  return { review, detail, output, warnings }
}
