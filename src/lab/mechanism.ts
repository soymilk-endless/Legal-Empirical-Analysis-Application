import type { AnalysisTable } from '../research'
import type { Protocol } from './protocol'
import type { Contrast } from './paired'

export type MechanismPlan = {
  target: string; reference: string; rule: string; prediction: string; rival: string
}
export type MechanismResult = {
  target: string; reference: string; targetGroups: number; referenceGroups: number
  focal?: Contrast; other?: Contrast
  gain?: number
  interval: [number, number] | null
  valid: number
  outside: number
}

export function mechanismFor(plan: Protocol): MechanismPlan {
  return { target: '', reference: '', rule: '', prediction: plan.mechanism, rival: '' }
}

export function mechanismProblem(test: MechanismPlan) {
  if (!test.target.trim() || !test.reference.trim() || test.target.trim() === test.reference.trim()) {
    return '请为目标层和参照层指定不同的分层标签。'
  }
  if (!test.rule.trim() || !test.prediction.trim() || !test.rival.trim()) {
    return '写明事先分层的规则、机制预测与竞争性解释的预测。'
  }
  if (test.rival.trim() === test.prediction.trim()) return '两种解释的预期相同，请补充能区分它们的条件。'
  return ''
}

export function mechanismDesign(test: MechanismPlan) {
  return [
    '分层假设　“' + test.target.trim() + '”中 B 对 A 的增益应比“' + test.reference.trim() + '”更大。',
    '分层规则　' + (test.rule.trim() || '【待补充】'),
    '机制预测　' + (test.prediction.trim() || '【待补充】'),
    '替代解释的预测　' + (test.rival.trim() || '【待补充】'),
    '检验量为目标层的配对增益减参照层的配对增益。两层共用同一批同源组重采样权重。其他分层仅计入总体与探索性比较。',
  ]
}

export function mechanismReading(test: MechanismResult) {
  const { interval, targetGroups, referenceGroups, outside } = test
  const lines: string[] = []
  if (outside) lines.push('另有 ' + outside + ' 条记录未进入这两层的比较。')
  if (!test.focal || !test.other) {
    lines.push('分层列未覆盖指定的两种标签，无法检验机制的分层预测。核对名称、空格和分层规则。')
    return lines
  }
  if (Math.min(targetGroups, referenceGroups) < 20) lines.push('至少一层的独立组不足 20，区间稳定性有限。')
  if (!interval) lines.push('至少一层缺少独立组或有重采样轮次未抽中该层，暂不报告区间。')
  else if (interval[1] - interval[0] < 1e-12) lines.push('增益差的区间退化，当前数据不足以评估变化幅度。')
  else if (interval[0] > 0) lines.push('目标层增益更大的预测与样本一致。还需结合消融对照和层间样本构成排除替代解释。')
  else if (interval[1] < 0) lines.push('目标层增益反而更小，观察方向与机制预测相反。应检查分层测量与替代解释。')
  else lines.push('层间增益差区间包含零，无法据此判断哪一层受益更多。')
  return lines
}

const points = (n: number) => (n * 100).toFixed(2)
export function mechanismTable(test: MechanismResult): AnalysisTable {
  const rows: AnalysisTable['rows'] = [
    [test.target, test.targetGroups, test.focal?.n ?? 0, test.focal ? points(test.focal.gain) : '—', '—'],
    [test.reference, test.referenceGroups, test.other?.n ?? 0, test.other ? points(test.other.gain) : '—', '—'],
    ['目标层减参照层', '—', '—', test.gain !== undefined ? points(test.gain) : '—',
      test.interval ? '[' + test.interval.map(points).join(', ') + ']' : '无法估计'],
  ]
  return { title: '机制检验（百分点）', columns: ['分层对照', '独立组', '配对数', '增益', '差的 95% 区间'], rows }
}
