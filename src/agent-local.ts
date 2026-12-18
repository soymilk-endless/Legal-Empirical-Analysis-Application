import type { AgentJob } from './agent-types'
import { directMethods, numericPlan, positiveInstructions, specificMethods, unsupportedModel } from './agent-analysis-intent'
import { methods, type AnalysisMethod, type MethodSpec, variableFits } from './analysis-methods'
import { mention, usable } from './report-local'
import { requestedMeasures } from './agent-measures'
import { completeCases, type Dataset, type Variable } from './research'

type LocalAction = { kind: 'question'; text: string; clarification?: 'fields' | 'sheet' | 'audit' } | { kind: 'knowledge'; query: string } |
  { kind: 'saved' } | { kind: 'analysis'; audit: boolean; jobs: AgentJob[]; note?: string }

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')
const knowledgeQuestion = /什么是|怎么理解|什么意思|知识卡片|查阅|概念|定义|如何选择|适用条件|公式|解释一下|含义|是什么|原理|区别|what is|explain\b/iu
const auditQuestion = /缺失|数据质量|查重|重复|异常值|空白|检查数据|检查样本|数据检查|无效|audit|missing|duplicate/iu
const overviewQuestion = /概览|概况|基本情况|全表(?:汇总|统计|描述|分析)|总体描述|整体情况|overview/iu
const outputRequest = /报告|word|pdf|三线表|文档|report/iu
const chartQuestion = /补图|补充图|画张|加图|配图|分组比例图|饼图|折线图|绘图|画图|作图|做图|画一|图表|分布图|柱状图|条形图|散点图|箱线图|直方图|可视化|chart|plot/iu
const followUp = /继续|再|上述|刚才|上(?:一)?轮|上次|上面|前面|相同|这些|换成|改用|改为|同样|沿用|改成|只(?:看|列|保留|比较)|仅(?:看|列|保留|比较)/u

// With no explicit column match, reuse the last calculation only when
// the new request consists of a reference, measures and presentation words.
// An unmatched subject must not silently turn into the previous variable.
export function unmatchedMeasure(text:string) {
  if (!followUp.test(text) || !requestedMeasures(text).selected.length) return false
  const rest = normalize(text)
    .replace(/上(?:一)?轮|上次|以上|上述|上面|这些|这次|前面|之前|刚才|同样|相同|沿用|继续|结果|先前|原来|之前|原有|分组|各组|组间|字段|指标|统计量|描述统计|变量|上表|表格|分析|计算|比较|展示|统计|显示|输出|改为|改用|改成|换成|保留|改看|生成|整理成|做成|形成|导出为?|保存为|制作|下载|三线表|报告|文档|文件|精简|简短|简报|排序|降序|升序|格式|word|pdf|docx?|(?:需|帮)我|只要|请|再|也|把|只|看|列|与|和|及|要|仅|的|按|中(?!位)|就|并|为|给|出|用/giu,'')
    .replace(/均值|平均(?:数|值)?|中位(?:数|值)?|标准差|标准误|方差|最小值?|最大值?|上下四分位数?|(?:第[一三]|上|下)?四分位数?|q[13]|median|mean|sd|置信区间|缺失(?:值|或无效)?(?:率|比例|占比|个数|数量|条数)|95%|[，、,。+\s/]/giu,'')
  return /[\p{L}\p{N}]/u.test(rest)
}

export function priorMeasures(text: string, fields: Variable[], jobs: AgentJob[]) {
  if (overviewQuestion.test(text) || !followUp.test(text) || !requestedMeasures(text).selected.length || unmatchedMeasure(text)) return []
  const analysis = jobs.filter(job => job.kind === 'analysis')
  if (analysis.length !== 1) return []
  const { method, group, outcome } = analysis[0].settings
  if (!['describe','grouped','welch','anova','mannWhitney','kruskal'].includes(method)) return []
  const keys = group ? [group,outcome] : [outcome]
  const resolved = keys.flatMap(key => fields.filter(v => v.id === key))
  return resolved.length === keys.length ? resolved : []
}

