import type { Bindings } from './chart-advanced'
import { extent } from './chart-data'
import type { ChartType, makeChart } from './chart-data'
import { grouped, levels, label, num } from './chart-graphics'
import type { Datum } from './chart-graphics'
import type { Template } from './chart-templates'
import { numberText, validValue } from './research'
import type { RecordRow } from './research'

function missingDataNotice(omitted: number, total: number) {
  return total > 0 && omitted / total >= .2
    ? `有 ${numberText(omitted)} / ${numberText(total)} 条记录因缺失、无效或无贡献未进入绘图。请留意图形所代表的样本范围。`
    : ''
}

function unevenSteps(values: number[]) {
  if (values.length < 3) return false
  const gaps = values.slice(1).map((value, index) => value - values[index])
  const { min, max } = extent(gaps)
  return min > 0 && max / min > 1.25
}

export function basicDataAdvice(type: ChartType, chart: ReturnType<typeof makeChart>, total: number) {
  if (!chart) return []
  const { plot, included, omitted } = chart
  const notes = [missingDataNotice(omitted, total)]
  if (plot.type === 'bar' || plot.type === 'pie') {
    if (plot.combined) notes.push('有效类别超过 10 个，低频类别会合并。需要逐项比较时可先分组或筛选。')
    else if (type === 'pie' && plot.counts.length > 6) notes.push('当前有 7 个或更多扇区。比较相近占比时，条形图通常更易判读。')
    if (plot.counts.length === 1) notes.push('当前只有一个有效类别。图形可用于展示数量，组间比较需要更多类别。')
  } else if (plot.type === 'histogram') {
    if (plot.bins.length === 1) notes.push('有效数值相同，只能形成一个箱。')
    else if (included < 20) notes.push(`当前只有 ${numberText(included)} 个有效值，分箱会明显影响形状。可结合原始点查看。`)
  } else if (plot.type === 'box') {
    if (included < 8) notes.push(`当前只有 ${numberText(included)} 个有效值，四分位数与离群标记可能对个别记录敏感。`)
    if (plot.q1 === plot.q3) notes.push('第一、第三四分位数相等，箱体没有宽度。可结合原始值检查集中或并列情况。')
  } else if (plot.type === 'scatter') {
    const xs = new Set(plot.points.map(([x]) => x))
    const ys = new Set(plot.points.map(([, y]) => y))
    if (xs.size < 2 || ys.size < 2) notes.push('至少一个坐标没有变化，点会落在同一条水平线或竖直线上。')
    else if (included < 5) notes.push(`当前只有 ${numberText(included)} 对有效观测，少量点对整体趋势影响较大。`)
    const distinct = new Set(plot.points.map(point => point.join(','))).size
    if (distinct < plot.points.length * .8) notes.push('部分观测的两个坐标相同，图上重叠的点代表多条记录。')
  } else if (plot.type === 'line') {
    if (plot.points.length < 2) notes.push('当前只有一个有效横轴位置，可展示水平，趋势至少需要两个位置。')
    if (plot.points.length < included) notes.push(`当前将 ${numberText(included)} 条记录按横轴归为 ${numberText(plot.points.length)} 个位置，每个位置显示平均值。`)
  }
  return notes.filter(Boolean)
}

export function unboundDataAdvice(sample: RecordRow[], bindings: Bindings) {
  if (!sample.length) return []
  return [...new Map(Object.values(bindings).map(variable => [variable.id, variable])).values()]
    .filter(variable => !sample.some(row => validValue(row.values[variable.id] ?? null, variable)))
    .map(variable => `所选字段「${variable.name}」在当前样本中没有有效值。`)
}

