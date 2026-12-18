import { directMethods, positiveInstructions, specificMethods } from './agent-analysis-intent'
import { requestedMeasures } from './agent-measures'
import type { AgentJob } from './agent-types'
import type { AnalysisMethod } from './analysis-methods'
import type { Result, Variable } from './research'

type Fields = Pick<Variable,'id'|'type'>[]
type Figure = Extract<AgentJob,{ kind:'chart' }>

export function namedFigures(text: string, selected: Fields) {
  const grouped = text.includes('分组箱线图') || selected.some(v => v.type === 'number') && selected.some(v => v.type === 'category')
  const figures: [string,Figure['chart'],RegExp][] = [
    ['分组比例图','grouped_share',/分组比例图/u], ['散点图','scatter',/散点图|scatterplot/iu],
    ['直方图','histogram',/直方图|histogram/iu], ['折线图','line',/折线图/u],
    ['饼图','pie',/饼图/u], ['条形图','bar',/柱状图|条形图/u],
    grouped ? ['分组箱线图','grouped_box',/箱线图/u] : ['箱线图','box',/箱线图|boxplot/iu],
  ]
  return figures.filter(([, , pattern]) => pattern.test(text))
}

export function objective(prompt: string, selected: Pick<Variable,'id'|'type'>[] = []) {
  const text = positiveInstructions(prompt)
  const methods = new Set<AnalysisMethod>([...specificMethods(text), ...directMethods(text)])
  const overview = /数据概览|整体概览|全表统计|全表分析|各字段概况|总体概况|overview/iu.test(text)
  const figures = namedFigures(text,selected)
  const chart = !!figures.length || /图表|图形|分组图|可视化|比例图|绘图|配图|画图|加图|制图|补.{0,6}图|chart|plot/iu.test(text)
  const noChart = /(?:不要|不用|不必|无需|不需要|不做|先不|取消|移除|去掉|跳过|别)[^，,。；;\n]{0,10}图/u.test(prompt) && !chart
  const noTable = /(?:不要|不用|不必|无需|不需要|先不|取消|移除|去掉|跳过|别)(?:生成|放|列|展示|提供|附|加)?(?:任何|数据|统计|三线)?表(?:格)?|(?:只|仅)(?:需|要|保留|输出|生成|展示|看|画)(?:一幅|一个|一张)?(?:图|图表|文字|正文|结论|散点图|直方图|箱线图)/u.test(prompt)
  const fields = new Set(selected.map(v => v.id))
  const measures = requestedMeasures(text)
  if (!methods.size && !overview) {
    if (/相关性|相关系数|相关分析|秩相关/u.test(text)) {
      methods.add('pearson'); methods.add('spearman'); methods.add('kendall')
    } else if (/按.+(?:分组|比较|统计)|组间|各组|分组比较/u.test(text) && selected.some(f => f.type === 'number') && selected.some(f => f.type === 'category')) {
      methods.add('grouped')
    } else if (measures.selected.length && !/填补|插补|填入|填充|填为/u.test(text)) {
      methods.add(selected.some(f => f.type === 'category') ? 'grouped' : 'describe')
    } else if (/比例|占比|频率/u.test(text) && selected.length && selected.every(f => f.type === 'category')) {
      methods.add(selected.length === 1 ? 'frequencies' : 'crosstab')
    }
  }
  if (methods.has('grouped') && /总体|全样本|不分组/u.test(text)) methods.add('describe')
  if (/复核.*相关|相关.*稳健|相关.*对照/u.test(text)) {
    methods.add('pearson'); methods.add('spearman')
  }
  const combined = measures.missing && (methods.has('describe') || methods.has('grouped') || methods.has('welch')) &&
    !/缺失值代码|空白数|无效数值|拆分|分别列出缺失/u.test(text)
  if (!combined && /缺失|空白|无效/u.test(text) && !/插补|填入|填充|填补/u.test(text)) methods.add('missing')
  const allowed = (job: AgentJob) => {
    const inputs = job.kind === 'chart' ? [job.x,job.y] : [job.settings.outcome,job.settings.group,...job.settings.extra ?? []]
    if (fields.size && !overview && inputs.some(id => id && !fields.has(id))) return false
    if (job.kind === 'chart') return !noChart && (chart || overview) &&
      (!figures.length || figures.some(([,kind]) => job.chart === kind))
    if (noTable && chart && !methods.size) return false
    return !methods.size || overview || methods.has(job.settings.method)
  }
  return { overview, methods, chart, noChart, noTable, combined, allowed, text }
}

export function relevantResults(results: Result[], purpose: ReturnType<typeof objective>) {
  const matched = results.filter(r => purpose.allowed({ kind: 'analysis', settings: r.settings }))
  // A test already contains the matching descriptive breakdown. Include it
  // just once even if the agent also requested a standalone breakdown.
  return matched.filter(result => !matched.some(other => result !== other &&
    other.settings.outcome === result.settings.outcome && other.settings.group === result.settings.group &&
    (result.settings.method === 'grouped' && ['welch','anova','mannWhitney','kruskal'].includes(other.settings.method) ||
     result.settings.method === 'crosstab' && ['chiSquare','fisher','mcnemar'].includes(other.settings.method))))
}
