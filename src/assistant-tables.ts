import { requestedMeasures } from './agent-measures'
import { reportCell } from './report-layout'
import { comparisonLevel, crosstabNote, percentagePointGap } from './crosstab-summary'
import { percentage } from './research'
import type { AnalysisTable, Cell, Result } from './research'

export type EvidenceTable = { table: AnalysisTable; reading: string; note?: string }
export type EvidenceSection = { title: string; lead: string; entries: EvidenceTable[] }
export const number = (v: Cell | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
export const decimal = (v: Cell | undefined, precision = 2) => number(v) ?
  v && Math.abs(v) < .5 * 10 ** (-precision) ? reportCell(v) : v.toFixed(precision) : '—'
export const interval = (lo: Cell | undefined, hi: Cell | undefined, places = 2) =>
  number(lo) && number(hi) ? '[' + decimal(lo, places) + ', ' + decimal(hi, places) + ']' : '—'
export const percent = (n: number, total: number) => total > 0 ? decimal(100 * n / total) + '%' : '—'
export const quote = (v: Cell) => '「' + reportCell(v) + '」'
// Parentheses can also mark a version, a role or a coding scheme. Limit
// physical units to labels that unambiguously identify a scale.
export function unit(name:string) {
  const tag = name.match(/[（(]([^（）()]{1,10})[）)]$/u)?.[1]
  if (tag && /^(?:[百千万亿]*元|人民币元|美元|万元人民币|天|日|小时|分钟|秒|年|个月|岁|月|件|次|项|个|人|户|条|页|分|点|%|％|‰|个百分点|千米|米|平方米|公斤|千克|克|吨|kg|km|m²|m|cm|ms|s)$/iu.test(tag)) return tag
  return /天数$/u.test(name) ? '天' : ''
}
export function extrema(rows: Cell[][], index: number) {
  const ordered = rows.filter(row => number(row[index])).sort((a,b) => Number(a[index]) - Number(b[index]))
  return { high: ordered.at(-1), low: ordered[0] }
}

function specificGroups(result: Result, data: AnalysisTable, grouping: string, outcome: string, goal: string): EvidenceSection | undefined {
  const request = requestedMeasures(goal)
  if (!request.narrow && !request.missing) return
  const metrics = request.selected.map(m => ({label:m.label, index:m.group}))
  const basis = result.detail.kind === 'statistical' ? result.detail.groupBasis : undefined
  if (!basis && (request.missing || metrics.some(m => m.index >= 11))) {
    throw new Error('未能取得完整的分组样本信息，请缩小分组范围后重新计算。')
  }
  const source = basis ?? data.rows.map((r,row) => ({row,name:String(r[0]), total:Number(r[1]), q1:undefined,q3:undefined}))
  const ungrouped = result.eligible - source.reduce((n,v) => n + v.total,0)
  const records = source.flatMap(group => {
    if (!request.missing && group.row === null) return []
    const original: Cell[] = group.row === null ? [group.name,0,null,null,null,null,null,null,null] : data.rows[group.row]
    if (!original || original[0] !== group.name || !number(original[1]) || group.total < original[1] || ungrouped < 0) {
      throw new Error('分组样本数与统计表不符，请重新计算。')
    }
    const sd = original[3]
    const row: Cell[] = [...original,number(sd) ? sd / Math.sqrt(original[1]) : null,
      number(sd) ? sd ** 2 : null,group.q1 ?? null,group.q3 ?? null]
    const absent = group.total - original[1]
    return [{row, total:group.total, absent, rate:100 * absent / group.total}]
  })
  if (!records.length || records.reduce((n,r) => n + Number(r.row[1]),0) !== result.included.length) {
    throw new Error('分组有效数与本次纳入量不符，请重新计算。')
  }
  const rows = records.map(r => r.row)
  const title = grouping + '与' + outcome + '的分组比较'
  const ordered = request.order ? [...records].sort((a,b) => {
    const x = metrics.length ? a.row[metrics[0].index] : a.rate
    const y = metrics.length ? b.row[metrics[0].index] : b.rate
    if (!number(x) || !number(y)) return Number(number(y)) - Number(number(x))
    return request.order * (x-y)
  }) : records
  const labels = [...metrics.map(m => m.label), ...request.missing ? ['缺失情况'] : []]
  const table = { title:'按' + grouping + '分组的' + outcome + labels.join('、'),
    columns:[grouping,...request.missing ? ['组内总数','有效数','缺失或无效数','缺失或无效占比'] : ['样本量'],
      ...metrics.map(m => m.label), ...request.interval ? ['均值 95% 置信区间'] : []],
    rows:ordered.map(({row,total,absent}) => [row[0],...request.missing ? [total,row[1],absent,percent(absent,total)] : [row[1]],
      ...metrics.map(m => decimal(row[m.index])), ...request.interval ? [interval(row[7],row[8])] : []]) }
  const compare = ({label,index}: typeof metrics[number]) => {
    const valid = rows.filter(row => number(row[index]))
    const { high,low } = extrema(valid,index)
    const scale = unit(outcome)
    const suffix = index === 10 && scale ? scale + '²' : scale
    const name = outcome + label
    if (!high || !low) return name + '在各组中均无法估计。'
    if (valid.length < 2) return '仅' + quote(high[0]) + '组有可用的' + name + '（' + decimal(high[index]) + suffix + '），无法比较组间差异。'
    const gap = Number(high[index]) - Number(low[index])
    if (!gap) return (valid.length === rows.length ? '各组' : '可估计的各组') + name + '均为 ' + decimal(high[index]) + suffix + '。'
    const extreme = (row: Cell[]) => {
      const count = valid.filter(v => v[index] === row[index]).length
      return quote(row[0]) + (count > 1 ? '等 ' + count + ' 组' : '组')
    }
    const span = valid.length > 2 ? '最高的' + extreme(high) + '与最低的' + extreme(low) :
      extreme(high) + '与' + extreme(low)
    return span + '的' + name + '分别为 ' + decimal(high[index]) + suffix + ' 和 ' + decimal(low[index]) +
      suffix + '，相差 ' + decimal(gap) + suffix + '。'
  }
  const rates = [...records].sort((a,b) => b.rate - a.rate)
  const top = rates[0], bottom = rates.at(-1)!
  const rateText = rates.length === 1 ? quote(top.row[0]) + '组的' + outcome + '缺失或无效占 ' + decimal(top.rate) + '%。' :
    top.rate === bottom.rate ? '各组' + outcome + '缺失或无效的比例均为 ' + decimal(top.rate) + '%。' :
    quote(top.row[0]) + '组的' + outcome + '缺失或无效占 ' + decimal(top.rate) + '%，' + quote(bottom.row[0]) +
      '组占 ' + decimal(bottom.rate) + '%，相差 ' + decimal(top.rate - bottom.rate) + ' 个百分点。'
  const lead = '按' + grouping + '分组，' + (metrics.length ? compare(metrics[0]) : rateText)
  const counts = rows.length <= 2 ? rows.map(row => quote(row[0]) + '组有 ' + row[1] + ' 条').join('，') + '。' :
    '共 ' + rows.length + ' 组，样本量从 ' + extrema(rows,1).low![1] + ' 到 ' + extrema(rows,1).high![1] + ' 条。'
  const readings = metrics.slice(1).map(compare)
  const sd = metrics.find(m => m.index === 3)
  if (sd) {
    const { high, low } = extrema(rows,3)
    if (high && low && high[3] !== low[3]) readings.push(quote(high[0]) + '组的' + outcome + '比' + quote(low[0]) + '组更分散。')
  }
  if (request.missing) readings.push((metrics.length ? rateText : '') + quote(top.row[0]) + '组共 ' + top.total +
    ' 条，其中 ' + top.absent + ' 条缺失或无效。' + (ungrouped ? '另有 ' + ungrouped + ' 条记录因分组字段缺失或无效，未计入各组。' : ''))
  const unitText = metrics.length && unit(outcome) ? outcome + '以' + unit(outcome) + '计。' : ''
  const note = unitText + (request.missing ? '缺失或无效占比以组内总数为分母。' : '') +
    (request.order ? '按' + (metrics[0]?.label ?? '缺失或无效占比') + (request.order > 0 ? '升序' : '降序') + '排列。' : '') +
    (metrics.length || records.length > 1 ? '差值按原始精度计算。' : '') + (request.interval ? '区间针对各组均值。' : '') +
    (table.rows.some(r => r.includes('—')) ? '样本量不足时无法估计的项目以「—」表示。' : '')
  return { title, lead, entries:[{ table, reading: (request.missing ? '' : counts) + readings.join(''), note }] }
}

export function groupedSection(result: Result, goal: string): EvidenceSection | undefined {
  const data = result.detail.kind === 'statistical' && result.detail.tables.find(t => t.title === '分组描述')
  const [outcome, grouping] = result.variableNames
  if (!data || !data.rows.length || !outcome || !grouping || data.columns.length !== 9) return
  const focused = specificGroups(result,data,grouping,outcome,goal)
  if (focused) return focused
  const rows = data.rows
  const [a,b] = rows
  const index = 2
  const metric = '均值'
  const { high, low } = extrema(rows, index)
  if (!high || !low) return
  const gap = Number(high[index]) - Number(low[index])
  const title = grouping + '与' + outcome + '的分组比较'
  const suffix = unit(outcome)
  const lead = rows.length === 1 ? '只有' + quote(a[0]) + '组提供了有效的' + outcome + '记录，无法比较组间差异。' :
    gap ? '按' + grouping + '分组，' + quote(high[0]) + '组的' + outcome + metric + '为 ' + decimal(high[index]) +
      suffix + '。' + quote(low[0]) + '组为 ' + decimal(low[index]) + suffix + '，相差 ' + decimal(gap) + suffix + '。' :
      '各组' + outcome + '的' + metric + '均为 ' + decimal(a[index]) + suffix + '。'
  const table = { title: '按' + grouping + '分组的' + outcome + '描述统计',
    columns: [grouping, '样本量', '均值', '标准差', '中位数', '最小值至最大值', '均值 95% 置信区间'],
    rows: rows.map(row => [row[0], row[1], decimal(row[2]), decimal(row[3]), decimal(row[4]),
        decimal(row[5]) + ' 至 ' + decimal(row[6]), interval(row[7],row[8])]) }
  let reading = '各组共纳入 ' + result.included.length + ' 条有效记录。'
  if (rows.length === 2) {
    const second = 4
    const direction = Math.sign(Number(a[2]) - Number(b[2])) === Math.sign(Number(a[4]) - Number(b[4]))
    reading = quote(a[0]) + '组有 ' + a[1] + ' 条，' + quote(b[0]) + '组有 ' + b[1] + ' 条。'
    reading += '中位数分别为 ' + decimal(a[second]) + suffix + ' 和 ' + decimal(b[second]) +
      suffix + '，与' + metric + '的比较方向' + (direction ? '一致。' : '不同。')
    if (number(a[3]) && number(b[3]) && a[3] !== b[3]) {
      const wider = a[3] > b[3] ? a : b
      reading += quote(wider[0]) + '组的标准差较大（' + decimal(wider[3]) + suffix + '），组内取值更分散。'
    }
  } else if (rows.length > 2) {
    const largest = extrema(rows,1).high!
    reading += rows.length + ' 组中，' + quote(largest[0]) + '组有 ' + largest[1] + ' 条，占全部有效记录的 ' +
      percent(Number(largest[1]),result.included.length) + '。'
  }
  const note = (suffix ? outcome+'以'+suffix+'计。' : '') + '差值按原始精度计算。区间针对各组均值。' +
    (table.rows.some(row => row.includes('—')) ? '无法估计的项目用「—」表示。' : '')
  return { title, lead, entries: [{ table, reading, note }] }
}

export function descriptiveSection(results: Result[], goal: string): EvidenceSection | undefined {
  const values = results.flatMap(result => {
    const data = result.detail.kind === 'statistical' && result.detail.tables.find(t => t.title === '数值描述')
    return data && data.rows[0] ? [{ label: result.variableNames[0], row: data.rows[0], excluded: result.missing }] : []
  })
  if (!values.length) return
  const { label, row, excluded } = values[0]
  const several = values.length > 1
  const { selected, narrow, interval: extra, missing } = requestedMeasures(goal)
  const chosen = narrow ? selected : requestedMeasures('均值、标准差、中位数、最小值、最大值').selected
  const title = (several ? '各数值字段' : label) + (missing ? '的有效样本与描述统计' : '的描述统计')
  const describe = (v: typeof values[number], metric: typeof chosen[number]) => {
    const original = unit(v.label)
    const suffix = metric.index === 4 && original ? original + '²' : original
    return metric.label + (number(v.row[metric.index]) ? '为 ' + decimal(v.row[metric.index]) + suffix : '无法估计')
  }
  const rate = (v: typeof values[number]) => percent(v.excluded, Number(v.row[0]) + v.excluded)
  const lead = values.slice(0, 3).map(v => v.label + '的' + describe(v,chosen[0]) +
    (missing ? '，缺失或无效占 ' + rate(v) : '')).join('。') + '。'
  const columns = ['变量', ...missing ? ['样本数'] : [], '有效数', ...missing ? ['缺失或无效数','缺失或无效占比'] : [],
    ...chosen.map(m => m.label), ...extra ? ['均值 95% 置信区间'] : []]
  const rows = values.map(v => [v.label,...missing ? [Number(v.row[0]) + v.excluded] : [],v.row[0],
    ...missing ? [v.excluded,rate(v)] : [], ...chosen.map(m => decimal(v.row[m.index])),
    ...extra ? [interval(v.row[10],v.row[11])] : []])
  const n = extrema(rows,missing ? 2 : 1)
  const at = missing ? 2 : 1
  const gap = Number(row[1]) - Number(row[7])
  const reading = several ? (n.high![at] === n.low![at] ? '各变量均有 ' + n.high![at] + ' 条有效记录。' :
    '有效样本从' + quote(n.low![0]) + '的 ' + n.low![at] + ' 条到' + quote(n.high![0]) + '的 ' + n.high![at] + ' 条不等。') +
      (missing ? '各字段的缺失或无效占比以该字段的全部样本为分母，统计量由有效值计算。' :
        '各列分别排除自身的缺失与无效值。') :
    (missing ? '在 ' + (Number(row[0])+excluded) + ' 条记录中，有 ' + excluded + ' 条缺失或无效。表中统计量依据其余 ' +
      row[0] + ' 条有效记录计算。' :
      '纳入 ' + row[0] + ' 条记录' + (excluded ? '，排除 ' + excluded + ' 条缺失或无效记录' : '') + '。') +
    (narrow ? (chosen.length > 1 ? chosen.slice(1).map(m => describe(values[0],m)).join('，') + '。' : '') :
      '均值与中位数' + (gap ? '相差 ' + decimal(Math.abs(gap)) + unit(label) : '相同') + '，观测值从 ' +
      decimal(row[5]) + ' 到 ' + decimal(row[9]) + unit(label) + '。')
  const scales = values.filter(v => unit(v.label) && !/[（(]/u.test(v.label)).map(v => v.label+'以'+unit(v.label)+'计')
  const note = scales.length ? scales.join('，')+'。' : undefined
  return { title, lead, entries: [{ table: { title, columns, rows }, reading, note }] }
}

export function frequencySection(result: Result, source: AnalysisTable, goal: string): EvidenceSection {
  const field = result.variableNames[0], n = result.included.length
  const cumulative = /累计|累积/u.test(goal)
  const table = { title: field + '的频数分布', columns: [field,'频数','有效占比',...cumulative ? ['累计占比'] : []],
    rows: source.rows.map(r => [r[0],r[1],decimal(r[2]) + '%', ...cumulative ? [decimal(r[3]) + '%'] : []]) }
  const high = extrema(source.rows,1).high!
  const ties = source.rows.filter(r => r[1] === high[1])
  const match = source.rows.find(r => String(r[0]).length > 1 && goal.includes(String(r[0])) || goal.includes(quote(r[0])) || goal.includes('“' + r[0] + '”'))
  const top = match ?? ties[0]
  const same = !match && ties.length === source.rows.length && ties.length > 1
  const lead = same ? (field==='类别' ? '' : '按'+field+'划分的 ')+ties.length+' 个类别频数相同，各有 '+top[1]+' 条，各占有效记录的 '+decimal(top[2])+'%。' :
    field + '为' + quote(top[0]) + '的记录有 ' + top[1] + ' 条，占有效记录的 ' + decimal(top[2]) + '%' +
      (match || source.rows.length === 1 ? '。' : ties.length > 1 ? '，与其他 ' + (ties.length - 1) + ' 类并列最多。' : '，占比最高。')
  const other = !same && source.rows.length===2 ? source.rows.find(r => r!==top) : undefined
  const reading = '占比按 ' + n + ' 条有效记录计算' +
    (result.missing ? '，' + result.missing + ' 条缺失或无效记录未进入分母。' : '。') +
    (other ? '另一类'+quote(other[0])+'占 '+decimal(other[2])+'%。' : '')
  return { title: table.title, lead, entries: [{ table, reading }] }
}

export function crossSection(result: Result, goal: string): EvidenceSection | undefined {
  if (result.detail.kind !== 'crosstab') return
  const { series, levels } = result.detail
  const [group, outcome] = result.variableNames
  if (!series.length || !levels.length) return
  const title = group + '与' + outcome + '的交叉表'
  const table = { title: '各' + group + '组的' + outcome + '构成', columns: [group, '分母', ...levels.map(l => l + '（数及组内占比）')],
    rows: series.map(row => [row.name,row.total, ...row.counts.map(n => n + '（' + percentage(n,row.total) + '）')]) }
  const {index:i,largest} = comparisonLevel(levels,series,goal)
  const sorted = [...series].sort((a,b) => b.counts[i] / b.total - a.counts[i] / a.total)
  const a = sorted[0], b = sorted.at(-1)!
  const gap = 100 * (a.counts[i] / a.total - b.counts[i] / b.total)
  const gapLabel = percentagePointGap([b,a],i) ?? decimal(gap,1)
  const share = (row:typeof a) => quote(row.name)+'组为 '+percentage(row.counts[i],row.total)+'（'+row.counts[i]+'/'+row.total+'）'
  const focusText = largest ? quote(levels[i])+'的占比差距最大。' : '就'+quote(levels[i])+'的组内比例而言，'
  const lead = '按' + group + '分组，' + focusText + share(a) +
    (a !== b ? '，'+share(b)+'，相差 '+gapLabel.replace(/^\+/u,'')+' 个百分点。' : '。')
  const reading = '共 ' + result.included.length + ' 条记录同时具有' + group + '和' + outcome + '的有效值。' +
    '每组以本组的有效数为分母。' + quote(a.name) + '组的 ' + a.total + ' 条记录中，有 ' + a.counts[i] + ' 条属于' + quote(levels[i]) + '。'
  return { title, lead, entries: [{ table, reading, note: series.length === 2 && levels.length > 2 && levels.length <= 5 ? crosstabNote(result.detail) : undefined }] }
}
