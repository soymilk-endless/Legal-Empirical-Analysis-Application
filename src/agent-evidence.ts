import { crosstabNote } from './crosstab-summary'
import { cardKinds, knowledgeCatalog, normalizeKnowledge, readKnowledgeEdits } from './knowledge-cards'
import { type KnowledgeModule, subjectNames, subjectOf } from './knowledge-subjects'
import { reportCell } from './empirical-report'
import { answerBlocks, answerText } from './ai-answer'
import { methodName, percentage, type Result } from './research'

export type AgentCitation = { key: string; subject: KnowledgeModule; title: string; source: string; summary: string; note: string }

const plain = (s: string) => normalizeKnowledge(s).replace(/[\s，。？、：,?!()]/gu, '')
let catalog: ReturnType<typeof knowledgeCatalog>['cards'] | undefined

// Only bundled material is available to the model. In particular, a user-edited
// version of a built-in card must never be transmitted as public knowledge.
export function findAgentReferences(input: string): AgentCitation[] {
  const q = plain(input.slice(0, 500)).replace(/^(请问|请|帮我|解释一下|什么是|查阅|查找|查询|解释|检索|知识卡片)+/u, '')
    .replace(/(的定义|是什么|的含义|的区别|怎么理解|知识卡片)$/u, '')
  if (q.length < 2) return []
  const edits = readKnowledgeEdits()
  const hidden = new Set([...(edits.hidden ?? []), ...edits.cards.map(card => card.key)])
  catalog ??= knowledgeCatalog({ cards: [], links: [] }).cards
  const ranked = catalog.flatMap(card => {
    if (hidden.has(card.key)) return []
    const label = plain(card.label)
    const title = plain(card.titleSearch)
    const key = card.key.split(':')[1]
    const aliases = card.titleSearch.split(/[,\s、;；|/]/u).map(plain)
    const match = [label, ...aliases].filter(part => part.length >= 2 && q.includes(part)).sort((a,b) => b.length - a.length)[0]
    const score = q === label || q === key?.toLowerCase() ? 200 : match ? 120 + Math.min(40, match.length)
      : title.includes(q) ? 90 : plain(card.summary).includes(q) ? 40 : 0
    return score ? [{ card, score }] : []
  })
  return ranked.sort((a,b) => b.score - a.score).slice(0, 4).map(({ card }) => ({
    key: card.key, subject: subjectOf(card), title: card.label, source: subjectNames[subjectOf(card)] + ' · ' + cardKinds[card.kind],
    summary: card.summary.slice(0, 480),
    note: (card.kind === 'concept' ? card.practice : card.kind === 'method' ? card.reading : card.use).slice(0, 360),
  }))
}

// Evidence is rendered locally; this string can include real category labels.
// Model requests use a separate, reduced representation.
export type GroupFact = { alias: string; count: number; mean?: number }

// Only compare explicitly labelled cells. Group sizes differ legitimately
// from the overall N. Rounding is evaluated at the precision shown by the model.
export function groupedDiscrepancy(answer: string, expected: GroupFact[], variable: string) {
  if (!expected.length) return
  const byAlias = new Map(expected.map(f => [f.alias, f]))
  const clean = (cell: string) => answerText(cell).replace(/\s/gu, '')
  for (const block of answerBlocks(answer)) {
    if (block.kind !== 'table') continue
    const headers = block.columns.map(clean)
    const count = headers.findIndex((h, i) => i > 0 && /^(?:N|(?:有效)?样本[量数]|有效数)(?:[(（]N[)）])?$/iu.test(h))
    const mean = headers.findIndex((h, i) => i > 0 && (/^(?:均值|平均值|mean)$/iu.test(h) ||
      variable.includes('天') && /^(?:均值|平均值)[(（]天[)）]$/u.test(h)))
    for (const row of block.rows) {
      const fact = byAlias.get(clean(row[0]))
      if (!fact) continue
      const size = count >= 0 ? clean(row[count]).replace(/[,，]/gu, '') : ''
      if (/^\d+$/u.test(size) && +size !== fact.count) {
        return fact.alias + '的样本量与本机记录不符，该组有效样本量为 ' + fact.count + '。'
      }
      const value = mean >= 0 ? clean(row[mean]).replace(/[,，]/gu, '') : ''
      if (fact.mean === undefined || !/^-?\d+(?:\.\d+)?$/u.test(value)) continue
      const precision = value.split('.')[1]?.length ?? 0
      if (Math.abs(+value - fact.mean) > .5 * 10 ** -precision + Math.abs(fact.mean) * Number.EPSILON * 4) {
        return fact.alias + '的均值与本机记录不符，该组均值为 ' + reportCell(fact.mean) + '。'
      }
    }
  }
}

