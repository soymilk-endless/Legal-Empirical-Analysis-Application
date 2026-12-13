import type { DrawingContext } from './chart-drawing'
import { quantile } from './statistics'
import { circle, color, compare, discreteX, domain, faint, gray, grouped, ink, label, largest, legend, levels, markImage,
  matches, mean, num, numericX, numericY, path, rect, reserve, scale, short, sum, text, value } from './chart-graphics'
import type { ChartOptions, Datum, Frame, Point, Value } from './chart-graphics'

export function scatterPlot(g: DrawingContext, frame: Frame, rows: Datum[], style: string, opts: ChartOptions, global: Datum[]) {
  const b = reserve(frame, 55, 22, 22, 49)
  const isOrdered = rows.some(row => typeof row.x !== 'number')
  const xs = levels(global, 'x')
  const xLimits = domain(global.map(row => num(row, 'x')))
  const yLimits = domain(global.map(row => num(row, 'y')))
  const x = isOrdered ? discreteX(g, b, xs, false, opts.labels.x) : numericX(g,b,xLimits, opts.labels.x)
  const at = (v: Value) => (x as (v: Value) => number)(v)
  const y = numericY(g, b, yLimits, opts.labels.y)
  const groups = levels(global, 'series').map(String)
  const maxSize = largest(global.map(row => num(row, 'z')), 1e-9)
  const plotPoint = (row: Datum): Point => [at(value(row, 'x')), y(num(row, 'y'))]

  if (style === 'quadrant') {
    const midX = opts.cutX ?? quantile(global.map(row => num(row,'x')).sort((a,b) => a-b), .5)
    const midY = opts.cutY ?? quantile(global.map(row => num(row,'y')).sort((a,b) => a-b), .5)
    if (midX >= xLimits[0] && midX <= xLimits[1]) path(g, [[at(midX), b.y], [at(midX), b.y + b.h]], gray, undefined, 1.7)
    if (midY >= yLimits[0] && midY <= yLimits[1]) path(g, [[b.x, y(midY)], [b.x + b.w, y(midY)]], gray, undefined, 1.7)
  }
  if (style === 'connected') {
    for (const [name, items] of grouped(rows, row => label(row, 'series'))) {
      path(g, items.toSorted((a,b) => compare(value(a,'period'),value(b,'period'))).map(plotPoint),
        color(groups.indexOf(name)), undefined, 2)
    }
  }

  for (const row of rows) {
    const [px, py] = plotPoint(row)
    const name = label(row,'name')
    const shade = color(Math.max(0, groups.indexOf(label(row,'series'))))
    const focus = matches(name || label(row,'series'), opts)
    const radius = style === 'bubble' ? Math.max(2, 23 * Math.sqrt(num(row,'z') / maxSize)) :
      style === 'image' ? 11 : style === 'average' ? 2.1 : 3.4
    if (style === 'image') markImage(g, opts.images.get((label(row,'image') || name).trim().toLowerCase()), px, py, radius, name, shade)
    else circle(g, px, py, radius, focus ? shade : gray, focus ? .75 : .26)
    if (opts.focus && focus && name) text(g, name, px + radius + 3, py - 2, 80)
  }
  if (style === 'average') {
    const items = [...grouped(rows, r => String(value(r,'x'))).values()].map(group =>
      ({ x: value(group[0],'x'), y: mean(group.map(r => num(r,'y'))) })).sort((a,b) => compare(a.x,b.x))
    const window = Math.min(items.length, opts.window)
    const points = items.flatMap((r, i) => i < window - 1 ? [] :
      [[at(r.x), y(mean(items.slice(i + 1 - window, i + 1).map(item => item.y)))] as Point])
    path(g, points, color(1), undefined, 2.2)
    if (points.length === 1) circle(g, ...points[0], 3.5, color(1))
  }
  if (style === 'regression') {
    const project = scale(xLimits, 0, 1)
    const vertical = scale(yLimits, 0, 1)
    const points = rows.map(r => [project(num(r,'x')), vertical(num(r,'y'))])
    const mx = mean(points.map(p => p[0])), my = mean(points.map(p => p[1]))
    const denominator = sum(points.map(p => (p[0] - mx) ** 2))
    if (denominator > 0) {
      const slope = sum(points.map(p => (p[0] - mx) * (p[1] - my))) / denominator
      const intercept = my - slope * mx
      g.save()
      g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip()
      path(g, [[b.x, b.y + b.h * (1 - intercept)], [b.x + b.w, b.y + b.h * (1 - slope - intercept)]], color(1), undefined, 2)
      g.restore()
    } else text(g, '横轴取值相同，无法估计斜率', b.x + 6, b.y + 13, b.w - 12)
  }

  if (groups.length > 1) legend(g, { ...b, y: frame.y + frame.h - 4 }, groups)
}

