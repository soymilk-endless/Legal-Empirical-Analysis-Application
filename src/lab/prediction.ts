import { calendarDay } from '../date-only'
import type { RecordRow, Variable } from '../research'
import { fieldValue, tokens } from './corpus'

export type PredictConfig = {
  target: Variable
  features: Variable[]
  group?: Variable
  time?: Variable
  seed: number
  fraction: number
  method: 'bayes' | 'centroid'
}

type Observation = { row: RecordRow; label: string; group: string; date: number }
export type Prediction = {
  sourceRow: number; actual: string; predicted: string; matched: number
}
export type PredictionModel = {
  features: Variable[]
  method: PredictConfig['method']
  cuts: Map<string, number[]>
  vocab: Map<string, number>
  classes: { label: string; support: number; weights: Map<string, number>; base: number }[]
}
export type PredictionResult = {
  predictions: Prediction[]
  excluded: { sourceRow: number; reason: string }[]
  trainingRows: number[]
  model: PredictionModel
  accuracy: number
  baseline: number
  majority: string
  macroF1: number
  scores: { label: string; n: number; precision: number; recall: number; f1: number }[]
  confusion: number[][]
  repeated: number
}

function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

// Group before splitting so repeated observations for one case stay on the same side.
function split(items: Observation[], config: PredictConfig) {
  const train: Observation[] = [], test: Observation[] = []
  const groups = new Map<string, Observation[]>()
  for (const item of items) {
    const group = groups.get(item.group)
    if (!group) groups.set(item.group, [item])
    else {
      if (group[0].label !== item.label) throw new Error('同一案件分组中有不同标签。请核对分组字段或先整理标签。')
      group.push(item)
    }
  }
  if (config.time) {
    const ordered = [...groups.values()].map(group => ({
      group, date: group.reduce((latest, item) => Math.max(latest, item.date), -Infinity),
    })).sort((a, b) => b.date - a.date)
    const threshold = ordered[Math.max(0, Math.round(ordered.length * config.fraction) - 1)].date
    for (const { group, date } of ordered) (date >= threshold ? test : train).push(...group)
    if (!train.length) throw new Error('时间切分需要至少两个不同的日期，且训练集必须有记录。')
  } else {
    const byClass = new Map<string, Observation[][]>()
    for (const group of groups.values()) {
      const label = group[0].label
      const list = byClass.get(label)
      if (list) list.push(group)
      else byClass.set(label, [group])
    }
    const next = random(config.seed)
    for (const list of byClass.values()) {
      if (list.length < 2) throw new Error('分层切分要求每个标签至少有两个独立案件。请合并稀有标签或补充样本。')
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1))
        ;[list[i], list[j]] = [list[j], list[i]]
      }
      const limit = Math.min(list.length - 1, Math.max(1, Math.round(list.length * config.fraction)))
      list.forEach((group, i) => (i < limit ? test : train).push(...group))
    }
  }
  const trained = new Set(train.map(item => item.label))
  if (trained.size < 2 || test.some(item => !trained.has(item.label))) {
    throw new Error('训练集未覆盖全部结果类别。请调整时间范围或使用分层切分。')
  }
  return { train, test }
}

function observations(rows: RecordRow[], config: PredictConfig) {
  const { target, features, group, time, seed, fraction } = config
  if (!features.length) throw new Error('请选择至少一个判决前可获得的特征。')
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295 || fraction < .1 || fraction > .5 || !Number.isFinite(fraction)) {
    throw new Error('随机种子或测试集比例无效。')
  }
  if (new Set([target, ...features, ...group ? [group] : [], ...time ? [time] : []].map(v => v.id)).size !==
    1 + features.length + Number(!!group) + Number(!!time)) {
    throw new Error('标签、特征、分组和时间字段必须互不重复。')
  }
  const items: Observation[] = []
  const excluded: PredictionResult['excluded'] = []
  for (const row of rows) {
    const label = fieldValue(row, target)
    const key = group ? fieldValue(row, group) : String(row.row)
    const date = time ? calendarDay(fieldValue(row, time), true) : 0
    const reason = !label ? '缺少标签' : !key ? '缺少分组编号' : !Number.isFinite(date) ? '日期缺失或格式无效' :
      features.every(v => !fieldValue(row, v)) ? '没有有效特征' : ''
    if (reason) excluded.push({ sourceRow: row.row, reason })
    else items.push({ row, label, group: key, date })
  }
  const classes = new Set(items.map(item => item.label))
  if (classes.size < 2 || classes.size > 20 || [...classes].some(label => label.length > 80)) {
    throw new Error('请选择包含 2 至 20 个简短类别的结果标签。可先在语料标注中编码长文本。')
  }
  if (features.some(v => items.every(item => fieldValue(item.row, v) === item.label))) {
    throw new Error('有特征与结果标签完全相同。请移除该特征以避免标签泄漏。')
  }
  return { items, excluded }
}

