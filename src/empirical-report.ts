import type { Publication } from './report-publication'
import { crossConclusion, crosstabNote } from './crosstab-summary'
import { reportCell, splitWideReportTable } from './report-layout'
import { composePaper } from './assistant-paper'
export { reportCell, splitWideReportTable } from './report-layout'
import type { AgentChart, AgentRun } from './agent-types'
import { resultReadings, resultReading } from './result-reading'
import { reviewSection } from './assistant-sections'
import { methods } from './analysis-methods'
import { describeTreatment } from './report-data-review'
import { methodName, resultRows } from './research'
import type { AnalysisTable, Cell, Project, Result } from './research'

export const runStatuses: Record<AgentRun['status'], string> = {
  completed: '已完成', partial: '部分完成', stopped: '已停止', failed: '执行失败',
}

export type ReportBlock =
  | { kind: 'heading'; text: string; level: 1 | 2 }
  | { kind: 'paragraph'; text: string; note?: boolean }
  | { kind: 'table'; table: AnalysisTable; publicationTable?: AnalysisTable | null }
  | { kind: 'chart'; chart: AgentChart; caption: string }

export type TableStyle = 'three-line' | 'grid'
export type EmpiricalReport = { title: string; filename: string; blocks: ReportBlock[]; tableStyle?: TableStyle; academic?: boolean; front?:Publication }

// In a full technical report, combine each count and its percentage in
// the same cell when a small cross-tab would otherwise need two panels.
// Both layouts use exactly the visible rows and precomputed percentages.
export function reportTableBlocks(source:AnalysisTable,number:number,fixed:1|2):ReportBlock[] {
  const parts = splitWideReportTable(source,fixed)
  const title = '表 '+number+'　'
  const {columns,rows} = source
  const pairs = columns.slice(2).filter((_,i) => i%2 === 0).map(c => c.replace(/（数）$/u,''))
  const combine = fixed===2 && parts.length===2 && columns[1]==='分母' && columns.length===2+pairs.length*2 &&
    pairs.every((label,i) => columns[2*i+2]===label+'（数）' && columns[2*i+3]===label+'（组内比例）') &&
    rows.every(row => pairs.every((_,i) => typeof row[2*i+2]==='number' && String(row[2*i+3]).endsWith('%')))
  const merged = combine ? {
    title:title+source.title,columns:[...columns.slice(0,2),...pairs.map(label => label+'（数及组内占比）')],
    rows:rows.map(row => [row[0],row[1],...pairs.map((_,i) => row[2*i+2]+'（'+row[2*i+3]+'）')]),
  } : undefined
  return parts.map((part,i) => ({
    kind:'table',table:{...part,title:title+part.title},...merged && {publicationTable:i ? null : merged},
  }))
}

const reportDateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Shanghai' })

export type ReportPreviews = { full: EmpiricalReport; limited: EmpiricalReport; commentary?:string }

export function buildEmpiricalReport(project: Project, run: AgentRun): EmpiricalReport | undefined {
  return buildReportPreviews(project, run)?.full
}

