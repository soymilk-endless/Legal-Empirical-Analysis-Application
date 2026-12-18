import { overlapReading, uncertainHoldout } from './holdout-audit'
import { makeId } from '../research'
import { confirmedDecision, developmentFor } from './development'
import { pilotFromPaper } from './precision'
import { signedPoints } from './paired'
import type { Paper, Protocol } from './protocol'

export type HoldoutCosts = { risk: string; cost: string }
export type Revision = {
  parentId: string; date: string; title: string; aim?: string; motive?: string; action?: string
}
export type Suggestion = {
  aim: string; motive: string; action: string
  field: 'sample' | 'ablation' | 'check' | 'guard' | 'errors' | 'split' | 'treatment'
}

export function holdoutCheck(paper: Paper) {
  const dev = paper.development
  if (!dev) return
  const selected = confirmedDecision(paper.plan, dev)?.winner
  if (!selected) return { status: 'pending', note: '开发阶段未确认可行候选。保留测试中的组间差异仅作探索性描述。' }
  const { risk, cost } = paper.costs ?? { risk: '', cost: '' }
  const valid = (v: string) => /^(?:[0-9]+\.?[0-9]*|\.[0-9]+)$/u.test(v.trim()) && Number.isFinite(Number(v))
  if (!valid(risk) || Number(risk) > 100 || !valid(cost)) {
    return { status: 'pending', note: '尚需核对保留测试的风险率和成本，暂不能判断改进方案是否满足约束。' }
  }
  const failed = [Number(risk) > +dev.ceiling && '风险超限', Number(cost) > +dev.budget && '成本超限'].filter(Boolean)
  return { status: failed.length ? 'fail' : 'pass',
    note: '保留测试中 ' + selected.code + ' 的' + dev.risk + '为 ' + risk + '%，' + dev.cost + '为 ' + cost + '。' +
      (failed.length ? failed.join('、') + '，当前候选未满足采用条件。' : '风险与成本均在预设上限内。') }
}

// Conditional on similar cluster sizes and score variability. Used for precision planning only.
export function targetClusters(paper: Paper, halfWidth: number) {
  const evidence = paper.evidence
  if (!evidence?.standardError || !Number.isFinite(halfWidth) || halfWidth <= 0 || halfWidth > 100) return
  const projected = Math.ceil(evidence.clusters * (1.96 * evidence.standardError * 100 / halfWidth) ** 2)
  if (!Number.isSafeInteger(projected)) return
  return Math.max(2, projected)
}

