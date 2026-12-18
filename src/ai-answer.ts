// A small, non-executable subset shared by the chat, preview and document
// exporters. Treat everything else, including HTML, links and images, as text.
export type AnswerBlock =
  | { kind: 'paragraph' | 'heading' | 'code'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: string[] }
  | { kind: 'table'; columns: string[]; rows: string[][] }

export function answerSpans(text: string) {
  const parts: { kind: 'text' | 'strong' | 'code'; text: string }[] = []
  let offset = 0
  for (const match of text.matchAll(/\*\*([^*\n]{1,512})\*\*|`([^`\n]{1,512})`/gu)) {
    if (offset < match.index!) parts.push({ kind: 'text', text: text.slice(offset, match.index) })
    parts.push(match[1] ? { kind: 'strong', text: match[1] } : { kind: 'code', text: match[2] })
    offset = match.index! + match[0].length
  }
  if (offset < text.length) parts.push({ kind: 'text', text: text.slice(offset) })
  return parts
}

export const answerText = (value: string) => answerSpans(value).map(s => s.text).join('')

function cells(line: string) {
  if (!line.includes('|') || line.length > 4096) return []
  const row = line.trim().replace(/^\|/u, '').replace(/(?<!\\)\|$/u, '')
  return row.split(/(?<!\\)\|/u).map(v => v.trim().replace(/\\\|/gu, '|'))
}

const itemPattern = /^\s*(?:[-*+]|\(?(\d{1,4})[.)、])\s+(.+)$/u
const headingPattern = /^\s*#{1,6}\s+(.+)$/u
const fencePattern = /^\s*```/u

export function answerBlocks(text: string): AnswerBlock[] {
  const plain: AnswerBlock[] = [{ kind: 'paragraph', text }]
  if (text.length > 65_000) return plain
  const lines = text.replace(/\r\n?/gu, '\n').split('\n')
  const blocks: AnswerBlock[] = []
  let paragraph: string[] = []
  function flush() {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join('\n') })
    paragraph = []
  }
  for (let i = 0; i < lines.length;) {
    if (blocks.length >= 300) return plain
    const line = lines[i++]
    if (!line.trim()) { flush(); continue }
    if (fencePattern.test(line)) {
      flush()
      const body = []
      while (i < lines.length && !fencePattern.test(lines[i])) body.push(lines[i++])
      if (i === lines.length) { paragraph.push(line, ...body); break }
      i++
      blocks.push({ kind: 'code', text: body.join('\n') })
      continue
    }
    const columns = cells(line)
    if (columns.length >= 2 && columns.length <= 20 && i < lines.length - 1) {
      const sep = cells(lines[i])
      if (sep.length === columns.length && sep.every(v => /^:?-{2,}:?$/u.test(v))) {
        const rows: string[][] = []
        let j = i + 1
        for (; j < lines.length && lines[j].includes('|'); j++) {
          const row = cells(lines[j])
          if (row.length !== columns.length || rows.length >= 150) return plain
          rows.push(row)
        }
        if (rows.length) {
          flush()
          blocks.push({ kind: 'table', columns, rows })
          i = j
          continue
        }
      }
    }
    const heading = headingPattern.exec(line)
    if (heading) { flush(); blocks.push({ kind: 'heading', text: heading[1] }); continue }
    const first = itemPattern.exec(line)
    if (first) {
      flush()
      const ordered = !!first[1]
      const start = Number(first[1]) || 1
      const items = [first[2]]
      for (; i < lines.length; i++) {
        const next = itemPattern.exec(lines[i])
        if (!next || !!next[1] !== ordered || ordered && Number(next[1]) !== start + items.length) break
        if (items.length >= 150) return plain
        items.push(next[2])
      }
      blocks.push({ kind: 'list', ordered, start, items })
      continue
    }
    paragraph.push(line)
  }
  flush()
  return blocks
}
