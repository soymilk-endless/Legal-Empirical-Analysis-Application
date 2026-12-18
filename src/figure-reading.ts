import type { ChartPlot } from './chart-data'
import { requestedLevel } from './crosstab-summary'
import { extent } from './chart-data'
import { percentage, type Series } from './research'
import { decimal, percent, quote, unit } from './assistant-tables'

type Box = Extract<ChartPlot,{type:'box'}>
type Boxes = { name:string; count:number; plot:Box }[]


export function boxReading(groups:Boxes, x:string) {
  const ordered = [...groups].sort((a,b) => b.plot.median-a.plot.median)
  const high = ordered[0], low = ordered.at(-1)!
  const spread = (g:Boxes[number]) => g.plot.q3-g.plot.q1
  const a = unit(x)
  if (groups.length === 1) return quote(high.name) + '组的' + x + '中位数为 ' + decimal(high.plot.median) +
    a + '，四分位距为 ' + decimal(spread(high)) + a + '。'
  const gap = high.plot.median-low.plot.median
  const comparison = !gap ? '图中各组的' + x + '中位数均为 ' + decimal(high.plot.median) + a + '。' :
    quote(high.name) + '组的' + x + '中位数比' + quote(low.name) + '组高 ' + decimal(gap) + a + '。'
  const middle = spread(high) === spread(low) ? '两组的四分位距均为 ' + decimal(spread(high)) + a + '。' :
    '两组的四分位距分别为 ' + decimal(spread(high)) + a + ' 和 ' + decimal(spread(low)) + a + '，' +
      quote(spread(high)>spread(low) ? high.name : low.name) + '组中间 50% 的记录分布更宽。'
  return comparison + (groups.length === 2 && gap ? middle :
    '图中各组的四分位距介于 ' + decimal(Math.min(...groups.map(spread))) + a + ' 和 ' + decimal(Math.max(...groups.map(spread))) + a + ' 之间。')
}

export function shareReading(panel:{ groups:Series[]; levels:string[]; offset:number },goal='') {
  const focus = requestedLevel(panel.levels,goal)
  const showing = panel.levels.flatMap((name,i) => panel.groups.map(group => {
    const count = group.counts[panel.offset+i]
    return { name, group, count, share:count/group.total }
  })).sort((a,b) => b.share-a.share)
  const selected = focus >= 0 ? showing.filter(x => x.name === panel.levels[focus]) : showing
  const top = selected[0]
  const count = selected.filter(item => item.share === top.share).length
  const other = selected.find(x => x.name === top.name && x.group !== top.group)
  const lead = quote(top.group.name)+'组有 '+top.count+' 条属于'+quote(top.name)+'，占该组有效记录的 '+
    percentage(top.count,top.group.total)+'（'+top.count+'/'+top.group.total+'）'
  if (panel.groups.length === 2 && other) return lead+'。同一类别在'+quote(other.group.name)+'组占 '+
    percentage(other.count,other.group.total)+'（'+other.count+'/'+other.group.total+'）。'
  return lead+(count > 1 ? '，与另外 '+(count-1)+' 项并列最高。' : '，在图中所列项目中占比最高。')
}

export function plotReading(plot:ChartPlot, x:string, y:string, n:number) {
  const suffix = unit(x)
  if (plot.type === 'bar' || plot.type === 'pie') {
    const high = plot.counts.reduce((a,b) => a.count >= b.count ? a:b)
    const ties = plot.counts.filter(v => v.count === high.count).length
    return quote(high.label) + '有 ' + high.count + ' 条，占 ' + n + ' 条有效记录的 ' + (plot.type === 'pie' ? percentage(high.count,n) : percent(high.count,n)) +
      (ties > 1 ? '，与另外 ' + (ties-1) + ' 类并列最多。' : '，在图示类别中占比最高。') +
      (plot.combined ? '低频类别已合并展示。' : '')
  }
  if (plot.type === 'histogram') {
    const high = plot.bins.reduce((a,b) => a.count >= b.count ? a:b)
    const ties = plot.bins.filter(v => v.count === high.count).length
    if (plot.bins.length === 1) return n + ' 条记录的' + x + '均为 ' + decimal(high.start) + suffix + '。'
    return x + '在 ' + decimal(high.start) + ' 至 ' + decimal(high.end) + suffix + ' 区间的记录有 ' +
      high.count + ' 条，占有效记录的 ' + percent(high.count,n) +
      (ties > 1 ? '，与另外 ' + (ties-1) + ' 个区间并列最多。' : '，在所列区间中最多。')
  }
  if (plot.type === 'box') return x + '中位数为 ' + decimal(plot.median) + suffix + '，中间 50% 的记录介于 ' +
    decimal(plot.q1) + ' 和 ' + decimal(plot.q3) + suffix + ' 之间。按 1.5 倍四分位距规则标记 ' + plot.outliers.length + ' 条离群记录。'
  if (plot.type === 'line') {
    const [a,b] = plot.points[0], [z,t] = plot.points.at(-1)!
    return plot.points.length === 1 ? x + '只有一个取值，无法比较不同位置的均值。' :
      x + '从 ' + decimal(a) + ' 到 ' + decimal(z) + '，首尾两组的' + y + '均值分别为 ' +
      decimal(b) + ' 和 ' + decimal(t) + unit(y) + '。各点代表相同横坐标记录的均值。'
  }
  if (plot.type === 'scatter') {
    const h = extent(plot.points.map(p=>p[0])), v = extent(plot.points.map(p=>p[1]))
    return x + '的观测范围为 ' + decimal(h.min) + ' 至 ' + decimal(h.max) + suffix + '，' + y +
      '为 ' + decimal(v.min) + ' 至 ' + decimal(v.max) + unit(y) + '。' +
      (h.max === h.min || v.max === v.min ? '其中一项没有变异，无法判断共同变化。' : '每个点对应一条同时具备两个有效值的记录。')
  }
  throw new Error('图表缺少可核对的统计值。')
}