export function advancedDataAdvice(template: Template, bindings: Bindings, visible: Datum[], timeRows: Datum[], frames: number,
  sample: RecordRow[], omitted: number, invalid: number, window: number) {
  const { family, style, fields, controls } = template
  const notes = [missingDataNotice(omitted, sample.length)]
  if (invalid) notes.push(`有 ${numberText(invalid)} 条记录不符合该图的数值或位置规则，请核对字段口径。`)
  if (!visible.length) return [...notes.filter(Boolean), ...unboundDataAdvice(sample, bindings)]
  const xs = levels(visible, 'x')
  if (bindings.x?.id && bindings.x.id === bindings.y?.id) notes.push('横纵轴用了同一个字段。图形可绘制，坐标之间的关系会由同一变量决定。')
  if (controls.includes('time') && frames === 1) notes.push('目前仅有一个有效时间帧，可查看这一期。变化趋势需要更多时点。')

  if (family === 'trend') {
    if (xs.length < 2) notes.push('当前分面只有一个有效时点。适合查看该点水平，跨期趋势需要更多时点。')
    const dated = xs.every(value => typeof value === 'number') ? xs.map(Number) :
      xs.every(value => /^\d{4}-\d{2}-\d{2}$/u.test(String(value))) ? xs.map(value => Date.parse(String(value))) : []
    if (unevenSteps(dated)) notes.push('横轴实际时距不均，本图按位置等距排列。比较变化速度时请结合真实日期。')
  }
  if (family === 'scatter') {
    const constant = xs.length < 2 || levels(visible, 'y').length < 2
    if (constant) notes.push('当前至少一个坐标没有变化，点会排在同一条水平线或竖直线上。')
    else if (visible.length < 5) notes.push(`当前只有 ${numberText(visible.length)} 对有效观测，少量点对趋势影响较大。`)
    if (style === 'bubble' && visible.every(row => num(row, 'z') === 0)) notes.push('气泡大小字段的有效值全为 0，气泡无法区分相对大小。')
    if (style === 'average' && xs.length < window) notes.push(`实际只有 ${numberText(xs.length)} 个时点，图中移动平均会按可用时点缩短窗口。`)
    if (style === 'connected' && [...grouped(visible, row => JSON.stringify([row.series, row.period])).values()].some(rows => rows.length > 1)) {
      notes.push('同一系列的同一时点包含多个位置。请核对观测顺序，重复时点会增加折返连线。')
    }
    if (style === 'bubble' && controls.includes('time') && timeRows.length && bindings.name) {
      const entries = new Set(timeRows.map(row => JSON.stringify([row.period, row.name])))
      if (entries.size < timeRows.length) notes.push('同一主体在一个时间帧有多条记录，图上可能出现多个气泡。')
    }
  }
  if ((family === 'bars' || family === 'parts') && xs.length > (family === 'parts' ? 6 : 14)) {
    notes.push(`本幅有 ${numberText(xs.length)} 个类别，标签或较小的图形可能拥挤。可用筛选或分面查看。`)
  }
  if (family === 'distribution' && style === 'violin' &&
    [...grouped(visible, row => label(row, 'series')).values()].some(rows => rows.length < 10 || levels(rows, 'x').length < 3)) {
    notes.push('至少一组有效记录少于 10 个，或不同取值少于 3 个。解读密度轮廓时可同时查看原始点。')
  }
  if (family === 'flow' && style === 'funnel') {
    const totals = grouped(visible, row => label(row, 'x'))
    const counts = xs.map(item => (totals.get(String(item)) ?? []).reduce((sum, row) => sum + num(row, 'y'), 0))
    if (counts.some((count, index) => index > 0 && count > counts[index - 1])) {
      notes.push('后续阶段的数量有上升。可绘出阶段变化，若要解读为留存率，请核对分母和入组规则。')
    }
  }
  if (family === 'flow' || family === 'network') {
    const nodes = new Set(visible.flatMap(row => [row.source, row.target].filter(Boolean)))
    if (nodes.size > 24) notes.push(`当前有 ${numberText(nodes.size)} 个来源或目标节点，连线可能拥挤，可缩小分析范围再比较。`)
    if (visible.some(row => row.source !== undefined && row.source === row.target)) notes.push('部分记录的来源和目标是同一节点。请确认自连关系是否符合记录口径。')
  }
  if (family === 'radar' && (xs.length < 3 || xs.length > 10)) {
    notes.push(`目前有 ${numberText(xs.length)} 个维度。3 至 10 个维度通常更容易读出轮廓。`)
  }
  if (family === 'heat' && style !== 'stripe') {
    const cells = grouped(visible, row => JSON.stringify([row.row, row.x]))
    if (cells.size < visible.length) notes.push(style === 'category'
      ? '部分格子含多条记录，颜色表示该格出现次数最多的类别。'
      : '部分格子含多条记录，颜色表示该格数值的平均值。')
    const gridSize = xs.length * levels(visible, 'row').length
    if (gridSize && cells.size / gridSize < .6) notes.push('当前网格有较多空格，颜色只反映有有效记录的位置。')
  }
  if (fields.some(field => field.role === 'series') && bindings.series && !controls.includes('filter') &&
    (family === 'trend' || family === 'scatter' || family === 'bars') && levels(visible, 'series').length > 10) {
    notes.push('本幅系列较多，颜色可能重复。核对图例或减少同时比较的系列。')
  }
  return notes.filter(Boolean)
}