export function radarPlot(g: DrawingContext, f: Frame, rows: Datum[], style: string, opts: ChartOptions, global: Datum[]) {
  const dimensions = levels(global, 'x')
  const series = levels(rows, 'series').map(String)
  const budget = Math.max(25, Math.min(f.w * .32, f.h * .385))
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2 - 2
  const max = largest(global.flatMap(row => [num(row, 'y'), num(row, 'other')]), 1e-9)
  const angle = (i: number) => -Math.PI / 2 + i / dimensions.length * 2 * Math.PI
  const at = (i: number, r: number): Point => [cx + r * Math.cos(angle(i)), cy + r * Math.sin(angle(i))]
  const limits = [0, .25, .5, .75, 1]
  for (const r of limits.slice(1)) {
    if (style === 'polar' || style === 'bars' || dimensions.length < 3) {
      g.beginPath(); g.arc(cx, cy, budget * r, 0, Math.PI * 2); g.strokeStyle = faint; g.stroke()
    } else path(g, dimensions.map((_, i) => at(i, budget * r)), faint, '#fff0', 1)
  }
  for (const [i, name] of dimensions.entries()) {
    const p = at(i, budget + 14)
    path(g, [[cx, cy], at(i, budget)], faint, undefined, 1)
    if (i % Math.max(1, Math.ceil(dimensions.length / 24)) === 0) text(g, short(name), p[0], p[1] + 4,
      Math.min(f.w * .18, 62), Math.abs(p[0] - cx) < 8 ? 'center' : p[0] < cx ? 'right' : 'left')
  }
  text(g, short(max), cx + 5, cy - budget + 11, 44, 'left', gray)
  const buckets = grouped(rows, row => label(row,'series'))
  const pointFor = (items: Datum[], field: 'y' | 'other') => {
    const perAxis = grouped(items, row => label(row,'x'))
    return dimensions.map((dimension, i) => {
      const values = perAxis.get(String(dimension))
      if (!values?.length) return undefined
      return at(i, budget * mean(values.map(row => num(row,field))) / max)
    })
  }
  const outline = (points: (Point | undefined)[], shade: string) => {
    const all = points.filter((p): p is Point => !!p)
    if (all.length === dimensions.length && all.length > 2) {
      path(g, all, undefined, shade, 1, .18)
      path(g, [...all, all[0]], shade, undefined, 2)
    } else {
      points.forEach((point, i) => {
        const next = points[(i + 1) % points.length]
        if (point && next) path(g, [point, next], shade)
      })
    }
    all.forEach(p => circle(g, ...p, 2.6, shade))
  }
  if (style === 'bars') {
    const perAxis = grouped(rows, row => label(row,'x'))
    dimensions.forEach((axis, i) => {
      const items = perAxis.get(String(axis))
      if (!items) return
      const ray = budget * mean(items.map(row => num(row,'y'))) / max
      const half = Math.PI / dimensions.length * .31
      g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, ray, angle(i)-half, angle(i)+half)
      g.fillStyle = color(i); g.fill()
    })
  } else {
    series.forEach((name,i) => outline(pointFor(buckets.get(name)!, 'y'), color(i)))
    if (style === 'reference') {
      g.save(); g.setLineDash([4,3]); outline(pointFor(rows,'other'), color(1)); g.restore()
      legend(g, { ...f, y: f.y + f.h - 4 }, [opts.labels.y || '实际', opts.labels.other || '基准'])
    } else if (series.length > 1) legend(g, { ...f, y: f.y + f.h - 4 }, series)
  }
}

