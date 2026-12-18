import Papa from 'papaparse'
import { makeId } from '../research'
import { agreement, type Labels } from './annotation'
import { pairHeaders, parsePairs, type PairSetup } from './pair-data'
import type { Track } from './topics'

export const sourceHeadings = {
  predict: ['案件编号', '待编码主文', '基线预测', '改进预测', '消融预测', '分层', '同源组'],
  search: ['查询编号', '查询文本', '文档编号', '候选片段', '基线名次', '改进名次', '消融名次', '分层', '同源组'],
  contract: ['任务编号', '交易需求', '适用约束', '基线稿', '改进稿', '消融稿', '分层', '同源组'],
}
export const blindGuide = {
  predict: '每案一行。编码员只看去标识主文，独立给出结果类别。工作台保留 A、B 和可选 C 的预测，按案件配对。',
  search: '每个查询与候选文档一行。合并各系统候选并去重，名次从 1 连续填写，未命中留空。可加入不在任何排名中的文档。审阅者按 0–3 级判断相关性。',
  contract: '每份交易一行。适用约束以 | 分开，所有版本共用同一清单。工作台打乱各稿件与约束的顺序，逐条评为“满足”或“违反”。',
}
export type ReviewSummary = { items: number; agreement: number; kappa: number | null; conflicts: number; units: number }
export const reviewFields = ['盲审码', '任务说明', '待评材料', '判定', '证据位置或说明']
const resolveFields = ['复核码', '任务说明', '待评材料', '初评甲', '初评乙', '复核结论', '复核依据']
type Prompt = { instruction: string; material: string }
type Unit = { id: string; slice: string; group: string; arm: string[]; items: number[]; docs: string[] }
type Packet = { version: 1; track: Track; raw: string; codes: string[][] }
export type BlindStudy = { packet: Packet; questions: Prompt[]; units: Unit[] }
type Decision = { value: string; note: string }
export type Ratings = { values: Decision[] }
const normalize = (s: string) => s.replace(/\r\n?/gu, '\n').trim()
function table(input: string, headings: string[], maximum: number) {
  if (!input.trim() || input.length > maximum) throw new Error('文件为空或内容过长，请按提示拆分后重试。')
  const text = input.replace(/^\uFEFF/u, '').trimStart()
  const delimiter = text.split(/\r?\n/u, 1)[0].includes('\t') ? '\t' : ','
  const parsed = Papa.parse<string[]>(text, { delimiter, skipEmptyLines: 'greedy' })
  const [head, ...rows] = parsed.data
  if (parsed.errors.length || !head || head.length !== headings.length || head.some((cell, i) => cell.trim() !== headings[i])) {
    throw new Error('表头或引号与工作台模板不符。请保留原表头与列顺序。')
  }
  if (!rows.length || rows.length > 10000) throw new Error('请提供 1 至 10,000 条审阅记录。')
  return rows.map((row, i) => {
    if (row.length > headings.length) throw new Error('第 ' + (i + 1) + ' 条记录超出标题列范围。')
    return headings.map((_, j) => normalize(row[j] ?? ''))
  })
}

