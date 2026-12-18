import { answerBlocks, answerText } from './ai-answer'
import type { Result } from './research'

export type PairedFacts = { n: number; clusters: number; gain: number; interval: [number, number] | null }
const clean = (s: string) => answerText(s).normalize('NFKC').replace(/[−–]/gu, '-').replace(/\s+/gu, '')
const label = (s: string) => clean(s).replace(/^[「“]|[」”]$/gu, '')
const short = (s: string) => label(s).replace(/\([^()]+\)$/u, '')

// Compare at the displayed resolution, including scientific notation, without
// treating an interval, a threshold or an inequality as a point estimate.
export function inconsistent(token: string, expected: unknown) {
  const raw = clean(token)
  const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:e([+-]?\d{1,3}))?(%)?$/iu.exec(raw)
  if (!match) return false
  if (typeof expected !== 'number' || !Number.isFinite(expected)) return true
  const digits = match[1].split('.')[1]?.length ?? 0
  const factor = Number(match[2] ?? 0) - (match[3] ? 2 : 0)
  const value = Number(match[1]) * 10 ** factor
  if (!Number.isFinite(value)) return true
  return Math.abs(value - expected) > .5 * 10 ** (factor - digits) + Math.abs(expected) * Number.EPSILON * 8
}

export function regressionDiscrepancy(answer: string, result: Result) {
  if (result.settings.method !== 'linear' || result.detail.kind !== 'statistical') return
  const tables = result.detail.tables
  const fit = tables.find(t => t.title === '模型摘要')?.rows[0]
  const estimates = tables.find(t => t.title === '回归系数')?.rows
  const hc3 = tables.find(t => t.title === 'HC3 稳健推断')?.rows
  if (!fit || !estimates) return
  const suppressed = result.included.length < 5
  const unavailable = '有效记录不足 5 条，模型只收到样本量。请删除未经核对的具体估计值。'
  for (const block of answerBlocks(answer)) {
    if (block.kind === 'code') continue
    if (block.kind !== 'table') {
      const text = clean('items' in block ? block.items.join('\n') : block.text)
      for (const m of text.matchAll(/(?:^|[，,。;；:(])((?:调整后(?:的)?|调整|adj\.?)?)r(?:\^?2|平方)(?:为|是|=|:|约为|≈)([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?)(?![\d.eE])/giu)) {
        if (suppressed) return unavailable
        if (inconsistent(m[2], fit[m[1] ? 2 : 1])) return '回答中的 R² 与本机模型摘要不符。请区分 R² 和调整 R²。'
      }
      continue
    }
    const headers = block.columns.map(clean)
    const name = headers.findIndex(h => /^(?:变量|变量名|解释变量|自变量|参数|项|term|predictor)$/iu.test(h))
    if (name < 0) continue
    for (const cells of block.rows) {
      const field = label(cells[name])
      const exact = estimates.flatMap(([s], i) => label(String(s)) === field ? [i] : [])
      const indexes = exact.length ? exact : estimates.flatMap(([s], i) => short(String(s)) === field ? [i] : [])
      if (indexes.length !== 1) continue
      const i = indexes[0]
      for (const [col, h] of headers.entries()) {
        const isRobust = /^(?:hc3(?:稳健)?(?:标准误|se)|(?:稳健)?(?:标准误|se)\(hc3\))$/iu.test(h)
        const isClassical = /^(?:常规|普通|传统|ols)(?:标准误|se)$/iu.test(h)
        const isB = /^(?:B|回归系数|非标准化系数(?:B)?|系数B|估计系数|estimate)$/iu.test(h)
        if (!isRobust && !isClassical && !isB) continue
        const expected = isRobust ? hc3?.[i]?.[2] : estimates[i]?.[isClassical ? 2 : 1]
        if (suppressed && inconsistent(cells[col], undefined)) return unavailable
        if (inconsistent(cells[col], expected)) return isRobust && expected == null ?
          '本机未能估计该项 HC3 标准误。请说明估计限制，移除无依据的数值。' :
          '回归表中的' + (isB ? '系数 B' : isRobust ? 'HC3 标准误' : '常规标准误') + '与本机结果不符。请按原始变量单位逐行核对。'
      }
    }
  }
}

export function pairedDiscrepancy(answer: string, facts: PairedFacts) {
  const limited = facts.n < 5 || facts.clusters < 5
  const unsupported = '配对数据或独立组过少，工具仅返回数量。请移除未经核对的增益与区间判断。'
  for (const block of answerBlocks(answer)) {
    if (block.kind === 'code' || block.kind === 'table') continue
    const text = clean('items' in block ? block.items.join('\n') : block.text)
    for (const m of text.matchAll(/(?:^|[，,。;；:])(?:本轮|本次|实际|有效)?(?:共配对|配对数(?:为|是|=|:)?|配对)(\d+)(?:个(?:单位|任务|样本)|对|条|份)/gu)) {
      if (Number(m[1]) !== facts.n) return '配对数量与本机结果不一致。本轮使用 ' + facts.n + ' 个配对单位。'
    }
    for (const m of text.matchAll(/(?:^|[，,。;；:])(?:本轮|本次|总体|主指标|改善方向|按改善方向计的)?增益(?:约为|为|是|=|:|≈)([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:个?百分点|分(?:[，,。;；(]|$))/gu)) {
      if (limited) return unsupported
      if (inconsistent(m[1], facts.gain * 100)) return '回答中的增益与本机配对评估不一致。请核对百分制、指标方向和正负号。'
    }
    for (const m of text.matchAll(/(?:^|[，,。;；:])(?:主指标|总体)?(?:增益(?:的)?)?(?:95%)(?:置信)?区间(不包含|不含|排除|包含|覆盖|跨过|跨越|含)(?:零|0)(?![.\d])/gu)) {
      if (limited) return unsupported
      if (!facts.interval) return '本轮没有可用的配对区间，请移除区间判断。'
      const includes = facts.interval[0] <= 0 && facts.interval[1] >= 0
      if (includes === /^(?:不|排除)/u.test(m[1])) return '对增益区间是否包含零的判断与本机结果不一致，请核对区间上下限。'
    }
  }
}