export function heatmap(g: DrawingContext, f: Frame, rows: Datum[], style: string, opts: ChartOptions) {
  const stripe = style === 'stripe'
  const rowNames = stripe ? [''] : levels(rows,'row')
  const xs = levels(rows,'x')
  const categories = levels(rows,'series').map(String)
  const b = reserve(f, stripe ? 16 : Math.min(94, f.w * .25), 16, 16, 45)
  const cellWidth = b.w / xs.length, cellHeight = b.h / rowNames.length
  const groups = grouped(rows, row => JSON.stringify([value(row,'row'), value(row,'x')]))
  const cells = [...groups.values()].map(items => {
    const membership = grouped(items, row => label(row,'series'))
    const status = [...membership].sort(([a,aRows],[b,bRows]) => bRows.length - aRows.length || compare(a,b))[0]?.[0] ?? ''
    return { x: value(items[0],'x'), row: stripe ? '' : value(items[0],'row'), y: mean(items.map(row => num(row,'y'))), status }
  })
  const quantities = cells.map(c => c.y)
  const baseline = opts.baseline ?? mean(quantities)
  const limit = stripe ? largest(quantities.map(v => Math.abs(v - baseline)), 1e-9) : undefined
  const limits = domain(quantities)
  const xIdx = new Map(xs.map((x,i) => [x,i]))
  const yIdx = new Map(rowNames.map((y,i) => [y,i]))
  const blend = (ratio: number, rgb: number[]) => `rgb(${rgb.map(end => Math.round(246 * (1-ratio) + end * ratio)).join(',')})`
  if (!stripe) rect(g, b.x, b.y, b.w, b.h, '#f7f8f7')
  for (const cell of cells) {
    const x = b.x + xIdx.get(cell.x)! * cellWidth, y = b.y + yIdx.get(cell.row)! * cellHeight
    const shade = style === 'category' ? color(categories.indexOf(cell.status)) : stripe
      ? blend(Math.min(1, Math.abs(cell.y - baseline) / limit!), cell.y < baseline ? [29,86,157] : [170,38,53])
      : blend(.14 + .86 * scale(limits,0,1)(cell.y), [13,95,126])
    rect(g, x, y, Math.max(.7, cellWidth - (stripe ? 0 : .8)), Math.max(.7, cellHeight - (stripe ? 0 : .8)), shade)
    if (!stripe && cellWidth > 52 && cellHeight > 25) {
      text(g, style === 'category' ? cell.status : short(cell.y), x + cellWidth/2, y + cellHeight/2 + 4, cellWidth - 6, 'center',
        style === 'category' || scale(limits,0,1)(cell.y) > .55 ? '#fff' : ink)
    }
  }
  const xSkip = Math.max(1, Math.ceil(55/cellWidth))
  xs.forEach((x,i) => { if (i % xSkip === 0) text(g, short(x), b.x+(i+.5)*cellWidth, b.y+b.h+15, 50, 'center') })
  if (!stripe) rowNames.forEach((row,i) => {
    if (i % Math.max(1,Math.ceil(14/cellHeight)) === 0) text(g, short(row), b.x-6,b.y+(i+.5)*cellHeight+4,b.x-f.x-12,'right')
  })
  if (style === 'category') legend(g, { ...b, y: f.y + f.h - 4 }, categories)
  else {
    const tag = stripe ? `冷暖色以 ${short(baseline)} 为基准` : `色阶 ${short(Math.min(...quantities))} – ${short(Math.max(...quantities))}`
    text(g,tag,b.x,f.y+f.h-5,b.w)
  }
}
