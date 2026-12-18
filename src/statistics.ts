const stableSum = (values: Iterable<number>) => {
  let total = 0
  let error = 0
  for (const value of values) {
    const adjusted = value - error
    const next = total + adjusted
    error = next - total - adjusted
    total = next
  }
  return total
}
export const sum = stableSum
export const mean = (values: number[]) => sum(values) / values.length

export function quantile(ordered: number[], q: number) {
  if (!ordered.length) return NaN
  const index = (ordered.length - 1) * q
  const lower = Math.floor(index)
  return ordered[lower] * (1 - (index - lower)) + ordered[Math.ceil(index)] * (index - lower)
}

export function summary(values: number[]) {
  const n = values.length
  const average = mean(values)
  const ordered = [...values].sort((a, b) => a - b)
  const min = ordered[0], max = ordered.at(-1)!
  const ss = sum(values.map(value => (value - average) ** 2))
  const variance = n > 1 ? ss / (n - 1) : NaN
  return { n, average, ss, variance, sd: Math.sqrt(variance), min, max, ordered,
    q1: quantile(ordered, .25), median: quantile(ordered, .5), q3: quantile(ordered, .75) }
}

export function logGamma(z: number): number {
  const coefficients = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
    12.507343278686905, -.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7]
  if (z < .5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z)
  const x = z - 1
  const a = .99999999999980993 + sum(coefficients.map((value, index) => value / (x + index + 1)))
  const t = x + 7.5
  return .9189385332046727 + (x + .5) * Math.log(t) - t + Math.log(a)
}

const probability = (value: number) => Math.min(1, Math.max(0, value))
const EPS = 2e-14
const floor = (value: number) => Math.abs(value) < 1e-290 ? 1e-290 : value

// The regularized beta continued fraction uses the more stable tail.
function betaFraction(a: number, b: number, x: number) {
  let c = 1
  let d = 1 / floor(1 - (a + b) * x / (a + 1))
  let fraction = d
  for (let m = 1; m <= 320; m++) {
    let step = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m))
    d = 1 / floor(1 + step * d)
    c = floor(1 + step / c)
    fraction *= d * c
    step = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))
    d = 1 / floor(1 + step * d)
    c = floor(1 + step / c)
    const change = d * c
    fraction *= change
    if (Math.abs(change - 1) < EPS) break
  }
  return fraction
}

export function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0
  if (x >= 1) return 1
  const lower = (z: number, alpha: number, beta: number) => Math.exp(logGamma(alpha + beta) - logGamma(alpha) -
    logGamma(beta) + alpha * Math.log(z) + beta * Math.log1p(-z)) * betaFraction(alpha, beta, z) / alpha
  return probability(x > (a + 1) / (a + b + 2) ? 1 - lower(1 - x, b, a) : lower(x, a, b))
}

export function gammaTail(x: number, a: number) {
  if (x <= 0) return 1
  if (!Number.isFinite(x)) return x === Infinity ? 0 : NaN
  const front = Math.exp(a * Math.log(x) - x - logGamma(a))
  if (x < a + 1) {
    let term = 1 / a
    let value = term
    for (let i = 1; i <= 1500; i++) {
      term *= x / (a + i)
      value += term
      if (Math.abs(term) < Math.abs(value) * EPS) break
    }
    return probability(1 - front * value)
  }
  let base = x + 1 - a, c = 1e290, d = 1 / floor(base), ratio = d
  for (let i = 1; i <= 1500; i++) {
    const step = i * (a - i)
    base += 2
    d = 1 / floor(base + step * d)
    c = floor(base + step / c)
    const change = c * d
    ratio *= change
    if (Math.abs(change - 1) < EPS) break
  }
  return probability(front * ratio)
}

export const normalTwoTail = (z: number) => gammaTail(z * z / 2, .5)
export const chiSquareTail = (value: number, df: number) => gammaTail(value / 2, df / 2)
export const studentTwoTail = (value: number, df: number) =>
  df > 0 ? regularizedBeta(df / (df + value * value), df / 2, .5) : NaN
export const fTail = (value: number, df1: number, df2: number) =>
  regularizedBeta(df2 / (df2 + df1 * value), df2 / 2, df1 / 2)

export function tCritical(df: number) {
  if (!Number.isFinite(df) || df <= 0) return NaN
  let low = 0, high = 1
  while (studentTwoTail(high, df) > .05) high *= 2
  for (let i = 0; i < 44; i++) {
    const middle = (high + low) / 2
    if (studentTwoTail(middle, df) > .05) low = middle
    else high = middle
  }
  return (high + low) / 2
}

export function pearson(x: number[], y: number[]) {
  const mx = mean(x), my = mean(y)
  const dx = Math.sqrt(sum(x.map(value => (value - mx) ** 2)))
  const dy = Math.sqrt(sum(y.map(value => (value - my) ** 2)))
  if (!(dx > 0 && dy > 0)) return NaN
  const covariance = sum(x.map((value, i) => (value - mx) / dx * ((y[i] - my) / dy)))
  return Math.max(-1, Math.min(1, covariance))
}

