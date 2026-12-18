import { toolInput, type AiTool } from './ai-tools-api'
import { cellIssue, type RecordRow, type Variable } from './research'
import { type AgentJob, type AgentReview } from './agent-types'
import { type AgentWorkspace } from './agent-workspace'
import { metrics, metricChoices, tracks, type Metric, type Track } from './lab/topics'
import { type PairSetup } from './lab/pair-data'
import { workerTask } from './worker-task'
import { measure } from './cell-number'
import { improvementEvidence } from './assistant-improvement'
import { consistentSettings, directMethods, explains, numericPlan, positiveInstructions, specificMethods } from './agent-analysis-intent'
import { methods, type MethodSpec } from './analysis-methods'
import { namedFigures, objective } from './agent-purpose'
import { requestedMeasures } from './agent-measures'
import type { PairedFacts } from './agent-claims'

type Dictionary = Map<string, Variable>
type Summary = { detail: string; output: unknown; review?: AgentReview; warnings?: string[] }
const fieldsInput = { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 10, description: '不同的工作表字段 ID，按检查顺序排列。' }
const numberId = { type: 'string', description: '数值字段 ID。' }
export const reviewTools: (AiTool & { label: string })[] = [
  { name: 'find_fields', label: '查找字段', description: '按字段名称关键词检索整张表，返回匹配字段的 ID 和类型，不检索单元格。',
    input: toolInput({ query: { type: 'string', maxLength: 80 } }, ['query']) },
  { name: 'profile_fields', label: '核对字段质量', description: '分字段检查有效值、空白、自定义缺失、无效值和不同取值数。只返回数量。',
    input: toolInput({ fields: fieldsInput }, ['fields']) },
  { name: 'trace_sample', label: '追踪样本变化', description: '按筛选和指定字段的顺序核对每步新增排除量及最终共同有效样本。省略字段只核对已保存的筛选。',
    input: toolInput({ fields: fieldsInput }) },
  { name: 'compare_correlations', label: '复核相关性', description: '仅在用户要求比较相关方法或复核相关稳健性时使用。对同一对数值字段的同一完整样本并列计算 Pearson 和 Spearman，保留两组结果。',
    input: toolInput({ x: numberId, y: numberId }, ['x','y']) },
  { name: 'verify_outputs', label: '核对本轮结果', description: '读取本轮已生成的正式统计、图表、核对表及样本量，检查是否还缺步骤。不会产生新计算。',
    input: toolInput({}) },
]
export const comparisonTool = {
  name: 'compare_experiments', label: '配对评估',
  description: '按用户明确指定的指标，在所选工作表上配对比较基线和改进版本。标准角色列由本机匹配，模型不能替换字段、切分样本或猜测 K 值。',
  input: toolInput({ metric: { type: 'string', enum: Object.keys(metrics) },
    k: { type: 'integer', minimum: 1, maximum: 100, description: '仅检索任务使用用户指定的截断位次。' } }, ['metric']),
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')

export function findFields(dictionary: Dictionary, query: string): Summary {
  const key = normalize(query)
  if (!key || key.length > 80) throw new Error('请给出简短的字段名关键词。')
  const matching = [...dictionary].filter(([, f]) => normalize(f.name).includes(key))
    .sort(([, a], [, b]) => Number(normalize(b.name) === key) - Number(normalize(a.name) === key))
  const fields = matching.slice(0, 20).map(([id, field]) => ({ id, name: field.name.slice(0, 100), type: field.type }))
  const labels = fields.slice(0, 8).map(item => item.name).join('、')
  return { output: { total: matching.length, fields }, detail: matching.length
    ? '找到 ' + matching.length + ' 个字段。' + labels + (matching.length > 8 ? '等。' : '。') : '没有找到包含该关键词的可分析字段。' }
}

export function reviewFields(dictionary: Dictionary, input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > 10 || input.length !== new Set(input).size) {
    throw new Error('请指定 1 至 10 个不同的字段。')
  }
  return input.map(id => {
    const field = dictionary.get(id)
    if (!field) throw new Error('没有找到该字段，请先查找字段并核对编号。')
    return { id: id as string, field }
  })
}

