import { mechanismProblem, mechanismReading, type MechanismPlan, type MechanismResult } from './mechanism'
import type { OverlapCheck } from './holdout-audit'
import { metrics } from './topics'
import { parsePairs } from './pair-data'
import type { PairSetup, PairedData, Observation } from './pair-data'
import { quantile } from '../statistics'

export type PairedJob = {
  setup: PairSetup
  input: string
  seed: number
  parentId?: string
  mechanism?: MechanismPlan
}
export type Contrast = {
  n: number; baseline: number; treatment: number; ablation?: number
  gain: number; mechanismGain?: number; wins: number; losses: number; ties: number
}
export type Evidence = {
  comparison: Contrast
  overlap?: OverlapCheck
  mechanism?: MechanismResult
  clusters: number
  classes: string[]
  interval: [number, number] | null
  mechanismInterval: [number, number] | null
  slices: { name: string; comparison: Contrast }[]
  errors: { id: string; slice: string; reference: string; baseline: string; treatment: string; ablation: string }[]
  example: boolean
  repetitions: number
  standardError?: number
}

function unitScore(observation: Observation, index: number, classification: boolean) {
  const values = observation.values
  return classification ? Number(values[0] === values[index + 1]) : values[index]
}

// Resample entire independent groups, then recompute the statistic, including non-additive macro F1.
function scorer(setup: PairSetup, { classes, ablated }: PairedData) {
  const count = ablated ? 3 : 2
  const sign = metrics[setup.metric].higher ? 1 : -1
  const classification = setup.track === 'predict'
  const macro = setup.metric === 'macroF1'
  const size = classes.length
  const denominators = new Uint32Array(size * count)
  const correct = new Uint32Array(size * count)
  function compare(items: Observation[], weights?: Uint32Array, subset?: number[]): Contrast {
    let n = 0, wins = 0, losses = 0
    const values = Array<number>(count).fill(0)
    denominators.fill(0); correct.fill(0)
    const countRows = subset?.length ?? items.length
    for (let k = 0; k < countRows; k++) {
      const i = subset ? subset[k] : k
      const weight = weights ? weights[i] : 1
      if (!weight) continue
      const item = items[i]
      n += weight
      const direction = sign * (unitScore(item, 1, classification) - unitScore(item, 0, classification))
      if (direction > 0) wins += weight
      else if (direction < 0) losses += weight
      for (let j = 0; j < count; j++) {
        if (!macro) values[j] += unitScore(item, j, classification) * weight
        else {
          const target = item.values[0], guess = item.values[j + 1]
          denominators[j * size + target] += weight
          denominators[j * size + guess] += weight
          if (target === guess) correct[j * size + target] += weight
        }
      }
    }
    for (let j = 0; j < count; j++) {
      if (macro) {
        for (let i = j * size; i < (j + 1) * size; i++) {
          values[j] += 2 * correct[i] / (denominators[i] || 1)
        }
        values[j] /= size
      } else values[j] /= n || 1
    }
    const [baseline, treatment, ablation] = values
    return { n, baseline, treatment, ablation, gain: sign * (treatment - baseline),
      mechanismGain: ablated ? sign * (treatment - ablation) : undefined, wins, losses, ties: n - wins - losses }
  }
  return compare
}

function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const id = key(item)
    const group = groups.get(id)
    if (group) group.push(item)
    else groups.set(id, [item])
  }
  return groups
}

function interval(values: number[]): [number, number] | null {
  if (!values.length) return null
  values.sort((a, b) => a - b)
  return [quantile(values, .025), quantile(values, .975)]
}

