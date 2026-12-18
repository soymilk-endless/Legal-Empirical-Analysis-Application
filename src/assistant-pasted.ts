import type { AnalysisTable, Cell } from './research'
import { decimal, quote, unit } from './assistant-tables'

function value(cell: Cell) {
  const raw = String(cell ?? '').trim().normalize('NFKC')
  if (!/^[−+-]?(?:(?:[1-9]\d{0,2}(?:,\d{3})+)|(?:0|[1-9]\d*))(?:\.\d+)?%?$/u.test(raw)) return
  const n = Number(raw.replace(/[,％%]/gu,'').replace('−','-'))
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return
  return { n, percent: raw.endsWith('%') }
}

const normalized = (text: string) => text.normalize('NFKC').trim().toLowerCase()

// Resolve literal labels before looking for extremes. A longer name owns its
// span ("甲组" inside "原甲组" is not a second group). PDF is not group "D".
function mentions<T>(items: T[], label: (item: T) => string, text: string) {
  const matches: { item: T; pos: number; end: number }[] = []
  for (const item of items) {
    const key = normalized(label(item))
    if (!key || key.length > text.length) continue
    for (let pos = text.indexOf(key); pos !== -1; pos = text.indexOf(key,pos + key.length)) {
      const end = pos + key.length
      if (/^[a-z0-9]/u.test(key) && /[a-z0-9]/u.test(text[pos-1] ?? '')) continue
      if (/[a-z0-9]$/u.test(key) && /[a-z0-9]/u.test(text[end] ?? '')) continue
      matches.push({item,pos,end})
    }
  }
  const result = new Set<T>()
  let next = 0
  for (const match of matches.sort((a,b) => a.pos - b.pos || b.end - a.end)) {
    if (match.pos < next) continue
    next = match.end
    result.add(match.item)
  }
  return [...result]
}

// A pasted range contains published cell values, not individual observations.
// Interpret only the requested cells, without inferring a denominator or cause.
export function pastedReading(table: Pick<AnalysisTable,'columns'|'rows'>, instruction: string) {
  const { rows,columns } = table
  if (!/组|类别|分类|类型|地区|样本|年度|年份|法院|处理|方案|模型|方法|指标名称|名称|group|category|year|model/iu.test(columns[0]) ||
      /编号|代码|案号|id\b/iu.test(columns[0])) return
  const entries = rows.filter(row => !/^(合计|汇总|总计|平均值|平均|总数|小计|total)$/iu.test(String(row[0]).trim()))
  const names = entries.map(row => normalized(String(row[0] ?? '')))
  if (entries.length < 2 || names.includes('') || new Set(names).size !== entries.length) return
  const text = normalized(instruction)
  const selected = mentions(entries, row => String(row[0]), text)
  const focus = selected.length ? selected : entries
  const metrics = columns.map((name,i) => {
    const scale = unit(name)
    const label = scale ? name.replace(/\s*[（(][^（）()]+[）)]$/u,'') : name
    return {name,i,scale,label}
  }).filter(({name,i}) =>
    i > 0 && /占比|比率|比例|均值|中位数|平均|天数|数量|件数|频数|样本量|准确率|支持率|召回率|mean|median|count|share|rate/iu.test(name) &&
    !/累计|区间|编码|编号|合计|变化率|增长率|总计/u.test(name))
  if (new Set(metrics.map(m => normalized(m.label))).size !== metrics.length) return
  const targets = mentions(metrics, m => m.label, text)
  if (!targets.length) {
    // An explicit request for an unavailable measure must not be answered
    // with a different statistic. A neutral formatting request can use the
    // single substantive column when the others are only sample counts.
    const term = text.match(/中位数|均值|平均|占比|比例|数量|件数|频数|天数|支持率|准确率|召回率|标准差|方差|显著性|置信区间/u)?.[0]
    const primary = metrics.filter(m => term ? m.label.includes(term) : /占比|比例|率|均值|中位数|平均/u.test(m.label))
    if (primary.length === 1) targets.push(primary[0])
    else if (!term && metrics.length === 1) targets.push(metrics[0])
    else return
  }
  function reading({i,scale,label}: typeof metrics[number]) {
    const data = focus.flatMap(row => {
      const parsed = value(row[i])
      return parsed ? [{ ...parsed, name: row[0],text: String(row[i]) }] : []
    })
    if (data.length !== focus.length || data.some(r => r.percent !== data[0].percent)) return
    const pctHeader = /[%％]/u.test(scale)
    if (scale && !pctHeader && data[0].percent) return
    const isPct = data[0].percent || pctHeader
    const suffix = isPct ? (data[0].percent ? '' : '%') : scale
    const display = (v: typeof data[number]) => v.text + suffix
    const first = data[0]
    const lead = quote(first.name) + '的' + label + '为 ' + display(first)
    if (data.length === 1) return lead + '。'
    const ordered = [...data].sort((a,b) => b.n - a.n)
    const high = ordered[0], low = ordered.at(-1)!
    const gap = decimal(high.n - low.n) + (isPct ? ' 个百分点' : scale)
    if (data.length === 2) {
      const other = data[1]
      if (first.n === other.n) return quote(first.name) + '与' + quote(other.name) + '的' + label + '均为 ' + display(first) + '。'
      return lead + '，' + quote(other.name) + '为 ' + display(other) + '，两者相差 ' + gap + '。'
    }
    const scope = selected.length ? '指定的 ' + data.length + ' 组中，' : '所列 ' + data.length + ' 组中，'
    if (high.n === low.n) return scope + label + '均为 ' + display(high) + '。'
    const extreme = (v: typeof first) => {
      const same = data.filter(d => d.n === v.n)
      const names = same.slice(0,3).map(d => quote(d.name)).join('、')
      return names + (same.length > 3 ? '等 ' + same.length + ' 组' : '') + '（' + display(v) + '）'
    }
    return scope + label + '最高的是' + extreme(high) + '，最低的是' + extreme(low) + '，两者相差 ' + gap + '。'
  }
  return targets.map(reading).filter(Boolean).join('') || undefined
}
