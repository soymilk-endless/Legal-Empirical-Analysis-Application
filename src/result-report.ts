import { resultReading, resultReadings } from './result-reading'
import { crosstabNote } from './crosstab-summary'
import { reportCell, reportTableBlocks, type EmpiricalReport, type ReportBlock } from './empirical-report'
import { methodName, resultRows, resultTitle, type AnalysisTable, type Result } from './research'

type Options = { title: string; identifySources: boolean; compact: boolean }
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' })
export const compactRows = 100
export function hasLongTables(items: Result[]) {
  return items.some(({ detail }) => detail.kind === 'statistical' ?
    detail.tables.some(t => t.title !== '离群记录' && t.rows.length > compactRows) :
    detail.kind !== 'numeric' && detail.series.length > compactRows)
}

export function buildResultReport(items: Result[], options: Options): EmpiricalReport {
  if (!items.length) throw new Error('请勾选要导出的结果。')
  const blocks: ReportBlock[] = []
  const heading = (text: string) => blocks.push({ kind: 'heading', level: 1, text })
  const paragraph = (text: string, note = false) => blocks.push({ kind: 'paragraph', text, note })
  let number = 0
  let readings = new Map<string,string>()
  function table(source: AnalysisTable, fixed: 1 | 2 = 1) {
    const count = source.rows.length
    const abridged = options.compact && count > compactRows
    const shown = abridged ? { ...source, title: source.title + '（仅列前 ' + compactRows + ' 行，共 ' + count + ' 行）',
      rows: source.rows.slice(0, compactRows) } : source
    number++
    blocks.push(...reportTableBlocks(shown,number,fixed))
    const reading = resultReading(readings,shown,number,abridged)
    if (reading) paragraph(reading)
  }
  const sheets = new Map<string, number>()
  for (const item of items) if (!sheets.has(item.dataId)) sheets.set(item.dataId, sheets.size + 1)
  const sheet = (item: Result) => '工作表 ' + sheets.get(item.dataId) + ' · 版本 ' + (item.dataRevision ?? 0)
  if (items.some(item => item.synthetic)) paragraph('本报告含模拟数据，相关分析已单独标记。', true)
  if (items.length > 1) {
    heading('样本范围')
    table({ title: '各项分析的样本量', columns: ['分析', '原始', '筛选后', '纳入', '缺失或无效'],
      rows: items.map((r, i) => [(i + 1) + '. ' + methodName(r.settings.method), r.population, r.eligible, r.included.length, r.missing]) })
    paragraph('各项结果使用各自运行时的工作表和筛选规则。缺失值概况以筛选后的全部记录为分母。', true)
  }
  items.forEach((item, i) => {
    const { settings, detail } = item
    readings = resultReadings(item)
    heading(methodName(settings.method) + '　' + resultTitle(item))
    const at = Date.parse(item.createdAt)
    paragraph([sheet(item), item.synthetic && '模拟数据', options.identifySources && item.source, item.unit,
      Number.isFinite(at) && time.format(new Date(at))].filter(Boolean).join('　'), true)
    paragraph('原始记录 ' + item.population + ' 条，筛选后 ' + item.eligible + ' 条，分析纳入 ' + item.included.length +
      ' 条，缺失或无效排除 ' + item.missing + ' 条。')
    if (item.rules.length) paragraph(options.identifySources ? '筛选规则　' + item.rules.join('、') :
      '已应用 ' + item.rules.length + ' 条筛选规则，具体条件未导出。')
    if (settings.method === 'oneSample') paragraph('检验值为 ' + reportCell(settings.testValue ?? 0) + '。')
    if (settings.method === 'logistic' && settings.event !== undefined) paragraph('事件类别为 ' + settings.event + '。')
    for (const line of item.preparation ?? []) paragraph(line, true)
    if (detail.kind === 'statistical') {
      for (const output of detail.tables) {
        if (output.title === '离群记录') paragraph('本表不列逐条离群记录。请在原项目内复核。', true)
        else table(output)
      }
      const plot = detail.chart
      if (plot?.kind === 'histogram') table({ title: plot.title + '分组频数', columns: ['区间', '频数'],
        rows: plot.bins.map(bin => [bin.label, bin.count]) })
      for (const line of detail.notes) paragraph(line, true)
    } else {
      const [columns, ...rows] = resultRows(item)
      table({ title: methodName(settings.method), columns: columns.map(String), rows }, detail.kind === 'crosstab' ? 2 : 1)
      if (detail.kind === 'crosstab') paragraph('注　'+crosstabNote(detail), true)
    }
  })
  const title = options.title.trim() || '统计分析结果'
  const filename = Array.from(title.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_')).slice(0, 52).join('')
  return { title, filename, blocks }
}
