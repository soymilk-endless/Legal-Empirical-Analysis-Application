import { cellIssue, type Dataset, type Variable } from './research'

export const variableTypes = { category: '分类', number: '数值', identifier: '编号' } as const

// Edits replace a single variable, cell edits replace records. Reuse only counts for the same pair.
export function columnCounter(records: Dataset['records']) {
  const cache = new WeakMap<Variable, { blank: number; code: number; invalid: number }>()
  return (variable: Variable) => {
    const saved = cache.get(variable)
    if (saved) return saved
    const counts = { blank: 0, code: 0, invalid: 0 }
    for (const { values } of records) {
      const issue = cellIssue(values[variable.id] ?? null, variable)
      if (issue) counts[issue]++
    }
    cache.set(variable, counts)
    return counts
  }
}

export function variableEntries(variables: Variable[], count: ReturnType<typeof columnCounter>) {
  return variables.map((v, index) => {
    const counts = count(v)
    const keywords = [v.name, v.sourceName, ...v.missing, ...v.codes.flatMap(c => [c.value, c.label])].join(' ').toLowerCase()
    return { index, v, keywords, ...counts, missing: counts.blank + counts.code }
  })
}

type Entry = ReturnType<typeof variableEntries>[number]
export function filterEntries(entries: Entry[], query: string, type: string, issues: boolean) {
  const words = query.trim().toLowerCase().split(/\s+/u)
  return entries.filter(({ v, keywords, missing, invalid }) => (!type || v.type === type) &&
    (!issues || missing > 0 || invalid > 0) && words.every(word => keywords.includes(word)))
}

export function dictionaryRows(entries: Entry[]) {
  return [
    ['列', '变量名称', '原字段', '类型', '缺失值代码', '取值标签', '空白数', '缺失代码数', '缺失数', '无效数值'],
    ...entries.map(({ index, v, blank, code, invalid, missing }) => [index + 1, v.name, v.sourceName, variableTypes[v.type],
      v.missing.join('、'), v.codes.map(c => c.value + ' → ' + c.label).join('\n'), blank, code, missing, invalid]),
  ]
}
