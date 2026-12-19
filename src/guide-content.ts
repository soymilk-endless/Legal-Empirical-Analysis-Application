// The guide is authored in the repository. Recognize only the chapter,
// list and table formats it uses. Unknown syntax stays plain text.
export type GuideBlock =
  | { type: 'text' | 'heading'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headings: string[]; rows: string[][] }
  | { type: 'figure'; alt: string; file: string }

export type GuideChapter = { title: string; blocks: GuideBlock[]; searchable: string }

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().trim()

export function parseGuide(source: string): GuideChapter[] {
  return source.replace(/\r\n?/g, '\n').split(/^## /mu).slice(1).map(chunk => {
    const lines = chunk.trim().split('\n')
    const title = lines.shift()!.trim()
    const blocks: GuideBlock[] = []
    for (const section of lines.join('\n').trim().split(/\n\s*\n/u)) {
      const rows = section.trim().split('\n').map(line => line.trim())
      const first = rows[0]
      const figure = /^!\[([^\]]+)\]\((images\/[a-z0-9-]+\.png)\)$/u.exec(first)
      if (figure) blocks.push({ type: 'figure', alt: figure[1], file: figure[2] })
      else if (first.startsWith('### ')) blocks.push({ type: 'heading', text: first.slice(4) })
      else if (first.startsWith('|') && rows.length > 1 && /^\|[-: |]+\|$/u.test(rows[1])) {
        const cells = (line: string) => line.slice(1, -1).split('|').map(cell => cell.trim())
        blocks.push({ type: 'table', headings: cells(first), rows: rows.slice(2).map(cells) })
      } else if (/^(?:\d+\.|-)\s/u.test(first)) {
        blocks.push({ type: 'list', ordered: first[0] !== '-', items: rows.map(row => row.replace(/^(?:\d+\.|-)\s+/u, '')) })
      } else if (first) blocks.push({ type: 'text', text: rows.join(' ') })
    }
    const searchable = normalize(chunk.replace(/\]\([^)]+\)/gu, ']').replace(/[*`]/gu, ''))
    return { title, blocks, searchable }
  })
}

const chapterHints: Record<string, string> = {
  overview: '新建项目', report: '用示例', data: '录入记录', variables: '自己的表格', sample: '自己的表格',
  documents: '裁判文书', research: '法律人工智能论文', knowledge: '知识卡片', analysis: '统计方法',
  results: '统计方法', charts: '统计方法', export: '同步与备份', backup: '同步与备份', ai: 'AI 辅助',
}

export function initialChapter(chapters: GuideChapter[], page: string) {
  return chapters.find(chapter => chapter.title.includes(chapterHints[page] ?? '用示例')) ?? chapters[0]
}

export function findChapters(chapters: GuideChapter[], query: string) {
  const terms = normalize(query).split(/\s+/u).filter(Boolean)
  return chapters.filter(chapter => terms.every(term => chapter.searchable.includes(term)))
}
