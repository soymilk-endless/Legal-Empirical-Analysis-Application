import type { AiTurn } from './ai-conversations'
import type { DocumentRequest } from './assistant-document-intent'
import type { AgentRun } from './agent-types'
import type { Result, Variable } from './research'
import type { ReportBlock } from './empirical-report'
import { crossConclusion } from './crosstab-summary'
import { splitWideReportTable } from './report-layout'
import { analysisSections, reviewSection } from './assistant-sections'
import { objective, relevantResults } from './agent-purpose'
import type { EvidenceSection } from './assistant-tables'

export type PaperEvidence = { run: AgentRun; results: Result[]; selected?: Pick<Variable,'id'|'type'>[] }
const paragraph = (text: string, note = false): ReportBlock => ({ kind: 'paragraph', text, note })
const heading = (text: string): ReportBlock => ({ kind: 'heading', level: 1, text })

function sampleSource(run: AgentRun, limited: boolean) {
  const source = run.dataSource
  const location = !limited && source?.name ? '数据来自「' + source.name + '」。' : ''
  const filters = source?.filters ?? []
  const scope = filters.length ? (limited ? '按 ' + filters.length + ' 条样本规则筛选后，' :
    '按「' + filters.join('、') + '」筛选后，') : ''
  return location + scope + '选定样本共 ' + run.sample + ' 条' + (source?.unit ? '，统计单位为' + source.unit : '') + '。'
}

