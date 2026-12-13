import type { DrawingContext } from './chart-drawing'
import { arrow, circle, color, compare, faint, gray, grouped, label, levels, markImage, matches, num,
  path, rect, reserve, short, sum, text, value } from './chart-graphics'
import type { ChartOptions, Datum, Frame, Point } from './chart-graphics'

type Edge = { source: string; target: string; weight: number; group: string }
type Node = { id: string; label: string; stage: number; input: number; output: number; x: number; y: number; h: number; index: number }

function ribbons(g: DrawingContext, x1: number, x2: number, y1: number, y2: number, thick: number, fill: string, alpha: number) {
  const curve = x1 + (x2 - x1) * .51
  g.save()
  g.globalAlpha = alpha
  g.fillStyle = fill
  g.beginPath(); g.moveTo(x1, y1)
  g.bezierCurveTo(curve, y1, curve, y2, x2, y2)
  g.lineTo(x2, y2 + thick)
  g.bezierCurveTo(curve, y2 + thick, curve, y1 + thick, x1, y1 + thick)
  g.closePath(); g.fill()
  g.restore()
}

function collectEdges(rows: Datum[], undirected = false, groupColors = false): Edge[] {
  const groups = grouped(rows, row => {
    const ends = [label(row,'source'), label(row,'target')]
    if (undirected) ends.sort(compare)
    return JSON.stringify([...ends, groupColors ? label(row, 'series') : ''])
  })
  return Array.from(groups, ([key, items]) => {
    const [source, target, group] = JSON.parse(key) as string[]
    return { source, target, weight: sum(items.map(row => num(row,'y',1))), group }
  })
}

function layers(edges: Edge[]) {
  const depth = new Map<string, number>()
  const pending = new Map<string, number>()
  const targets = grouped(edges, edge => edge.source)
  for (const { source, target } of edges) {
    if (!pending.has(source)) pending.set(source, 0)
    pending.set(target, (pending.get(target) ?? 0) + 1)
  }
  const ready = [...pending].filter(([, count]) => count === 0).map(([id]) => id)
  for (const id of ready) depth.set(id, 0)
  for (let i = 0; i < ready.length; i++) {
    const name = ready[i]
    for (const edge of targets.get(name) ?? []) {
      const count = pending.get(edge.target)! - 1
      pending.set(edge.target, count)
      depth.set(edge.target, Math.max(depth.get(edge.target) ?? 0, depth.get(name)! + 1))
      if (!count) ready.push(edge.target)
    }
  }
  return ready.length === pending.size ? depth : undefined
}

