import type { DrawingContext } from './chart-drawing'
import { between } from './chart-data'
import { circle, color, discreteX, domain, faint, gray, grouped, ink, label, largest, legend, levels, mean,
  matches, num, numericX, numericY, path, rect, red, reserve, scale, short, sum, text, value } from './chart-graphics'
import type { ChartOptions, Datum, Frame, Point, Value } from './chart-graphics'
import type { Role } from './chart-templates'

const keysWithFill = ['stack', 'percent', 'stream', 'bump', 'bumpPercent']
const pair = ['projection', 'combo']

function seriesValues(rows: Datum[], field: Role) {
  return new Map([...grouped(rows.filter(row => typeof row[field] === 'number'), row => String(value(row, 'x')))]
    .map(([x, items]) => [x, mean(items.map(row => num(row, field)))]))
}

export function trends(g: DrawingContext, frame: Frame, rows: Datum[], style: string, opts: ChartOptions, global: Datum[]) {
  const b = reserve(frame, 56, 22, style === 'terminal' ? 88 : 22, 47)
  const ordered = levels(global, 'x')
  const series = grouped(rows, row => label(row, 'series'))
  const names = levels(rows, 'series').map(String)
  if (style === 'fan') names.sort((a,b) => mean(series.get(b)!.map(row => num(row,'hi') - num(row,'lo'))) -
    mean(series.get(a)!.map(row => num(row,'hi') - num(row,'lo'))))
  const visibleLegend = style !== 'terminal' && names.length > 1
  const finish = (legendNames = names) => {
    if (visibleLegend || legendNames !== names) legend(g, { ...b, y: frame.y + frame.h - 3 }, legendNames)
  }

  if (style === 'vertical') {
    const horizontal = numericX(g, b, domain(rows.map(row => num(row, 'y'))), opts.labels.y)
    const vertical = (x: Value) => scale([0, Math.max(1, ordered.length - 1)], b.y + b.h, b.y)(ordered.indexOf(x))
    const stride = Math.max(1, Math.ceil(ordered.length * 18 / b.h))
    ordered.forEach((x, i) => { if (i % stride === 0) text(g, short(x), b.x - 6, vertical(x) + 3, 49, 'right') })
    names.forEach((name, i) => {
      const vals = seriesValues(series.get(name)!, 'y')
      const points = ordered.flatMap(value => vals.has(String(value)) ? [[horizontal(vals.get(String(value))!), vertical(value)] as Point] : [])
      path(g, points, color(i), undefined, 2)
      points.forEach(point => circle(g, ...point, 2.7, color(i)))
    })
    finish()
    return
  }

  const x = discreteX(g, b, ordered, false, opts.labels.x)
  if (style === 'timeline') {
    const middle = b.y + b.h * .55
    const max = largest(rows.map(row => num(row, 'z')), 1e-9)
    path(g, [[b.x, middle], [b.x + b.w, middle]], faint)
    rows.forEach((row, i) => {
      const px = x(value(row, 'x'))
      const radius = Math.max(2, 25 * Math.sqrt(num(row, 'z') / max))
      circle(g, px, middle, radius, color(0), .7)
      if (row.name && i % Math.max(1, Math.ceil(rows.length * 45 / b.w)) === 0) {
        text(g, label(row, 'name'), px, middle - radius - 6, 66, 'center')
      }
    })
    return
  }

  if (keysWithFill.includes(style)) {
    const normalized = style === 'percent' || style === 'bumpPercent'
    const items = names.map(name => seriesValues(series.get(name)!, 'y'))
    const stacks = names.map(() => [] as { at: Value; low: number; high: number }[])
    ordered.forEach(at => {
      const column = items.map((v, i) => ({ i, y: v.get(String(at)) ?? 0 }))
      const total = sum(column.map(p => p.y))
      if (style === 'bump' || style === 'bumpPercent') column.sort((a, b) => b.y - a.y || a.i - b.i)
      let low = style === 'stream' ? -total / 2 : 0
      for (const entry of column) {
        const high = low + (normalized ? (total ? entry.y / total * 100 : 0) : entry.y)
        stacks[entry.i].push({ at, low, high })
        low = high
      }
    })
    const limits: [number, number] = normalized ? [0, 100] : domain(stacks.flatMap(stack => stack.flatMap(p => [p.low, p.high])), true)
    const y = numericY(g, b, limits, normalized ? '百分比 (%)' : opts.labels.y)
    stacks.forEach((stack, i) => {
      const top = stack.map(({ at, high }): Point => [x(at), y(high)])
      const bottom = stack.toReversed().map(({ at, low }): Point => [x(at), y(low)])
      path(g, [...top, ...bottom], undefined, color(i), 1, .77)
      path(g, top, color(i))
      if (stack.length === 1) rect(g, top[0][0] - 12, top[0][1], 24, bottom[0][1] - top[0][1], color(i))
    })
    finish()
    return
  }

  if (style === 'horizon' || style === 'wave' || style === 'signed') {
    const vals = seriesValues(rows, 'y')
    const data = ordered.flatMap(at => vals.has(String(at)) ? [{ x: x(at), y: vals.get(String(at))! }] : [])
    if (style === 'horizon') {
      const baseline = opts.baseline ?? 0
      const amplitude = largest(global.map(row => Math.abs(num(row, 'y') - baseline)), 1e-9)
      const bottom = b.y + b.h
      const band = (position: number, sign: number) => data.map(p =>
        [p.x, bottom - b.h * Math.min(1, Math.max(0, sign * (p.y - baseline) / amplitude * 3 - position))] as Point)
      for (let level = 0; level < 3; level++) for (const sign of [-1, 1]) {
        const points = band(level, sign)
        if (points.length) path(g, [...points, [points.at(-1)![0], bottom], [points[0][0], bottom]],
          undefined, sign === -1 ? red : color(0), 1, .27 + level * .23)
      }
      text(g, `基准 ${short(baseline)} · 每色带 ${short(amplitude / 3)}`, b.x, b.y - 5, b.w)
    } else {
      const limits = style === 'wave'
        ? domain(data.flatMap(p => [-Math.abs(p.y), Math.abs(p.y)]), true)
        : domain(data.map(p => p.y), true)
      const y = numericY(g, b, limits, opts.labels.y)
      if (style === 'wave') {
        path(g, [...data.map(p => [p.x, y(Math.abs(p.y))] as Point),
          ...data.toReversed().map(p => [p.x, y(-Math.abs(p.y))] as Point)], color(0), color(0), 1, .72)
        if (data.length === 1) rect(g, data[0].x - 6, y(Math.abs(data[0].y)), 12, y(-Math.abs(data[0].y)) - y(Math.abs(data[0].y)), color(0))
      } else {
        for (const sign of [-1, 1]) {
          const part: Point[] = []
          data.forEach((p, i) => {
            const prev = data[i - 1]
            if (prev && prev.y * p.y < 0) part.push([between(prev.x, p.x, Math.abs(prev.y) / (Math.abs(prev.y) + Math.abs(p.y))), y(0)])
            part.push([p.x, y(sign * p.y > 0 ? p.y : 0)])
          })
          if (part.length) path(g, [...part, [part.at(-1)![0], y(0)], [part[0][0], y(0)]], sign > 0 ? color(0) : red, sign > 0 ? color(0) : red, 1, .74)
          if (part.length === 1) circle(g, ...part[0], 3, sign > 0 ? color(0) : red)
        }
      }
    }
    return
  }

  const rank = new Map<string, Map<string, number>>()
  if (style === 'rank') {
    const seriesAt = names.map(name => [name, seriesValues(series.get(name)!, 'y')] as const)
    for (const at of ordered) {
      const current = seriesAt.flatMap(([name, points]) => points.has(String(at)) ? [{ name, value: points.get(String(at))! }] : [])
        .sort((a, b) => b.value - a.value)
      let index = 1
      rank.set(String(at), new Map(current.map((item, i) => {
        if (i > 0 && item.value < current[i - 1].value) index = i + 1
        return [item.name, index]
      })))
    }
  }
  const values = global.flatMap(row => (['y', 'other', 'lo', 'hi'] as Role[]).flatMap(field =>
    typeof row[field] === 'number' ? [num(row, field)] : []))
  const requiredZero = style === 'area' || style === 'combo'
  const limits: [number, number] = style === 'rank' ? [Math.max(names.length, 2), 1] : domain(values, requiredZero)
  const y = numericY(g, b, limits, style === 'rank' ? '名次' : opts.labels.y)
  if (requiredZero && limits[0] < 0 && limits[1] > 0) {
    path(g, [[b.x, y(0)], [b.x + b.w, y(0)]], gray, undefined, 1)
  }
  names.forEach((name, index) => {
    const shade = color(index)
    const group = series.get(name)!
    const focus = matches(name, opts)
    const opacity = focus ? 1 : .14
    const primary = style === 'rank'
      ? new Map(ordered.flatMap(at => {
        const r = rank.get(String(at))?.get(name)
        return r === undefined ? [] : [[String(at), r]]
      }))
      : seriesValues(group, 'y')

    if (style === 'band' || style === 'fan') {
      const hi = seriesValues(group, 'hi'), lo = seriesValues(group, 'lo')
      const positions = ordered.filter(at => lo.has(String(at)) && hi.has(String(at)))
      const top = positions.map(at => [x(at), y(hi.get(String(at))!)] as Point)
      const bottom = positions.toReversed().map(at => [x(at), y(lo.get(String(at))!)] as Point)
      path(g, [...top, ...bottom], undefined, shade, 1, .22)
      path(g, top, shade, undefined, 1)
      path(g, bottom, shade, undefined, 1)
      if (top.length === 1) path(g, [top[0], bottom[0]], shade, undefined, 5)
    }
    function draw(values: Map<string, number>, variant: string, stroke: string, isolated = false) {
      const segments: Point[][] = []
      let current: Point[] = []
      for (const at of isolated ? levels(group, 'x') : ordered) {
        const v = values.get(String(at))
        if (v === undefined) {
          if (isolated && current.length) { segments.push(current); current = [] }
          continue
        }
        const pt: Point = [x(at), y(v)]
        current.push(pt)
      }
      if (current.length) segments.push(current)
      for (const points of segments) {
        if (variant === 'area') {
          const zero = y(0)
          if (points.length === 1) {
            const [px, py] = points[0]
            rect(g, px - 4, Math.min(py, zero), 8, Math.abs(py - zero), stroke, .28 * opacity)
          } else {
            path(g, [...points, [points.at(-1)![0], zero], [points[0][0], zero]], undefined, stroke, 1, .28 * opacity)
          }
        }
        const plotted = variant === 'step' ? points.flatMap((p, i) => i ? [[p[0], points[i - 1][1]] as Point, p] : [p]) : points
        path(g, plotted, stroke, undefined, 2, opacity)
        if (['rank', 'shape', 'line', 'step'].includes(variant) || points.length === 1) {
          for (const point of points) {
            if (variant === 'shape' && index % 3 === 1) rect(g, point[0] - 3, point[1] - 3, 6, 6, stroke, opacity)
            else if (variant === 'shape' && index % 3 === 2) path(g, [[point[0], point[1] - 4], [point[0] - 4, point[1] + 3], [point[0] + 4, point[1] + 3]], undefined, stroke, 1, opacity)
            else circle(g, ...point, 2.5, stroke, opacity)
          }
        }
        if (variant === 'terminal') {
          const end = points.at(-1)!
          circle(g, ...end, 4, stroke)
          text(g, name || opts.labels.y || '', end[0] + 7, end[1] + 4, 73, 'left', stroke, 10, true)
        }
      }
    }
    if (style !== 'fan') draw(primary, style === 'combo' ? 'area' : style, shade, style === 'projection')
    if (pair.includes(style)) {
      g.save()
      if (style === 'projection') g.setLineDash([5, 4])
      draw(seriesValues(group, 'other'), 'line', names.length > 1 ? shade : color(1), true)
      g.restore()
    }
  })
  if (style === 'fan') {
    const center = seriesValues(rows, 'y')
    const points = ordered.flatMap(at => center.has(String(at)) ? [[x(at), y(center.get(String(at))!)] as Point] : [])
    path(g, points, ink, undefined, 2)
    if (points.length === 1) circle(g, ...points[0], 3, ink)
  }
  if (style === 'combo') finish([opts.labels.y || '面积', opts.labels.other || '折线'])
  else if (style === 'projection' && names.length <= 1) finish(['实际（实线）', '预测（虚线）'])
  else finish()
}