function numberTables(sections: EvidenceSection[], blocks: ReportBlock[], brief: boolean) {
  let index = 0
  // One number, one discussion and one denominator for a logical table,
  // even when a very wide matrix requires several panels on the page.
  const seen = new Set<string>()
  for (const section of sections) {
    const entries = section.entries.filter(entry => {
      const key = JSON.stringify(entry.table)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (!entries.length) continue
    if (sections.length > 1) {
      blocks.push(heading(section.title))
      if (!brief && section.lead && !blocks.some(b => b.kind === 'paragraph' && b.text.includes(section.lead)) &&
        !entries.some(e => e.reading === section.lead)) blocks.push(paragraph(section.lead))
    }
    for (const { table, reading, note } of entries) {
      const id = '表 ' + ++index
      const ordered = { ...table, title: id + '　' + table.title }
      const parts = table.columns.length === 7 && (table.columns[6] === '均值 95% 置信区间' || table.columns[1] === '有效数' || table.columns[2] === '有效数') ? [ordered] :
        splitWideReportTable(ordered, table.columns[1] === '分母' ? 2 : 1)
      for (const part of parts) blocks.push({ kind: 'table', table: part })
      if (note && (!brief || section.title === '缺失值处理')) blocks.push(paragraph('注　' + note, true))
      if (reading && !blocks.some(b => b.kind === 'paragraph' && b.text.endsWith(reading))) blocks.push(paragraph(id + '显示，' + reading))
    }
  }
}

export function composePaper(evidence: PaperEvidence, request: Pick<DocumentRequest,'limited'|'brief'|'requireTable'>) {
  const { run } = evidence
  const selected = evidence.selected ?? run.assistant?.fields
  if (run.status !== 'completed') return
  if (run.resultIds.length !== evidence.results.length) throw new Error('本次分析的部分结果已移除，请重新运行后再生成报告。')
  const purpose = objective(run.goal,selected)
  const results = relevantResults(evidence.results,purpose)
  const reviews = (run.reviews ?? []).filter(review => {
    if (review.title === '缺失值处理') return true
    if (!results.length) return true
    if (review.title === '样本变化') return /样本|追踪|排除|筛选过程|流失/u.test(purpose.text)
    if (review.title === '字段质量') return /质量|缺失|概况|概览|空白|有效值/u.test(purpose.text)
    return true
  })
  const analysis = analysisSections(results,purpose.text)
  const checks = reviews.map(reviewSection)
  const sections = [...checks, ...analysis]
  const charts = purpose.noChart || !purpose.chart && !purpose.overview && sections.length && !/比较|分布|差异|关系/u.test(purpose.text) ? [] : run.charts
  if (!sections.length && !charts.length) throw new Error('尚无与本次问题相符的计算结果，请补充要分析的字段或指标。')
  if (request.requireTable && !purpose.noTable && !sections.some(s => s.entries.length)) {
    throw new Error('本次只有图形。请说明三线表要列出哪些指标。')
  }
  const blocks: ReportBlock[] = []
  const label = run.synthetic || results.some(r => r.synthetic) ? '本报告使用模拟数据。' : ''
  const primary = analysis[0] ?? checks[0]
  const title = analysis.length > 1 ? (purpose.overview ? '样本概况与变量分布' : '研究问题与实证结果') :
    primary ? primary.title + (!analysis.length ? '报告' : '') : charts[0].title
  const unique = [...new Set(results.filter(r => r.settings.method !== 'missing').map(r => r.included.length))]
  const same = unique.length === 1 && results.length && results.every(r => r.included.length === results[0].included.length &&
    r.included.every((v,i) => v.sourceRow === results[0].included[i].sourceRow))
  let sample = sampleSource(run,request.limited)
  if (same) {
    const first = results[0]
    sample += '分析纳入 ' + first.included.length + ' 条有效记录' +
      (first.missing ? '，排除 ' + first.missing + ' 条缺失或无效记录' : '') + '。'
  } else if (results.length > 1) sample += '各项分析按所需字段分别确定有效样本。'
  if (run.preparation?.changes.length && results.length) sample += '以下分析使用填补后的副本。'
  if (!request.brief && results.length === 1) {
    const method = results[0].settings.method
    if (method === 'welch') sample += '两组均值采用双侧 Welch t 检验比较，允许组间方差不同。'
    if (method === 'linear') sample += '采用普通最小二乘法估计回归系数。'
    if (method === 'logistic') sample += '采用二元 Logistic 回归估计事件优势比。'
  }
  if (primary) {
    const lead = primary.lead.replace(/^所选样本共 \d+ 条。/u,'')
    blocks.push(heading('主要发现'), paragraph(label + lead))
    if (!purpose.noTable && !request.brief) blocks.push(heading('样本与方法'))
    blocks.push(paragraph(sample))
    if (purpose.noTable) {
      for (const section of sections) {
        if (section !== primary) blocks.push(paragraph(section.lead))
        for (const entry of section.entries) if (entry.reading !== section.lead) blocks.push(paragraph(entry.reading))
      }
    } else numberTables(sections,blocks,request.brief)
  } else blocks.push(paragraph(label + sample))
  for (const [index, chart] of charts.entries()) {
    blocks.push({ kind: 'chart', chart, caption: '图 ' + (index+1) + '　' + chart.title + '（有效记录 ' + chart.included + ' 条）' })
  }
  if (results.length === 1 && !request.brief && !purpose.noTable) {
    const conclusion = crossConclusion(results[0],run.goal)
    if (conclusion) blocks.push(heading('结论与适用范围'),paragraph(conclusion))
  }
  if (results.length === 1 && results[0].settings.method === 'grouped' && !request.brief && !purpose.noTable) {
    const [outcome,group] = results[0].variableNames
    const hasIntervals = analysis[0].entries[0].table.columns.some(c => c.includes('置信区间'))
    blocks.push(paragraph('按' + group + '观察到的' + outcome + '差异限于本样本。' +
      (hasIntervals ? '各组均值的置信区间不能直接用于判断组间差异是否显著。' : ''), true))
  }
  return { title,blocks }
}

export function focusedPaper(turn: AiTurn, request: DocumentRequest, evidence?: PaperEvidence) {
  if (!evidence || !turn.task?.binding || turn.task.status !== 'completed') return
  return composePaper(evidence, request)
}
