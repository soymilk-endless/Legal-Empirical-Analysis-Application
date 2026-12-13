import { useEffect, useRef, useState } from 'react'
import { Download, History, Settings2, Sparkles, Square, Upload } from 'lucide-react'
import { AgentHistoryDialog, useProjectAgent } from './agent-page'
import type { AgentSource } from './agent-page'
import type { AgentRun } from './agent-types'
import { aiEndpoint, aiReadiness, aiSecret } from './ai-models'
import type { AiPreferences, AiSecrets } from './ai-models'
import { maxAiInput } from './ai-service'
import { buildEmpiricalReport, reportCell } from './empirical-report'
import type { EmpiricalReport } from './empirical-report'
import { downloadFile } from './files'
import type { AnalysisTable, Project } from './research'
import type { ProjectSummary } from './storage'
import { errorMessage, PageHeading, Paginated } from './ui'

export default function ReportPage({ visible, config, secrets, openSettings, openImport, projects, currentProjectId,
  sourceBusy, requestedSource, changed, openResult }: {
  visible: boolean; config: AiPreferences; secrets: AiSecrets; openSettings: () => void; openImport: () => void
  projects: ProjectSummary[]; currentProjectId?: string; sourceBusy: boolean; requestedSource?: AgentSource
  changed: (project: Project) => void; openResult: (projectId: string, resultId: string) => void
}) {
  const [source, setSource] = useState<AgentSource>(requestedSource ?? { scope: 'filtered' })
  const [selectedModel, setSelectedModel] = useState('')
  const [goal, setGoal] = useState('')
  const [clarification, setClarification] = useState<{ goal: string; question: string }>()
  const [history, setHistory] = useState(false)
  const [report, setReport] = useState<EmpiricalReport>()
  const preview = useRef<HTMLElement>(null)
  const profile = config.profiles.find(item => item.id === selectedModel) ??
    config.profiles.find(item => item.id === config.defaultId) ?? config.profiles[0]
  const secret = profile ? aiSecret(profile, secrets) : ''
  const readiness = profile ? aiReadiness(profile, secret) : '请先配置支持工具调用的模型。'
  const destination = profile && !readiness ? aiEndpoint(profile.endpoint.trim()).host : ''

  useEffect(() => {
    if (requestedSource) {
      setSource(requestedSource)
      setClarification(undefined)
    }
  }, [requestedSource])

  useEffect(() => {
    if (report && visible) {
      preview.current?.focus({ preventScroll: true })
      preview.current?.scrollIntoView({ block: 'start' })
    }
  }, [report, visible])

  function showReport(project: Project, run: AgentRun) {
    const next = buildEmpiricalReport(project, run)
    if (next) setReport(next)
  }

  const agent = useProjectAgent<{ goal: string }>({
    projects, currentProjectId, profile, secret, sourceBusy, changed, enabled: visible,
    source, changeSource: next => {
      setSource(next)
      setClarification(undefined)
    },
    requireAnalysis: true,
    answered: (request, question) => {
      setClarification({ goal: request.goal, question })
      setGoal('')
    },
    saved: (project, run) => {
      setClarification(undefined)
      showReport(project, run)
    },
  })
  const prefixLimit = Math.floor(maxAiInput / 2)
  const running = agent.stage && agent.stage !== 'saving'

  function plan() {
    const prompt = goal.trim()
    if (!prompt || !agent.canPlan) return
    const request = clarification
      ? clarification.goal.slice(0, prefixLimit - 600) + '\n待澄清事项\n' + clarification.question.slice(0, 500) + '\n补充说明\n' + prompt
      : prompt
    void agent.plan({ goal: request })
  }

  return <>
    <PageHeading title="一站式实证分析" actions={<>
      <button type="button" className="button secondary" onClick={() => setHistory(true)} disabled={agent.busy || !projects.length}>
        <History size={16} />历史分析
      </button>
      <button type="button" className="button secondary" onClick={openImport} disabled={agent.busy || sourceBusy}>
        <Upload size={16} />导入数据
      </button>
    </>} />
    <form className="panel panel-body report-form form-stack" onSubmit={event => { event.preventDefault(); plan() }}>
      {agent.sourceControls}
      <div className="actions wrap">
        {profile && <label>分析模型<select disabled={agent.busy} value={profile.id} onChange={event => setSelectedModel(event.target.value)}>
          {config.profiles.map(item => <option key={item.id} value={item.id}>{item.name || item.model} · {item.model}</option>)}
        </select></label>}
        <button type="button" className="button secondary" disabled={agent.busy} onClick={openSettings}>
          <Settings2 size={16} />模型设置
        </button>
      </div>
      {readiness && <p className="notice">{readiness}</p>}
      {clarification && <div className="report-clarification">
        <p>{clarification.question}</p>
        <div className="actions"><button className="text-button" type="button" disabled={agent.busy}
          onClick={() => { setGoal(clarification.goal.slice(0, prefixLimit)); setClarification(undefined) }}>修改研究问题</button></div>
      </div>}
      <label>{clarification ? '补充说明' : '研究问题'}<textarea value={goal} rows={3} maxLength={prefixLimit} readOnly={agent.busy} required
        placeholder={clarification ? undefined : '例如，比较认罪认罚与未认罪认罚的案件中，缓刑适用比例是否不同。'}
        onChange={event => setGoal(event.target.value)} /></label>
      {agent.feedback}
      <div className="actions wrap">
        {running
          ? <button type="button" className="button secondary" onClick={agent.stop}><Square size={15} />停止</button>
          : <button type="submit" className="button primary" disabled={!agent.canPlan || !goal.trim()}>
            <Sparkles size={16} />{clarification ? '提交补充说明' : '生成分析计划'}
          </button>}
        {destination && <span className="muted">发送研究问题和工作表摘要至 {destination}。统计与报告导出在本机完成。</span>}
      </div>
    </form>
    {report && <section className="panel report-preview" aria-label="实证分析报告预览" tabIndex={-1} ref={preview}>
      <ReportPreview report={report} />
    </section>}
    {visible && agent.dialog}
    {visible && history && <AgentHistoryDialog projects={projects} projectId={source.projectId ?? currentProjectId}
      close={() => setHistory(false)} openResult={openResult} openReport={showReport} retry={agent.reviewRetry} retryDisabled={!agent.canRetry} />}
  </>
}