function build(track: Track, raw: string) {
  const rows = table(raw, sourceHeadings[track], 4_000_000)
  const questions: Prompt[] = []
  const groups = new Map<string, Unit>()
  const cIndex = { predict: 4, search: 6, contract: 5 }[track]
  const arms = rows.some(row => row[cIndex]) ? 3 : 2
  const grouped = rows.some(row => row.at(-1))
  const seen = new Set<string>()
  const rankings = new Map<string, Map<number, string>[]>()
  let volume = 0
  function add(unit: Unit, instruction: string, material: string) {
    volume += instruction.length + material.length
    if (questions.length >= 10000 || volume > 6_000_000 || material.length > 32000 || instruction.length > 32000) {
      throw new Error('展开后超过 10,000 项、600 万字符或单元格 32,000 字符，请拆分审阅批次。')
    }
    unit.items.push(questions.length)
    questions.push({ instruction, material })
  }
  rows.forEach((row, index) => {
    const [id, text] = row, slice = row.at(-2)!, group = row.at(-1)!
    const prefix = '第 ' + (index + 1) + ' 条记录。'
    if (!id || !text || id.length > 150 || slice.length > 150 || group.length > 150 || grouped && !group) {
      throw new Error(prefix + '请核对脱敏编号、材料、分层和同源组。')
    }
    let unit = groups.get(id)
    if (!unit) {
      unit = { id, slice, group, arm: [], items: [], docs: [] }
      groups.set(id, unit)
    } else if (track !== 'search') throw new Error(prefix + '独立单位编号重复。')
    if (track === 'search') {
      const [, , doc, content] = row
      const key = JSON.stringify([id, doc])
      if (unit.group !== group || unit.slice !== slice || unit.items.length && questions[unit.items[0]].instruction !== text) {
        throw new Error(prefix + '同一查询的文本、分层与同源组应当一致。')
      }
      if (!doc || !content || /[|=\r\n\t]/u.test(doc) || doc === '-' || seen.has(key)) throw new Error(prefix + '候选编号、片段有误或文档重复。')
      seen.add(key)
      if (!rankings.has(id)) rankings.set(id, Array.from({ length: arms }, () => new Map<number, string>()))
      rankings.get(id)!.forEach((ranks, arm) => {
        const value = row[4 + arm]
        if (!value) return
        if (!/^[1-9]\d{0,4}$/u.test(value) || ranks.has(+value)) throw new Error(prefix + '每个系统的名次应为不重复的正整数。')
        ranks.set(+value, doc)
      })
      unit.docs.push(doc)
      add(unit, text, content)
    } else {
      const offset = track === 'predict' ? 2 : 3
      unit.arm = row.slice(offset, offset + arms)
      if (unit.arm.some(v => !v)) throw new Error(prefix + '基线、改进结果必填，消融结果需全部填入或全部留空。')
      if (track === 'predict') {
        if (unit.arm.some(v => v.length > 100)) throw new Error(prefix + '预测标签不得超过 100 字。')
        add(unit, '按编码手册填写单一类别', text)
      } else {
        const clauses = row[2].split('|').map(normalize)
        if (clauses.some(v => !v) || new Set(clauses).size !== clauses.length || clauses.length > 100) {
          throw new Error(prefix + '每项交易须提供 1 到 100 条不重复、非空的约束。')
        }
        for (const document of unit.arm) for (const clause of clauses) add(unit, text + '\n核验事项　' + clause, document)
      }
    }
  })
  const units = [...groups.values()]
  if (units.length < 2) throw new Error('至少需要两个独立评价单位。')
  if (track === 'search') for (const unit of units) {
    unit.arm = rankings.get(unit.id)!.map(ranks => {
      const ordered = Array.from({ length: ranks.size }, (_, i) => ranks.get(i + 1))
      if (ordered.some(v => !v)) throw new Error('名次有跳号，请为每个查询的每套排序从 1 连续编号。')
      return ordered.join('|') || '-'
    })
  }
  return { questions, units }
}

export function createBlindStudy(track: Track, raw: string): BlindStudy {
  const data = build(track, raw)
  // Independent random codes per reviewer. Sorting these random IDs randomizes presentation.
  const codes = Array.from({ length: 3 }, () => data.questions.map(() => 'R' + makeId()))
  return { ...data, packet: { version: 1, track, raw, codes } }
}

export function restoreBlindStudy(input: string, track: Track): BlindStudy {
  if (input.length > 24_000_000) throw new Error('主持文件太大。')
  let packet: Packet
  try { packet = JSON.parse(input) } catch { throw new Error('无法读取主持文件。') }
  if (packet?.version !== 1 || packet.track !== track || typeof packet.raw !== 'string' ||
    !Array.isArray(packet.codes) || packet.codes.length !== 3) throw new Error('请载入同一研究方向的工作台主持文件。')
  const data = build(track, packet.raw)
  if (packet.codes.some(set => !Array.isArray(set) || set.length !== data.questions.length ||
    set.some(id => typeof id !== 'string' || !/^R[0-9a-f]{32}$/u.test(id))) ||
    new Set(packet.codes.flat()).size !== 3 * data.questions.length) throw new Error('主持文件中的盲审码不完整或重复。')
  return { ...data, packet }
}

const sortRows = (a: string[], b: string[]) => a[0].localeCompare(b[0])
export function reviewForm(study: BlindStudy, reviewer: 0 | 1) {
  const codes = study.packet.codes[reviewer]
  return [reviewFields, ...study.questions.map((q, i) => [codes[i], q.instruction, q.material, '', '']).sort(sortRows)]
}

function validateValue(value: string, track: Track) {
  if (!value || value.length > 100) throw new Error('判定不能为空且不得超过 100 字。')
  if (track === 'search' && !/^[0-3]$/u.test(value)) throw new Error('相关性须为 0、1、2 或 3。')
  if (track === 'contract' && value !== '满足' && value !== '违反') throw new Error('请逐项填写“满足”或“违反”。')
}
function matches(observed: string, original: string) {
  return observed === original || /^[=+\-@\t\r]/u.test(original) && observed === "'" + original
}