export function buildReportPreviews(project: Project, run: AgentRun): ReportPreviews | undefined {
  const byId = new Map(project.results.map(result => [result.id, result]))
  const results = run.resultIds.flatMap(id => {
    const result = byId.get(id)
    return result?.dataId === run.worksheetId && (result.dataRevision ?? 0) === run.revision ? [result] : []
  })
  if (!results.length && !run.charts.length && !run.reviews?.length) return

  if (run.assistant && run.status === 'completed' && results.length === run.resultIds.length) {
    const build = (limited: boolean) => {
      const paper = composePaper({ run, results },{ limited, brief: false, requireTable: false })
      if (!paper) return
      const name = Array.from(paper.title.replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu,'_')).slice(0,68).join('') || '研究报告'
      return { ...paper, filename: (run.synthetic ? '模拟数据-' : '') + name, tableStyle: 'three-line' as const }
    }
    const full = build(false), limited = build(true)
    if (full && limited) return { full,limited }
  }
  const blocks: ReportBlock[] = []
  const heading = (text: string, level: 1 | 2 = 1) => blocks.push({ kind: 'heading', text, level })
  const paragraph = (text: string, note = false) => blocks.push({ kind: 'paragraph', text, note })
  let tableNumber = 0
  const table = (output: AnalysisTable, fixed: 1 | 2 = 1) => {
    tableNumber++
    blocks.push(...reportTableBlocks(output,tableNumber,fixed))
  }
  const synthetic = run.synthetic || results.some(result => result.synthetic)
  const projectTitle = synthetic ? project.name.replace(/\s*·\s*示例$/u,'').replace(/^模拟数据\s*·\s*/u,'') : project.name
  const title = (synthetic ? '模拟数据 · ' : '') + projectTitle + '实证分析报告'
  const filename = Array.from(project.name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim()).slice(0, 48).join('') || '项目'
  const first = results[0]
  const source = run.dataSource

  paragraph([run.local && '本机分析',synthetic && '模拟数据',run.status !== 'completed' && runStatuses[run.status],
    '分析时间 '+reportDateTime.format(new Date(run.createdAt))].filter(Boolean).join('　·　'),true)
  heading('研究问题')
  paragraph(run.goal)

  heading('数据与样本')
  const filters = source?.filters ?? first?.rules
  const total = source?.population ?? first?.population
  const filterText = filters?.length ? filters.join('、')
    : filters !== undefined || run.scope === 'all' ? '全部记录' : '使用任务中的样本规则'
  const sample: [string, Cell][] = [
    ['统计单位', source?.unit ?? first?.unit ?? null],
    ['原始记录数', total ?? null],
    ['筛选后样本数', run.sample],
    ['筛选排除记录数', total === undefined ? null : total - run.sample],
  ]
  const sourceIndex = blocks.length
  const scoped = !!run.workflow
  const location = (limited:boolean) => {
    const name = source?.name ?? first?.source
    const intro = limited ? '数据来源和工作表名已隐藏。' :
      (name ? '数据来自「' + name + '」。' : '') + (name === run.worksheetName ? '' : '工作表为「' + run.worksheetName + '」。')
    const unit = source?.unit ?? first?.unit
    const scope = filters?.length ? (limited ? '已应用 ' + filters.length + ' 条筛选规则。' : '按「' + filterText + '」筛选。') : ''
    return intro + (unit ? '统计单位为' + unit + '。' : '') +
      (total === run.sample && !scope ? '共 ' + run.sample + ' 条记录。' :
        (total === undefined ? '' : '原始记录 ' + total + ' 条。') + scope + '本次分析选定 ' + run.sample + ' 条记录。')
  }
  if (scoped) paragraph(location(false))
  else table({ title: '数据来源与样本范围', columns: ['项目', '记录'], rows: [
    ['数据来源', source?.name ?? first?.source ?? null],
    ['工作表', run.worksheetName + '（版本 ' + run.revision + '）'],
    ...sample,
    ['样本筛选规则', filterText],
  ] })
  if (run.preparation) {
    const { review, changes } = run.preparation
    heading('数据完整性与缺失处理', 2)
    const issues = [review.incompleteRows && review.incompleteRows+' 条记录含缺失或无效值',
      review.duplicateRows && review.duplicateRows+' 条记录可能重复',review.invalidNumeric && review.invalidNumeric+' 个数值无效'].filter(Boolean)
    const before = issues.length ? '检查所选记录的全部字段，'+issues.join('，')+'。' : '所选记录均完整，未发现重复记录。'
    const only = results.length === 1 ? results[0] : undefined
    let effect = ''
    if (review.incompleteRows && !changes.length) {
      if (only && only.eligible === review.rows && only.missing === 0 && only.included.length === review.rows) {
        effect = '本项分析所用字段在 '+review.rows+' 条记录中均有效，未因缺失排除记录。'
      } else if (results.length) effect = '各项分析只按所用字段判断记录是否有效。'
    }
    paragraph(before+changes.map(describeTreatment).join('')+effect)
  }
  for (const review of run.reviews ?? []) {
    heading(review.title, 2)
    paragraph(review.detail)
    table(review.table)
    if (review.note) paragraph('注　'+review.note, true)
    const finding = reviewSection(review).entries[0]?.reading
    if (finding && finding !== review.detail) paragraph('表 '+tableNumber+'显示，'+finding)
  }
  if (results.length > 1) {
    table({ title: '各项分析的样本量', columns: ['分析方法', '筛选后样本', '分析纳入', '缺失或无效排除'],
      rows: results.map(result => [resultLabel(result), result.eligible, result.included.length, result.missing]) })
    paragraph('各项分析按所需字段分别确定有效样本。表中排除数以筛选后的样本为基数。',true)
  }

  // A chart or a review can be the entire task. Avoid an empty results section.
  const unfinished = run.operations?.filter(operation => operation.status !== 'completed') ?? []
  if (run.resultIds.length || unfinished.length) heading('分析方法与结果')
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
    const readings = resultReadings(result,run.goal)
    if (spec) paragraph(spec.purpose + '本项纳入 ' + result.included.length + ' 条' +
      (result.missing ? '，排除 ' + result.missing + ' 条缺失或无效记录' : '') + '。')
    if (result.settings.testValue !== undefined) paragraph('检验值为 ' + reportCell(result.settings.testValue) + '。')
    if (result.settings.event !== undefined) paragraph('Logistic 回归的事件类别为 ' + result.settings.event + '。')
    if (result.detail.kind === 'statistical') {
      for (const output of result.detail.tables) {
        if (output.title === '离群记录') paragraph('逐条离群记录可在项目结果中复查。', true)
        else {
          table(output)
          const reading = resultReading(readings,output,tableNumber)
          if (reading) paragraph(reading)
        }
      }
      for (const note of result.detail.notes) paragraph(note, true)
    } else {
      const [columns, ...rows] = resultRows(result)
      const tableTitle = result.detail.kind === 'crosstab' ? result.variableNames.join('与')+'的交叉表' : methodName(result.settings.method)
      const output = { title:tableTitle,columns:columns.map(String),rows }
      table(output, result.detail.kind === 'crosstab' ? 2 : 1)
      if (result.detail.kind === 'crosstab') paragraph('注　'+crosstabNote(result.detail), true)
      const reading = resultReading(readings,output,tableNumber)
      if (reading) paragraph(reading)
    }
  }

  if (run.charts.length) {
    heading('统计图')
    run.charts.forEach((chart, index) => {
      blocks.push({ kind: 'chart', chart, caption: `图 ${index + 1}　${chart.title}（有效记录 ${chart.included} 条）` })
    })
  }
  // The model's original reply remains accessible in the UI. Only readings
  // calculated from the local tables enter either version of the report.
  const notes = new Set(run.charts.map(chart => chart.note))
  const warnings = [...new Set(run.steps.flatMap(step => step.warnings ?? []))].filter(text => !notes.has(text))
  const conclusion = run.status === 'completed' && !unavailable && results.length === 1 ? crossConclusion(results[0],run.goal) : undefined
  if (conclusion || warnings.length) {
    heading(conclusion ? '结论与适用范围' : '方法适用条件与说明')
    if (conclusion) paragraph(conclusion)
    for (const warning of warnings) paragraph(warning,true)
  }
  const filePrefix = synthetic ? '模拟数据-' : ''
  const hiddenRules = filters?.length ? '已应用 ' + filters.length + ' 条规则，具体条件已隐藏' : filterText
  // Never include the original metadata on the limited report object. This
  // same object feeds the preview, export worker and searchable PDF layer.
  const limitedBlocks = blocks.map((block, i): ReportBlock => {
    if (i !== sourceIndex) return block
    if (scoped) return {kind:'paragraph',text:location(true)}
    if (block.kind !== 'table') return block
    return { kind: 'table', table: { title: block.table.title, columns: block.table.columns, rows: [
      ['数据来源', '已隐藏'], ['工作表版本', run.revision], ...sample, ['样本筛选规则', hiddenRules],
    ] } }
  })
  return {
    ...scoped && !run.local && run.answer.trim() ? { commentary:run.answer } : {},
    full: { title, filename: filePrefix + filename + '-实证分析报告', blocks },
    limited: { title: (synthetic ? '模拟数据 · ' : '') + '实证分析报告', filename: filePrefix + '实证分析报告', blocks: limitedBlocks },
  }
}

function resultLabel(result: Result) {
  const name = methodName(result.settings.method)
  return result.variableNames.length ? name + '（' + result.variableNames.join('、') + '）' : name
}