export function resultFinding(result: Result, groups: GroupFact[] = []) {
  const { detail, included, variableNames, settings } = result
  const label = methodName(settings.method) + ' · ' + variableNames.slice(0, 3).join(' × ')
  const n = included.length
  const base = '纳入 ' + n + ' / ' + result.eligible + ' 条'
  let finding = ''
  if (detail.kind === 'crosstab') {
    finding = detail.series.length + ' 组，' + detail.levels.length + ' 个结果类别。' + crosstabNote(detail)
  } else if (detail.kind === 'statistical') {
    const first = detail.tables[0]
    const row = first?.rows[0]
    if (settings.method === 'linear' && row) {
      const conventional = detail.tables.find(t => t.title === '回归系数')
      const robust = detail.tables.find(t => t.title === 'HC3 稳健推断')
      const leverage = detail.tables.find(t => t.title === '杠杆值诊断')?.rows[0]
      const vif = detail.tables.find(t => t.title === '共线性诊断')
      const slopes = conventional?.rows.slice(1, 4).map((r, i) => {
        const hc3 = robust?.rows[i + 1]
        const interval = hc3?.[2] != null ? '，HC3 标准误 ' + reportCell(hc3[2]) + '，95% 区间 [' +
          reportCell(hc3[5]) + ', ' + reportCell(hc3[6]) + ']' : ''
        return '「' + String(r[0]).slice(0, 36) + '」B = ' + reportCell(r[1]) + '，常规标准误 ' + reportCell(r[2]) + interval
      }) ?? []
      const unavailable = detail.notes.find(note => /接近数值精度|无法估计 HC3|个别系数/u.test(note))
      finding = ['因变量为「' + variableNames[0] + '」，R² = ' + reportCell(row[1]) + '，调整 R² = ' + reportCell(row[2]),
        ...slopes, conventional && conventional.rows.length > 4 ? '其余系数见回归表' : '',
        vif && '最大 VIF ' + reportCell(Math.max(...vif.rows.map(v => Number(v[1])))),
        leverage && '杠杆值超过参考线 ' + leverage[2] + ' 条', unavailable || '系数描述控制其他变量后的关联'].filter(Boolean).join('。')
    } else if (settings.method === 'logistic' && row) {
      const effects = detail.tables.find(t => t.title === '回归系数')?.rows.slice(1, 4).map(r =>
        '「' + String(r[0]).slice(0, 36) + '」OR = ' + reportCell(r[5]) + '，95% 区间 [' +
        reportCell(r[6]) + ', ' + reportCell(r[7]) + ']') ?? []
      finding = ['预测事件为「' + String(row[1]).slice(0, 65) + '」，共 ' + row[2] + ' 条，参照组 ' + (n - Number(row[2])) + ' 条',
        '似然比检验 p = ' + reportCell(row[7]), ...effects, 'OR 表示其余变量不变时，解释变量增加一个单位对应的事件优势比'].join('。')
    } else if ((settings.method === 'oneSample' || settings.method === 'paired') && detail.tables[1]?.rows[0]) {
      const values = detail.tables[1].rows[0]
      finding = detail.tables[1].title + '为 ' + reportCell(values[0]) + '，t(' + reportCell(values[3]) + ') = ' +
        reportCell(values[2]) + '，双侧 p = ' + reportCell(values[4]) + '，95% 区间 [' + reportCell(values[5]) + ', ' + reportCell(values[6]) + ']'
    } else if (settings.method === 'matrix' && row) {
      finding = '共 ' + first.rows.length + ' 个变量，全部相关系数使用同一组完整记录。各项系数及双侧 p 值见矩阵'
    } else if (settings.method === 'reliability' && row) {
      finding = row[1] + ' 个题项，Cronbach α = ' + reportCell(row[2]) + '。请核对反向题编码'
    } else if (settings.method === 'partial' && row) {
      finding = '控制' + variableNames.slice(2).join('、') + '后，偏相关系数 r = ' + reportCell(row[3]) + '，双侧 p = ' + reportCell(row[4])
    } else if (first?.title === '频数' && row) {
      const top = first.rows.reduce((a, b) => Number(b[1]) > Number(a[1]) ? b : a)
      finding = '共 ' + first.rows.length + ' 类。频数最高的取值之一为「' + String(top[0]).slice(0, 50) +
        '」，' + top[1] + ' 条，占 ' + percentage(Number(top[1]), n)
    } else if (first?.title === '数值描述' && row) {
      finding = '均值 ' + reportCell(row[1]) + '，中位数 ' + reportCell(row[7])
      const normality = detail.tables.find(t => t.title === '正态性诊断')?.rows[0]
      const outliers = detail.tables.find(t => t.title === '四分位距诊断')?.rows[0]
      if (normality) finding += '。Jarque–Bera = ' + reportCell(normality[3]) + '，近似 p = ' + reportCell(normality[5])
      if (outliers) finding += '。四分位距法标记 ' + outliers[3] + ' 条离群记录，仍纳入统计'
    } else if (settings.method === 'missing') {
      const missing = first.rows.filter(r => Number(r[1]) < n)
      const detail = first.rows.slice(0, 4).map(r => '「' + String(r[0]).slice(0, 40) + '」有效 ' + r[1] +
        ' 条，空白 ' + r[2] + ' 条，缺失代码 ' + r[3] + ' 条，无效数值 ' + r[4] + ' 条')
      finding = (first.rows.length > 4 ? first.rows.length + ' 个字段中有 ' + missing.length + ' 个存在缺失或无效值。' : '') +
        detail.join('。')
    } else if (settings.method === 'grouped') {
      finding = first.rows.length + ' 组。' + first.rows.slice(0, 4).map((r, i) =>
        (groups[i]?.alias ?? '') + '「' + String(r[0]).slice(0, 35) + '」均值 ' + reportCell(r[2]) + '（' + r[1] + ' 条）').join('，')
    } else {
      const table = detail.tables.find(t => t.columns.some(c => /(?:^| )p$/u.test(c)))
      if (table?.rows[0]) finding = table.columns.flatMap((c, i) =>
        /(?:^| )p$|^(?:r|ρ|τ-b|χ²|F|R²|Cramér V|均值差|优势比)$/u.test(c) ? [c + ' = ' + reportCell(table.rows[0][i])] : []).join('，')
    }
  }
  return { label, detail: [base, finding].filter(Boolean).join('。').slice(0, 540) }
}
