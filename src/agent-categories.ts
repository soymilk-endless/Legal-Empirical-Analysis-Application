import { compareLevels, validValue, type Dataset, type Variable } from './research'

// Build aliases once against the chosen scope, before any per-model deletion.
// A missing predictor must never change the meaning of the selected event.
export function aliases(variable: Variable, rows: Dataset['records']) {
  const groups = new Map<string, number>()
  for (const row of rows) {
    const raw = row.values[variable.id] ?? null
    if (validValue(raw, variable)) groups.set(String(raw), (groups.get(String(raw)) ?? 0) + 1)
  }
  return [...groups].sort(([a], [b]) => compareLevels(a, b))
    .map(([value, count], index) => ({ value, count, alias: '类别' + (index + 1) }))
}
