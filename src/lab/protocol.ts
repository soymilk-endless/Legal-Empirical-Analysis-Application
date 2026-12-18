import { reviewNote, type ReviewSummary } from './blind-review'
import { precisionReport, type PrecisionPlan } from './precision'
import { mechanismDesign, mechanismProblem, mechanismTable, type MechanismPlan } from './mechanism'
import { overlapReading, uncertainHoldout } from './holdout-audit'
import { makeId } from '../research'
import type { AnalysisTable } from '../research'
import { metrics, primaryMetric, tracks } from './topics'
import type { Metric, Track } from './topics'
import type { PairSource } from './pair-sheet'
import type { SampleAudit } from './sample-audit'
import type { Evidence } from './paired'
import { evidenceReading, signedPoints } from './paired'
import { confirmedDecision, decisionRule, decisionTable, developmentDecision, type Development } from './development'
import { holdoutCheck, type HoldoutCosts, type Revision } from './next-round'

export const sources: Record<Track, { title: string; link: string; takeaway: string }[]> = {
  predict: [
    { title: 'CAIL2018: A Large-Scale Legal Dataset for Judgment Prediction (2018)', link: 'https://arxiv.org/abs/1807.02478',
      takeaway: '核对事实描述、法条、罪名和刑期的输入与标签定义。刑事文书任务的成绩不能直接外推至民事诉讼。' },
    { title: 'Legal Fact Prediction: The Missing Piece in Legal Judgment Prediction (2025)', link: 'https://doi.org/10.18653/v1/2025.emnlp-main.322',
      takeaway: '阅读时核对谁在何时认定事实，以及法院认定的事实与当事人提交材料的区别。' },
    { title: 'Swiss-Judgment-Prediction: A Multilingual Legal Judgment Prediction Benchmark (2021)', link: 'https://doi.org/10.18653/v1/2021.nllp-1.3',
      takeaway: '比较跨语言、法域和时期的评测设计，记录不同法院层级和标签定义。' },
  ],
  search: [
    { title: 'LeCaRD: A Legal Case Retrieval Dataset for Chinese Law System (2021)', link: 'https://doi.org/10.1145/3404835.3463250',
      takeaway: '核对查询、候选池构造及相关性标注规则，再决定是否适合自己的案由与语料。' },
    { title: 'BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models (2021)', link: 'https://arxiv.org/abs/2104.08663',
      takeaway: '借鉴跨数据集和不同检索器的比较框架。法律适用性与时效需要另设判断规则。' },
  ],
  contract: [
    { title: 'CUAD: An Expert-Annotated NLP Dataset for Legal Contract Review (2021)', link: 'https://arxiv.org/abs/2103.06268',
      takeaway: '可参考条款类别与专家标注。合同审阅的片段提取成绩不能替代生成稿的交易约束评测。' },
    { title: 'ContractNLI: A Dataset for Document-level Natural Language Inference for Contracts (2021)', link: 'https://arxiv.org/abs/2110.01799',
      takeaway: '可借鉴蕴含、矛盾、未提及和证据定位的区分。中文合同与目标法域仍须单独验证。' },
  ],
}

export type Citation = { id: string; title: string; locator: string; finding: string; gap: string; checked: boolean }
export type Protocol = {
  track: Track; topicId: string
  title: string; question: string; puzzle: string; mechanism: string; contribution: string; falsifier: string
  corpus: string; unit: string; gold: string; split: string; boundary: string; sample: string; privacy: string
  baseline: string; treatment: string; ablation: string; controls: string; guard: string; check: string; risks: string; errors: string
  metric: Metric; k: number; threshold: number; rationale: string; seed: number; budget: string
  citations: Citation[]
}
export type Paper = {
  id: string; plan: Protocol; lockedAt?: string
  audit?: SampleAudit
  pairSource?: PairSource
  ratings?: ReviewSummary
  development?: Development
  mechanismTest?: MechanismPlan
  planning?: PrecisionPlan
  revision?: Revision
  costs?: HoldoutCosts
  examined?: boolean
  demonstration?: boolean
  pairs: string; dataNote: string; evidence?: Evidence; measured: boolean
  observations: string; response: string; reviewer?: { model: string; answer: string; date: string }
}
export function newPaper(track: Track): Paper {
  return {
    id: makeId(), plan: {
      track, topicId: 'own-' + track, title: '', question: '', puzzle: '', mechanism: '', contribution: '', falsifier: '',
      corpus: '', unit: '', gold: '', split: '', boundary: '', sample: '', privacy: '', baseline: '', treatment: '',
      ablation: '', controls: '', guard: '', check: '', risks: '', errors: '', metric: primaryMetric[track],
      k: 10, threshold: 2, seed: 42, budget: '', rationale: '', citations: [],
    },
    pairs: '', dataNote: '', measured: false, observations: '', response: '',
  }
}