export function fieldReview(dictionary: Dictionary, input: unknown, sample: RecordRow[]): Summary {
  const selected = reviewFields(dictionary, input)
  const fields = selected.map(({ id, field }) => {
    const counts = { blank: 0, code: 0, invalid: 0 }
    const distinct = new Set<string>()
    for (const row of sample) {
      const value = row.values[field.id] ?? null
      const issue = cellIssue(value, field)
      if (issue) counts[issue]++
      else distinct.add(String(field.type === 'number' ? measure(value) : value))
    }
    return { id, name: field.name.slice(0, 100), type: field.type, distinct: distinct.size,
      valid: sample.length - counts.blank - counts.code - counts.invalid, ...counts }
  })
  const detail = fields.slice(0, 4).map(item =>
    item.name + '有效 ' + item.valid + ' / ' + sample.length + ' 条，不同取值 ' + item.distinct + ' 个').join('。') + '。'
  return { detail, output: { sample: sample.length, fields },
    review: { title: '字段质量', detail, table: { title: '字段有效情况', columns: ['字段', '有效', '空白', '缺失代码', '无效', '不同取值'],
      rows: fields.map(v => [v.name, v.valid, v.blank, v.code, v.invalid, v.distinct]) } } }
}

export type FilterCount = { excluded: number; count: number }
export function sampleReview(dictionary: Dictionary, input: unknown, workspace: AgentWorkspace, sample: RecordRow[], rules: FilterCount[]): Summary {
  const selected = input === undefined ? [] : reviewFields(dictionary, input)
  const total = workspace.binding.total
  const steps = rules.map(({ excluded, count }, i) => ({ step: '筛选 ' + (i + 1), excluded, remaining: count }))
  let remaining = sample
  for (const { field } of selected) {
    const next = remaining.filter(row => !cellIssue(row.values[field.id] ?? null, field))
    steps.push({ step: field.name.slice(0, 100), excluded: remaining.length - next.length, remaining: next.length })
    remaining = next
  }
  const excluded = steps.reduce((sum, value) => sum + value.excluded, 0)
  if (remaining.length + excluded !== total) throw new Error('样本变化与工作表数量不一致，请重新选择数据。')
  const detail = '原始 ' + total + ' 条，筛选后 ' + sample.length + ' 条。' + (selected.length
    ? selected.map(v => v.field.name.slice(0, 45)).join('、') + '共同有效 ' + remaining.length + ' 条，另排除 ' + (sample.length - remaining.length) + ' 条。' : '') +
    '合计排除 ' + excluded + ' 条。'
  const review: AgentReview = { title: '样本变化', detail, note: '逐步排除，每条记录只计入首次排除的步骤。调整字段检查顺序会影响分步计数。',
    table: { title: '样本纳入与排除', columns: ['步骤', '本步排除', '剩余记录'], rows: [
      ['原始记录', 0, total], ...steps.map(s => [s.step, s.excluded, s.remaining]),
    ] } }
  return { detail, review, output: { total, sample: sample.length, jointlyValid: remaining.length, excluded,
    steps: steps.slice(0, 40), stepCount: steps.length } }
}

// Derive requirements from the user's instructions, independent of the plan
// a provider proposes. Explanations and explicitly excluded steps are optional.
export function requestedOperations(text: string) {
  const instructions = positiveInstructions(text)
  return {
    profile: /字段质量|字段概况|字段概览|变量质量|各列缺失/u.test(instructions),
    trace: /追踪.{0,16}样本|样本流失|样本变化|样本纳入与排除|共同有效样本|样本筛选过程/u.test(instructions),
    stats: !!(specificMethods(instructions).length || directMethods(instructions).length) ||
      /(?:计算|统计|求).{0,15}(?:均值|平均值|中位数|标准差|相关系数)/u.test(instructions),
    chart: !!namedFigures(instructions,[]).length || /(?:画|绘|作|做|附|加|配|补|生成|输出|显示|展示|给出).{0,16}图|可视化/u.test(instructions),
  }
}

