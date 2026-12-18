import type { RecordRow, Variable } from '../research'
import { fieldValue, tokens } from './corpus'

export type SearchConfig = {
  query: string
  fields: Variable[]
  mode: 'bm25' | 'tfidf' | 'exact'
}
export type Hit = { sourceRow: number; score: number; field: string; snippet: string }
export type SearchResult = { hits: Hit[]; indexed: number; total: number }

function normalized(s: string) { return s.normalize('NFKC').toLowerCase() }

export function phrases(query: string) {
  return [...new Set(normalized(query).trim().split(/\s+/u).filter(Boolean))]
}

function excerpt(row: RecordRow, fields: Variable[], keywords: string[], queryTerms: Set<string>) {
  let chosen = { text: '', field: '', strength: -1, start: 0 }
  for (const field of fields) {
    const text = fieldValue(row, field)
    if (!text) continue
    const lower = normalized(text)
    let start = Infinity, strength = 0
    for (const word of keywords) {
      const position = lower.indexOf(word)
      if (position !== -1) {
        strength += word.length * 10
        start = Math.min(start, position)
      }
    }
    if (!strength) {
      for (const term of queryTerms) {
        const position = lower.indexOf(term)
        if (position !== -1 && term.length > strength) { start = position; strength = term.length }
      }
    }
    if (strength > chosen.strength) chosen = { text, field: field.name, strength, start: Number.isFinite(start) ? start : 0 }
  }
  const from = Math.max(0, chosen.start - 56)
  return { field: chosen.field, snippet: (from ? '…' : '') + chosen.text.slice(from, from + 190) + (from + 190 < chosen.text.length ? '…' : '') }
}

// Only retain document frequencies and per-query counts. Each full vector is discarded after use.
export function retrieve(rows: RecordRow[], { query, fields, mode }: SearchConfig): SearchResult {
  const keywords = phrases(query)
  const terms = new Set(keywords.flatMap(tokens))
  if (!keywords.length || (!terms.size && mode !== 'exact')) throw new Error('请输入可检索的关键词。')
  if (query.length > 160) throw new Error('检索词最多 160 个字符。')
  if (!fields.length) throw new Error('请至少选择一个检索字段。')
  const df = new Map<string, number>()
  let lengthSum = 0, indexed = 0
  const matches: { row: RecordRow; counts: Map<string, number>; length: number }[] = []
  function vector(row: RecordRow) {
    const counts = new Map<string, number>()
    for (const field of fields) {
      for (const term of tokens(fieldValue(row, field))) counts.set(term, (counts.get(term) ?? 0) + 1)
    }
    return counts
  }
  for (const row of rows) {
    if (mode === 'exact') {
      const strings = fields.map(v => normalized(fieldValue(row, v))).filter(Boolean)
      if (!strings.length) continue
      indexed++
      if (keywords.every(word => strings.some(text => text.includes(word)))) {
        const count = keywords.reduce((sum, word) => sum + strings.reduce((n, text) => n + text.split(word).length - 1, 0), 0)
        matches.push({ row, counts: new Map(), length: count })
      }
      continue
    }
    const all = vector(row)
    if (!all.size) continue
    indexed++
    let length = 0
    const counts = new Map<string, number>()
    for (const [term, count] of all) {
      length += count
      if (terms.has(term)) counts.set(term, count)
      if (terms.has(term) || mode === 'tfidf') df.set(term, (df.get(term) ?? 0) + 1)
    }
    if (df.size > 500_000) throw new Error('词表过大，请减少检索字段或改用 BM25。')
    lengthSum += length
    if (counts.size) matches.push({ row, counts, length })
  }
  const average = lengthSum / (indexed || 1)
  const idf = (term: string) => Math.log((1 + indexed) / (1 + (df.get(term) ?? 0))) + 1
  const queryNorm = Math.sqrt([...terms].reduce((s, term) => s + idf(term) ** 2, 0))
  const sorted = matches.map(({ row, counts, length }) => {
    let score = 0
    if (mode === 'exact') score = length
    else if (mode === 'bm25') {
      const k1 = 1.2, b = .75
      for (const [term, tf] of counts) {
        const n = df.get(term)!
        score += Math.log1p((indexed - n + .5) / (n + .5)) * tf * (k1 + 1) /
          (tf + k1 * (1 - b + b * length / average))
      }
    } else {
      let norm = 0
      for (const [term, count] of vector(row)) {
        const weight = (1 + Math.log(count)) * idf(term)
        norm += weight ** 2
        if (terms.has(term)) score += weight * idf(term)
      }
      score /= Math.sqrt(norm) * queryNorm
    }
    return { row, score }
  }).sort((a, b) => b.score - a.score || a.row.row - b.row.row)
  const hits = sorted.slice(0, 500).map(({ row, score }) => ({
    sourceRow: row.row, score, ...excerpt(row, fields, keywords, terms),
  }))
  return { hits, indexed, total: sorted.length }
}

export function relevanceAt(hits: Hit[], grades: Record<number, boolean>, k: number) {
  const top = hits.slice(0, k)
  const reviewed = top.filter(hit => grades[hit.sourceRow] !== undefined).length
  const relevant = top.filter(hit => grades[hit.sourceRow]).length
  const first = top.findIndex(hit => grades[hit.sourceRow])
  const complete = reviewed === top.length && top.length > 0
  return { reviewed, relevant, size: top.length, precision: complete ? relevant / top.length : null,
    reciprocalRank: complete ? (first < 0 ? 0 : 1 / (first + 1)) : null }
}