export function researchTitle(plan: Protocol) {
  return plan.title.trim() || [...(plan.question.trim() || plan.treatment.trim())].slice(0, 60).join('') || tracks[plan.track]
}

export function metricTitle(plan: Protocol) {
  return metrics[plan.metric].name.replace('@K', '@' + plan.k)
}
export function hypothesis(plan: Protocol) {
  const movement = metrics[plan.metric].higher ? '提高' : '降低'
  return '在同一保留测试集与相同资源预算下，改进组相对基线组的' + metricTitle(plan) +
    '至少' + movement + ' ' + plan.threshold + ' 个百分点（指标按 0 至 100 换算）。'
}
export function invalidParameter(plan: Protocol) {
  if (!Number.isFinite(plan.threshold) || plan.threshold <= 0 || plan.threshold > 100) return '最小改进幅度须大于 0 且不超过 100 个百分点。'
  if (plan.track === 'search' && (!Number.isInteger(plan.k) || plan.k < 1 || plan.k > 100)) return '指定 1 到 100 的检索深度。'
  if (!Number.isInteger(plan.seed) || plan.seed < 0 || plan.seed > 4294967295) return '设置 0 至 4294967295 的整数重采样种子。'
  return ''
}
export function canReport(paper: Paper) {
  return !invalidParameter(paper.plan) && !!paper.evidence && !paper.demonstration && !paper.evidence.example && paper.measured && !!paper.dataNote.trim()
}

export const steps = ['选题与文献', '数据与识别', '优化与对照', '结果验证', '论文方案'] as const
export type DesignStep = typeof steps[number]

export function planChecks(plan: Protocol, dev?: Development): { step: DesignStep; field: keyof Protocol; message: string; blocking?: boolean }[] {
  const issues: { step: DesignStep; field: keyof Protocol; message: string; blocking?: boolean }[] = []
  function add(step: DesignStep, field: keyof Protocol, message: string, blocking = true) {
    issues.push({ step, field, message, blocking })
  }
  const normalize = (s: string) => s.replace(/\s+/gu, '').toLowerCase()
  if (!plan.title.trim() || !plan.question.trim()) add(steps[0], 'question', '写出论文题目与可检验的研究问题。')
  if (!plan.puzzle.trim() || !plan.mechanism.trim() || !plan.contribution.trim()) add(steps[0], 'mechanism', '说明瓶颈、作用机制和能被证据支持的贡献。')
  if (!plan.citations.some(c => c.checked && c.title.trim() && c.locator.trim() && c.finding.trim() && c.gap.trim())) {
    add(steps[0], 'citations', '补入已核读的文献、具体位置、已有发现和剩余问题。当前研究缺口仍是假设。', false)
  }
  if (!plan.corpus.trim()) add(steps[1], 'corpus', '明确语料来源、纳入范围及排除条件。')
  if (!plan.sample.trim()) add(steps[1], 'sample', '说明独立样本量、聚类和样本量依据。')
  if (!plan.unit.trim() || !plan.gold.trim()) add(steps[1], 'gold', '定义评价单位、参照答案及分歧处理规则。')
  if (!plan.privacy.trim()) add(steps[1], 'privacy', '记录数据授权、去标识处理与留存期限。')
  if (!plan.boundary.trim() || !plan.split.trim()) add(steps[1], 'boundary', '给出输入可用边界和独立测试集切分方案。')
  if (!plan.baseline.trim() || !plan.treatment.trim() || normalize(plan.baseline) === normalize(plan.treatment)) {
    add(steps[2], 'baseline', '基线和改进组需要明确且可区分的实现。')
  }
  if (!plan.ablation.trim() || normalize(plan.ablation) === normalize(plan.treatment)) add(steps[2], 'ablation', '明确移除哪个关键组件来检验机制。')
  if (!plan.controls.trim() || !plan.budget.trim()) add(steps[2], 'budget', '说明控制变量及每组可用的算力、调用或人工预算。')
  if (!Number.isFinite(plan.threshold) || plan.threshold <= 0 || plan.threshold > 100 || !plan.rationale.trim()) {
    add(steps[2], 'rationale', '设定大于 0 且不超过 100 个百分点的最小改进幅度，说明其实际意义。')
  }
  if (plan.track === 'search' && (!Number.isInteger(plan.k) || plan.k < 1 || plan.k > 100)) add(steps[2], 'k', '指定 1 到 100 的检索深度。')
  if (!Number.isInteger(plan.seed) || plan.seed < 0 || plan.seed > 4294967295) add(steps[2], 'seed', '设置 0 至 4294967295 的整数重采样种子。')
  if (!plan.falsifier.trim() || !plan.guard.trim() || !plan.check.trim()) add(steps[2], 'falsifier', '写明反证条件、代价指标与稳健性检查。')
  if (!plan.risks.trim() || !plan.errors.trim()) add(steps[2], 'risks', '说明主要偏差及错误分类。', false)
  if (dev) {
    let message = ''
    if (!dev.input.trim()) message = '尚未填写开发集运行记录。请在保留测试前明确候选条件和选择规则。'
    else {
      try {
        const result = developmentDecision(plan, dev)
        if (!dev.confirmed || !dev.source.trim()) message = '核对开发集来源与择优记录，确认未使用保留测试集。'
        else if (!result.winner) message = '开发集没有符合条件的候选。请记录负结果，重新设计后再验证。'
      } catch { message = '请修正开发集择优规则或多轮运行记录。' }
    }
    if (message) add(steps[2], 'treatment', message)
  }
  return issues
}

