import { methods, type AnalysisMethod } from './analysis-methods'
import { completeCases, displayValue, type RecordRow, type Settings, type Variable } from './research'
import { aliases } from './agent-categories'
import { independentMeans } from './agent-measures'

const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')
export const explains = (s: string) => /什么是|如何|怎么|原理|区别|含义|是什么|适用条件|知识卡片|概念|定义|讲解|解释一下|论文设计|研究设计|评估方案|what is|explain\b/iu.test(s)
const exclusion = /不要|不用|不必|无需|不需要|不做|先不|取消|移除|去掉|跳过|别(?:加|做|附|放|画|列|给|再|用|输出)/u
export function positiveInstructions(text: string) {
  return text.split(/[，,；;。！？\n]/u).filter(s => !explains(s))
    .map(s => compact(s).split(exclusion)[0]).filter(Boolean).join('，')
}

export function unsupportedModel(s: string) {
  return /因果|倾向得分|中介效应|固定效应|随机效应|面板回归|断点回归|分位数回归|加权回归|稳健回归|聚类|双重差分|工具变量|逐步回归|交互项|多项式|无截距|不含截距|岭回归|正则化|非线性回归|lasso|probit|(?:有序|多项|多分类|条件|混合|加权)(?:logit|logistic|逻辑|逻辑斯蒂)|泊松回归|poisson|(?:^|[^a-z])(?:did|2sls|hc[01245])(?:$|[^a-z])/iu.test(s)
}

const requests = {
  logistic: /(?:^|[^a-z])(?:logistic|logit)(?:regression)?(?:$|[^a-z])|逻辑(?:斯蒂)?回归|二元回归/iu,
  linear: /线性回归|最小二乘|(?:^|[^a-z])ols(?:$|[^a-z])|hc3|异方差稳健标准误|方差膨胀因子|(?:^|[^a-z])vif(?:$|[^a-z])|linearregression|[\p{L})]~[\p{L}_]/iu,
  partial: /偏相关|部分相关|partialcorrelation/iu,
  matrix: /相关(?:系数)?矩阵|correlationmatrix/iu,
  reliability: /量表信度|信度分析|内部一致性|cronbach|克朗巴赫|克隆巴赫/iu,
  oneSample: /单样本(?:t|均值)检验|onesamplet(?:test)?/iu,
}
type Method = keyof typeof requests
export function specificMethods(instructions: string) {
  if (unsupportedModel(instructions)) return []
  return (Object.keys(requests) as Method[]).filter(key => requests[key].test(instructions))
}

// Keep the local interpreter and the model's completion checks on the same
// names. Generic requests for a correlation still leave the estimator open.
const direct: [RegExp, AnalysisMethod][] = [
  [/spearman|斯皮尔曼/iu, 'spearman'], [/kendall|肯德尔/iu, 'kendall'], [/pearson|皮尔逊/iu, 'pearson'],
  [/fisher|费舍尔/iu, 'fisher'], [/卡方/iu, 'chiSquare'], [/交叉表|列联表/iu, 'crosstab'],
  [/mann.?whitney/iu, 'mannWhitney'], [/wilcoxon/iu, 'wilcoxon'], [/配对(?:样本)?t检验/iu, 'paired'],
  [/welch|独立样本t检验/iu, 'welch'], [/方差分析|anova/iu, 'anova'], [/正态性/iu, 'normality'],
  [/离群|异常值|outliers?/iu, 'distribution'], [/kruskal/iu, 'kruskal'], [/mcnemar/iu, 'mcnemar'],
  [/分组(?:描述|统计)/iu, 'grouped'], [/频数|频率表/iu, 'frequencies'], [/(?<!分组)描述性?统计/iu, 'describe'],
]

export function directMethods(instructions: string) {
  if (unsupportedModel(instructions)) return []
  const text = instructions.replace(/(?:pearson|皮尔逊)(?:相关(?:系数)?矩阵|correlationmatrix)/giu, '')
  const names = direct.filter(([pattern]) => pattern.test(text)).map(([, method]) => method)
  if (independentMeans(text) && !names.some(name => name !== 'grouped')) names.push('welch')
  // Each of these tests already produces the requested descriptive breakdown.
  return names.filter(name => !(name === 'grouped' && names.some(v => ['welch','anova','mannWhitney','kruskal'].includes(v))) &&
    !(name === 'crosstab' && names.some(v => ['chiSquare','fisher','mcnemar'].includes(v))))
}

export type RoleChoice = { role: 'outcome' | 'control' | 'event'; labels: string[] }
type Plan = { settings: Settings; question?: never; choice?: never } | { question: string; settings?: never; retry: boolean; choice?: RoleChoice }
const ask = (question: string, retry = true, choice?: RoleChoice): Plan => ({ question, retry, choice })