// A named column that cannot be resolved is different from a request for
// the whole sheet. Inspect only text next to an explicit review request.
export function reviewFieldHint(text: string) {
  const q = normalize(text).replace(/(?:吗|吧|呢)?[。?!]*$/u, '')
  const label = /(?:追踪样本变化|核对字段质量|检查字段质量|核对变量质量)(?:[:、]|字段名?)?([^，,。；;]+)$/u.exec(q)?.[1] ??
    /(?:核对|检查|追踪)(?:一下)?(.+?)的(?:字段质量|变量质量|样本变化|样本流失)/u.exec(q)?.[1]
  return !!label && !/^(?:这张|所有|全部|每个|各个|当前|全|所选|本|整张|该|这个|输入|的|一下|已保存|样本|筛选|规则|应用|后|数据|工作|表|范围|字段|列|情况|过程|结果|分析|项目)+$/u.test(label)
}

// A successful call for a different method, figure or pair of variables is
// not the requested deliverable. Leave open-ended choices up to the model.
export function missingOutputs(text: string, named: Variable[], jobs: AgentJob[]) {
  const instructions = positiveInstructions(text)
  const missing: { tool: string; label: string; kind: string }[] = []
  const expected = numericPlan(text, named)?.settings
  for (const method of specificMethods(instructions)) {
    if (!jobs.some(job => job.kind === 'analysis' && job.settings.method === method &&
        (!expected || consistentSettings(expected, job.settings)))) {
      missing.push({ tool: 'run_analysis', label: methods[method].label, kind: method })
    }
  }
  const matchesPair = (x: string, y?: string) => named.length !== 2 || named.every(v => v.id === x || v.id === y)
  const declared = directMethods(instructions)
  const focus = objective(instructions,named)
  if (!declared.length && !specificMethods(instructions).length && !focus.overview &&
      (requestedMeasures(instructions).selected.length || focus.combined) && named.length && !/填补|插补|填入|填充|填为/u.test(instructions)) {
    if (focus.methods.has('grouped')) declared.push('grouped')
    else if (focus.methods.has('describe')) declared.push('describe')
  }
  for (const method of declared) {
    const spec: MethodSpec = methods[method]
    const results = jobs.flatMap(job => job.kind === 'analysis' && job.settings.method === method ? [job.settings] : [])
    const each = (method === 'describe' || method === 'frequencies') && declared.length === 1 && !focus.overview &&
      named.length > 1 && named.length <= 8 && !/追踪|样本变化|字段质量|字段概况/u.test(instructions)
    if (each) {
      for (const f of named) if (!results.some(s => s.outcome === f.id)) {
        missing.push({ tool:'run_analysis', kind:method, label:spec.label + '（' + f.name + '）' })
      }
      continue
    }
    const matched = spec.second ? results.some(s => matchesPair(s.outcome, s.group)) :
      !!results.length && (named.length !== 1 || results.some(s => s.outcome === named[0].id))
    if (!matched) missing.push({ tool: 'run_analysis', label: spec.label, kind: method })
  }
  for (const [label, chart] of namedFigures(instructions,named)) {
    if (!jobs.some(job => job.kind === 'chart' && job.chart === chart &&
      (job.y ? matchesPair(job.x, job.y) : named.length !== 1 || named[0].id === job.x))) {
      missing.push({ tool: 'draw_chart', label, kind: chart })
    }
  }
  return missing
}

