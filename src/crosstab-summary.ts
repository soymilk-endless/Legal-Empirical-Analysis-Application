import type { Result, Series } from './research'

// Compute second minus first from the counts, never the displayed percentages.
// Keep small nonzero differences visible instead of rounding them to 0.0.
const small = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 2, useGrouping: false })

export function percentagePointGap(rows: Series[], index: number) {
  if (rows.length !== 2 || rows.some(row => !Number.isSafeInteger(row.total) || row.total <= 0 ||
    !Number.isSafeInteger(row.counts[index]) || row.counts[index] < 0 || row.counts[index] > row.total)) return
  const [a, b] = rows
  const numerator = b.counts[index] * a.total - a.counts[index] * b.total
  if (numerator === 0) return '0.0'
  const delta = Math.abs(numerator) * 100 / (a.total * b.total)
  return (numerator > 0 ? '+' : '−') + (delta < 0.1 ? small.format(delta) : delta.toFixed(1))
}

// Match a quoted category first, then the longest literal name. This
// prevents a request for “部分支持” from silently selecting “支持”.
export function requestedLevel(levels:string[],goal:string) {
  const exact = levels.findIndex(label => ['「'+label+'」','“'+label+'”','"'+label+'"'].some(s => goal.includes(s)))
  if (exact >= 0) return exact
  return levels.reduce((best,label,i) => label.length > 1 && goal.includes(label) &&
    (best < 0 || levels[best].length < label.length) ? i : best,-1)
}

export function comparisonLevel(levels:string[],series:Series[],goal:string) {
  const focus = requestedLevel(levels,goal)
  if (focus >= 0 || series.length <= 1) return { index:Math.max(0,focus),largest:false }
  // Compare the same outcome across groups, on full-precision proportions.
  let index = 0, span = -1, ties = 0
  for (let j=0;j<levels.length;j++) {
    let low = 1, high = 0
    for (const row of series) {
      const rate = row.counts[j]/row.total
      low = Math.min(low,rate)
      high = Math.max(high,rate)
    }
    const gap = high-low
    if (gap-span > 1e-12) { index = j; span = gap; ties = 1 }
    else if (Math.abs(gap-span) <= 1e-12) ties++
  }
  return { index,largest:ties === 1 && span > 0 && levels.length > 2 }
}

// A sample absence is informative for the question and is not a population
// zero. Derive this qualification from the same cell, never a model opinion.
export function crossConclusion(result:Result,goal:string) {
  if (result.detail.kind !== 'crosstab') return
  const {levels,series} = result.detail
  if (series.length < 2 || !levels.length || series.some(row => row.total <= 0)) return
  const {index} = comparisonLevel(levels,series,goal)
  const zeros = series.filter(row => row.counts[index] === 0)
  const positive = series.filter(row => row.counts[index] > 0)
  const level = '「'+levels[index]+'」'
  if (zeros.length === 1 && positive.length === 1) {
    const [a] = positive, [b] = zeros
    return '样本中 '+a.counts[index]+' 条'+level+'记录全部来自「'+a.name+'」组。'+
      '「'+b.name+'」组的 '+b.total+' 条记录中未观察到这一结果，不能据此认定该组在总体中的发生比例为零。'
  }
  const [group,outcome] = result.variableNames
  const rates = series.map(row => row.counts[index]/row.total)
  const allEqual = rates.every(rate => rate === rates[0])
  return '在本次纳入的 '+result.included.length+' 条记录中，按'+group+'分组后，'+
    level+'的组内比例'+(allEqual ? '相同。' : '存在样本差异。')+
    '这项比较描述'+outcome+'的样本分布，无法单独确定'+group+'对'+outcome+'的影响。'
}

export function crosstabNote(detail: Extract<Result['detail'], { kind: 'crosstab' }>) {
  const { series, levels } = detail
  const note = '组内比例的分母为该组两个变量均有效的记录数。'
  if (series.length !== 2 || !levels.length || levels.length > 5 ||
    [...levels, ...series.map(group => group.name)].some(label => label.length > 40)) return note
  const gaps = levels.map((_, i) => percentagePointGap(series, i))
  if (gaps.some(gap => gap === undefined)) return note
  const differences = levels.map((level, i) => '「' + level + '」' + gaps[i]).join('，')
  return note + '按「' + series[1].name + '」组减「' + series[0].name + '」组计算，组内比例差（百分点）为' + differences + '。'
}
