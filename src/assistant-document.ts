import { answerBlocks, answerText } from './ai-answer'
import type { AiTurn, GeneratedFile } from './ai-conversations'
import { makeId } from './research'
import type { AnalysisTable } from './research'
import { splitWideReportTable, type EmpiricalReport, type ReportBlock } from './empirical-report'
import type { DocumentRequest } from './assistant-document-intent'
import type { Format } from './report-download'
import { focusedPaper, type PaperEvidence } from './assistant-paper'
import { pastedReading } from './assistant-pasted'

function filename(title: string) {
  return Array.from(title.replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '').trim().replace(/^\.+|\.+$/gu, '')).slice(0, 68).join('') || '研究报告'
}

// Pasted spreadsheet ranges retain the literal text of cells, including IDs.
function pastedTable(body: string) {
  const lines = body.split('\n')
  if (lines.length < 2 || !lines.every(line => line.includes('\t'))) return
  const [columns, ...rows] = lines.map(line => line.split('\t').map(s => s.trim()))
  if (columns.length <= 30 && columns.every(Boolean) && rows.every(row => row.length === columns.length)) return { columns, rows }
}

export function answerReport(turn: Pick<AiTurn,'prompt'|'answer'|'task'>, request: DocumentRequest) {
  const body = answerBlocks(turn.answer)
  const blocks: ReportBlock[] = []
  let title = request.title
  const first = body[0]
  if (first?.kind === 'heading' && first.text.length <= 74 && (!title || title === answerText(first.text))) {
    title = answerText(first.text)
    body.shift()
  }
  title ||= turn.task?.citations[0]?.title ?? (request.requireTable ? '统计结果汇总' : '研究报告')
  let number = 0
  function table(data: Omit<AnalysisTable, 'title'>) {
    const prior = blocks.at(-1)
    let caption = ''
    if (prior?.kind === 'paragraph' || prior?.kind === 'heading') {
      const label = prior.text.match(/^(?:表\s*\d+|Table\s*\d+)[　 \-—.．:：]*(.{0,95})$/iu)
      if (label) { caption = label[1]; blocks.pop() }
    }
    const label = caption || (data.columns.slice(0, 3).join('、').length <= 35 ? data.columns.slice(0, 3).join('、') : '汇总结果')
    const id = '表 ' + ++number
    for (const part of splitWideReportTable({ ...data, title: id + '　' + label })) blocks.push({ kind: 'table', table: part })
    if (!turn.task && !/(?:仅|只)(?:排版|保留|整理|转换)|(?:不用|不要|无需)(?:分析|解读|解释)|保持原样/u.test(turn.prompt)) {
      const reading = pastedReading(data,turn.prompt.split('\n')[0])
      if (reading && (body.length === 1 || /分析|比较|解读|差异/u.test(turn.prompt.split('\n')[0]))) {
        blocks.push({kind:'paragraph',text:id + '显示，' + reading})
      }
    }
  }
  for (const entry of body) {
    if (entry.kind === 'table') table({ columns: entry.columns.map(answerText), rows: entry.rows.map(row => row.map(answerText)) })
    else if (entry.kind === 'list') entry.items.forEach((item, i) => blocks.push({ kind: 'paragraph',
      text: (entry.ordered ? (i + entry.start) + '. ' : '• ') + answerText(item) }))
    else if (entry.kind === 'heading') blocks.push({ kind: 'heading', text: answerText(entry.text), level: 1 })
    else {
      const pasted = pastedTable(entry.text)
      if (pasted) table(pasted)
      else blocks.push({ kind: 'paragraph', text: entry.kind === 'code' ? entry.text : answerText(entry.text) })
    }
  }
  if (!number && turn.task?.audit && turn.task.findings.length) table({ columns: ['核对项','结果'], rows: turn.task.findings.map(f => [f.label, f.detail]) })
  if (/(?:sandbox|file):\/|\/mnt\/data\/|(?:无法|不能|不支持).{0,7}(?:生成|导出|创建).{0,5}(?:Word|PDF|文件|附件)/iu.test(turn.answer) &&
      !/正文|原文|排版/u.test(turn.prompt)) throw new Error('未收到可用的报告正文，请重新生成。')
  if (!blocks.length) throw new Error('请提供要写入报告的正文或分析结果。')
  return { title, filename: filename(title), blocks, tableStyle: request.tableStyle, ...(request.academic && {academic:true}) }
}

export function formatDocument(report: EmpiricalReport, request: DocumentRequest, turn: AiTurn, evidence?: PaperEvidence) {
  const paper = focusedPaper(turn, request, evidence)
  if (paper) {
    const title = request.title || paper.title
    const prefix = turn.task?.binding?.synthetic ? '模拟数据-' : ''
    return { title, filename: prefix + filename(title), tableStyle: request.tableStyle, ...(request.academic && {academic:true}), blocks: paper.blocks }
  }
  const blocks = report.blocks.slice()
  if (request.requireTable && !blocks.some(b => b.kind === 'table')) {
    throw new Error('没有可排成表格的内容。请提供带表头的数据或选择一项统计结果。')
  }
  const task = turn.task
  if (task?.binding && (task.jobs.length || task.reviews?.length)) {
    const question = blocks.findIndex(b => b.kind === 'heading' && b.text === '研究问题')
    const findings = task.findings.filter(f => f.label !== '数据质量' && f.detail).slice(0, request.brief ? 2 : 4)
    // Use the verified local results, never a model-generated set of numbers.
    if (question > -1 && findings.length) {
      blocks.splice(question, 2, { kind: 'heading', text: '主要发现', level: 1 },
        ...findings.map(f => ({ kind: 'paragraph' as const, text: f.detail.replace(/[。.\s]*$/u, '。') })))
    }
    // Execution time and UI instructions belong to the conversation, not the manuscript.
    if (blocks[0]?.kind === 'paragraph' && blocks[0].text.startsWith('任务状态 已完成')) blocks.shift()
    const local = blocks.findIndex(b => b.kind === 'paragraph' && b.text.startsWith('本机分析。下列图表'))
    if (local >= 0) blocks.splice(local, 1)
  }
  const title = request.title || report.title
  return { ...report, title, filename: filename(request.title || report.filename), tableStyle: request.tableStyle, ...(request.academic && {academic:true}), blocks }
}

export function validDocument(data: ArrayBuffer, format: Format) {
  if (data.byteLength < 64) return false
  const bytes = new Uint8Array(data)
  const start = (at: number, signature: number[]) => signature.every((v,i) => bytes[at + i] === v)
  return format === 'docx' ? start(0, [80,75,3,4]) && start(bytes.length - 22, [80,75,5,6]) :
    start(0, [37,80,68,70,45]) && new TextDecoder().decode(bytes.subarray(-24)).trimEnd().endsWith('%%EOF')
}

export async function renderDocuments(report: EmpiricalReport, formats: Format[], signal: AbortSignal,
  notify: (text: string) => void) {
  const { generateReportFile } = await import('./report-download')
  const files: GeneratedFile[] = []
  for (const format of formats) {
    signal.throwIfAborted()
    const label = format === 'docx' ? 'Word' : 'PDF'
    notify('正在生成 ' + label)
    const blob = await generateReportFile({ report, format }, signal)
    const data = await blob.arrayBuffer()
    signal.throwIfAborted()
    if (!validDocument(data, format)) throw new Error(label + ' 文件生成不完整，请重试。')
    files.push({ name: report.filename + '.' + format, id: makeId(), size: data.byteLength, format, data })
  }
  return files
}