export function flows(g: DrawingContext, f: Frame, rows: Datum[], style: string, opts: ChartOptions) {
  if (style === 'funnel') {
    const group = grouped(rows, row => label(row, 'x'))
    const items = levels(rows, 'x').map(x => ({ label: short(x), value: sum((group.get(String(x)) ?? []).map(row => num(row,'y'))) }))
    const max = Math.max(...items.map(item => item.value), 1e-9)
    const step = Math.max(10, (f.h - 16) / items.length), cx = f.x + f.w * .49
    const size = f.w * .63
    for (const [i,item] of items.entries()) {
      const top = f.y + 4 + i * step, width = size * item.value / max
      const next = size * (items[i+1]?.value ?? item.value) / max
      path(g, [[cx - width/2, top], [cx + width/2, top], [cx + next/2, top+step-2], [cx-next/2,top+step-2]], undefined, color(i), 1, .83)
      text(g, item.label, f.x+3, top+step*.48, f.w*.16)
      text(g, short(item.value), f.x+f.w-4, top+step*.48, f.w*.16, 'right')
    }
    return
  }
  const flat = collectEdges(rows, false, style === 'profit')
  const depth = ['network','profit'].includes(style) ? layers(flat) : undefined
  const nodes = new Map<string, Node>()
  const links: Edge[] = []
  const node = (name: string, stage: number) => {
    const id = JSON.stringify([stage,name])
    if (!nodes.has(id)) nodes.set(id, { id, label: name, stage, input: 0, output: 0, x: 0, y: 0, h:0,index:nodes.size })
    return nodes.get(id)!
  }
  function add(from: Node, to: Node, weight: number, group: string) {
    from.output += weight
    to.input += weight
    links.push({ source: from.id, target: to.id, weight, group })
  }
  if (style === 'steps') {
    for (const row of rows) {
      const sequence = [label(row,'source'), label(row,'mid'), label(row,'target'), ...(row.period !== undefined ? [label(row,'period')] : [])]
      for (let index = 0; index < sequence.length - 1; index++) {
        add(node(sequence[index],index), node(sequence[index+1], index+1), num(row,'y',1), '')
      }
    }
  } else {
    for (const edge of flat) add(node(edge.source,depth?.get(edge.source) ?? 0), node(edge.target,depth?.get(edge.target) ?? 1), edge.weight, edge.group)
  }
  const compressed = [...grouped(links, edge => JSON.stringify([edge.source,edge.target,edge.group])).values()]
    .map(list => ({ ...list[0], weight: sum(list.map(edge => edge.weight)) }))
  const byStage = grouped([...nodes.values()], item => String(item.stage))
  const maxStage = Math.max(1, ...[...nodes.values()].map(node => node.stage))
  const b = reserve(f, Math.min(103,f.w*.2), 12, Math.min(103,f.w*.2), 22)
  const pad = Math.max(.5, Math.min(9,b.h / (3 * Math.max(...[...byStage.values()].map(n => n.length)))))
  const thickness = Math.min(...[...byStage.values()].map(items =>
    (b.h - pad * (items.length-1)) / Math.max(1e-9, sum(items.map(n => Math.max(n.input, n.output))))))
  const nodeWidth = Math.max(5, Math.min(13, b.w / (maxStage + 1) * .18))
  for (const items of byStage.values()) {
    items.sort((a,b) => b.input+b.output-a.input-a.output || compare(a.label,b.label))
    const used = sum(items.map(n => Math.max(n.input,n.output) * thickness)) + pad * (items.length-1)
    let y = b.y + (b.h-used)/2
    for (const item of items) {
      item.x = b.x + (b.w-nodeWidth) * item.stage/maxStage
      item.y = y
      item.h = Math.max(.6,Math.max(item.input,item.output)*thickness)
      y += item.h+pad
    }
  }
  const exports = new Map<string, number>(), imports = new Map<string, number>()
  const financialGroups = [...new Set(compressed.map(edge => edge.group))].sort(compare)
  for (const edge of compressed.sort((a,b) => nodes.get(a.target)!.y - nodes.get(b.target)!.y)) {
    const start = nodes.get(edge.source)!, end = nodes.get(edge.target)!
    const h = Math.max(.35, edge.weight * thickness)
    const from = (exports.get(start.id) ?? 0), to = (imports.get(end.id) ?? 0)
    exports.set(start.id, from+h)
    imports.set(end.id, to+h)
    const focus = matches(start.label, opts) || matches(end.label, opts)
    const shade = style === 'fan' ? color(0) : style === 'source' ? color(start.index) :
      style === 'profit' && edge.group ? color(financialGroups.indexOf(edge.group)) : color(end.index)
    if (style === 'connections') {
      path(g, [[start.x+nodeWidth,start.y+from+h*.5],[end.x,end.y+to+h*.5]], shade, undefined, Math.max(1,h*.65), .56)
    } else ribbons(g,start.x+nodeWidth,end.x,start.y+from,end.y+to,h,shade,focus ? .56 : .13)
  }
  for (const items of byStage.values()) {
    const step = Math.max(1,Math.ceil(items.length*12/b.h))
    items.forEach((item,i) => {
      rect(g,item.x,item.y,nodeWidth,item.h,color(item.index))
      if (i%step !== 0) return
      const w = Math.max(25, f.w*.19-10)
      if (item.stage === 0) text(g,item.label,item.x-5,item.y+item.h/2+4,w,'right')
      else if (item.stage === maxStage) text(g,item.label,item.x+nodeWidth+5,item.y+item.h/2+4,w)
      else text(g,item.label,item.x+nodeWidth+4,item.y+4,Math.min(w,b.w/maxStage*.65))
    })
  }
  if (style === 'fan') text(g, '每条流带显示来源与汇聚节点的量', b.x, f.y+f.h-4, b.w)
  else if (['profit','network'].includes(style) && !depth) text(g, '数据包含循环，按来源与目标两列展示', b.x, f.y+f.h-4, b.w)
}