export type CheckField = keyof Protocol | 'planning'
export function designChecks(paper: Paper) {
  const checks: { step: DesignStep; field: CheckField; message: string; blocking?: boolean }[] = planChecks(paper.plan, paper.development)
  const testProblem = paper.mechanismTest && mechanismProblem(paper.mechanismTest)
  if (testProblem) checks.push({ field: 'check', step: steps[2], message: testProblem })
  if (paper.planning && !precisionReport(paper)) {
    checks.push({ field: 'planning', step: steps[1], message: '补全试点、增益假设与测算依据，或移除未使用的测算。' })
  }
  return checks
}

export function contrastTable(plan: Protocol, dev?: Development): AnalysisTable {
  const selected = confirmedDecision(plan, dev)?.winner
  return { title: '配对实验矩阵', columns: ['实验组', '实施方案', '要回答的问题'], rows: [
    ['A · 基线', plan.baseline, '在共同预算下，原方案表现如何？'],
    ['B · 改进', plan.treatment + (selected ? '　固定 ' + selected.code + ' ' + selected.label : ''), 'B 相对 A 是否达到预设改进幅度？'],
    ['C · 消融', plan.ablation, '移除关键机制后，B 的增益是否减弱？'],
    ['稳健性复验', plan.check, '收益是否依赖某一切分、场景或参数？'],
  ] }
}

export function effectTables(evidence: Evidence): AnalysisTable[] {
  const { comparison: c, interval, mechanismInterval, slices } = evidence
  const percent = (n: number) => (n * 100).toFixed(2)
  const ci = (values: [number, number] | null) => values ? '[' + values.map(signedPoints).join(', ') + ']' : '无法估计'
  const main: AnalysisTable = { title: '配对比较（得分按 0–100，增益以百分点计）', columns: ['比较', '参照分', '改进分', '增益', '95% 区间'],
    rows: [['B 对 A', percent(c.baseline), percent(c.treatment), signedPoints(c.gain), ci(interval)]] }
  if (c.ablation !== undefined && c.mechanismGain !== undefined) main.rows.push(['B 对 C', percent(c.ablation), percent(c.treatment),
    signedPoints(c.mechanismGain), ci(mechanismInterval)])
  const tables = [main]
  if (evidence.mechanism) tables.push(mechanismTable(evidence.mechanism))
  if (slices.length) tables.push({ title: '分层比较（探索性）', columns: ['分层', '配对数', '基线分', '改进分', '增益'],
    rows: slices.map(({ name, comparison: item }) => [name, item.n, percent(item.baseline), percent(item.treatment), signedPoints(item.gain)]) })
  return tables
}

export function disposition(paper: Paper) {
  if (!paper.evidence) return '尚未提交配对结果。'
  if (paper.evidence.example) return '演示结果不进入论文。'
  if (!canReport(paper)) return '仅供试算，需补充实测结果来源并确认数据性质。'
  return (paper.lockedAt && !uncertainHoldout(paper.evidence.overlap) && (!paper.development || confirmedDecision(paper.plan, paper.development)?.winner) ?
    '按本机锁定方案记录' : '探索性分析') + ' · ' + paper.evidence.comparison.n + ' 对 · ' +
    metricTitle(paper.plan) + ' 增益 ' + signedPoints(paper.evidence.comparison.gain) + ' 个百分点'
}