export function correlationRequested(text: string) {
  return !explains(text) && !/偏相关|部分相关|相关(?:系数)?矩阵/u.test(text) && /相关.{0,18}(?:交叉核对|稳健|敏感性|复核|对照)|(?:复核|稳健|敏感性|对照).{0,18}相关|(?:pearson|皮尔逊).{0,25}(?:spearman|斯皮尔曼)|(?:spearman|斯皮尔曼).{0,25}(?:pearson|皮尔逊)/iu.test(text) &&
    !/(?:不要|不需要|不用|无需|排除|仅用|只用|只做).{0,12}(?:pearson|皮尔逊|spearman|斯皮尔曼|稳健|复核)/iu.test(text)
}

const patterns: [RegExp, Metric][] = [
  [/宏(?:平均)?f1|macrof1|macro-f1/iu, 'macroF1'], [/准确率|\baccuracy\b/iu, 'accuracy'],
  [/ndcg/iu, 'ndcg'], [/recall|召回率/iu, 'recall'], [/mrr|平均倒数排名/iu, 'mrr'],
  [/约束满足率/u, 'coverage'], [/约束违反率/u, 'violation'], [/严格通过率/u, 'pass'],
]

export function experimentIntent(text: string, clarification?: string): { setup?: PairSetup; question?: string } | undefined {
  if (explains(text) || /(?:不做|无需|不用|不要|跳过|取消).{0,8}配对(?:评估|实验)/u.test(text)) return
  const goal = normalize(text)
  const reply = normalize(clarification ?? '')
  const selection = clarification ? text.split('\n').slice(1).reverse()
    .map(line => patterns.filter(([rule]) => rule.test(normalize(line)))).find(hits => hits.length) ?? [] : []
  const metricHits = selection.length ? selection : patterns.filter(([rule]) => rule.test(goal))
  const retrieving = /(?:ndcg|recall|mrr|召回率|平均倒数排名)@/iu.test(goal)
  if (!/配对评估|配对实验|基线.{0,50}改进|改进.{0,50}基线|评估.{0,18}(?:判决预测|法律检索|法律信息检索|合同生成)/u.test(goal) &&
    !(metricHits.length && /对比|比较|计算|测算|评估|复核/u.test(goal) && (retrieving || /基线|改进|配对/u.test(goal)))) return
  if (metricHits.length !== 1) return { question: '这次配对评估用哪个主指标？请指定一个预先选定的指标。' }
  const metric = metricHits[0][1]
  const track = (Object.keys(tracks) as Track[]).find(t => metricChoices[t].includes(metric))!
  if ((/判决预测/u.test(goal) && track !== 'predict') || (/法律(?:信息)?检索/u.test(goal) && track !== 'search') ||
      (/合同生成/u.test(goal) && track !== 'contract')) return { question: '评估指标与研究方向不符，请核对本次配对比较的主指标。' }
  const positions = (s: string) => [...s.matchAll(/(?:@|k[=为:]?|前)(\d+)(?![\d.])/giu)].map(m => Number(m[1]))
  const corrected = /^\d+$/u.test(reply) ? [Number(reply)] : positions(reply)
  const cuts = corrected.length ? corrected : positions(goal)
  const k = track === 'search' ? cuts[0] : 0
  if (track === 'search' && (!k || k > 100 || new Set(cuts).size !== 1)) return { question: '请指定唯一的检索截断位置 K，范围为 1 至 100。' }
  return { setup: { metric, track, k } }
}