export function roleReply(text: string, choice?: RoleChoice) {
  if (!choice) return text
  const prompt = compact(text)
  if (choice.role === 'event') {
    const index = choice.labels.findIndex(label => compact(label) === prompt)
    return index < 0 ? text : '事件编号为类别' + (index + 1)
  }
  const hits = choice.labels.filter(s => compact(s) === prompt || compact(s).replace(/\([^()]+\)$/u, '') === prompt)
  return hits.length === 1 ? (choice.role === 'outcome' ? '因变量为' : '控制变量为') + hits[0] : text
}
const key = (i: number) => '\uE000' + i + '\uE001'
const ids = (text: string) => [...text.matchAll(/\uE000(\d+)\uE001/gu)].map(match => Number(match[1]))
const escaped = (text: string) => text.replace(/[.*+?^$()|[\]{}\\]/gu, '\\$&')

// Replace only known column labels, from longest to shortest. A unit-free
// name shared by two different columns must be clarified first.
function marked(instructions: string, fields: Variable[]) {
  const labels = new Map<string, number>()
  fields.forEach((field, i) => {
    const full = compact(field.name)
    const short = full.replace(/\([^()]+\)$/u, '').replace(/分类$/u, '')
    for (const label of new Set([full, short.length >= 2 ? short : full])) {
      if (label && !/[\uE000\uE001]/u.test(label)) labels.set(label, labels.has(label) ? -1 : i)
    }
  })
  const names = [...labels.keys()].sort((a, b) => b.length - a.length).map(escaped)
  if (!names.length) return ''
  // Prevent a field called 'x' or 'n' from matching inside an English word.
  const pattern = new RegExp(names.join('|'), 'gu')
  return instructions.replace(/[\uE000\uE001]/gu, '').replace(pattern, (label, pos: number, text: string) => {
    if (/^[a-z0-9_]/iu.test(label) && /[a-z0-9_]/iu.test(text[pos - 1] ?? '') ||
      /[a-z0-9_]$/iu.test(label) && /[a-z0-9_]/iu.test(text[pos + label.length] ?? '')) return label
    const index = labels.get(label)!
    return index < 0 ? '\uE002' : key(index)
  })
}

const role = /(?:因变量|被解释变量|结果变量|响应变量)/u
function outcomes(text: string) {
  const found = new Set<number>()
  for (const clause of text.split(/[，；]/u)) {
    for (const match of clause.matchAll(/(?:因变量|被解释变量|结果变量|响应变量)(?:选用|设为|指定为|为|是|用|选|[:=])?((?:\uE000\d+\uE001(?:和|及|与|、|以及)?)+)/gu)) {
      for (const item of ids(match[1])) found.add(item)
    }
    for (const match of clause.matchAll(/((?:\uE000\d+\uE001(?:和|及|与|、|以及)?)+)(?:作为|选作|设为|为|是|作|当作)(?:因变量|被解释变量|结果变量|响应变量)/gu)) {
      for (const item of ids(match[1])) found.add(item)
    }
  }
  return [...found]
}

function controlIds(text: string) {
  const selected = new Set<number>()
  for (const match of text.matchAll(/控制(?:变量|了)?(?:设为|是|为|[:=])?((?:\uE000\d+\uE001(?:、|及|和|与|以及)?)+)|((?:\uE000\d+\uE001(?:、|及|和|与|以及)?)+)(?:作为|为|作|是)控制变量/gu)) {
    for (const id of ids(match[1] ?? match[2])) selected.add(id)
  }
  return [...selected]
}

function testValue(text: string) {
  const raw = text.normalize('NFKC').replace(/−/gu, '-')
  const values = [...raw.matchAll(/(?:检验值|假设均值|原假设均值|比较值|均值等于|μ0)\s*(?:设为|为|是|[:=])?\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?=\s*(?:$|[。!?\n;]|,(?!\d)|天|元|年))/gu)]
    .map(match => Number(match[1]))
  const reply = raw.split('\n').at(-1)?.trim()
  if (raw.includes('\n') && reply && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(reply)) values.push(Number(reply))
  return new Set(values).size === 1 && Number.isFinite(values[0]) ? values[0] : undefined
}

