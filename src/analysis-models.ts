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

function originalScale(beta: number[], inverse: number[][], means: number[], scales: number[], dispersion: number) {
  const shifts = means.map((value, index) => value / scales[index])
  return beta.map((value, index) => {
    const coefficient = index === 0 ? value - sum(shifts.map((shift, column) => shift * beta[column + 1])) : value / scales[index - 1]
    const variance = dispersion * sum(inverse.map(column => {
      const original = index === 0 ? column[0] - sum(shifts.map((shift, i) => shift * column[i + 1])) :
        column[index] / scales[index - 1]
      return original ** 2
    }))
    return { coefficient, se: Math.sqrt(variance) }
  })
}

const multiply = (columns: number[][], beta: number[]) =>
  columns[0].map((_, i) => sum(columns.map((column, j) => column[i] * beta[j])))

export function linearModel(y: number[], predictors: number[][], names: string[]): AnalysisTable[] {
  const n = y.length, k = predictors.length, df = n - k - 1
  if (df <= 0) throw new Error('有效记录数需要大于模型参数数。')
  const { columns, means, scales } = design(predictors)
  const { beta, covarianceFactor } = leastSquares(columns, y)
  const fitted = multiply(columns, beta)
  const sse = sum(y.map((value, i) => (value - fitted[i]) ** 2))
  const total = summary(y).ss
  if (!(total > 0)) throw new Error('因变量的有效取值没有变化。')
  const ssr = Math.max(0, total - sse)
  const r2 = ssr / total
  const f = sse === 0 ? Infinity : (ssr / k) / (sse / df)
  const critical = tCritical(df)
  return [
    { title: '模型摘要', columns: ['N', 'R²', '调整 R²', '残差标准误', 'F', '分子 df', '分母 df', 'p'],
      rows: [[n, r2, 1 - (1 - r2) * (n - 1) / df, Math.sqrt(sse / df), numericCell(f), k, df, fTail(f, k, df)]] },
    { title: '回归系数', columns: ['变量', 'B', '标准误', 't', 'p', '95% CI 下限', '95% CI 上限'],
      rows: originalScale(beta, covarianceFactor, means, scales, sse / df).map(({ coefficient, se }, i) => {
        const t = coefficient / se
        return [i ? names[i - 1] : '常数', coefficient, se, numericCell(t), numericCell(studentTwoTail(t, df)),
          coefficient - critical * se, coefficient + critical * se]
      }) },
  ]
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
