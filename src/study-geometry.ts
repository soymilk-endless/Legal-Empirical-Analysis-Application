import { nodeHeight, nodeWidth, type Point, type StudyBoard } from './study-board'

export function pathFor(start: Point, end: Point, back = false, obstacles: Point[] = []) {
  const x = start.x + nodeWidth, y = start.y + nodeHeight / 2
  const tx = end.x, ty = end.y + nodeHeight / 2
  const delta = tx - x
  const between = obstacles.filter(p => p !== start && p !== end && p.x + nodeWidth > Math.min(x, tx) && p.x < Math.max(x, tx))
  const middle = (y + ty) / 2
  const blocked = (lane: number) => between.some(p => p.y - 19 < lane && p.y + nodeHeight + 19 > lane)
  if (!back && delta >= 34 && !between.length) {
    const d = delta * .53
    return { path: 'M' + x + ',' + y + 'C' + (x+d) + ',' + y + ' ' + (tx-d) + ',' + ty + ' ' + tx + ',' + ty,
      mid: { x: (x + tx) / 2, y: (y + ty) / 2 } }
  }
  // Route feedback above the line of work. For a vertical move the
  // connector travels in the gap between the two cards.
  const base = back ? Math.min(start.y, end.y) - 45 : delta < 34 && Math.abs(ty - y) <= nodeHeight + 27
    ? Math.min(start.y, end.y) - 30 : middle
  const lanes = between.flatMap(p => [p.y - 25, p.y + nodeHeight + 25]).sort((a, b) => Math.abs(a - base) - Math.abs(b - base))
  const midY = blocked(base) ? lanes.find(lane => !blocked(lane)) ?? Math.min(...between.map(p => p.y)) - 25 : base
  const right = x + 32
  const left = tx - 32
  if (!back && delta > 100) {
    const path = 'M' + x + ',' + y + ' C' + (x+55) + ',' + y + ' ' + (x+27) + ',' + midY + ' ' + (x+74) + ',' + midY +
      ' L' + (tx-74) + ',' + midY + ' C' + (tx-27) + ',' + midY + ' ' + (tx-55) + ',' + ty + ' ' + tx + ',' + ty
    return { path, mid: { x: (x+tx)/2, y: midY } }
  }
  const path = 'M' + x + ',' + y + ' C' + right + ',' + y + ' ' + right + ',' + midY + ' ' + x + ',' + midY +
    ' L' + tx + ',' + midY + ' C' + left + ',' + midY + ' ' + left + ',' + ty + ' ' + tx + ',' + ty
  return { path, mid: { x: (x+tx)/2, y: midY } }
}

export function drawConnections(board: StudyBoard, points: Map<string, Point>) {
  const obstacles = [...points.values()]
  const occupied: Point[] = []
  return board.links.map(link => {
    const route = pathFor(points.get(link.from)!, points.get(link.to)!, link.feedback, obstacles)
    // A user can give two long connections the same midpoint. Keep each
    // insertion handle reachable, also in the full-screen overview.
    const mid = { ...route.mid }
    while (occupied.some(p => Math.abs(mid.x - p.x) < 40 && Math.abs(mid.y - p.y) < 33)) mid.y += 35
    occupied.push(mid)
    return { link, path: route.path, mid }
  })
}
