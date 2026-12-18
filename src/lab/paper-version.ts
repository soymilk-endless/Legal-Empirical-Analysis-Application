import { reviewNote } from './blind-review'
import { makeId, type AnalysisTable } from '../research'
import { confirmedDecision, type Development } from './development'
import { mechanismDesign } from './mechanism'
import { parsePairs } from './pair-data'
import { canReport, disposition, metricTitle, newPaper, type Paper, type Protocol } from './protocol'
import { metricChoices, knownTopic, tracks, type Metric, type Track } from './topics'

const designFields = {
  title: '论文题目', question: '研究问题', puzzle: '研究瓶颈', mechanism: '作用机制', contribution: '预期贡献',
  corpus: '语料范围', unit: '评价单位', sample: '样本量依据', gold: '参照答案', split: '数据切分',
  boundary: '信息边界', privacy: '授权与隐私', baseline: '基线 A', treatment: '改进 B', ablation: '消融 C',
  controls: '共同控制条件', budget: '资源预算', rationale: '阈值依据', guard: '代价指标',
  falsifier: '反证条件', check: '复验安排', risks: '解释边界', errors: '错误分析',
} as const

function designValues(paper: Paper) {
  const { plan, development: dev } = paper
  const details = new Map<string, string>([['研究方向', tracks[plan.track]]])
  for (const [key, title] of Object.entries(designFields)) details.set(title, plan[key as keyof typeof designFields])
  details.set('主指标', metricTitle(plan))
  details.set('最小改进幅度', plan.threshold + ' 个百分点')
  details.set('重采样种子', String(plan.seed))
  details.set('文献与研究缺口', plan.citations.map(c => [
    c.checked ? '已核读' : '待核读', c.title, c.locator, c.finding, c.gap,
  ].join(' · ')).join('\n'))
  details.set('审计范围', paper.audit ? paper.audit.alias + ' · ' + paper.audit.total + ' 行，待复核 ' + paper.audit.flagged + ' 行' : '')
  const pilot = paper.planning
  details.set('样本量测算', pilot ? ['试点组数 ' + pilot.groups, '标准误 ' + pilot.se, '预期增益 ' + pilot.gain,
    '把握度 ' + pilot.target + '%', '预计损耗 ' + pilot.loss + '%', '可收集 ' + (pilot.available || '待定'), pilot.basis].join(' · ') : '')
  details.set('机制的分层检验', paper.mechanismTest ? mechanismDesign(paper.mechanismTest).join('\n') : '')
  details.set('优化因素', dev?.factor || '')
  details.set('候选条件', dev?.levels.map((v, i) => 'B' + (i + 1) + ' ' + v).join('\n') ?? '')
  details.set('竞争性解释与检验', dev ? dev.rival + '\n' + dev.probe : '')
  details.set('风险与成本约束', dev ? [dev.risk, dev.ceiling + '%', dev.cost, dev.budget, '近似持平 ' + dev.tolerance].join(' · ') : '')
  const choice = confirmedDecision(plan, dev)
  details.set('开发集入选条件', choice ? choice.winner?.label ?? '无合格候选' : '')
  details.set('双人复核', canReport(paper) && paper.ratings ? reviewNote(paper.ratings) : '')
  details.set('保留测试', disposition(paper))
  details.set('错误与代价复核', canReport(paper) ? paper.observations : '')
  details.set('评审回应', paper.response)
  return details
}

export function versionDifference(first: Paper, second: Paper): AnalysisTable {
  const before = designValues(first), after = designValues(second)
  const rows: AnalysisTable['rows'] = []
  for (const [name, value] of before) {
    const next = after.get(name)
    if (value !== next) rows.push([name, value || '—', next || '—'])
  }
  return { title: '方案变动', columns: ['比较字段', '参照版本', '所选版本'], rows }
}

