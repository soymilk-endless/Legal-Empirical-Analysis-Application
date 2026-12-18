import type { AnalysisTable, Cell } from './research'
import { chiSquareTail, fTail, leastSquares, mean, normalTwoTail, studentTwoTail, sum, summary, tCritical } from './statistics'

export const numericCell = (value: number): Cell => Number.isFinite(value) ? value : null

function design(predictors: number[][]) {
  const means = predictors.map(mean)
  const scales = predictors.map((values, index) => Math.sqrt(sum(values.map(value => (value - means[index]) ** 2)) / values.length))
  if (scales.some(value => !(value > 0))) throw new Error('解释变量包含零方差变量。')
  const columns = [predictors[0].map(() => 1), ...predictors.map((values, column) =>
    values.map(value => (value - means[column]) / scales[column]))]
  return { columns, means, scales }
}

function toUnits(column: number[], means: number[], scales: number[]) {
  const slopes = scales.map((scale, i) => column[i + 1] / scale)
  return [column[0] - sum(slopes.map((slope, i) => slope * means[i])), ...slopes]
}

function originalScale(beta: number[], inverse: number[][], means: number[], scales: number[], dispersion: number) {
  const factors = inverse.map(column => toUnits(column, means, scales))
  return toUnits(beta, means, scales).map((coefficient, j) =>
    ({ coefficient, se: Math.sqrt(dispersion * sum(factors.map(column => column[j] ** 2))) }))
}

const multiply = (columns: number[][], beta: number[]) =>
  columns[0].map((_, i) => sum(columns.map((column, j) => column[i] * beta[j])))

// For the standardized design X = QR, leverage uses rows of Q. Transform
// R⁻¹ once, then accumulate the diagonal of HC3 without building an N×N hat matrix.
function leverageAndHC3(q: number[][], factors: number[][], residuals: number[]) {
  const p = q.length, cutoff = 2 * p / residuals.length
  const variances = Array<number>(p).fill(0)
  let maximum = 0, high = 0, singular = false
  for (let i = 0; i < residuals.length; i++) {
    let h = 0
    for (let k = 0; k < p; k++) h += q[k][i] ** 2
    maximum = Math.max(maximum, h)
    if (h > cutoff + 1e-12) high++
    if (1 - h <= 1e-10) singular = true
    if (singular) continue
    const adjusted = residuals[i] / (1 - h)
    for (let j = 0; j < p; j++) {
      let weight = 0
      for (let k = 0; k < p; k++) weight += factors[k][j] * q[k][i]
      variances[j] += (adjusted * weight) ** 2
    }
  }
  return { cutoff, maximum: Math.min(maximum, 1), high, se: singular ? undefined : variances.map(Math.sqrt) }
}

export function linearModel(y: number[], predictors: number[][], names: string[]) {
  const n = y.length, k = predictors.length, df = n - k - 1
  if (df <= 0) throw new Error('有效记录数需要大于模型参数数。')
  const { columns, means, scales } = design(predictors)
  const center = mean(y)
  const centered = y.map(value => value - center)
  const { beta, covarianceFactor, orthonormal } = leastSquares(columns, centered)
  const fitted = multiply(columns, beta)
  const residuals = centered.map((value, i) => value - fitted[i])
  const sse = sum(residuals.map(value => value ** 2))
  beta[0] += center
  const total = summary(y).ss
  if (!(total > 0)) throw new Error('因变量的有效取值没有变化。')
  const ssr = Math.max(0, total - sse)
  const r2 = ssr / total
  const perfect = sse <= total * (32 * Number.EPSILON) ** 2
  const f = perfect ? NaN : (ssr / k) / (sse / df)
  const critical = tCritical(df)
  const coef = originalScale(beta, covarianceFactor, means, scales, sse / df)
  const diagnostic = leverageAndHC3(orthonormal, covarianceFactor.map(column => toUnits(column, means, scales)), residuals)
  const coefficientTable = (title: string, errors: number[]): AnalysisTable => ({
    title, columns: ['变量', 'B', title === '回归系数' ? '标准误' : 'HC3 标准误', 't', 'p', '95% CI 下限', '95% CI 上限'],
    rows: coef.map(({ coefficient }, i) => {
      const name = i ? names[i - 1] : '常数'
      const se = errors[i]
      if (perfect || !(se > 0) || !Number.isFinite(se)) return [name, coefficient, null, null, null, null, null]
      const t = coefficient / se
      return [name, coefficient, se, numericCell(t), numericCell(studentTwoTail(t, df)),
        numericCell(coefficient - critical * se), numericCell(coefficient + critical * se)]
    }),
  })
  const tables: AnalysisTable[] = [
    { title: '模型摘要', columns: ['N', 'R²', '调整 R²', '残差标准误', 'F', '分子 df', '分母 df', 'p'],
      rows: [[n, r2, 1 - (1 - r2) * (n - 1) / df, Math.sqrt(sse / df), numericCell(f), k, df, perfect ? null : numericCell(fTail(f, k, df))]] },
    coefficientTable('回归系数', coef.map(item => item.se)),
  ]
  const notes = ['常规标准误和总体 F 检验假定记录独立、残差同方差。']
  if (perfect) notes.push('残差接近数值精度，无法可靠估计标准误、系数区间和总体 F 检验。')
  else if (!diagnostic.se) notes.push('存在杠杆值接近 1 的记录，无法估计 HC3 标准误。请检查解释变量的取值分布。')
  else {
    tables.push(coefficientTable('HC3 稳健推断', diagnostic.se))
    notes.push('HC3 使用相同记录和系数，允许异方差，按残差自由度 ' + df + ' 的 t 分布近似推断。仍需记录独立，同案多条记录请另行核对聚类依赖。')
    if (diagnostic.se.some(se => !(se > 0) || !Number.isFinite(se))) notes.push('个别系数的 HC3 标准误为零或无法计算，已留空相应推断。')
  }
  tables.push({ title: '共线性诊断', columns: ['变量', '方差膨胀因子 VIF', '容忍度'], rows: names.map((name, j) => {
    const vif = Math.max(1, n * sum(covarianceFactor.map(col => col[j + 1] ** 2)))
    return [name, numericCell(vif), numericCell(1 / vif)]
  }) }, { title: '杠杆值诊断', columns: ['最大杠杆值', '参考线 2(k+1)/N', '超过参考线的记录数'],
    rows: [[diagnostic.maximum, diagnostic.cutoff, diagnostic.high]] })
  notes.push('VIF 越大，解释变量间的线性依赖越强。高杠杆记录只作提示，全部保留。')
  return { tables, notes }
}