export function networks(g: DrawingContext, f: Frame, rows: Datum[], style: string, opts: ChartOptions) {
  const directed = style === 'directed'
  const radial = ['radial','radialImage','dense'].includes(style)
  const pictures = style === 'image' || style === 'radialImage'
  const edges = collectEdges(rows,!directed)
  const names = [...new Set(edges.flatMap(edge => [edge.source,edge.target]))]
  const metadata = new Map(rows.map(row => [label(row,'source'), { series: label(row,'series'), image: label(row,'image') }]))
  if (radial) names.sort((a,b) => compare(metadata.get(a)?.series ?? '',metadata.get(b)?.series ?? '') || compare(a,b))
  const groups = levels(rows,'series').map(String)
  const nodes = new Map(names.map((name,i) => [name, {
    name, degree: 0, x: Math.cos(i / names.length * Math.PI * 2) * (radial ? .92 : .46+i/names.length*.24),
    y: Math.sin(i / names.length * Math.PI * 2) * (radial ? .92 : .46+i/names.length*.24),
    dx: 0, dy: 0,
  }]))
  const all = [...nodes.values()]
  for (const { source, target, weight } of edges) {
    nodes.get(source)!.degree += weight
    nodes.get(target)!.degree += weight
  }
  if (!radial && all.length <= 170) {
    for (let tick = 0; tick < 32; tick++) {
      for (const p of all) { p.dx = -p.x * .03; p.dy = -p.y * .03 }
      for (let i = 0; i < all.length; i++) for (let j = i+1; j < all.length; j++) {
        const a = all[i], b = all[j], dx = a.x-b.x, dy = a.y-b.y
        const repel = .006 / Math.max(.007, dx*dx + dy*dy)
        a.dx+=dx*repel; a.dy+=dy*repel; b.dx-=dx*repel; b.dy-=dy*repel
      }
      for (const edge of edges) {
        const a = nodes.get(edge.source)!, b = nodes.get(edge.target)!
        const dx = (a.x-b.x)*.07, dy = (a.y-b.y)*.07
        a.dx-=dx; a.dy-=dy; b.dx+=dx; b.dy+=dy
      }
      for (const p of all) {
        p.x = Math.max(-1,Math.min(1,p.x + p.dx*.17))
        p.y = Math.max(-1,Math.min(1,p.y + p.dy*.17))
      }
    }
  }
  const b = reserve(f,Math.min(76,f.w*.15),23,Math.min(76,f.w*.15),25)
  const point = (node: typeof all[number]): Point => [b.x+b.w*(.5+node.x*.48),b.y+b.h*(.5+node.y*.48)]
  const max = Math.max(1e-9,...all.map(n => n.degree))
  const radius = (node: typeof all[number]) => Math.max(pictures ? 8 : 2.2,(pictures ? 17 : 15) * Math.sqrt(node.degree/max) / (all.length>65 ? 1.7 : 1))
  for (const edge of edges) {
    const start = nodes.get(edge.source)!, end = nodes.get(edge.target)!
    const a = point(start), b = point(end)
    const d = Math.hypot(b[0]-a[0],b[1]-a[1])
    if (!d) {
      circle(g, a[0] + radius(start), a[1]-radius(start), radius(start)*.8, '#fff0',.8,gray)
    } else if (directed && d > radius(start)+radius(end)) {
      const r = radius(end)/d
      arrow(g,a,[b[0]+(a[0]-b[0])*r,b[1]+(a[1]-b[1])*r], gray, .75+Math.min(2,Math.sqrt(edge.weight)*.2))
    } else path(g,[a,b],gray,undefined,Math.max(.5,Math.min(2.6,Math.sqrt(edge.weight)*.43)), style==='dense' ? .25 : .6)
  }
  all.forEach((node,i) => {
    const p = point(node), r = radius(node)
    const details = metadata.get(node.name)
    const shade = color(groups.length>1 ? Math.max(0,groups.indexOf(details?.series ?? '')) : i)
    if (pictures) markImage(g,opts.images.get((details?.image || node.name).trim().toLowerCase()), ...p, r, node.name, shade)
    else circle(g,...p,r,shade,.91,'#fff')
    if (all.length <= 35 || (style === 'dense' && i%Math.ceil(all.length/45)===0)) {
      text(g,node.name,p[0]+r+3,p[1]+4,71,'left',shade,10)
    }
  })
  if (!radial && all.length > 170) text(g,'节点较多，使用环形布局',f.x,f.y+f.h-4,f.w)
}

