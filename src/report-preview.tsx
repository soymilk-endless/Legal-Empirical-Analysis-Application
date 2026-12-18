import { useMemo, useState } from 'react'
import { Download, Square } from 'lucide-react'
import { useTranslation } from './interface-language'
import { TableViewport } from './result-table'
import { numericReportCell, numericReportColumns } from './report-layout'
import { reportCell, type ReportPreviews } from './empirical-report'
import { useReportDownload } from './report-download'
import { AiAnswer } from './ai-answer-view'
import { Paginated } from './ui'
import type { AnalysisTable } from './research'
import { PublicationButton } from './report-publication-dialog'
import { printReport } from './report-print'
import { figureSvg } from './report-vector'
import type { AgentChart } from './agent-types'

function previewImage(chart:AgentChart) {
  if (chart.vector) {
    try { return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(figureSvg(chart.vector,chart.title)) }
    catch { /* An invalid stored vector cannot enter either export. */ }
  }
  return chart.image
}

export function ReportPreview({ previews }: { previews: ReportPreviews }) {
  const t = useTranslation()
  const [limited, setLimited] = useState(false)
  const report = limited ? previews.limited : previews.full
  const display = useMemo(() => printReport(report),[report])
  const { format, issue, download, status, stop } = useReportDownload(report)
  return <>
    <div className="panel-header wrap">
      <h2>{t('报告预览')}</h2>
      <div className="actions wrap">
        {status && <span role="status" className="muted">{status}</span>}
        {format && <button type="button" className="button secondary" onClick={stop}><Square size={14} />{t('停止导出')}</button>}
        <PublicationButton build={() => report} disabled={!!format}/>
        <button type="button" className="button secondary" disabled={!!format} onClick={() => void download('docx', () => report)}>
          <Download size={16} />{format === 'docx' ? t('正在生成 Word…') : t('导出 Word')}
        </button>
        <button type="button" className="button primary" disabled={!!format} onClick={() => void download('pdf', () => report)}>
          <Download size={16} />{format === 'pdf' ? t('正在生成 PDF…') : t('导出 PDF')}
        </button>
      </div>
    </div>
    {issue && <p className="panel-body error" role="alert">{t(issue)}</p>}
    {previews.full !== previews.limited && <div className="report-disclosure">
      <label className="checkbox"><input type="checkbox" checked={limited} disabled={!!format}
        onChange={event => setLimited(event.target.checked)} />{t('隐藏项目名、工作表名、数据来源和筛选条件')}</label>
      {limited && <small role="status">{t('文件名已同步隐藏项目名。分享前请复核研究问题、统计单位、变量、类别、填补值、图表和文字解读。')}</small>}
    </div>}
    <article className="report-document" data-table-style="three-line" data-academic={report.academic || undefined}>
      <h3>{report.title}</h3>
      {display.blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading': return block.level === 1 ? <h4 key={index}>{block.text}</h4> : <h5 key={index}>{block.text}</h5>
          case 'paragraph': return <p className={block.note ? 'muted' : undefined} key={index}>{block.text}</p>
          case 'table': return <ReportTable key={index} table={block.table} />
          case 'chart': return <figure key={index}>
            <img src={previewImage(block.chart)} alt={block.chart.title} />
            {block.chart.note && <p className="muted">注　{block.chart.note}</p>}
            <figcaption>{block.caption}</figcaption>
          </figure>
        }
      })}
    </article>
    {!limited && previews.commentary && <aside className="panel-body agent-answer">
      <h3>{t('模型补充说明（不随报告导出）')}</h3>
      <AiAnswer text={previews.commentary} />
    </aside>}
  </>
}

function ReportTable({ table }: { table: AnalysisTable }) {
  const numeric = useMemo(() => numericReportColumns(table), [table])
  return <Paginated count={table.rows.length} dense>{(start, end) =>
    <TableViewport label={table.title} columns={table.columns.length}>
      <table>
        <caption>{table.title}</caption>
        <thead><tr>{table.columns.map((column, index) => <th key={index} scope="col" className={numeric[index] ? "numeric" : undefined}>{column}</th>)}</tr></thead>
        <tbody>{table.rows.slice(start, end).map((row, index) => <tr key={index}>
          {row.map((value, position) => <td key={position} className={numericReportCell(value) ? 'numeric' : undefined}>{reportCell(value)}</td>)}
        </tr>)}</tbody>
      </table>
    </TableViewport>}
  </Paginated>
}