export function pairedComparison({ input, setup, seed, mechanism }: PairedJob, data = parsePairs(input, setup)): Evidence {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) throw new Error('请填写有效的非负整数随机种子。')
  const compare = scorer(setup, data)
  const { items, classes, example } = data
  const comparison = compare(items)
  if (mechanism && mechanismProblem(mechanism)) throw new Error(mechanismProblem(mechanism))
  const indices = (name: string) => items.flatMap((item, i) => item.slice === name ? [i] : [])
  const target = mechanism?.target.trim(), reference = mechanism?.reference.trim()
  const left = target ? indices(target) : [], right = reference ? indices(reference) : []
  const groups = (subset: number[]) => new Set(subset.map(i => items[i].group)).size
  const focal = left.length ? compare(items, undefined, left) : undefined
  const other = right.length ? compare(items, undefined, right) : undefined
  const interaction: MechanismResult | undefined = target && reference ? {
    target, reference, targetGroups: groups(left), referenceGroups: groups(right), focal, other,
    gain: focal && other ? focal.gain - other.gain : undefined, valid: 0, interval: null,
    outside: items.length - left.length - right.length,
  } : undefined
  const changes: number[] = []
  const clusters = [...groupBy(items.map((_, i) => i), i => items[i].group).values()]
  const repeats = clusters.length > 1 ? 2000 : 0
  const gains = [], mechanisms = []
  const weights = new Uint32Array(items.length)
  let state = seed
  for (let iteration = 0; iteration < repeats; iteration++) {
    weights.fill(0)
    for (let n = 0; n < clusters.length; n++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      const group = clusters[Math.floor(state / 4294967296 * clusters.length)]
      for (const index of group) weights[index]++
    }
    const result = compare(items, weights)
    gains.push(result.gain)
    if (interaction && interaction.targetGroups > 1 && interaction.referenceGroups > 1) {
      const x = compare(items, weights, left), y = compare(items, weights, right)
      if (x.n && y.n) changes.push(x.gain - y.gain)
    }
    if (result.mechanismGain !== undefined) mechanisms.push(result.mechanismGain)
  }
  if (interaction) {
    interaction.valid = changes.length
    if (changes.length === repeats) interaction.interval = interval(changes)
  }
  const slices = items.some(item => item.slice) ? [...groupBy(items, item => item.slice)].map(([name, entries]) =>
    ({ name: name || '未分层', comparison: compare(entries) })) : []
  const classification = setup.track === 'predict'
  const sign = metrics[setup.metric].higher ? 1 : -1
  const errors = items.filter(item => sign * (unitScore(item, 1, classification) - unitScore(item, 0, classification)) < 0)
    .map(({ id, slice, truth, baseline, treatment, ablation }) => ({ id, slice, reference: truth, baseline, treatment, ablation }))
  const mean = repeats ? gains.reduce((sum, value) => sum + value, 0) / repeats : 0
  const se = repeats ? Math.sqrt(gains.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (repeats - 1)) : 0
  return { comparison, clusters: clusters.length, classes, standardError: se > 1e-12 ? se : undefined,
    interval: interval(gains), mechanismInterval: interval(mechanisms),
    slices, errors, example, mechanism: interaction, repetitions: repeats }
}

export function signedPoints(value: number) {
  const rounded = (100 * value).toFixed(2)
  return (Number(rounded) > 0 ? '+' : '') + (Number(rounded) === 0 ? '0.00' : rounded)
}

export function evidenceReading(result: Evidence, threshold: number) {
  const { comparison, interval, clusters, mechanismInterval } = result
  const notes: string[] = []
  if (result.example) notes.push('演示数据只用于核对计算流程，不进入论文实证结论。')
  if (!interval) notes.push('只有一个独立组，无法估计组间抽样不确定性。')
  else {
    if (clusters < 20) notes.push('独立组较少，区间可能不稳定。请补充独立样本或进行敏感性分析。')
    if (interval[1] - interval[0] < 1e-12) notes.push('重采样区间退化为单点，当前数据不足以刻画变异。')
    else if (interval[1] < 0) notes.push('主指标的差值区间整体为负，当前样本提示改进组表现下降。')
    else if (interval[0] <= 0) notes.push('差值区间包含零，当前样本无法确定改进方向。')
    else if (interval[0] * 100 >= threshold) notes.push('差值区间下限达到设定的最小改进幅度。还需核对独立性、代价和外部验证。')
    else notes.push('差值区间为正，但其下限未达到设定的最小改进幅度。')
  }
  if (comparison.ablation === undefined) notes.push('没有配对消融结果，尚不能分辨关键机制的独立贡献。')
  else if (!mechanismInterval || mechanismInterval[0] <= 0 || mechanismInterval[1] - mechanismInterval[0] < 1e-12) {
    notes.push('改进组相对消融组的增益仍不明确，需核对替代解释。')
  } else notes.push('改进组相对消融组的差值区间为正。机制解释还依赖其余设置是否一致。')
  if (result.mechanism) notes.push(...mechanismReading(result.mechanism))
  if (result.slices.some(item => item.comparison.gain < 0)) notes.push('至少一个分层表现下降，应回查该层的样本和错误类型。')
  return notes
}
