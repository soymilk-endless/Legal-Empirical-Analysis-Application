export const rankedResults = [true, false, true, true, false, false, true, false]
export const reviewCases = [
  { score: 92, flagged: true }, { score: 84, flagged: true }, { score: 78, flagged: false },
  { score: 68, flagged: true }, { score: 51, flagged: false }, { score: 45, flagged: true },
  { score: 32, flagged: false }, { score: 14, flagged: false },
]

export function retrievalAt(k: number, results = rankedResults) {
  if (!Number.isInteger(k) || k < 1 || k > results.length) throw new RangeError('K')
  const hits = results.slice(0, k).filter(Boolean).length
  const relevant = results.filter(Boolean).length
  return { hits, relevant, precision: hits / k, recall: relevant ? hits / relevant : null }
}

export function classifyAt(threshold: number, cases = reviewCases) {
  let tp = 0, fp = 0, fn = 0, tn = 0
  for (const item of cases) {
    if (item.score >= threshold) {
      if (item.flagged) tp++
      else fp++
    } else if (item.flagged) fn++
    else tn++
  }
  const denominator = 2 * tp + fp + fn
  return { tp, fp, fn, tn, f1: denominator ? 2 * tp / denominator : null }
}

// Stakes are ¥100,000 and each side can avoid ¥10,000 in remaining costs.
// Keep internally in integer yuan so equal endpoints never show a spurious gap.
export function settleAt(plaintiff: number, defendant: number) {
  const lower = Math.max(0, plaintiff * 1000 - 10000)
  const upper = defendant * 1000 + 10000
  return { lower, upper, spread: upper - lower }
}
