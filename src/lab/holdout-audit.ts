import { parsePairs, type PairedData } from './pair-data'
import type { Paper } from './protocol'

export type OverlapCheck = {
  checked: number
  units: number
  groups: number
  incomplete: boolean
}

// Follow only this revision's local lineage. Keep aggregate counts in the report,
// without persisting a second copy of past identifiers or collecting other studies.
export async function checkAncestry(data: PairedData, parentId: string,
  load: (id: string) => Promise<Paper | undefined>): Promise<OverlapCheck> {
  const units = new Set(data.items.map(row => row.id))
  const groups = new Set(data.grouped ? data.items.map(row => row.group) : [])
  const repeated = new Set<string>(), families = new Set<string>(), visited = new Set<string>()
  let checked = 0, incomplete = false, size = 0, id = parentId
  while (id) {
    if (visited.has(id) || visited.size >= 32) { incomplete = true; break }
    visited.add(id)
    try {
      const parent = await load(id)
      if (!parent) { incomplete = true; break }
      id = parent.revision?.parentId ?? ''
      if (parent.demonstration || parent.evidence?.example) continue
      if (!parent.pairs.trim()) {
        if (parent.examined) incomplete = true
        continue
      }
      size += parent.pairs.length
      if (size > 40_000_000) { incomplete = true; break }
      const previous = parsePairs(parent.pairs, parent.plan)
      if (previous.example) continue
      for (const row of previous.items) {
        if (units.has(row.id)) repeated.add(row.id)
        if (previous.grouped && groups.has(row.group)) families.add(row.group)
      }
      checked++
    } catch { incomplete = true; break }
  }
  return { checked, units: repeated.size, groups: families.size, incomplete }
}

export function uncertainHoldout(check?: OverlapCheck) {
  return !!check && (check.incomplete || check.units > 0 || check.groups > 0)
}

export function overlapReading(check?: OverlapCheck) {
  if (!check || (!check.checked && !check.incomplete)) return ''
  let text = '与本机修订链的 ' + check.checked + ' 份测试表核对，发现 ' + check.units + ' 个重复编号、' + check.groups + ' 个重复同源组。'
  if (check.incomplete) text += '部分版本缺失或无法核对。'
  return text + (uncertainHoldout(check)
    ? '本轮按探索性分析记录。请使用未被查看过的独立样本，保留跨轮一致的脱敏编号和组号。'
    : '核对范围限于可比编号和已填写的组号，仍需检查改名、近重复和数据来源。')
}
