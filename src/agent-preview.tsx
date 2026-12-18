import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { bindAgent, replayTask, sameAgentScope, staleTask } from './agent-workspace'
import { type Execution } from './agent-research'
import type { AiTurn } from './ai-conversations'
import { restoreReportFigures } from './agent-chart'
import { buildReportPreviews, type ReportPreviews } from './empirical-report'
import { useTranslation } from './interface-language'
import { ReportPreview } from './report-preview'
import type { Project } from './research'
import { loadProject, saveAgentRun } from './storage'
import { errorMessage, Modal } from './ui'
import { designReport } from './assistant-design'
import { formatDocument } from './assistant-document'
import type { PaperEvidence } from './assistant-paper'

type Display = { previews: ReportPreviews; saved: boolean; product?: Execution; evidence?: PaperEvidence; name: string }
export async function prepareAgentReport(turn: AiTurn, cached: Execution | undefined, signal: AbortSignal): Promise<Display> {
  const task = turn.task!
  const target = task.binding!
  if (task.designProject && task.designStamp && task.reviews?.[0]) {
    const full = designReport(task.reviews[0], !task.local && task.status === 'completed' ? turn.answer : undefined)
    return { previews: { full, limited: full }, name: task.designProject.name, saved: false }
  }
  const project = await loadProject(target.projectId)
  if (!project) throw new Error('原项目已移除，无法读取报告。')
  const stored = project.agentRuns?.find(run => run.id === task.id)
  if (stored) {
    const run = restoreReportFigures(project,stored)
    const previews = buildReportPreviews(project,run)
    if (!previews) throw new Error('项目中找不到这项任务的结果。')
    const evidence = { run, selected: task.selected, results: project.results.filter(r => stored.resultIds.includes(r.id) &&
      r.dataId === stored.worksheetId && (r.dataRevision ?? 0) === stored.revision) }
    return { saved: true, name: project.name, previews, evidence }
  }
  if (turn.analysis) throw new Error('项目中找不到这项任务。')
  const source = await bindAgent(project, target, signal)
  if (!sameAgentScope(target, source.binding)) throw new Error(staleTask)
  const product = cached?.run.id === task.id ? cached :
    await replayTask(source, task, turn.prompt, turn.answer, signal)
  const previews = buildReportPreviews({ ...project, results: product.results }, product.run)
  if (!previews) throw new Error('没有可预览的统计或图表。')
  return { saved: false, product, name: project.name, previews, evidence: { ...product, selected: task.selected } }
}

export function AgentPreview({ turn, cached, sourceBusy, saved, close }: {
  turn: AiTurn; cached?: Execution; sourceBusy: boolean; saved: (project: Project, turn: AiTurn) => void; close: () => void
}) {
  const t = useTranslation()
  const task = turn.task!
  const target = task.binding!
  const [display, setDisplay] = useState<Display>()
  const [issue, setIssue] = useState('')
  const [writing, setWriting] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void prepareAgentReport(turn, cached, controller.signal).then(value => {
      if (controller.signal.aborted) return
      if (turn.documentLayout) {
        const layout = turn.documentLayout
        const build = (limited: boolean) => formatDocument(limited ? value.previews.limited : value.previews.full,
          { ...layout, limited }, turn, value.evidence)
        const full = build(layout.limited)
        setDisplay({ ...value, previews: { full, limited: layout.limited || value.previews.full === value.previews.limited ? full : build(true) } })
      } else setDisplay(value)
    }).catch(error => { if (!controller.signal.aborted) setIssue(errorMessage(error)) })
    return () => controller.abort()
  }, [task, target, cached, turn])

  async function commit() {
    if (!display?.product || sourceBusy || writing || display.saved) return
    setWriting(true)
    setIssue('')
    try {
      const latest = await bindAgent(await loadProject(target.projectId), target)
      if (!sameAgentScope(target, latest.binding)) throw new Error(staleTask)
      const { run, results } = display.product
      const next = await saveAgentRun(target.projectId, latest.scope.data, latest.scope.rules, run, results)
      saved(next, turn)
      setDisplay({ ...display, saved: true })
    } catch (error) { setIssue(errorMessage(error)) }
    finally { setWriting(false) }
  }
  return <Modal title={t('Agent 分析结果')} className="task-preview" close={close} closeDisabled={writing}>
    <div className="dialog-body">
      {display && <div className="report-preview"><ReportPreview previews={display.previews} /></div>}
      {!display && !issue && <p role="status">{t('正在核对原工作表和计算结果…')}</p>}
    </div>
    <div className="dialog-actions">
      {issue && <p className="error" role="alert">{t(issue)}</p>}
      {display && task.designProject ? <p className="muted">{t('复核表随对话保留，可导出 Word 或 PDF。')}</p> :
        display && <p className={display.saved ? 'success' : 'muted'} role="status">
        {display.saved ? t('已保存到「{name}」', { name: display.name }) :
          t('仅向「{name}」追加分析结果和任务记录。', { name: display.name })}</p>}
      <button className="button secondary" type="button" disabled={writing} onClick={close}>{t('关闭')}</button>
      {display?.product && !display.saved && <button type="button" className="button primary" disabled={writing || sourceBusy} onClick={() => void commit()}>
        <Save size={15} />{t(writing ? '正在保存…' : '保存到项目')}</button>}
    </div>
  </Modal>
}