const geographies: Record<string, string[][]> = {
  europe: [
    ['IS','','NO','SE','FI','',''], ['IE','GB','DK','','EE','LV','LT'], ['', 'NL','DE','PL','BY','RU',''], ['', 'BE','LU','CZ','SK','UA',''],
    ['','FR','CH','AT','HU','MD',''], ['PT','ES','IT','SI','HR','RO',''], ['','AD','MC','SM','BA','RS','BG'],
    ['', '', 'MT','ME','AL','MK','GR'], ['', '','VA','LI','XK','TR','CY'],
  ],
  france: [
    ['', 'NOR','HDF','', ''], ['BRE','PDL','IDF','GES',''], ['','CVL','BFC','', ''],
    ['','NAQ','ARA','',''], ['','OCC','PAC','','COR'],
  ],
  london: [
    ['', '', 'ENF','',''], ['HRW','BNE','HRY','WFT','RDB','HVW'],
    ['HIL','BRE','CMD','ISL','HCK','NWM','BDG'],
    ['HNS','EAL','KCT','WSM','CTY','TWH','GRN','BEX'],
    ['','RIC','HMF','WND','LBH','SWK','LEW'],
    ['','KNG','MRT','STN','CRY','BRM'],
  ],
}
const regionAliases: Record<string,string> = {
  UK:'GB', ENG:'GB', 'FR-HDF':'HDF', 'FR-IDF':'IDF', 'ÎLE-DE-FRANCE':'IDF',
  'E09000001':'CTY','E09000002':'BDG','E09000003':'BNE','E09000004':'BEX','E09000005':'BRE','E09000006':'BRM',
  'E09000007':'CMD','E09000008':'CRY','E09000009':'EAL','E09000010':'ENF','E09000011':'GRN','E09000012':'HCK',
  'E09000013':'HMF','E09000014':'HRY','E09000015':'HRW','E09000016':'HVW','E09000017':'HIL','E09000018':'HNS',
  'E09000019':'ISL','E09000020':'KCT','E09000021':'KNG','E09000022':'LBH','E09000023':'LEW','E09000024':'MRT',
  'E09000025':'NWM','E09000026':'RDB','E09000027':'RIC','E09000028':'SWK','E09000029':'STN','E09000030':'TWH',
  'E09000031':'WFT','E09000032':'WND','E09000033':'WSM',
}

export function tilePosition(row: Datum, style: string) {
  if (row.row !== undefined && row.col !== undefined) return [num(row,'row'),num(row,'col')]
  const raw = label(row,'panel').trim().toUpperCase()
  const code = regionAliases[raw] ?? (style === 'france' ? raw.replace(/^FR-/, '') : raw)
  for (const [i,line] of (geographies[style] ?? []).entries()) {
    const j = line.indexOf(code)
    if (code && j >= 0) return [i,j]
  }
}

export function tiles(g: DrawingContext, f: Frame, rows: Datum[], style: string) {
  const located = rows.flatMap(row => {
    const pos = tilePosition(row,style)
    return pos ? [{ row, pos }] : []
  })
  const groups = grouped(located, item => JSON.stringify(item.pos))
  const positions = [...located, ...(geographies[style] ?? []).flatMap((line,r) => line.flatMap((code,c) => code ? [{ pos:[r,c] }] : []))]
  const minRow = Math.min(...positions.map(p => p.pos[0])), minCol = Math.min(...positions.map(p => p.pos[1]))
  const maxRow = Math.max(...positions.map(p => p.pos[0])), maxCol = Math.max(...positions.map(p => p.pos[1]))
  const w = (f.w-6)/(maxCol-minCol+1), h=(f.h-13)/(maxRow-minRow+1)
  const blocks = [...groups.values()].map(items => {
    const x = f.x + 3 + (items[0].pos[1]-minCol)*w
    const y = f.y + 3 + (items[0].pos[0]-minRow)*h
    const values = [...grouped(items.map(item => item.row),r => label(r,'x')).values()].map(items =>
      ({ x: value(items[0],'x'), n: style==='line' ? sum(items.map(row=>num(row,'y',1)))/items.length : sum(items.map(row=>num(row,'y',1))) }))
      .sort((a,b) => compare(a.x,b.x))
    return { x,y,values, label: [...new Set(items.map(item => label(item.row,'panel')))].join('／') }
  })
  const amounts = blocks.flatMap(block => block.values.map(v => v.n))
  const min = Math.min(0,...amounts), max = Math.max(1e-9,...amounts)
  const padding = Math.max(2, Math.min(4, h * .13))
  const caption = h >= 33 ? 17 : padding * 2
  const yPos = (y: number,n: number) => y+h-padding-Math.max(1,h-caption-padding)*(n-min)/(max-min)
  for (const block of blocks) {
    const {x,y,values} = block
    rect(g,x,y,w-3,h-3,'#f1f5f4')
    if (h >= 33) text(g,block.label,x+w/2,y+12,w-6,'center')
    if (style==='circle' || style==='france') {
      circle(g,x+w/2,y+(h+caption)/2,Math.max(1,Math.min(w,h-caption)*.37*Math.sqrt(sum(values.map(v=>v.n))/max)),color(0),.72)
    } else if (style==='line') {
      const points = values.map((v,i) => [x+4+(w-10)*(values.length===1 ? .5 : i/(values.length-1)),yPos(y,v.n)] as Point)
      path(g,points,color(0),undefined,2)
      if (points.length<10) points.forEach(p => circle(g,...p,2.4,color(0)))
    } else {
      const step=(w-9)/values.length
      values.forEach((v,i) => rect(g,x+4+i*step,Math.min(yPos(y,0),yPos(y,v.n)),Math.max(.5,step*.78),Math.max(1,Math.abs(yPos(y,v.n)-yPos(y,0))),color(i)))
    }
  }
}