export function paperSections(paper: Paper) {
  const plan = paper.plan
  const dev = paper.development
  const decision = confirmedDecision(plan, dev)
  const holdout = holdoutCheck(paper)
  const planning = precisionReport(paper)
  const revision = paper.revision
  const verified = plan.citations.filter(item => item.checked && item.title.trim() && item.locator.trim() && item.finding.trim() && item.gap.trim())
  const recorded = canReport(paper)
  const evidence = paper.evidence
  const fill = (value: string) => value.trim() || '【待补充】'
  return [
    { title: '一、研究问题与贡献', lines: [
      ...(revision?.aim ? ['复验目标　' + revision.aim, '上轮依据　' + revision.motive,
        '本轮调整　' + revision.action, '上轮本机版本　' + revision.date + ' · ' + revision.parentId] : []),
      '研究问题　' + fill(plan.question), '现有瓶颈　' + fill(plan.puzzle),
      '作用机制　' + fill(plan.mechanism), '预期贡献与适用条件　' + fill(plan.contribution),
    ] },
    { title: '二、文献依据与研究缺口', lines: verified.length ? verified.flatMap((entry, i) =>
      ['[' + (i + 1) + '] ' + entry.title + ' · ' + entry.locator, '已核读的发现　' + entry.finding, '与本研究的距离　' + entry.gap]) :
      ['【待核读】补入已核对原文的题录、页码或表号、已有结论及其适用边界。当前选题为待论证的研究设想。'] },
    { title: '三、数据、标注与识别条件', lines: [
      '样本来源与纳排规则　' + fill(plan.corpus), '独立单位　' + fill(plan.unit), '样本量依据　' + fill(plan.sample),
      '参照答案　' + fill(plan.gold), '可用信息边界　' + fill(plan.boundary), '切分与泄漏检查　' + fill(plan.split),
      '授权与隐私　' + fill(plan.privacy),
      ...(recorded && paper.ratings ? [reviewNote(paper.ratings)] : []),
      ...(planning?.lines ?? []),
      ...(paper.audit ? ['样本审计　' + paper.audit.alias + '，工作表版本 ' + paper.audit.revision + '，' +
        (paper.audit.filtered ? '已使用样本筛选。' : '覆盖全部记录。') + paper.audit.method, ...paper.audit.warnings] : []),
    ], tables: [...(paper.audit ? [paper.audit.table] : []), ...(planning ? [planning.table] : [])] },
    { title: '四、优化机制与实验设计', lines: [
      '主假设　' + hypothesis(plan), '判定依据　' + fill(plan.rationale), '控制变量　' + fill(plan.controls),
      '资源预算　' + fill(plan.budget), '反证条件　' + fill(plan.falsifier),
      ...(paper.mechanismTest ? mechanismDesign(paper.mechanismTest) : []),
      ...(dev ? [
        '开发集优化因素　' + fill(dev.factor), ...dev.levels.map((v, i) => 'B' + (i + 1) + '　' + fill(v)),
        '竞争性解释　' + fill(dev.rival), '识别检验　' + fill(dev.probe),
        '择优规则　' + decisionRule(dev, plan.threshold),
        ...(decision ? ['开发记录　' + dev.source + '，共 ' + decision.count + ' 个配对轮次。各轮增益范围只反映本次运行波动。',
          decision.winner ? '拟在保留测试中使用 ' + decision.winner.code + '　' + decision.winner.label :
            '开发集没有符合约束的候选，本轮未选定用于独立验证的改进条件。'] : ['【待确定】核对开发集实验后再固定候选条件。']),
      ] : []),
    ], tables: [...(decision ? [decisionTable(decision)] : []), contrastTable(plan, dev)] },
    { title: '五、评价方法与结果', lines: [
      '主指标为 ' + metricTitle(plan) + '。' + metrics[plan.metric].definition,
      recorded && evidence?.repetitions === 0 ? '只有一个独立组，未进行自助重采样，无法计算组间不确定性。' :
        '以正值表示改进。按同源组配对自助重采样 2,000 次，种子为 ' + plan.seed + '，每次重算主指标，取第 2.5 与 97.5 百分位点。同源组留空时每个编号独立。',
      '代价和约束　' + fill(plan.guard),
      ...(recorded && evidence ? [disposition(paper), '结果来源　' + paper.dataNote,
        '独立组数为 ' + evidence.clusters + '。' + (evidence.classes.length ? '固定类别集合为 ' + evidence.classes.join('、') + '。' : ''),
        ...(overlapReading(evidence.overlap) ? [overlapReading(evidence.overlap)] : []),
        ...evidenceReading(evidence, plan.threshold), ...(holdout ? [holdout.note] : [])] :
        ['【结果待填】报告 A、B、C 在同一测试集上的得分、配对差值和区间。']),
    ], tables: recorded && evidence ? effectTables(evidence) : [] },
    { title: '六、稳健性、错误分析与局限', lines: [
      '复验安排　' + fill(plan.check), '错误编码　' + fill(plan.errors), '解释边界　' + fill(plan.risks),
      '复核记录　' + (recorded ? fill(paper.observations) : '【待实测后补充】'),
      '对设计质疑的回应　' + fill(paper.response),
    ] },
  ]
}