export function numericPlan(text: string, named: Variable[], sample?: RecordRow[]): Plan | undefined {
  const instructions = positiveInstructions(text)
  const requested = specificMethods(instructions)
  if (!requested.length) return
  if (requested.length > 1) return ask('请先选定一项分析并明确各字段的用途，完成后可以继续下一项。', false)
  const method = requested[0]
  if (method === 'matrix' && /spearman|kendall|秩相关|斯皮尔曼|肯德尔/u.test(instructions)) {
    return ask('本机相关矩阵使用 Pearson 系数。秩相关请指定两个字段，单独选择 Spearman 或 Kendall。', false)
  }
  if (named.length > 40) return ask('一次选择的字段过多，请按方法要求缩小范围。', false)
  const markedText = marked(instructions, named)
  if (markedText.includes('\uE002')) return ask('有多个字段使用相同简称。请带上单位重新指定完整字段名。', false)
  if (/\uE001(?:和|与|以及|、)(?!\uE000|控制|因变量|解释变量|自变量)|[\p{L}\d)](?:和|与|、)\uE000/u.test(markedText)) {
    return ask('未能确认列出的所有字段。请使用工作表中的完整字段名重新指定。', false)
  }
  const indexes = [...new Set(ids(markedText))]
  const fields = indexes.map(i => named[i])
  if (method === 'logistic') {
    const categories = fields.filter(v => v.type === 'category')
    const predictors = fields.filter(v => v.type === 'number')
    const roles = outcomes(markedText)
    if (categories.length !== 1 || !predictors.length || predictors.length > methods.logistic.multiple.max) {
      return ask('二元 Logistic 回归需要一个二分类因变量和 1 至 15 个数值解释变量。', categories.length < 2 && predictors.length <= 15)
    }
    const outcome = categories[0]
    if (role.test(markedText) && (roles.length !== 1 || named[roles[0]].id !== outcome.id)) {
      return ask('请核对因变量。二元 Logistic 回归要求因变量是二分类字段。', false)
    }
    if (!sample) return ask('请先核对所选范围的事件类别。')
    const levels = aliases(outcome, sample)
    if (levels.length !== 2 || aliases(outcome, completeCases(sample, fields)).length !== 2) {
      return ask('二元 Logistic 回归需要两个有效类别，且两个类别在完整记录中都要有样本。请核对分类和缺失情况。', false)
    }
    const selected = [...instructions.matchAll(/事件(?:编号)?(?:为|是|[:=])?(类别[12])(?=$|[，。])/gu)]
    if (selected.length !== 1) {
      return ask('请选择要预测的事件。另一类别作为参照，模型只会收到类别编号。', true, {
        role: 'event', labels: levels.map(({ value, alias }) => alias + ' · ' + displayValue(value, outcome).slice(0, 70)),
      })
    }
    const event = levels.find(item => item.alias === selected[0][1])!.value
    return { settings: { method, outcome: outcome.id, group: '', extra: predictors.map(v => v.id), event } }
  }
  if (fields.some(f => f.type !== 'number')) return ask(methods[method].label + '需要数值字段。请核对字段类型后重新指定。', false)
  const keys = fields.map(v => v.id)
  if (method === 'oneSample') {
    if (keys.length !== 1) return ask('单样本 t 检验需要一个数值字段。请指定要检验的字段。', !keys.length)
    const value = testValue(text)
    if (value === undefined) return ask('请明确单样本 t 检验的检验值，直接回复一个数值即可。')
    return { settings: { method, outcome: keys[0], group: '', testValue: value } }
  }
  const spec = methods[method]
  const count = method === 'partial' ? 2 : 1
  if (keys.length < count + spec.multiple.min) return ask(method === 'linear' ? '请指定一个数值因变量和至少一个数值解释变量。' :
    method === 'partial' ? '请指定要比较的两个数值字段，并明确要控制的数值字段。' : spec.label + '需要至少两个数值字段。')
  if (keys.length > count + spec.multiple.max) return ask(spec.label + '最多接受 ' + (count + spec.multiple.max) + ' 个字段。', false)
  if (method === 'linear') {
    const roles = outcomes(markedText)
    let dependent = roles.length === 1 ? roles[0] : undefined
    if (markedText.includes('~')) {
      const equation = markedText.match(/(\uE000\d+\uE001)~(\uE000\d+\uE001(?:\+\uE000\d+\uE001)*)(?=$|[，。])/u)
      if (!equation || ids(equation[0]).length !== keys.length || new Set(ids(equation[0])).size !== keys.length ||
          role.test(markedText) && (roles.length !== 1 || roles[0] !== ids(equation[1])[0])) {
        return ask('请核对回归式。波浪号左侧只指定一个因变量，右侧请用加号连接各解释变量。', false)
      }
      dependent = ids(equation[1])[0]
    }
    if (dependent === undefined) return ask('哪个字段是因变量？其余指定的数值字段将作为解释变量。', roles.length === 0,
      roles.length === 0 ? { role: 'outcome', labels: fields.map(f => f.name) } : undefined)
    const outcome = named[dependent].id
    return { settings: { method, outcome, group: '', extra: keys.filter(id => id !== outcome) } }
  }
  if (method === 'partial') {
    const controls = controlIds(markedText)
    const pair = indexes.filter(id => !controls.includes(id))
    if (!controls.length || pair.length !== 2) return ask('请明确哪些字段是控制变量，其余两个数值字段用于偏相关。', !controls.length,
      !controls.length && fields.length === 3 ? { role: 'control', labels: fields.map(f => f.name) } : undefined)
    return { settings: { method, outcome: named[pair[0]].id, group: named[pair[1]].id, extra: controls.map(i => named[i].id) } }
  }
  return { settings: { method, outcome: keys[0], group: '', extra: keys.slice(1) } }
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id))
export function consistentSettings(expected: Settings, actual: Settings) {
  if (expected.method !== actual.method) return false
  const a = expected.extra ?? [], b = actual.extra ?? []
  if (expected.method === 'matrix' || expected.method === 'reliability') return same([expected.outcome, ...a], [actual.outcome, ...b])
  if (expected.method === 'partial') return same([expected.outcome, expected.group], [actual.outcome, actual.group]) && same(a, b)
  return expected.outcome === actual.outcome && expected.group === actual.group && same(a, b) && expected.testValue === actual.testValue && expected.event === actual.event
}
