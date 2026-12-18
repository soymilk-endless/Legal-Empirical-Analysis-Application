import { validValue } from '../research'
import type { Dataset, RecordRow, Variable } from '../research'

export type Corpus = {
  dataset: Dataset
  rows: RecordRow[]
  projectId?: string
  projectName: string
  filtered: boolean
  filters: string[]
}

export function fieldValue(row: RecordRow, variable: Variable) {
  const value = row.values[variable.id] ?? null
  return validValue(value, variable) ? String(value).trim() : ''
}

export function tokens(text: string) {
  const terms: string[] = []
  for (const [part] of text.normalize('NFKC').toLowerCase().matchAll(/[\p{Script=Han}]+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu)) {
    if (!/^\p{Script=Han}/u.test(part)) {
      if (part.length <= 64) terms.push(part)
      continue
    }
    const chars = [...part]
    for (let i = 0; i < chars.length; i++) {
      terms.push(chars[i])
      if (i) terms.push(chars[i - 1] + chars[i])
    }
  }
  return terms
}

export function identifier(data: Dataset) {
  return data.variables.find(v => v.type === 'identifier') ??
    data.variables.find(v => /^(案件编号|案号|编号|文书编号|id)$/iu.test(v.name))
}

export const textField = (data: Dataset) => data.variables.find(v =>
  /本院查明|经审理查明|事实|案情|案情摘要|正文|文本|内容|facts?|text|content/iu.test(v.name))
  ?? data.variables.find(v => v.type === 'category')