function logisticProbability(eta: number) {
  return eta >= 0 ? 1 / (1 + Math.exp(-eta)) : Math.exp(eta) / (1 + Math.exp(eta))
}

export function logisticModel(y: number[], predictors: number[][], names: string[], event: string): AnalysisTable[] {
  const n = y.length, k = predictors.length
  if (n <= k + 1) throw new Error('有效记录数需要大于模型参数数。')
  const rate = mean(y)
  if (!(rate > 0 && rate < 1)) throw new Error('预测的事件与非事件均应有有效记录。')
  const { columns, means, scales } = design(predictors)
  const intercept = Math.log(rate / (1 - rate))
  const loss = (eta: number[]) => sum(eta.map((x, i) => Math.max(x, 0) - y[i] * x + Math.log1p(Math.exp(-Math.abs(x)))))
  let beta = [intercept, ...predictors.map(() => 0)]
  let converged = false
  for (let iteration = 0; iteration < 100; iteration++) {
    const eta = multiply(columns, beta)
    const pr = eta.map(logisticProbability)
    const weights = pr.map(value => Math.max(1e-14, value * (1 - value)))
    const working = y.map((value, index) => (value - pr[index]) / weights[index])
    const delta = leastSquares(columns, working, weights).beta
    const priorLoss = loss(eta)
    let step = 1
    let next = beta
    for (; step >= 2 ** -20; step /= 2) {
      next = beta.map((value, index) => value + step * delta[index])
      if (loss(multiply(columns, next)) <= priorLoss + 1e-11) break
    }
    if (step < 2 ** -20) break
    beta = next
    if (Math.max(...beta.map(Math.abs)) > 35) break
    if (Math.max(...delta.map(value => Math.abs(value * step))) < 1e-8) { converged = true; break }
  }
  if (!converged) throw new Error('模型未收敛，数据可能完全或近乎完全分离。请检查类别样本和解释变量。')
  const eta = multiply(columns, beta)
  const likelihood = -loss(eta)
  const baseline = -loss(y.map(() => intercept))
  const ratio = Math.max(0, 2 * (likelihood - baseline))
  const weights = eta.map(value => logisticProbability(value) * logisticProbability(-value))
  const { covarianceFactor } = leastSquares(columns, y, weights)
  return [
    { title: '模型摘要', columns: ['N', '事件', '事件数', '−2 对数似然', 'McFadden R²', '似然比 χ²', 'df', 'p'],
      rows: [[n, event, sum(y), -2 * likelihood, 1 - likelihood / baseline, ratio, k, chiSquareTail(ratio, k)]] },
    { title: '回归系数', columns: ['变量', 'B', '标准误', 'Wald z', 'p', '优势比', 'OR 95% CI 下限', 'OR 95% CI 上限'],
      rows: originalScale(beta, covarianceFactor, means, scales, 1).map(({ coefficient, se }, i) => {
        const z = coefficient / se
        return [i ? names[i - 1] : '常数', coefficient, se, numericCell(z), numericCell(normalTwoTail(z)),
          numericCell(Math.exp(coefficient)), numericCell(Math.exp(coefficient - 1.95996398454 * se)),
          numericCell(Math.exp(coefficient + 1.95996398454 * se))]
      }) },
  ]
}