function ReportPreview({ report }: { report: EmpiricalReport }) {
  const [format, setFormat] = useState<'pdf' | 'docx'>()
  const [error, setError] = useState('')

  async function download(next: 'pdf' | 'docx') {
    if (format) return
    setFormat(next)
    setError('')
    try {
      if (next === 'docx') {
        const { docxType, reportDocx } = await import('./report-docx')
        downloadFile(report.filename + '.docx', [reportDocx(report)], docxType)
      } else {
        const { reportPdf } = await import('./report-pdf')
        downloadFile(report.filename + '.pdf', [await reportPdf(report)], 'application/pdf')
      }
    } catch (problem) {
      setError('导出失败。' + errorMessage(problem))
    } finally {
      setFormat(undefined)
    }
  }

  return <>
    <div className="panel-header wrap">
      <h2>报告预览</h2>
      <div className="actions wrap">
        <button type="button" className="button secondary" disabled={!!format} onClick={() => void download('docx')}>
          <Download size={16} />{format === 'docx' ? '正在生成 Word…' : '导出 Word'}
        </button>
        <button type="button" className="button primary" disabled={!!format} onClick={() => void download('pdf')}>
          <Download size={16} />{format === 'pdf' ? '正在生成 PDF…' : '导出 PDF'}
        </button>
      </div>
    </div>
    {error && <p className="panel-body error" role="alert">{error}</p>}
    <article className="report-document">
      <h3>{report.title}</h3>
      {report.blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading': return block.level === 1 ? <h4 key={index}>{block.text}</h4> : <h5 key={index}>{block.text}</h5>
          case 'paragraph': return <p className={block.note ? 'muted' : undefined} key={index}>{block.text}</p>
          case 'table': return <ReportTable key={index} table={block.table} />
          case 'chart': return <figure key={index}>
            <img src={block.chart.image} alt={block.chart.title} loading="lazy" />
            <figcaption>{block.caption}</figcaption>
          </figure>
        }
      })}
    </article>
  </>
}

function ReportTable({ table }: { table: AnalysisTable }) {
  return <Paginated count={table.rows.length} dense>{(start, end) =>
    <div className="table-scroll" tabIndex={0} role="region" aria-label={table.title}>
      <table>
        <caption>{table.title}</caption>
        <thead><tr>{table.columns.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr></thead>
        <tbody>{table.rows.slice(start, end).map((row, index) => <tr key={index}>
          {row.map((value, position) => <td key={position} className={typeof value === 'number' ? 'numeric' : undefined}>{reportCell(value)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </Paginated>
}
