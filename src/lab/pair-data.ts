import Papa from 'papaparse'
import { metricChoices } from './topics'
import type { Metric, Track } from './topics'

export type PairSetup = { track: Track; metric: Metric; k: number }
export type Observation = {
  id: string; group: string; slice: string; truth: string
  baseline: string; treatment: string; ablation: string
  values: number[]
}
export type PairedData = { items: Observation[]; grouped: boolean; classes: string[]; ablated: boolean; example: boolean }
export const pairHeaders = {
  predict: ['案件编号', '真实类别', '基线预测', '改进预测', '消融预测', '分层', '同源组'],
  search: ['查询编号', '文档相关等级', '基线排序', '改进排序', '消融排序', '分层', '同源组'],
  contract: ['任务编号', '适用约束数', '基线计数', '改进计数', '消融计数', '分层', '同源组'],
}

export function inputGuide({ track, metric }: PairSetup) {
  if (track === 'predict') return '每行一个案件，填入同一测试集的真实类别和各系统预测的单一类别。多标签任务需先拆成预先约定的二分类问题。'
  if (track === 'search') return '每行一个查询。相关等级用 文档ID=0至3，以 | 分隔。排序从高到低填写文档 ID，以 | 分隔，空排序填 -。所有系统前 K 位均须有判断，参考池至少有一篇相关文档。'
  return metric === 'violation' ? '每行一项交易任务。先填写共同的适用约束数，再分别填各版本违反的约束数。同一约束只计一次。' :
    '每行一项交易任务。先填写共同的适用约束数，再分别填各版本满足的约束数。同一约束只计一次。'
}

function scoreRanking(truth: string, rankings: string[], { k, metric }: PairSetup) {
  const grades = new Map<string, number>()
  for (const pair of truth.split('|')) {
    const parts = pair.split('=').map(s => s.trim())
    if (parts.length !== 2 || !parts[0] || parts[0] === '-' || !/^[0-3]$/u.test(parts[1]) || grades.has(parts[0])) {
      throw new Error('按文档编号和等级填写相关性，各文档只能出现一次。')
    }
    grades.set(parts[0], Number(parts[1]))
  }
  const relevant = [...grades.values()].filter(n => n > 0).sort((a, b) => b - a)
  if (!relevant.length) throw new Error('参考池缺少相关文档，无法确定分母。')
  const dcg = (values: number[]) => values.reduce((total, grade, index) =>
    total + (2 ** grade - 1) / Math.log2(index + 2), 0)
  const ideal = dcg(relevant.slice(0, k))
  return rankings.map(text => {
    const ids = text === '-' ? [] : text.split('|').map(id => id.trim())
    if (ids.some(id => !id || id === '-') || new Set(ids).size !== ids.length) throw new Error('排序中有空白或重复的文档 ID。')
    const values = ids.slice(0, k).map(id => {
      const value = grades.get(id)
      if (value === undefined) throw new Error('前 K 位存在尚未评判的文档 ' + id.slice(0, 40) + '。请补齐相关等级。')
      return value
    })
    if (metric === 'ndcg') return dcg(values) / ideal
    if (metric === 'recall') return values.filter(n => n > 0).length / relevant.length
    const first = values.findIndex(n => n > 0)
    return first === -1 ? 0 : 1 / (first + 1)
  })
}

function scoreCounts(truth: string, counts: string[], metric: Metric) {
  const total = Number(truth)
  if (!/^\d+$/u.test(truth) || !Number.isSafeInteger(total) || total <= 0) throw new Error('适用约束数必须为正整数。')
  return counts.map(text => {
    if (!/^\d+$/u.test(text) || Number(text) > total) throw new Error('各版本的计数须为 0 到适用约束数之间的整数。')
    return metric === 'pass' ? Number(Number(text) === total) : Number(text) / total
  })
}

export function parsePairs(text: string, setup: PairSetup): PairedData {
  const { track, metric, k } = setup
  if (!metricChoices[track].includes(metric)) throw new Error('主指标与研究方向不匹配。')
  if (track === 'search' && (!Number.isInteger(k) || k < 1 || k > 100)) throw new Error('K 应为 1 到 100 的整数。')
  if (!text.trim()) throw new Error('请粘贴或导入配对数据。')
  if (text.length > 8_000_000) throw new Error('配对表过大，请缩减到 800 万字符以内。')
  const separator = text.split(/\r?\n/u, 1)[0].includes('\t') ? '\t' : ','
  const parsed = Papa.parse<string[]>(text, { delimiter: separator, skipEmptyLines: 'greedy' })
  if (parsed.errors.length) throw new Error('配对数据格式有误，请检查引号与分隔符。')
  const [headers, ...rows] = parsed.data
  if (!headers || headers.length < 4 || headers.length > 7 || headers.some((key, i) => key.trim() !== pairHeaders[track][i])) {
    throw new Error('表头或列顺序与当前研究方向不符，请使用配对模板。')
  }
  if (rows.length < 2 || rows.length > 50_000) throw new Error('请提供 2 至 50,000 条配对记录。')
  const ids = new Set<string>()
  const classes = new Map<string, number>()
  const ablated = rows.some(row => row[4]?.trim())
  function code(label: string) {
    if (label.length > 100 || (classes.size >= 100 && !classes.has(label))) throw new Error('单标签分类最多支持 100 类，每个类别名称最多 100 个字符。')
    if (!classes.has(label)) classes.set(label, classes.size)
    return classes.get(label)!
  }
  const items = rows.map((row, index) => {
    const [id, truth, baseline, treatment, ablation = '', slice = '', cluster = ''] = row.map(value => value.trim())
    const group = cluster || id
    try {
      if (row.length > headers.length) throw new Error('数据超出标题列范围。')
      if (!id || !truth || !baseline || !treatment) throw new Error('编号、参照、基线与改进结果均须填写。')
      if (ids.has(id)) throw new Error('同一编号重复出现。请一行对应一个配对单位。')
      if (ablated && !ablation) throw new Error('消融结果只填了一部分，请补齐或全部留空。')
      if (id.length > 150 || slice.length > 150 || group.length > 150) throw new Error('编号、分层或同源组名称过长。')
      ids.add(id)
      const outputs = ablated ? [baseline, treatment, ablation] : [baseline, treatment]
      const values = track === 'predict' ? [truth, ...outputs].map(code) :
        track === 'search' ? scoreRanking(truth, outputs, setup) : scoreCounts(truth, outputs, metric)
      return { id, group, slice, truth, baseline, treatment, ablation, values }
    } catch (error) {
      throw new Error('第 ' + (index + 1) + ' 条记录。' + (error instanceof Error ? error.message : '请检查输入格式。'))
    }
  })
  if (track === 'predict' && new Set(items.map(item => item.truth)).size < 2) throw new Error('真实类别至少需要两类。')
  if (new Set(items.map(item => item.slice)).size > 100) throw new Error('分层超过 100 个，请核对分层字段。')
  const grouped = rows.some(row => row[6]?.trim())
  if (grouped && rows.some(row => !row[6]?.trim())) {
    throw new Error('使用同源组时，每行均须填写组号。')
  }
  return { items, grouped, classes: [...classes.keys()], ablated, example: items.some(item => item.id.startsWith('示例-')) }
}
