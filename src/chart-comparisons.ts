import type { DrawingContext } from './chart-drawing'
import { quantile } from './statistics'
import { arrow, circle, color, compare, discreteX, domain, faint, grouped, gray, label, legend, levels, mean, matches,
  num, numericX, numericY, path, rect, red, reserve, scale, short, sum, text, value } from './chart-graphics'
import type { ChartOptions, Datum, Frame, Point, Value } from './chart-graphics'

const horizontalStyles = ['horizontal', 'horizontalPercent', 'horizontalStack', 'colored', 'pyramid',
  'signed', 'signedStack', 'dumbbell', 'arrow', 'dot', 'lollipop']
const normalizeStyles = ['percent', 'likert', 'horizontalPercent']
const stackStyles = ['stack', 'horizontalStack', 'signedStack', 'pyramid', ...normalizeStyles]
const intervalStyles = ['target', 'dumbbell', 'arrow', 'combo']

export function comparisons(g: DrawingContext, frame: Frame, rows: Datum[], style: string, opts: ChartOptions, global: Datum[]) {
  if (style === 'symbols') { symbols(g, frame, rows); return }
  const horizontal = horizontalStyles.includes(style)
  const scaled = normalizeStyles.includes(style)
  const stack = stackStyles.includes(style)
  const names = levels(global, 'series').map(String)
  const categories = levels(global, 'x')
  const summary = grouped(rows, row => label(row, 'x'))
  const bars = categories.map(x => {
    const group = summary.get(String(x)) ?? []
    const values = grouped(group, row => label(row, 'series'))
    const total = sum(group.map(row => num(row, 'y', 1)))
    const series = names.flatMap((name, i) => {
      const items = values.get(name)
      if (!items) return []
      const y = sum(items.map(row => num(row, 'y', 1)))
      return [{ name, i, y: style === 'pyramid' && i === 0 ? -y : scaled ? (total ? y * 100 / total : 0) : y }]
    })
    const other = intervalStyles.includes(style) ? sum(group.map(row => num(row, 'other'))) : 0
    return { x, total, other, series }
  })
  let running = 0
  const ranges = bars.map(item => {
    if (style === 'waterfall') {
      const start = running
      running += item.total
      return [{ a: start, b: running, i: item.total < 0 ? 1 : 0, name: '' }]
    }
    let pos = 0, neg = 0
    return item.series.map(({ y, i, name }) => {
      const a = stack ? (y >= 0 ? pos : neg) : 0
      const b = a + y
      if (y >= 0) pos += y
      else neg += y
      return { a, b, i, name }
    })
  })
  const b = reserve(frame, horizontal ? Math.min(122, frame.w * .3) : 55, 22, 21, 47)
  const values = [...ranges.flatMap(items => items.flatMap(item => [item.a, item.b])), ...bars.map(item => item.other)]
  const shared = global === rows ? values : Array.from(grouped(global, row => JSON.stringify([row.panel, row.x])).values())
    .flatMap(items => {
      const amounts = Array.from(grouped(items, row => label(row, 'series')).values(),
        bucket => sum(bucket.map(row => num(row, 'y', 1))))
      return stack ? [sum(amounts.filter(amount => amount < 0)), sum(amounts.filter(amount => amount >= 0))] : amounts
    })
  let limits: [number, number] = scaled ? [0, 100] : domain(shared, true)
  if (style === 'pyramid') {
    const max = Math.max(Math.abs(limits[0]), Math.abs(limits[1]))
    limits = [-max, max]
  }
  const axisTitle = scaled ? '百分比 (%)' : opts.labels.y || '频数'
  const v = horizontal ? numericX(g, b, limits, axisTitle) : numericY(g, b, limits, axisTitle)
  const byCategory = horizontal ? undefined : discreteX(g, b, categories, true, opts.labels.x)
  const step = (horizontal ? b.h : b.w) / Math.max(1, bars.length)
  const thick = Math.max(.75, Math.min(46, step * .67))
  const seriesThickness = stack ? thick : thick / names.length
  const center = (index: number) => horizontal ? b.y + (index + .5) * step : byCategory!(bars[index].x)
  const zero = v(0)
  if (horizontal) path(g, [[zero, b.y], [zero, b.y + b.h]], gray)
  else path(g, [[b.x, zero], [b.x + b.w, zero]], gray)

  for (const [j, item] of bars.entries()) {
    const middle = center(j)
    if (horizontal && j % Math.max(1, Math.ceil(13 / step)) === 0) {
      text(g, short(item.x), b.x - 7, middle + 4, b.x - frame.x - 10, 'right')
    }
    const pos = v(item.total), other = v(item.other)
    if (['dumbbell', 'arrow', 'dot', 'lollipop'].includes(style)) {
      if (style === 'arrow') arrow(g, [pos, middle], [other, middle], color(0))
      if (style === 'dumbbell') {
        path(g, [[pos, middle], [other, middle]], gray, undefined, 1.4)
        circle(g, other, middle, 4, color(1))
      }
      if (style === 'lollipop') path(g, [[zero, middle], [pos, middle]], color(j), undefined, 2.4)
      circle(g, pos, middle, Math.min(5, thick / 2), style === 'lollipop' ? color(j) : color(0))
      continue
    }
    for (const { a, b, i, name } of ranges[j]) {
      const shade = style === 'colored' ? color(names.length > 1 ? i : j) :
        (style === 'waterfall' || style === 'signed') && b < a ? red : color(i)
      const focus = matches(name || String(item.x), opts)
      const side = middle - thick / 2 + (stack ? 0 : i * seriesThickness)
      const span = Math.max(.5, Math.abs(v(b) - v(a)))
      if (horizontal) rect(g, Math.min(v(a), v(b)), side, span, Math.max(.5, seriesThickness - .5), shade, focus ? .87 : .17)
      else rect(g, side, Math.min(v(a), v(b)), Math.max(.5, seriesThickness - .5), span, shade, focus ? .87 : .17)
    }
    if (style === 'target') circle(g, middle, other, 4, color(1), 1, '#fff')
    if (style === 'waterfall' && j < bars.length - 1) {
      const at = v(ranges[j][0].b)
      path(g, [[middle + thick / 2, at], [center(j + 1) - thick / 2, at]], gray)
    }
  }
  if (style === 'combo') {
    const points = bars.map((item, i) => [center(i), v(item.other)] as Point)
    path(g, points, color(1), undefined, 2.2)
    points.forEach(p => circle(g, ...p, 3, color(1)))
  }
  const namesForLegend = style === 'target' || style === 'combo' || style === 'dumbbell'
    ? [opts.labels.y || '数值', opts.labels.other || '比较值'] : names
  if (namesForLegend.length > 1) legend(g, { ...b, y: frame.y + frame.h - 4 }, namesForLegend)
}

