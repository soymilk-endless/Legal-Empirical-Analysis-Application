import type { AgentChart, AgentRun } from './agent-types'
import { methods } from './analysis-methods'
import { methodName, resultRows } from './research'
import type { AnalysisTable, Cell, Project, Result } from './research'

export const runStatuses: Record<AgentRun['status'], string> = {
  completed: '已完成', partial: '部分完成', stopped: '已停止', failed: '执行失败',
}

export type ReportBlock =
  | { kind: 'heading'; text: string; level: 1 | 2 }
  | { kind: 'paragraph'; text: string; note?: boolean }
  | { kind: 'table'; table: AnalysisTable }
  | { kind: 'chart'; chart: AgentChart; caption: string }

export type EmpiricalReport = { title: string; filename: string; blocks: ReportBlock[] }

const reportNumber = new Intl.NumberFormat('zh-CN', { useGrouping: false, maximumSignificantDigits: 8 })
const reportDateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Shanghai' })

export function reportCell(value: Cell | undefined): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—'
    return value && Math.abs(value) < 0.0001 ? value.toExponential(5) : reportNumber.format(value)
  }
  return value ?? '—'
}

export function splitWideReportTable(table: AnalysisTable): AnalysisTable[] {
  const maxColumns = 6
  if (table.columns.length <= maxColumns) return [table]
  const parts = Math.ceil((table.columns.length - 1) / (maxColumns - 1))
  return Array.from({ length: parts }, (_, index) => {
    const start = 1 + index * (maxColumns - 1)
    const select = <T,>(row: T[]) => [...row.slice(0, 1), ...row.slice(start, start + maxColumns - 1)]
    return { title: `${table.title}（${index + 1}/${parts}）`,
      columns: select(table.columns), rows: table.rows.map(select) }
  })
}

export function buildEmpiricalReport(project: Project, run: AgentRun): EmpiricalReport | undefined {
  const byId = new Map(project.results.map(result => [result.id, result]))
  const results = run.resultIds.flatMap(id => {
    const result = byId.get(id)
    return result?.dataId === run.worksheetId && (result.dataRevision ?? 0) === run.revision ? [result] : []
  })
  if (!results.length && !run.charts.length) return

  const blocks: ReportBlock[] = []
  const heading = (text: string, level: 1 | 2 = 1) => blocks.push({ kind: 'heading', text, level })
  const paragraph = (text: string, note = false) => blocks.push({ kind: 'paragraph', text, note })
  let tableNumber = 0
  const table = (output: AnalysisTable) => {
    tableNumber++
    for (const part of splitWideReportTable(output)) {
      blocks.push({ kind: 'table', table: { ...part, title: `表 ${tableNumber}　${part.title}` } })
    }
  }
  const title = project.name + '实证分析报告'
  const filename = Array.from(project.name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim()).slice(0, 48).join('') || '项目'
  const first = results[0]
  const source = run.dataSource

  paragraph(`任务状态 ${runStatuses[run.status]}　｜　分析时间 ${reportDateTime.format(new Date(run.createdAt))}`, true)
  heading('研究问题')
  paragraph(run.goal)

  heading('数据与样本')
  const filters = source?.filters ?? first?.rules
  const total = source?.population ?? first?.population
  const filterText = filters?.length ? filters.join('、')
    : filters !== undefined || run.scope === 'all' ? '全部记录' : '使用任务中的样本规则'
  const metadata: [string, Cell | undefined][] = [
    ['数据来源', source?.name ?? first?.source],
    ['工作表', `${run.worksheetName}（版本 ${run.revision}）`],
    ['统计单位', source?.unit ?? first?.unit],
    ['原始记录数', total],
    ['筛选后样本数', run.sample],
    ['筛选排除记录数', total === undefined ? undefined : total - run.sample],
    ['样本筛选规则', filterText],
  ]
  table({ title: '数据来源与样本范围', columns: ['项目', '记录'], rows: metadata.map(([label, value]) =>
    [label, value ?? null]) })
  if (results.length) {
    table({ title: '各项分析的样本量', columns: ['分析方法', '筛选后样本', '分析纳入', '缺失或无效排除'],
      rows: results.map(result => [resultLabel(result), result.eligible, result.included.length, result.missing]) })
  }

  heading('分析方法与结果')
  const unfinished = run.operations?.filter(operation => operation.status !== 'completed') ?? []
  if (unfinished.length) {
    const incompleteSteps = run.steps.filter(step => step.failed).slice(-unfinished.length)
    const details = incompleteSteps.map(step => step.label + '（' + step.detail + '）').join('、')
    paragraph(`有 ${unfinished.length} 项步骤尚未完成。${details ? ' 最近记录的执行失败包括' + details + '。' : ''}`, true)
  }
  const unavailable = run.resultIds.length - results.length
  if (unavailable) paragraph(`有 ${unavailable} 项历史结果已无法读取。`, true)
  for (const result of results) {
    heading(resultLabel(result), 2)
    const spec = methods[result.settings.method]
    if (spec) paragraph(spec.purpose)
    if (result.settings.testValue !== undefined) paragraph('检验值为 ' + reportCell(result.settings.testValue) + '。')
    if (result.settings.event !== undefined) paragraph('Logistic 回归的事件类别为 ' + result.settings.event + '。')
    if (result.detail.kind === 'statistical') {
      for (const output of result.detail.tables) {
        if (output.title === '离群记录') paragraph('逐条离群记录可在项目结果中复查。', true)
        else table(output)
      }
      for (const note of result.detail.notes) paragraph(note, true)
    } else {
      const [columns, ...rows] = resultRows(result)
      table({ title: methodName(result.settings.method), columns: columns.map(String), rows })
    }
  }

  if (run.charts.length) {
    heading('统计图')
    run.charts.forEach((chart, index) => {
      blocks.push({ kind: 'chart', chart, caption: `图 ${index + 1}　${chart.title}（有效记录 ${chart.included} 条）` })
    })
  }
  if (run.answer.trim()) {
    heading('AI 辅助解读')
    for (const line of run.answer.split(/\n\s*\n/)) {
      if (line.trim()) paragraph(line.trim())
    }
  }
  const warnings = [...new Set(run.steps.flatMap(step => step.warnings ?? []))]
  if (warnings.length || run.interpretationIssue) {
    heading('方法适用条件与说明')
    for (const warning of warnings) paragraph(warning)
    if (run.interpretationIssue) paragraph(run.interpretationIssue, true)
  }
  return { title, filename: filename + '-实证分析报告', blocks }
}

function resultLabel(result: Result) {
  const name = methodName(result.settings.method)
  return result.variableNames.length ? name + '（' + result.variableNames.join('、') + '）' : name
}