export function nextRound(paper: Paper): Suggestion[] {
  const e = paper.evidence
  if (!e) return []
  const { plan } = paper
  const dev = paper.development ?? developmentFor(plan)
  const { comparison, interval, mechanismInterval } = e
  const ideas: Suggestion[] = []
  if (uncertainHoldout(e.overlap)) ideas.push({
    aim: '用未接触过的样本复验', field: 'split', motive: overlapReading(e.overlap),
    action: '整理跨轮稳定的脱敏编号和同源组清单，预先排除已进入开发、试验或历次测试的整组材料。固定当前候选，在新的时间段或来源上只做一次验证。',
  })
  const constraints = holdoutCheck(paper)
  if (constraints?.status === 'fail') ideas.push({
    aim: '先处理风险或成本越限', field: 'guard', motive: constraints.note,
    action: '在开发集单列引发越限的错误，按“' + dev.risk + '”和“' + dev.cost +
      '”筛除不合格配置。比较收紧干预范围后的最低可行成本，在全新测试集同时复核主指标和两项上限。',
  })
  const unit = { predict: '互不关联的案件族', search: '独立争点查询族', contract: '不同交易或模板家族' }[plan.track]
  const unstable = !interval || interval[1] - interval[0] < 1e-12 || e.clusters < 20
  if (comparison.gain < 0 || interval && interval[1] * 100 < plan.threshold && !unstable) {
    ideas.push({ aim: '定位干预失效的环节', field: 'errors',
      motive: 'B 对 A 的增益为 ' + signedPoints(comparison.gain) + ' 个百分点。逐项比较有 ' + comparison.losses + ' 个单位退步。',
      action: '在开发集复核退步和未退步的单位。' + (dev.factor.trim() ? '单独调整“' + dev.factor.trim() + '”，' : '明确要复验的改动，') +
        '再与基线等预算比较。' })
  }
  if (unstable || interval && interval[0] * 100 < plan.threshold && interval[1] * 100 >= plan.threshold) {
    ideas.push({ aim: '提高独立复验的精度', field: 'sample',
      motive: '当前共有 ' + e.clusters + ' 个独立组。' + (unstable ? '重采样区间不足以稳定判断改进幅度。' : '区间跨越了事先设置的最小改进幅度。'),
      action: '以' + unit + '为抽样单位，先用开发集估计增益波动，预设区间半宽与固定抽样数量。保留全部同源记录，不把重复种子当作新样本。' })
  }
  if (!mechanismInterval || mechanismInterval[0] <= 0 || mechanismInterval[1] - mechanismInterval[0] < 1e-12) {
    ideas.push({ aim: '区分关键机制与替代解释', field: 'ablation',
      motive: (comparison.mechanismGain === undefined ? '缺少消融对照。' :
        'B 对 C 的增益为 ' + signedPoints(comparison.mechanismGain) + ' 个百分点，机制证据仍不足。') +
        (dev.rival.trim() ? '待排除的解释为“' + dev.rival.trim() + '”。' : ''),
      action: dev.probe.trim() || '补充能区分两种解释的对照，记录各自的预期结果。' })
  }
  const differential = e.mechanism
  if (differential && (!differential.interval || differential.interval[0] <= 0)) {
    ideas.push({ aim: '复核机制的分层预测', field: 'check',
      motive: differential.gain === undefined ? '目标层或参照层缺失，无法计算增益差。' :
        '“' + differential.target + '”减“' + differential.reference + '”的增益差为 ' + signedPoints(differential.gain) +
        ' 个百分点。当前证据不足以确定目标层获益更多。',
      action: '冻结分层规则，分别保证两层都有足够独立组。匹配输入长度、案件难度及资源预算，再检验两层增益差和消融差。' })
  }
  const worse = e.slices.filter(item => item.comparison.gain < -1e-12).sort((a, b) => a.comparison.gain - b.comparison.gain)[0]
  if (worse) ideas.push({ aim: '验证分层退步能否复现', field: 'check',
    motive: '“' + worse.name + '”层有 ' + worse.comparison.n + ' 对观测，增益为 ' + signedPoints(worse.comparison.gain) + ' 个百分点。该层由本轮事后发现。',
    action: '预先定义该层与其余样本的划分标准。使用新的' + unit + '，在同一模型和同等预算下比较两层的配对增益差，并整组重采样。' })
  if (!ideas.length || interval && !unstable && interval[0] * 100 >= plan.threshold) {
    ideas.push({ aim: '检验跨场景迁移', field: 'split',
      motive: '当前增益为 ' + signedPoints(comparison.gain) + ' 个百分点。需要检验结论是否依赖现有样本与切分方式。',
      action: '固定本轮方案，在独立样本中重复评测，核对结论是否稳定。' })
  }
  return ideas
}

export function revisePaper(paper: Paper, parent: { id: string; createdAt: string }, change?: Suggestion): Paper {
  const plan: Protocol = { ...paper.plan }
  if (change && (!paper.evidence || paper.evidence.example || !paper.measured || !paper.dataNote.trim())) {
    throw new Error('请先核对实测来源，再将诊断结论写入修订版。')
  }
  if (change) {
    plan[change.field] = change.field === 'ablation' || change.field === 'sample' ? change.action :
      plan[change.field] + '\n' + change.action
    plan.split += '\n本轮保留测试不使用上轮已查看的样本。同源组与上轮整体隔离。'
  }
  return {
    id: makeId(), plan, planning: change?.field === 'sample' ? pilotFromPaper(paper) :
      paper.planning && !paper.examined && !paper.pairs.trim() ? { ...paper.planning } : undefined,
    mechanismTest: paper.mechanismTest && { ...paper.mechanismTest }, revision: { parentId: parent.id, date: parent.createdAt, title: plan.title,
      aim: change?.aim, motive: change?.motive, action: change?.action },
    development: paper.development && { ...paper.development, input: '', source: '', confirmed: false },
    pairs: '', dataNote: '', observations: '', response: '', measured: false,
  }
}