function symbols(g: DrawingContext, frame: Frame, rows: Datum[]) {
  const ys = levels(rows, 'row'), xs = levels(rows, 'x')
  const b = reserve(frame, 75, 21, 15, 36)
  const stepX = b.w / xs.length, stepY = b.h / ys.length
  const buckets = grouped(rows, item => JSON.stringify([item.row, item.x]))
  const cells = [...buckets.values()].map(items =>
    ({ row: value(items[0], 'row'), col: value(items[0], 'x'), size: sum(items.map(item => num(item, 'y'))) }))
  const max = Math.max(1e-9, ...cells.map(cell => cell.size))
  for (const { row, col, size } of cells) {
    if (size === 0) continue
    const i = ys.indexOf(row), j = xs.indexOf(col)
    circle(g, b.x + (j + .5) * stepX, b.y + (i + .5) * stepY,
      Math.max(.75, Math.min(stepX, stepY) * .43 * Math.sqrt(size / max)), color(i), .7)
  }
  xs.forEach((x, i) => { if (i % Math.max(1, Math.ceil(50 / stepX)) === 0) text(g, short(x), b.x + (i + .5) * stepX, b.y + b.h + 15, 49, 'center') })
  ys.forEach((y, i) => { if (i % Math.max(1, Math.ceil(14 / stepY)) === 0) text(g, short(y), b.x - 7, b.y + (i + .5) * stepY + 4, 66, 'right') })
}

export function composition(g: DrawingContext, frame: Frame, rows: Datum[], style: string, global: Datum[]) {
  const categories = levels(global, 'x')
  const buckets = grouped(rows, row => label(row, 'x'))
  const values = categories.map(x => sum((buckets.get(String(x)) ?? []).map(row => num(row, 'y', 1))))
  const total = sum(values)
  if (style === 'icons') {
    const exact = Number.isInteger(total) && total <= 100 && values.every(Number.isInteger)
    const count = exact ? total : 100
    const col = count > 36 ? 10 : Math.ceil(Math.sqrt(count))
    const rowCount = Math.ceil(count / col)
    const size = Math.min((frame.w - 26) / col, (frame.h - 39) / rowCount, 26)
    let offset = 0
    for (let i = 0; i < count; i++) {
      while (offset < values.length - 1 && sum(values.slice(0, offset + 1)) / total * count < i + .5) offset++
      const x = frame.x + (frame.w - col * size) / 2 + (i % col + .5) * size
      const y = frame.y + 12 + (Math.floor(i / col) + .5) * size
      if (values.length === 2 && offset === 1) circle(g, x, y, size * .37, '#fff', 1, color(offset))
      else circle(g, x, y, size * .37, color(offset), .85)
    }
    legend(g, { ...frame, y: frame.y + frame.h - 11 }, categories.map((v, i) => `${v} ${(values[i] / total * 100).toFixed(1)}%`))
    if (!exact) text(g, '每个圆点约代表 1%', frame.x, frame.y + frame.h - 26, frame.w)
    return
  }
  const maxSize = style === 'scaled'
    ? Math.max(...[...grouped(global, row => label(row, 'panel')).values()].map(items => sum(items.map(row => num(row, 'y', 1)))))
    : total
  const r = Math.max(3, Math.min(frame.w * .39, (frame.h - 33) * .47) * Math.sqrt(total / maxSize))
  const cx = frame.x + frame.w / 2, cy = frame.y + (frame.h - 33) / 2
  let start = -Math.PI / 2
  values.forEach((v, i) => {
    if (v <= 0) return
    const span = Math.PI * 2 * v / total
    const end = start + span
    g.beginPath()
    g.moveTo(cx, cy)
    g.arc(cx, cy, r, start, end)
    g.fillStyle = color(i)
    g.fill()
    if (span > .55 && r > 35) {
      const at = (start + end) / 2
      text(g, (v / total * 100).toFixed(0) + '%', cx + Math.cos(at) * r * .77, cy + Math.sin(at) * r * .77 + 4, r * .48, 'center', '#fff', 11, true)
    }
    start = end
  })
  if (style !== 'pie') {
    circle(g, cx, cy, r * .58, '#fff')
    if (r > 28) text(g, short(total), cx, cy + 4, r, 'center', '#243840', 12, true)
  }
  legend(g, { ...frame, y: frame.y + frame.h - 8 }, categories.map((v, i) => `${v} ${(values[i] / total * 100).toFixed(1)}%`))
}