export const correlationP = (r: number, df: number) =>
  studentTwoTail(Math.abs(r) * Math.sqrt(df / Math.max(0, 1 - r * r)), df)

export function ranks(values: number[]) {
  const ordered = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value)
  const ranked = Array<number>(values.length)
  const ties: number[] = []
  for (let i = 0; i < ordered.length;) {
    let end = i + 1
    while (end < ordered.length && ordered[end].value === ordered[i].value) end++
    if (end - i > 1) ties.push(end - i)
    for (let j = i; j < end; j++) ranked[ordered[j].index] = (i + end + 1) / 2
    i = end
  }
  return { ranked, ties }
}

export function kendall(x: number[], y: number[]) {
  const n = x.length
  const ordered = x.map((value, index) => ({ x: value, y: y[index] })).sort((a, b) => a.x - b.x || a.y - b.y)
  const yranks = new Map([...new Set(ordered.map(entry => entry.y))].sort((a, b) => a - b).map((value, index) => [value, index + 1]))
  const tree = new Int32Array(yranks.size + 1)
  let discordant = 0, joint = 0
  for (let i = 0; i < n;) {
    let end = i + 1
    while (end < n && ordered[end].x === ordered[i].x) end++
    for (let j = i; j < end; j++) {
      let rank = yranks.get(ordered[j].y)!
      let before = 0
      while (rank) { before += tree[rank]; rank -= rank & -rank }
      discordant += i - before
    }
    for (let j = i; j < end;) {
      let run = j + 1
      while (run < end && ordered[run].y === ordered[j].y) run++
      joint += (run - j) * (run - j - 1) / 2
      j = run
    }
    for (let j = i; j < end; j++) {
      let rank = yranks.get(ordered[j].y)!
      while (rank < tree.length) { tree[rank]++; rank += rank & -rank }
    }
    i = end
  }
  const tiedX = ranks(x).ties, tiedY = ranks(y).ties
  const pairCount = n * (n - 1) / 2
  const tx = sum(tiedX.map(size => size * (size - 1) / 2))
  const ty = sum(tiedY.map(size => size * (size - 1) / 2))
  const s = pairCount - tx - ty + joint - 2 * discordant
  const linked = [...tiedX, ...tiedY]
  const variance = (n * (n - 1) * (2 * n + 5) - sum(linked.map(t => t * (t - 1) * (2 * t + 5)))) / 18 +
    2 * tx * ty / (n * (n - 1)) + sum(tiedX.map(t => t * (t - 1) * (t - 2))) *
    sum(tiedY.map(t => t * (t - 1) * (t - 2))) / (9 * n * (n - 1) * (n - 2))
  return { tau: s / Math.sqrt((pairCount - tx) * (pairCount - ty)), p: normalTwoTail(s / Math.sqrt(variance)) }
}

const logChoose = (n: number, k: number) =>
  logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1)
export function fisherExact(a: number, b: number, c: number, d: number) {
  const n = a + b + c + d, r = a + b, column = a + c
  const denominator = logChoose(n, r)
  const logP = (value: number) => logChoose(column, value) + logChoose(n - column, r - value) - denominator
  const observed = logP(a)
  let p = 0
  for (let i = Math.max(0, r - n + column); i <= Math.min(r, column); i++) {
    const likelihood = logP(i)
    if (likelihood <= observed + 1e-8) p += Math.exp(likelihood)
  }
  return probability(p)
}

export function leastSquares(columns: number[][], y: number[], weights?: number[]) {
  const p = columns.length
  const q: number[][] = []
  const r = Array.from({ length: p }, () => Array<number>(p).fill(0))
  const weightedY = weights ? y.map((value, i) => value * Math.sqrt(weights[i])) : y
  for (let j = 0; j < p; j++) {
    const v = columns[j].map((value, i) => value * (weights ? Math.sqrt(weights[i]) : 1))
    const scale = Math.sqrt(sum(v.map(value => value * value)))
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < j; k++) {
        const dot = sum(v.map((value, i) => value * q[k][i]))
        r[k][j] += dot
        for (let i = 0; i < v.length; i++) v[i] -= dot * q[k][i]
      }
    }
    const norm = Math.sqrt(sum(v.map(value => value * value)))
    if (!(norm > scale * 1e-10)) throw new Error('所选解释变量存在完全共线性或零方差。')
    r[j][j] = norm
    q.push(v.map(value => value / norm))
  }
  const solve = (b: number[]) => {
    const result = [...b]
    for (let i = p - 1; i >= 0; i--) {
      for (let j = i + 1; j < p; j++) result[i] -= r[i][j] * result[j]
      result[i] /= r[i][i]
    }
    return result
  }
  const beta = solve(q.map(column => sum(column.map((value, i) => value * weightedY[i]))))
  const covarianceFactor = Array.from({ length: p }, (_, j) => solve(Array.from({ length: p }, (_, i) => Number(i === j))))
  return { beta, covarianceFactor, orthonormal: q }
}