function featureCounts(row: RecordRow, model: Pick<PredictionModel, 'features' | 'cuts'>) {
  const vector = new Map<string, number>()
  model.features.forEach((variable, index) => {
    const raw = fieldValue(row, variable)
    if (!raw) return
    const quantiles = model.cuts.get(variable.id)
    const words = quantiles ? ['#' + quantiles.filter(limit => Number(raw) > limit).length] : tokens(raw)
    for (const word of words) {
      const key = index + '/' + word
      vector.set(key, (vector.get(key) ?? 0) + 1)
    }
  })
  return vector
}

function normalize(vector: Map<string, number>) {
  let length = 0
  for (const value of vector.values()) length += value * value
  const norm = Math.sqrt(length)
  if (norm) for (const [term, value] of vector) vector.set(term, value / norm)
}

function vectorFor(row: RecordRow, model: PredictionModel) {
  const vector = featureCounts(row, model)
  for (const [term, value] of vector) {
    const idf = model.vocab.get(term)
    if (!idf) vector.delete(term)
    else if (model.method === 'centroid') vector.set(term, (1 + Math.log(value)) * idf)
  }
  if (model.method === 'centroid') normalize(vector)
  return vector
}

function fit(train: Observation[], { features, method }: PredictConfig) {
  const cuts = new Map<string, number[]>()
  for (const v of features.filter(v => v.type === 'number')) {
    const values = train.map(item => fieldValue(item.row, v)).filter(Boolean).map(Number).sort((a, b) => a - b)
    if (values.length) cuts.set(v.id, [...new Set([.25, .5, .75].map(q => values[Math.floor(q * (values.length - 1))]))])
    else cuts.set(v.id, [])
  }
  const frequencies = new Map<string, number>()
  const labels = new Map<string, number>()
  for (const { row, label } of train) {
    labels.set(label, (labels.get(label) ?? 0) + 1)
    for (const term of featureCounts(row, { features, cuts }).keys()) frequencies.set(term, (frequencies.get(term) ?? 0) + 1)
    if (frequencies.size > 500_000) throw new Error('词表过大，请减少特征列或缩小样本范围。')
  }
  const vocab = new Map([...frequencies].sort((a, b) => b[1] - a[1]).slice(0, 20_000)
    .map(([key, df]) => [key, Math.log((1 + train.length) / (1 + df)) + 1]))
  if (!vocab.size) throw new Error('训练集未提取到可用特征。')
  const model: PredictionModel = { features, method, cuts, vocab, classes: [...labels].sort((a, b) => b[1] - a[1])
    .map(([label, support]) => ({ label, support, weights: new Map(), base: 0 })) }
  for (const { row, label } of train) {
    const { weights } = model.classes.find(entry => entry.label === label)!
    for (const [term, count] of vectorFor(row, model)) weights.set(term, (weights.get(term) ?? 0) + count)
  }
  for (const entry of model.classes) {
    if (method === 'centroid') normalize(entry.weights)
    else {
      let denominator = vocab.size
      for (const count of entry.weights.values()) denominator += count
      entry.base = -Math.log(denominator)
      for (const [term, count] of entry.weights) entry.weights.set(term, Math.log1p(count) + entry.base)
    }
  }
  return model
}

export function predict(model: PredictionModel, row: RecordRow) {
  const vector = vectorFor(row, model)
  const total = model.classes.reduce((n, item) => n + item.support, 0)
  const ranking = model.classes.map(({ label, support, weights, base }) => {
    let score = model.method === 'bayes' ? Math.log(support / total) : 0
    for (const [term, value] of vector) score += value * (weights.get(term) ?? base)
    return { label, score }
  }).sort((a, b) => b.score - a.score)
  return { predicted: ranking[0].label, matched: vector.size, ranking }
}

export function evaluatePrediction(rows: RecordRow[], config: PredictConfig): PredictionResult {
  const { items, excluded } = observations(rows, config)
  const { train, test } = split(items, config)
  const model = fit(train, config)
  const key = (item: Observation) => JSON.stringify(config.features.map(v => fieldValue(item.row, v)))
  const seen = new Set(train.map(key))
  const repeated = test.filter(item => seen.has(key(item))).length
  const labels = model.classes.map(entry => entry.label)
  const majority = labels[0]
  const confusion = labels.map(() => labels.map(() => 0))
  const predictions = test.map(({ row, label }) => {
    const { predicted, matched } = predict(model, row)
    confusion[labels.indexOf(label)][labels.indexOf(predicted)]++
    return { sourceRow: row.row, actual: label, predicted, matched }
  }).sort((a, b) => a.sourceRow - b.sourceRow)
  const scores = labels.map((label, i) => {
    const correct = confusion[i][i]
    const n = confusion[i].reduce((sum, count) => sum + count, 0)
    const guesses = confusion.reduce((sum, row) => sum + row[i], 0)
    return { label, n, precision: correct / (guesses || 1), recall: correct / (n || 1), f1: 2 * correct / (n + guesses || 1) }
  })
  return {
    trainingRows: train.map(item => item.row.row).sort((a, b) => a - b), predictions, model, excluded, scores, confusion, majority, repeated,
    accuracy: predictions.filter(row => row.actual === row.predicted).length / test.length,
    baseline: predictions.filter(row => row.actual === majority).length / test.length,
    macroF1: scores.reduce((s, item) => s + item.f1, 0) / scores.length,
  }
}