export function distributions(g: DrawingContext, frame: Frame, rows: Datum[], style: string, opts: ChartOptions) {
  const groups = grouped(rows, row => label(row, 'series'))
  const names = [...groups.keys()].sort(compare)
  const b = reserve(frame, Math.min(125, frame.w * .25), 17, 20, 38)
  const locations = levels(rows, 'x')
  const indexed = locations.some(x => typeof x !== 'number')
  const x = indexed ? discreteX(g, b, locations, false, opts.labels.x) :
    numericX(g, b, domain(rows.flatMap(row => style === 'forest' ? [num(row, 'x'), num(row, 'lo'), num(row, 'hi')] : [num(row, 'x')])), opts.labels.x)
  const at = (v: Value) => (x as (v: Value) => number)(v)
  const step = b.h / names.length
  names.forEach((name, i) => {
    const cy = b.y + (i + .5) * step
    if (name && i % Math.max(1, Math.ceil(13 / step)) === 0) text(g, name, b.x - 6, cy + 4, b.x - frame.x - 12, 'right')
    const list = groups.get(name)!
    path(g, [[b.x, cy], [b.x + b.w, cy]], faint)
    const r = Math.min(3.1, Math.max(1, step / 9))
    if (style === 'forest') {
      list.forEach((row, j) => {
        const py = cy - Math.min(step / 3, (list.length - 1) * 2) + 4 * j
        path(g, [[at(num(row, 'lo')), py], [at(num(row, 'hi')), py]], color(i), undefined, 1.8)
        rect(g, at(num(row, 'x')) - 3.5, py - 3.5, 7, 7, color(i))
      })
    } else if (style === 'violin') {
      const sorted = list.map(row => num(row, 'x')).sort((a,b) => a-b)
      const spread = Math.max(1e-9, sorted.at(-1)! - sorted[0])
      const bandwidth = Math.max(spread / 30, (quantile(sorted, .75) - quantile(sorted, .25)) * .5)
      const [lo, hi] = [sorted[0] - bandwidth, sorted.at(-1)! + bandwidth]
      const density = Array.from({ length: 41 }, (_, j) => {
        const v = lo + (hi - lo) * j / 40
        return { x: Math.max(b.x, Math.min(b.x + b.w, at(v))), amount: mean(sorted.map(n => Math.exp(-.5 * ((n - v) / bandwidth) ** 2))) }
      })
      const max = Math.max(...density.map(d => d.amount))
      const top = density.map(p => [p.x, cy - p.amount / max * step * .44] as Point)
      const bottom = density.toReversed().map(p => [p.x, cy + p.amount / max * step * .44] as Point)
      path(g, [...top, ...bottom], color(i), color(i), 1, .36)
      list.forEach(row => circle(g, at(num(row, 'x')), cy, r * .8, color(i), .66))
    } else {
      const offsets = new Map<number, number>()
      for (const row of list) {
        const px = at(value(row, 'x'))
        if (style === 'rug') {
          path(g, [[px, cy - step * .27], [px, cy + step * .27]], color(i), undefined, 1, .62)
        } else {
          const bucket = Math.round(px / (r * 2))
          const seen = offsets.get(bucket) ?? 0
          offsets.set(bucket, seen + 1)
          const spread = Math.min(step * .42, Math.ceil(seen / 2) * 2.1 * r)
          const py = style === 'swarm' ? cy + (seen % 2 ? -spread : spread) : cy
          circle(g, px, py, r, color(i), .60)
        }
      }
    }
  })
}
