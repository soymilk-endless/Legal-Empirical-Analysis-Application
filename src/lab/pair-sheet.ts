import Papa from 'papaparse'
import { fieldValue, identifier, type Corpus } from './corpus'
import { pairHeaders, parsePairs, type PairSetup } from './pair-data'
import type { Track } from './topics'

export type PairSource = {
  datasetId: string; revision: number; filtered: boolean; fields: string[]; count: number
}

const aliases = [
  /^(?:id|编号|案号|任务ID|查询ID|案件ID)$/iu, /^(?:标签|真实标签|真实值|参照|gold|truth|label|约束数|相关等级)$/iu,
  /^(?:基线|基线组|A|baseline|预测A|输出A)$/iu, /^(?:改进|改进组|B|treatment|预测B|输出B)$/iu,
  /^(?:消融|消融组|C|ablation|预测C|输出C)$/iu, /^(?:分层|slice|stratum)$/iu, /^(?:案件族|同源组|group|cluster)$/iu,
]
export function suggestPairColumns(corpus: Corpus, track: Track, options: { requireUnique?: boolean } = {}) {
  const { dataset } = corpus
  const used = new Set<string>()
  return pairHeaders[track].map((title, i) => {
    if (options.requireUnique) {
      const candidates = dataset.variables.filter(v => v.name.trim() === title || aliases[i].test(v.name.trim()))
      if (candidates.length > 1 || i === 0 && !candidates.length && dataset.variables.filter(v => v.type === 'identifier').length > 1) {
        throw new Error('有多个字段可作为「' + title + '」。请在人工智能研究的配对评估中手动选择对应列。')
      }
    }
    const match = dataset.variables.find(v => v.name.trim() === title) ??
      dataset.variables.find(v => aliases[i].test(v.name.trim())) ?? (i === 0 ? identifier(dataset) : undefined)
    if (!match || used.has(match.id)) return ''
    used.add(match.id)
    return match.id
  })
}

export function mapPairSheet(corpus: Corpus, fields: string[], setup: PairSetup) {
  const headers = pairHeaders[setup.track]
  if (fields.length !== headers.length || fields.slice(0, 4).some(id => !id)) throw new Error('请至少指定编号、参照答案、基线和改进输出。')
  if (fields.filter(Boolean).length !== new Set(fields.filter(Boolean)).size) throw new Error('每个实验角色请选择不同的字段。')
  const lookup = new Map(corpus.dataset.variables.map(v => [v.id, v]))
  const columns = fields.map(id => {
    const variable = lookup.get(id)
    if (id && !variable) throw new Error('对应的工作表字段已变化，请重新选择。')
    return variable
  })
  if (corpus.rows.length < 2 || corpus.rows.length > 50_000) throw new Error('请提供 2 至 50,000 条配对记录。')
  let length = 0
  const lines = corpus.rows.map(row => {
    const values = columns.map(v => v ? fieldValue(row, v) : '')
    length += values.reduce((total, value) => total + value.length + 1, 0)
    if (length > 8_000_000) throw new Error('配对表过大，请缩减到 800 万字符以内。')
    const missing = values.findIndex((value, i) => !value && (i < 4 || i === 4 && columns[4] || i === 6 && columns[6]))
    if (missing >= 0) throw new Error('来源行 ' + row.row + ' 的“' + headers[missing] + '”缺失或无效。')
    return values
  })
  const input = Papa.unparse([headers, ...lines], { delimiter: '\t', newline: '\n' })
  try { parsePairs(input, setup) } catch (issue) {
    if (issue instanceof Error) {
      const match = /^第 (\d+) 条记录。/u.exec(issue.message)
      const row = match && corpus.rows[+match[1] - 1]
      if (row) throw new Error('来源行 ' + row.row + '。' + issue.message.slice(match![0].length))
    }
    throw issue
  }
  const source: PairSource = {
    datasetId: corpus.dataset.id, revision: corpus.dataset.revision ?? 0, filtered: corpus.filtered, fields: [...fields], count: lines.length,
  }
  return { input, source }
}
