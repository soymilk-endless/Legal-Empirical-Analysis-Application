import { toolInput } from './ai-tools-api'
import type { AgentTool } from './assistant-cycle'
import { summaryForModel } from './agent-research'
import type { Dataset, Result, Variable } from './research'

const index = { type: 'integer', minimum: 1, description: '本轮分析序号，从 1 开始' }
const metrics = ['mean', 'median', 'sd', 'count', 'share'] as const
export const evidenceTools: AgentTool[] = [
  { name: 'read_result_table', label: '查阅统计表',
    description: '仅从本轮已完成的统计中按序号查阅一张匿名表。省略 table 返回可读表目录。不能读取原始记录、标识符、分类原名或受限小样本。',
    input: toolInput({ result: index, table: { type: 'integer', minimum: 1 } }, ['result']) },
  { name: 'compare_table_rows', label: '核算组间差值',
    description: '计算本轮统计表中两行的差值，按 first 减 second。分组描述支持 mean、median、sd、count，频数和交叉表支持 count、share。交叉表还需传 column 类别序号。所有编号从 1 开始。仅在需要比较时使用。',
    input: toolInput({ result: index, metric: { type:'string', enum: [...metrics] },
      first: {type:'integer',minimum:1}, second:{type:'integer',minimum:1}, column:{type:'integer',minimum:1} },
      ['result','metric','first','second']) },
  { name: 'rank_table_rows', label: '核对组间排序',
    description: '问题涉及最高、最低、并列或排序时，依本轮统计表的一项指标从高到低核算，并列组使用相同名次。分组描述可用 mean、median、sd、count，频数和交叉表可用 count、share。交叉表还需指定 column。部分行受限时不排名。',
    input: toolInput({ result:index, metric:{ type:'string',enum:[...metrics] }, column:{type:'integer',minimum:1} }, ['result','metric']) },
]

// All operations work on the exact same redacted projection as run_analysis.
// In particular no difference may be used to reconstruct a suppressed mean.
export function inspectEvidence(name: string, args: Record<string,unknown>, results: Result[],
    fields: Map<string,Variable>, sample: Dataset['records']) {
  const index = Number(args.result)
  const result = results[index-1]
  if (!result) throw new Error('本轮没有这项统计。请使用已返回的 resultIndex，或先完成用户要求的统计。')
  const summary = summaryForModel(result,fields,sample)
  const { tables = [], grid } = summary
  const base = { resultIndex: index, method: summary.method, included: summary.included, excluded: summary.missing }
  const label = '第 ' + index + ' 项统计，纳入 ' + summary.included + ' 条。'
  if (name === 'read_result_table') {
    const safe = tables.map((t,i) => ({ index: i+1, title: t.title, columns: t.columns, totalRows: t.totalRows }))
    if (grid) safe.push({ index: 1, title: '交叉表', columns: grid.columns, totalRows: grid.rows.length })
    if (!args.table) return { output: { ...base, tables: safe, limited: !safe.length }, detail: label + '可查阅 ' + safe.length + ' 张匿名表。' }
    const i = Number(args.table)-1
    if (!safe[i]) throw new Error('对应表格不可读取。部分小样本或明细仅供本机核对。')
    return { output: { ...base, table: grid ?? tables[i] }, detail: label + safe[i].title }
  }
  const table = tables.find(t => t.title === '分组描述' || t.title === '频数')
  const metric = String(args.metric)
  if (!grid && args.column !== undefined) throw new Error('只有交叉表需要指定结果列序号。')
  const value = (i:number) => {
    if (grid) {
      const c = Number(args.column)-1
      if (!grid.columns[c] || !['count','share'].includes(metric)) throw new Error('交叉表需要指定分类列与 count 或 share。')
      const row = grid.rows[i]
      if (row && row.total) return metric === 'count' ? row.counts[c] : row.counts[c] * 100 / row.total
    } else {
      const row = table?.rows[i]
      if (!table || !row) return
      const freq = table.title === '频数'
      const size = row[freq ? table.columns.indexOf('频数') : table.columns.lastIndexOf('N')]
      if (typeof size !== 'number' || size < 5) return
      const titles: Record<string,string> = freq ? { count:'频数', share:'有效百分比 (%)' } :
        { count:'N', mean:'均值', sd:'标准差', median:'中位数' }
      const column = table.columns.lastIndexOf(titles[metric])
      if (column < 0) throw new Error('该统计表没有所选指标，请核对表头。')
      return row[column]
    }
  }
  const unit = metric === 'share' ? '个百分点' : metric === 'count' ? '条' : '原变量单位'
  if (name === 'rank_table_rows') {
    const n = grid?.rows.length ?? table?.totalRows ?? 0
    if (n < 2 || !grid && table?.rows.length !== n) throw new Error('完整表格不可读取，不能仅对部分行排名。')
    const order = Array.from({ length:n }, (_,i) => {
      const v = value(i)
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('存在受限或无法估计的分组，不能报告整体排名。')
      return { row:i+1, value:v, rank:0 }
    }).sort((a,b) => b.value-a.value)
    order.forEach((v,i) => { v.rank = i > 0 && order[i-1].value === v.value ? order[i-1].rank : i+1 })
    const spread = order[0].value - order[n-1].value
    if (!Number.isFinite(spread)) throw new Error('组间差值超出数值范围。')
    return { output:{ ...base, metric, ...grid && { column:args.column }, order,
      unit:metric === 'share' ? '%' : unit, spread, spreadUnit:unit }, detail:label + '已核对 ' + n + ' 组的排序和极差。' }
  }
  if (name !== 'compare_table_rows') throw new Error('未知的表格操作。')
  const first = Number(args.first)-1, second = Number(args.second)-1
  if (first === second) throw new Error('请指定两个不同的组。')
  const a = value(first), b = value(second)
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a-b)) {
    throw new Error('指定行不存在或估计值受限。不能反推小组数据。')
  }
  return { output: { ...base, metric, unit, first: { row:first+1, value:a }, second:{ row:second+1, value:b },
      ...grid && { column: args.column }, difference: a-b }, detail: label + '按指定两行的未舍入值计算差值。' }
}