export function matches(question: string, fields: Variable[]) {
  // Accept a shorthand such as 金额 only when the selected sheet has
  // exactly one matching measure. Never guess between two monetary columns.
  const suffix = /金额|天数|时长|年限|年份|费用|得分|年龄|收入/gu
  const named = [...question.matchAll(suffix)].map(hit => {
    const choices = fields.filter(v => v.type === 'number' && normalize(v.name).replace(/\([^()]+\)$/u,'').endsWith(hit[0]))
    return { pos: hit.index, field: choices.length === 1 ? choices[0] : undefined }
  })
  const candidates = fields.map(field => {
    const pos = mention(question, field)
    return { field, pos: pos >= 0 ? pos : named.find(v => v.field === field)?.pos ?? -1 }
  }).filter(item => item.pos >= 0)
    .sort((a, b) => a.pos - b.pos || b.field.name.length - a.field.name.length)
  // A short field name inside a longer one should not create a second role.
  return candidates.filter(({ field, pos }, i) => !candidates.slice(0, i).some(prev =>
    prev.pos <= pos && normalize(prev.field.name).includes(normalize(field.name)) &&
    prev.pos + normalize(prev.field.name).length > pos)).map(entry => entry.field)
}

const ask = (text: string, clarification?: 'fields' | 'sheet' | 'audit'): LocalAction => ({ kind: 'question', text, clarification })
const job = (method: AnalysisMethod, outcome: Variable, group?: Variable): AgentJob =>
  ({ kind: 'analysis', settings: { method, outcome: outcome.id, group: group?.id ?? '' } })

function pairChart(a: Variable, b: Variable): AgentJob {
  if (a.type === 'number' && b.type === 'number') return { kind: 'chart', chart: 'scatter', x: a.id, y: b.id }
  if (a.type === 'category' && b.type === 'category') return { kind: 'chart', chart: 'grouped_share', x: b.id, y: a.id }
  return { kind: 'chart', chart: 'grouped_box', x: a.type === 'number' ? a.id : b.id, y: a.type === 'number' ? b.id : a.id }
}
function singleChart(field: Variable, question: string): AgentJob {
  return { kind: 'chart', chart: field.type === 'category' ? question.includes('饼图') ? 'pie' : 'bar' : question.includes('箱线') ? 'box' : 'histogram', x: field.id }
}

export function continueLocalGoal(prompt: string, clarification?: 'fields' | 'sheet' | 'audit' | 'metric' | 'independence', goal?: string) {
  if (clarification === 'independence' && goal && /(?:独立|配对|重复测量|仅做描述|只做描述|welch)/iu.test(prompt)) {
    return goal + '\n' + prompt
  }
  if (clarification === 'metric' && goal && !knowledgeQuestion.test(prompt) && !auditQuestion.test(prompt) &&
      !/^(取消|改做|重新|换个|先不|查找|核对|追踪|复核|生成|计算|画图|分析)/u.test(prompt.trim())) return goal + '\n' + prompt
  if (clarification === 'audit' && /^(是的?|好的?|可以|行|确认|检查|继续|需要|ok)[啊吧。！!]?$/iu.test(prompt.trim())) {
    return '检查数据质量、缺失和重复情况'
  }
  if (clarification !== 'fields' || !goal || knowledgeQuestion.test(prompt) || auditQuestion.test(prompt) ||
    overviewQuestion.test(prompt) || /^(改为|改成|重新|另一个|换个|取消|先不|复核)/u.test(prompt.trim())) return prompt
  return goal + '\n' + prompt
}