export async function compareExperiments(setup: PairSetup, workspace: AgentWorkspace, sample: RecordRow[], signal: AbortSignal): Promise<Summary & { improvement: Summary; facts: PairedFacts }> {
  const { mapPairSheet, suggestPairColumns } = await import('./lab/pair-sheet')
  const { pairedComparison, signedPoints } = await import('./lab/paired')
  signal.throwIfAborted()
  const corpus = { dataset: workspace.scope.data, rows: sample, projectName: '', filtered: workspace.binding.scope === 'filtered', filters: [] }
  const fields = suggestPairColumns(corpus, setup.track, { requireUnique: true })
  const variables = fields.map(id => corpus.dataset.variables.find(v => v.id === id))
  if (!fields.slice(0, 4).every(Boolean) || variables.slice(1, 4).some(v => v?.type === 'identifier')) {
    throw new Error('无法明确匹配编号、参照、基线和改进列。请在人工智能研究的配对评估中核对列名和角色。')
  }
  const label = metrics[setup.metric].name.replace('@K', '@' + setup.k)
  const seed = 42
  const { input } = mapPairSheet(corpus, fields, setup)
  const job = { setup, input, seed }
  const result = await workerTask(() => new Worker(new URL('./lab/analysis.worker.ts', import.meta.url), { type: 'module' }),
    () => ({ kind: 'compare', config: job }), () => pairedComparison(job), signal)
  signal.throwIfAborted()
  const { comparison: c, clusters, repetitions, interval } = result
  if (c.n !== sample.length || c.wins + c.losses + c.ties !== c.n || !Number.isFinite(c.gain)) throw new Error('配对结果未通过数量核对。')
  const scale = setup.metric === 'accuracy' || setup.track === 'contract' ? ' 个百分点' : ' 分（百分制）'
  const percent = (n: number) => (100 * n).toFixed(2)
  const ci = interval ? interval.map(signedPoints).join(' 至 ') : '同源组不足，未估计'
  const detail = tracks[setup.track] + ' · ' + label + '。配对 ' + c.n + ' 条，' + clusters + ' 个独立组。基线 ' + percent(c.baseline) +
    '，改进版 ' + percent(c.treatment) + '，按改善方向计 ' + signedPoints(c.gain) + scale + '。增益的 95% 区间为 ' + ci + '。'
  const note = '指标按百分制显示，' + (metrics[setup.metric].higher ? '越高越好。' : '越低越好，增益按基线减改进版计算。') +
    '按' + (fields[6] ? '同源组' : '配对单位') + '重抽样 ' + repetitions + ' 次，随机种子 ' + seed +
    '。仅比较已给出的输出，未核验训练集与测试集是否重叠。'
  const warnings = [!fields[6] ? '未提供同源组，将每个配对单位视为独立。' : '',
    clusters < 20 ? '独立组较少，区间估计可能不稳定。' : '',
    interval && interval[1] - interval[0] < 1e-12 ? '区间退化为单点，无法据此判断稳定性。' : '',
    interval && interval[0] <= 0 && interval[1] >= 0 ? '区间包含零，当前证据不足以确认改进方向。' : ''].filter(Boolean)
  // No examples, labels, identifiers, slices, group names or raw rankings leave the workstation.
  const output = sample.length < 5 || clusters < 5 ? { n: c.n, clusters, limited: true, metric: label } :
    { metric: label, unit: '0–1', higherIsBetter: metrics[setup.metric].higher, n: c.n, clusters, baseline: c.baseline,
      treatment: c.treatment, gain: c.gain, interval95: interval, repetitions, seed, warnings }
  return { detail, warnings, output, facts: { n: c.n, clusters, gain: c.gain, interval }, improvement: improvementEvidence(setup, result, signedPoints),
    review: { title: '配对评估', detail, note: note + warnings.join(''),
    table: { title: label + '配对结果', columns: ['项目', '结果'], rows: [
      ['研究方向', tracks[setup.track]], ['参照列', variables[1]!.name], ['基线列', variables[2]!.name],
      ['改进列', variables[3]!.name], ['配对数', c.n], ['独立组', clusters], ['基线得分', percent(c.baseline)],
      ['改进得分', percent(c.treatment)], ['改善方向增益', signedPoints(c.gain)], ['95% 区间', ci],
      ['逐项改善 / 退步 / 持平', [c.wins, c.losses, c.ties].join(' / ')],
    ] } } }
}