function readForm(study: BlindStudy, reviewer: number, raw: string, disputes?: Map<number, string[]>): Ratings {
  const rows = table(raw, disputes ? resolveFields : reviewFields, 18_000_000)
  const codes = new Map(study.packet.codes[reviewer].map((code, i) => [code, i]))
  const values: Decision[] = []
  rows.forEach((row, n) => {
    try {
      const index = codes.get(row[0])
      if (index === undefined || disputes && !disputes.has(index)) throw new Error('盲审码不属于这份评审表，请核对批次与评审者。')
      if (values[index]) throw new Error('盲审码重复。')
      const item = study.questions[index]
      if (!matches(row[1], item.instruction) || !matches(row[2], item.material)) throw new Error('审阅材料与盲审码不匹配，可能有错行或改动。')
      if (disputes && disputes.get(index)!.some((v, j) => !matches(row[3 + j], v))) throw new Error('初评内容已变化，请重新下载分歧表。')
      const [value, note] = row.slice(-2)
      validateValue(value, study.packet.track)
      if (disputes && !note) throw new Error('复核依据不能为空。')
      if (note.length > 2000) throw new Error('单条说明请控制在 2,000 字以内。')
      values[index] = { value, note }
    } catch (error) {
      throw new Error('第 ' + (n + 1) + ' 条记录。' + (error instanceof Error ? error.message : '评审格式错误。'))
    }
  })
  if (rows.length !== (disputes?.size ?? codes.size)) throw new Error('缺少部分评审记录，请补齐每条盲审码。')
  return { values }
}

export function acceptRatings(study: BlindStudy, index: 0 | 1, text: string) {
  return readForm(study, index, text)
}

export function reconcile(study: BlindStudy, a: Ratings, b: Ratings) {
  const disputes = new Map<number, string[]>()
  const labels: Labels = {}
  const rows = study.questions.map((_, i) => {
    const first = a.values[i].value, second = b.values[i].value
    labels[i] = { first, second }
    if (first !== second) disputes.set(i, [first, second])
    return { row: i, values: {} }
  })
  const stats = agreement(rows, labels)
  const summary: ReviewSummary = { items: rows.length, units: study.units.length, conflicts: disputes.size,
    agreement: stats.observed!, kappa: stats.kappa }
  const form = [resolveFields, ...[...disputes].map(([i, values]) => [study.packet.codes[2][i],
    study.questions[i].instruction, study.questions[i].material, ...values, '', '']).sort(sortRows)]
  return { summary, form, disputes, a, b }
}

export type CrossCheck = ReturnType<typeof reconcile>
export function adjudicate(study: BlindStudy, review: CrossCheck, input: string) {
  return readForm(study, 2, input, review.disputes)
}

export function reviewedPairs(study: BlindStudy, setup: PairSetup, review: CrossCheck, resolution?: Ratings) {
  if (study.packet.track !== setup.track) throw new Error('研究方向已变化。')
  const grade = (index: number) => {
    if (review.disputes.has(index)) {
      if (!resolution?.values[index]) throw new Error('须先复核所有分歧。')
      return resolution.values[index].value
    }
    return review.a.values[index].value
  }
  const rows = study.units.map(unit => {
    const { id, arm, slice, group, docs, items } = unit
    const labels = items.map(grade)
    let gold = labels[0], outputs = arm
    if (setup.track === 'search') gold = docs.map((doc, i) => doc + '=' + labels[i]).join('|')
    if (setup.track === 'contract') {
      const total = labels.length / arm.length
      gold = String(total)
      const target = setup.metric === 'violation' ? '违反' : '满足'
      outputs = arm.map((_, j) => String(labels.slice(j * total, (j + 1) * total).filter(v => v === target).length))
    }
    return [id, gold, outputs[0], outputs[1], outputs[2] || '', slice, group]
  })
  const input = Papa.unparse([pairHeaders[setup.track], ...rows], { delimiter: '\t', newline: '\n' })
  parsePairs(input, setup)
  return input
}

export function reviewNote(item: ReviewSummary) {
  return '双人独立编码　共 ' + item.units + ' 个配对单位、' + item.items + ' 项判断。复核前一致率 ' +
    (100 * item.agreement).toFixed(2) + '%，未加权 Cohen κ 为 ' + (item.kappa?.toFixed(3) ?? '未定义') +
    '。分歧 ' + item.conflicts + ' 项，已逐项复核。'
}