export function comparisonContext(a: Paper, b: Paper) {
  if (a.plan.track !== b.plan.track || a.plan.metric !== b.plan.metric ||
    a.plan.track === 'search' && a.plan.k !== b.plan.k) return '研究任务、主指标或检索深度不同，分数不可直接比较。'
  if (!canReport(a) || !canReport(b)) return '至少一版未确认实测结果，本次仅核对研究设计。'
  try {
    const reference = parsePairs(a.pairs, a.plan).items
    const second = parsePairs(b.pairs, b.plan).items
    const units = new Map(reference.map(item => [item.id, item]))
    if (reference.length !== second.length || second.some(item => {
      const origin = units.get(item.id)
      return !origin || origin.truth !== item.truth || origin.group !== item.group
    })) return '测试编号、参照答案或同源组有变化。分数变化可能来自样本差异。'
    return '测试编号、参照与同源组一致。请继续核对来源版本和共同预算。若要检验两个系统的差异，请将其输出配对后重新计算。'
  } catch { return '原始配对无法核对，暂时只比较设计。' }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('研究记录结构不完整。')
  return value as Record<string, unknown>
}
function str(value: unknown, max = 4000) {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) {
    throw new Error('研究记录包含缺失、过长或不支持的文本字段。')
  }
  return value
}
function restoreDevelopment(raw: unknown): Development | undefined {
  if (raw === undefined) return
  const d = record(raw)
  if (!Array.isArray(d.levels) || d.levels.length < 2 || d.levels.length > 8) throw new Error('开发集候选数量无效。')
  return { factor: str(d.factor, 5000), levels: d.levels.map(v => str(v, 300)), rival: str(d.rival, 5000), probe: str(d.probe, 5000),
    risk: str(d.risk, 120), cost: str(d.cost, 120), ceiling: str(d.ceiling, 12), budget: str(d.budget, 18),
    tolerance: str(d.tolerance, 12), input: str(d.input, 500000), source: str(d.source, 400), confirmed: false }
}

// Import data and editable design only. A portable file cannot attest to an earlier lock,
// mask data as verified evidence, or instruct the app to read a particular project.
export function draftFromRecord(text: string): Paper {
  if (text.length > 32_000_000) throw new Error('研究记录超过导入容量。')
  let entry: Record<string, unknown>
  try { entry = record(JSON.parse(text)) } catch { throw new Error('无法读取研究记录，请使用工作台导出的 JSON。') }
  if (entry.kind !== 'design') throw new Error('请选择论文方案的 JSON 记录。')
  const raw = record(entry.paper)
  const imported = record(raw.plan)
  const track = str(imported.track, 24) as Track
  const topicId = str(imported.topicId, 80)
  const metric = str(imported.metric, 40) as Metric
  if (!knownTopic(track, topicId) || !metricChoices[track].includes(metric)) throw new Error('研究方向与主指标不匹配。')
  const paper = newPaper(track)
  const plan: Protocol = { ...paper.plan, topicId, metric }
  for (const field of Object.keys(designFields) as (keyof typeof designFields)[]) plan[field] = str(imported[field], field === 'title' ? 160 : 12000)
  for (const key of ['threshold', 'k', 'seed'] as const) {
    const n = imported[key]
    if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 4294967295) throw new Error('方案的数值设定无效。')
    plan[key] = n
  }
  const citations = imported.citations
  if (!Array.isArray(citations) || citations.length > 500) throw new Error('核读清单格式不受支持。')
  plan.citations = citations.map(item => {
    const c = record(item)
    return { id: makeId(), title: str(c.title, 600), locator: str(c.locator, 500), finding: str(c.finding, 1200),
      gap: str(c.gap, 1200), checked: false }
  })
  const pilot = raw.planning !== undefined ? record(raw.planning) : undefined
  if (pilot && pilot.target !== '80' && pilot.target !== '90') throw new Error('测算目标把握度无效。')
  const planning: Paper['planning'] = pilot && { target: pilot.target === '90' ? '90' : '80', loss: str(pilot.loss, 14),
    available: str(pilot.available, 14), se: str(pilot.se, 14), groups: str(pilot.groups, 14),
    gain: str(pilot.gain, 14), basis: str(pilot.basis, 1000) }
  const test = raw.mechanismTest !== undefined ? record(raw.mechanismTest) : undefined
  const mechanismTest = test && { target: str(test.target, 150), reference: str(test.reference, 150),
    rule: str(test.rule, 1500), prediction: str(test.prediction, 4500), rival: str(test.rival, 4500) }
  const pairs = str(raw.pairs, 8_000_000)
  const demonstration = raw.demonstration === true || !!raw.evidence && record(raw.evidence).example === true
  return { ...paper, plan, pairs, planning, mechanismTest, demonstration, examined: raw.examined === true || !!pairs.trim(),
    development: restoreDevelopment(raw.development), dataNote: str(raw.dataNote, 500), observations: str(raw.observations, 5000),
    response: str(raw.response, 5000) }
}
