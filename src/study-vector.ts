import { mapPositions, nodeHeight, nodeWidth, type StudyBoard } from './study-board'
import { drawConnections } from './study-geometry'

// Local, self-contained XML with selectable text. Never put a project string
// into an attribute, resource reference or stylesheet.
function xml(text: string) {
  return text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
function wrap(text: string, width: number, size: number, maximum: number) {
  const input = Array.from(text.trim().replace(/\s+/gu, ' '))
  let lines: string[] = []
  for (; size >= 7; size--) {
    lines = []
    let line = '', length = 0
    for (const c of input) {
      const next = size * (/[a-z0-9 .,:]/.test(c) ? .62 : 1.04)
      if (length + next > width && line) { lines.push(line); line = ''; length = 0 }
      length += next
      line += c
    }
    if (line) lines.push(line)
    if (lines.length <= maximum || size === 7) break
  }
  return { lines, size }
}
function block(text: string, cx: number, cy: number, width: number, font: number, maxLines: number, fill: string) {
  const { lines, size } = wrap(text, width, font, maxLines)
  return lines.map((line, i) => '<text x="' + cx + '" y="' + (cy + (i - (lines.length - 1) / 2) * size * 1.27 + size * .33) +
    '" font-size="' + size + '" fill="' + fill + '">' + xml(line) + '</text>').join('')
}

export function studyVector(board: StudyBoard, title: string, labels: { names: string[]; roles: string[]; feedback: string }) {
  if (!board.nodes.length) return '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><title>' + xml(title) + '</title></svg>'
  const points = mapPositions(board)
  const routes = drawConnections(board, points)
  const xs = [...points.values()].map(p => p.x)
  const ys = [...points.values()].map(p => p.y)
  const midY = routes.map(r => r.mid.y)
  const left = Math.min(...xs) - 54, right = Math.max(...xs) + nodeWidth + 54
  const top = Math.min(...ys, ...midY) - 130, bottom = Math.max(...ys.map(y => y+nodeHeight), ...midY) + 72
  const width = right - left, height = bottom - top
  const colors = { study:'#1b584a', material:'#315b85', branch:'#436836', technology:'#235b8e',
    model:'#964c42', measure:'#644387', conclusion:'#8a5919' }
  const output = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
      '" viewBox="' + [left, top, width, height].join(' ') + '" font-family="Songti SC, SimSun, serif" text-anchor="middle">',
    '<title>' + xml(title) + '</title>',
    '<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">' +
      '<path fill="#31584e" d="M0 0 8 4 0 8 2 4Z"/></marker></defs>',
    '<rect x="' + left + '" y="' + top + '" width="' + width + '" height="' + height + '" fill="#fff"/>',
    '<g font-weight="bold">' + block(title, left + width/2, top+36, width-30, 20, 3, '#1a3530') + '</g>',
  ]
  for (const { link, path } of routes) {
    output.push('<path d="' + path + '" stroke="' + (link.feedback ? '#905a24' : '#31584e') + '" stroke-width="1.8"' +
      (link.feedback ? ' stroke-dasharray="5 5"' : '') + ' fill="none" marker-end="url(#arrow)"/>')
  }
  for (const { link, mid } of routes) {
    const label = link.label?.trim() || (link.feedback ? labels.feedback : '')
    if (!label) continue
    const { lines, size } = wrap(label, 74, 12, 6)
    const h = lines.length * size * 1.27 + 6
    output.push('<rect x="' + (mid.x - 39) + '" y="' + (mid.y - h/2) + '" width="78" height="' + h + '" fill="#fff"/>',
      block(label, mid.x, mid.y, 74, 12, 6, '#284f45'))
  }
  board.nodes.forEach((node, i) => {
    const { x, y } = points.get(node.id)!
    const color = colors[node.role]
    output.push('<g transform="translate(' + x + ' ' + y + ')">',
      '<rect width="' + nodeWidth + '" height="' + nodeHeight + '" rx="8" stroke="' + color + '" stroke-width="1.6" fill="white"/>',
      block(labels.roles[i], nodeWidth/2, 18, nodeWidth-20, 13, 1, color),
      '<path d="M12 32 H192" stroke="#ccdad6"/>',
      '<g font-weight="bold">' + block(labels.names[i], nodeWidth/2, 71, nodeWidth-24, 17, 5, '#182f2b') + '</g></g>')
  })
  return output.join('') + '</svg>'
}