export function localAction(prompt: string, data?: Dataset, sample: Dataset['records'] = [], prior: AgentJob[] = []): LocalAction {
  const question = normalize(prompt)
  const instructions = positiveInstructions(prompt)
  const audit = auditQuestion.test(instructions), overview = overviewQuestion.test(instructions)
  const chart = chartQuestion.test(instructions)
  if (data && prior.some(job => job.kind === 'analysis') && /(?:解读|解释|复核|重算|复算).{0,6}(?:刚才|上轮|上次|上一轮|前面|这些|这个|之前).{0,4}(?:结果|统计|分析)/u.test(question)) {
    return { kind: 'analysis', audit: false, jobs: prior.filter(item => item.kind === 'analysis'), note: '按原有样本和字段重新核对。' }
  }
  if (knowledgeQuestion.test(prompt)) return { kind: 'knowledge', query: prompt }
  if (!data) {
    if (audit || overview || outputRequest.test(question) || chart || specificMethods(question).length || directMethods(question).length || /相关|频率/iu.test(question) ||
      /这张表|本项目|我的数据|工作表|已有结果|分析数据|帮我分析|比较|均值|中位数|分析.+与/u.test(question)) {
      return ask('请先点「使用项目数据」，选择要处理的工作表。', 'sheet')
    }
    return { kind: 'knowledge', query: prompt }
  }
  if (/已有结果|已保存的?结果|历史结果|已有分析|复核结果/u.test(question)) return { kind: 'saved' }
  if (/删除|覆盖|填补|修改原|写回|替换|去重|插补|清除/u.test(instructions)) {
    return ask('这里可以先检查数据，原表保持不变。要检查缺失、重复和无效值吗？', 'audit')
  }
  const fields = data.variables.filter(field => field.type !== 'identifier')
  if (!sample.length) return ask('当前范围内没有记录。请调整样本范围后再开始。')
  if (!fields.length && !audit) return ask('当前只有编号字段。请先在变量视图设置可分析的数值或分类变量。')
  let named = matches(instructions, fields)
  const analyses = prior.filter(job => job.kind === 'analysis')
  const previous = analyses.length === 1 ? analyses[0] : undefined
  const find = (id: string) => fields.find(field => field.id === id)
  if (!named.length && previous && unmatchedMeasure(instructions)) return ask('上轮字段与新问题无法对应。请指定这次要分析的字段。','fields')
  if (!named.length) named = priorMeasures(instructions,fields,prior)
  if (previous && !overview && !named.length && (chart || followUp.test(question))) {
    const outcome = find(previous.settings.outcome)
    const group = find(previous.settings.group)
    if (outcome && chart && previous.settings.method === 'linear' && previous.settings.extra?.length === 1 &&
        /^(请|继续|再|为上次结果|按上轮|给上轮|帮我|补|配|画|绘)/u.test(question) && !/直方图|箱线图|饼图|条形图|折线图/u.test(question)) {
      const predictor = find(previous.settings.extra[0])
      if (predictor) return { kind: 'analysis', audit: false, jobs: [previous, pairChart(predictor, outcome)],
        note: '横轴为解释变量，纵轴为因变量，使用回归所需的完整记录。' }
    }
    if (outcome && !previous.settings.extra?.length) {
      const pair = group ? [group, outcome] : [outcome]
      if (chart && /^(请|继续|再|为上次结果|按上轮|给上轮|帮我|给这份报告|补|配|加|画|绘)/u.test(question) &&
        !/换成|改用|换用|改成|直方图|散点图|折线图|饼图|箱线图|条形图/u.test(question)) {
        const figure = group ? pairChart(group, outcome) : singleChart(outcome, question)
        return { kind: 'analysis', audit: false, jobs: [previous, figure], note: '沿用上轮的统计方法、字段与样本范围。' }
      }
      named = pair
    }
  }
  if (/只(?:看|分析|统计|保留)|仅(?:看|分析|统计|保留)|筛选(?:出|掉|为|到)|剔除/u.test(question) &&
    /(?:大于|等于|小于|低于|高于|不超过|不低于|年份|[<>≥≤=]|\d+年|筛选)/u.test(question)) {
    return ask('请先在「筛选样本」中保存要使用的范围，再在这里选择「已保存的样本规则」。')
  }
  if (unsupportedModel(instructions)) return ask('请先明确研究设计和估计方法。本机工具暂时无法按这组模型条件计算。')
  const numeric = numericPlan(prompt, named, sample)
  if (numeric) {
    if (!numeric.settings) return ask(numeric.question, numeric.retry ? 'fields' : undefined)
    const { settings } = numeric
    const jobs: AgentJob[] = [{ kind: 'analysis', settings }]
    if (chartQuestion.test(instructions)) {
      if (settings.method === 'linear' && settings.extra?.length === 1 && instructions.includes('散点图')) {
        jobs.push({ kind: 'chart', chart: 'scatter', x: settings.extra[0], y: settings.outcome })
      } else if (settings.method === 'oneSample' && /直方图|箱线图/u.test(instructions)) {
        jobs.push(singleChart(find(settings.outcome)!, instructions))
      } else return ask('请先完成统计，再单独指定图表类型和绘图字段。')
    }
    return { kind: 'analysis', audit, jobs }
  }
  if (/回归|因果|倾向得分|中介效应|固定效应|t检验|logistic|配对检验|聚类/u.test(instructions) &&
    !/配对(?:样本)?t检验|独立样本t检验|mcnemar/u.test(question)) {
    return ask('这项分析需要明确模型和变量角色。可在「统计分析」中指定，或选择支持工具调用的模型继续。')
  }
  const namedMethods = directMethods(instructions)
  const method: AnalysisMethod | undefined = namedMethods[0] ?? (/秩相关/u.test(instructions) ? 'spearman' :
    /相关性|相关系数|相关分析/u.test(instructions) ? 'pearson' : /频率/u.test(instructions) ? 'frequencies' : undefined)
  const jobs: AgentJob[] = []
  const measures = requestedMeasures(instructions)
  if (measures.missing && named.length === 2 && (!method || method === 'grouped') &&
      /分组|各组|按.+(?:比较|统计)|组间/u.test(instructions)) {
    const outcome = named.find(f => f.type === 'number'), grouping = named.find(f => f.type === 'category')
    if (outcome && grouping) return { kind:'analysis', audit:false, jobs:[job('grouped',outcome,grouping),
      ...chart ? [pairChart(outcome,grouping)] : []] }
  }
  if (named.length && (!method || method === 'describe') && !overview && !chart &&
      measures.missing && (method === 'describe' || measures.selected.length) &&
      named.every(field => field.type === 'number') && !/缺失值代码|空白数|无效数值|拆分|分别列出缺失/u.test(instructions)) {
    if (named.length > 8) return ask('请指定本次核对的数值字段，一次最多 8 个。')
    return { kind:'analysis', audit:false, jobs:named.map(field => job('describe',field)) }
  }
  if (named.length && !method && !chart && !overview && /缺失|空白|无效|missing/iu.test(question) &&
      !/比较|分析.*和|相关|重复|数据质量/u.test(question)) {
    const [first, ...others] = named
    return { kind: 'analysis', audit: true, jobs: [{ kind: 'analysis', settings: {
      method: 'missing', outcome: first.id, group: '', extra: others.slice(0, 39).map(field => field.id),
    } }], note: named.length > 40 ? '本轮只核对前 40 个字段。' : undefined }
  }
  if (audit && !overview && !method && !chart && !/比较|分析.*和|相关/u.test(question)) {
    return { kind: 'analysis', audit: true, jobs }
  }
  if (!named.length && !overview) {
    if (method === 'distribution') return ask('请指定用于识别离群值的数值字段。', 'fields')
    if (method || chart || outputRequest.test(question) || /比较|分组|分析|分布|比例|均值|差异|相关|多少|中位数/u.test(question)) {
      return ask('请指定要分析的字段。可以直接点输入框上方的字段名。', 'fields')
    }
    return { kind: 'knowledge', query: prompt }
  }
  const selected = named.length ? named : fields.filter(field => usable(field, sample))
  if (!selected.length) return { kind: 'analysis', audit: true, jobs, note: '可用于概览的字段不足，已改为检查样本质量。' }
  if (selected.some(field => !usable(field, sample)) && !method) {
    return { kind: 'analysis', audit: true, jobs, note: '所选字段缺少有效值，或类别过多、内容过长。请核对字段后再制表。' }
  }
  if (named.length > 2 && !overview && method !== 'describe' && method !== 'frequencies') return ask('本次比较需要确定两个字段。请只选择要比较的两个字段。')
  const [a, b] = selected
  const one = a.type === 'number' ? 'describe' : 'frequencies'
  const bothNumeric = b && a.type === 'number' && b.type === 'number'
  const bothCategories = b && a.type === 'category' && b.type === 'category'
  if (method) {
    for (const current of namedMethods.length ? namedMethods : [method]) {
      const spec: MethodSpec = methods[current]
      if (!named.length || spec.second && !b) return ask('请提供' + spec.label + '需要的' + spec.outcome[0] + (spec.second ? '和' + spec.second[0] : '') + '。', 'fields')
      if (!spec.second) {
        if (selected.some(field => !variableFits(field, spec.outcome[1]))) return ask(spec.label + '需要' + spec.outcome[0] + '。请重新选择字段。')
        for (const field of selected.slice(0, 8)) jobs.push(job(current, field))
      } else {
        const [first, second] = spec.second[1] === 'categorical' && spec.outcome[1] === 'categorical' ||
          spec.outcome[1] === 'numeric' && a.type === 'category' ? [b, a] : [a, b]
        if (!variableFits(first, spec.outcome[1]) || !variableFits(second, spec.second[1])) {
          return ask(spec.label + '需要' + spec.outcome[0] + '和' + spec.second[0] + '。请重新选择字段。')
        }
        jobs.push(job(current, first, second))
      }
    }
    if (chart) jobs.push((methods[method] as MethodSpec).second ? pairChart(a, b) : singleChart(a, question))
    return { kind: 'analysis', audit, jobs, note: selected.length > 8 ? '本轮先分析前 8 个字段。' : undefined }
  }
  if (/折线图/u.test(question)) {
    if (!bothNumeric) return ask('折线图需要两个数值字段。请明确横轴和纵轴。', 'fields')
    return { kind: 'analysis', audit, jobs: [{ kind: 'chart', chart: 'line', x: a.id, y: b.id }] }
  }
  if (/饼图/u.test(question) && (a.type !== 'category' || b)) return ask('饼图需要一个分类字段。请指定一个字段。')
  if (/散点图/u.test(question) && !bothNumeric) return ask('散点图需要两个数值字段。请指定横轴和纵轴。', 'fields')
  if (/直方图|箱线图/u.test(question) && a.type !== 'number' && b?.type !== 'number') return ask('请指定一个数值字段。')
  if (/条形图|柱状图/u.test(question) && a.type !== 'category' && b?.type !== 'category') return ask('请指定用于计数的分类字段。')
  if (!named.length || overview && named.length > 2) {
    // A general overview has no implied outcome. Show separate distributions,
    // never choose an explanatory model or an event from arbitrary column order.
    for (const field of selected.slice(0, 5)) jobs.push(job(field.type === 'number' ? 'describe' : 'frequencies', field))
    if (chart) for (const type of ['category', 'number']) {
      const field = selected.slice(0, 5).find(item => item.type === type)
      if (field) jobs.push(singleChart(field, question))
    }
    return { kind: 'analysis', audit: true, jobs, note: selected.length > 5 ? '概览选取前 5 个适合展示的字段，其他字段可单独指定。' : undefined }
  }
  const onlyChart = chart && !/统计|均值|平均值|频数|中位数|标准差|相关|比较|差异|关系|另附表|三线表/u.test(instructions)
  if (onlyChart) {
    if (b && /直方图|饼图|柱状图|条形图/u.test(instructions)) return ask('请指定一个用于这张图的字段。', 'fields')
    return { kind: 'analysis', audit, jobs: [b ? pairChart(a, b) : singleChart(a, question)] }
  }
  if (!b) {
    if (/比较|二者|相关|分组|差异|之间/u.test(question)) return ask('已识别「' + a.name + '」。还需要哪个字段一起比较？', 'fields')
    jobs.push(job(one, a))
    if (chart || /分布/u.test(instructions) && !outputRequest.test(instructions)) jobs.push(singleChart(a, question))
  } else {
    if (!completeCases(sample, [a, b]).length) {
      return { kind: 'analysis', audit: true, jobs, note: '两个字段没有共同有效记录，已转为检查缺失情况。' }
    }
    if (bothCategories) jobs.push(job('crosstab', b, a))
    else if (bothNumeric) {
      if (/相关/u.test(question)) jobs.push(job('pearson', b, a))
      else jobs.push(job('describe', a), job('describe', b))
    } else jobs.push(a.type === 'number' ? job('grouped', a, b) : job('grouped', b, a))
    if (chart || /比较|分布|差异|关系/u.test(instructions) && !outputRequest.test(instructions)) jobs.push(pairChart(a, b))
  }
  return { kind: 'analysis', audit: audit || overview, jobs }
}
