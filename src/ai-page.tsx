import './assistant.css'
import { AgentOutcome, AgentProgress, AgentStart, AgentTools } from './assistant-view'
import { runAssistant } from './assistant-agent'
import { designRequested } from './assistant-design'
import { AssistantMenu } from './assistant-menu'
import { AgentPreview } from './agent-preview'
import { bindAgent, fingerprint, sameAgentScope, staleTask, type AgentActivity } from './agent-workspace'
import type { AgentCitation } from './agent-evidence'
import type { Execution } from './agent-research'
import { loadProject } from './storage'
import { useTranslation } from './interface-language'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Copy, Database, Ellipsis, FileDown, History, MessageSquare, Pencil, Plus, Send, Settings2, Square, Trash2 } from 'lucide-react'
import { AgentHistoryDialog, useProjectAgent } from './agent-page'
import { runStatuses } from './empirical-report'
import type { AgentRequest, AgentSource } from './agent-page'
import type { AgentRun } from './agent-types'
import { deleteAiConversation, listAiConversations, saveAiConversation } from './ai-conversations'
import type { AgentLink, AiConversation, AiTurn, GeneratedFile } from './ai-conversations'
import { prepareDocument, FileLinks } from './assistant-files'
import { renderDocuments } from './assistant-document'
import { PublicationDialog, type PublicationJob } from './report-publication-dialog'
import { documentBody, documentGuidance, requestedDocument } from './assistant-document-intent'
import type { Format } from './report-download'
import { AiCallPicker } from './ai-call-picker'
import { aiEndpoint, aiProfileLabel, aiReadiness, aiSecret, aiSecretTarget, callProfile } from './ai-models'
import { AiAnswer } from './ai-answer-view'
import type { AiPreferences, AiSecrets } from './ai-models'
import { maxAiInput, redactAiSecret, requestAi } from './ai-service'
import { makeId } from './research'
import type { Project } from './research'
import type { ProjectSummary } from './storage'
import { errorMessage, Modal } from './ui'

const instruction = [
  '你是法学实证分析助手。根据问题协助研究设计、数据处理、统计解读和研究写作。',
  '区分用户提供的事实、统计结果、推断和建议。解释统计量时说明样本口径、方法前提和局限。',
  '不要编造案例、引文或统计量。用户希望你直接使用其项目数据时，请引导其在输入区选择使用项目数据。',
].join(' ')
const localEngine = ':local'
const activeChatKey = 'legal-empirical-active-conversation'

type Composer = { engine?: string; reference?: string; compact?: boolean; mode?: 'agent' | 'chat'; draft: string; attached: boolean; source: AgentSource }
const emptyComposer: Composer = { draft: '', attached: false, source: { scope: 'filtered' } }
type HistorySelection = { link?: AgentLink; projectId?: string }

function lastConversation() {
  try { return localStorage.getItem(activeChatKey) ?? '' } catch { return '' }
}

function sortConversations(items: AiConversation[]) {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt)
}

function titleFrom(prompt: string) {
  const text = prompt.split('\n')[0].replace(/\s+/gu, ' ').trim()
  if ([...text].length <= 42) return text || '新对话'
  const short = text.split(/[，,。；;]/u)[0].trim()
  return [...short].length >= 8 && [...short].length <= 42 ? short : [...text].slice(0, 40).join('') + '…'
}

function analysisGoal(turns: AiTurn[], prompt: string) {
  const exchange: string[] = []
  let remaining = maxAiInput - prompt.length
  for (let i = turns.length - 1; i >= 0 && turns[i].clarification && !turns[i].task; i--) {
    const portion = `任务目标：${turns[i].prompt}\n澄清问题：${turns[i].answer}\n`
    if (portion.length > remaining) break
    exchange.unshift(portion)
    remaining -= portion.length
  }
  return exchange.length ? exchange.join('') + '补充说明：' + prompt : prompt
}

export default function AiPage({ working, config, secrets, openSettings, visible, projects, currentProjectId, sourceBusy, changed, checkSource, openResult, openCard, historyRequest }: {
  working: (value: boolean) => void
  config: AiPreferences; secrets: AiSecrets; openSettings: () => void; visible: boolean
  projects: ProjectSummary[]; currentProjectId?: string; sourceBusy: boolean
  openCard: (citation: AgentCitation) => void
  checkSource: (projectId: string, id: string) => void
  changed: (project: Project) => void; openResult: (projectId: string, id: string) => void
  historyRequest?: { projectId: string }
}) {
  const t = useTranslation()
  const [conversations, setConversations] = useState<AiConversation[]>([])
  const conversationsRef = useRef<AiConversation[]>([])
  const [active, setActive] = useState(lastConversation)
  const [loading, setLoading] = useState(true)
  const [storageProblem, setStorageProblem] = useState('')
  const [writeFailures, setWriteFailures] = useState<Record<string, string>>({})
  const [composers, setComposers] = useState<Record<string, Composer>>({})
  const [selected, selectProfile] = useState('')
  const [preview, setPreview] = useState<AiTurn>()
  const [publication,setPublication] = useState<PublicationJob>()
  const lastProduct = useRef<Execution>(undefined)
  const unsavedFiles = useRef(new Map<string, GeneratedFile[]>())
  const [pending, setPending] = useState<{ id: string; prompt: string; activity?: AgentActivity }>()
  const [problem, setProblem] = useState<{ id: string; text: string }>()
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState<HistorySelection>()
  const [manage, setManage] = useState<'rename' | 'delete'>()
  const [deleting, setDeleting] = useState(false)
  const [deleteProblem, setDeleteProblem] = useState('')
  const current = useRef<AbortController>(undefined)
  const responseArea = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const conversation = conversations.find(item => item.id === active)
  const id = conversation?.id ?? ''
  const composer = composers[id] ?? emptyComposer
  const { draft, attached, source } = composer
  const reference = conversation?.turns.find(turn => turn.id === composer.reference)
  const resuming = !!reference?.task?.checkpoint && reference.task.goal.trim() === draft.trim()
  const last = conversation?.turns.at(-1)
  const lastAnswer = conversation?.turns.findLast(turn => !turn.documentSource && turn.model !== '本机排版')
  const agentMode = composer.mode ? composer.mode === 'agent' : !lastAnswer || !!lastAnswer.task
  const checkingDesign = agentMode && designRequested(draft)
  const preferred = callProfile(config, 'chat')
  const ready = (p: typeof preferred) => p && p.toolsVerified && !aiReadiness(p, aiSecret(p, secrets))
  const defaultEngine = ready(preferred) ? preferred!.id : localEngine
  // Keep the execution destination with the conversation. Returning to a local
  // task must not send its next turn to a provider selected in a different chat.
  const lastAgent = conversation?.turns.findLast(turn => turn.task)?.task
  const engineId = composer.engine ?? (lastAgent?.local ? localEngine : lastAgent?.engineId ?? defaultEngine)
  const profile = agentMode ? config.profiles.find(item => item.id === engineId) : callProfile(config, 'chat', selected)
  const onDevice = agentMode && engineId === localEngine
  const secret = profile ? aiSecret(profile, secrets) : ''
  const warning = onDevice ? '' : profile ? aiReadiness(profile, secret) ||
    (agentMode && !profile.toolsVerified ? '请先测试模型的工具调用，或选择本机工具。' : '') : '请先在设置中添加模型配置。'
  const model = profile ? aiProfileLabel(profile) : ''
  const destination = profile && !warning ? aiEndpoint(profile.endpoint.trim()).host : ''
  const activePending = pending?.id === id ? pending : undefined
  const sourceProjectId = source.projectId ?? projects.find(item => item.id === currentProjectId)?.id ??
    projects.find(item => item.recordCount)?.id ?? projects[0]?.id
  const paperProject = checkingDesign && attached ? projects.find(item => item.id === sourceProjectId) : undefined
  const locked = !!pending || !!publication || deleting || loading

  useEffect(() => {
    let alive = true
    void listAiConversations().then(items => {
      if (!alive) return
      replaceConversations(sortConversations(items))
      setActive(previous => items.some(item => item.id === previous) ? previous : sortConversations(items)[0]?.id ?? '')
    }, error => { if (alive) setStorageProblem(errorMessage(error)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false; current.current?.abort() }
  }, [])

  useEffect(() => {
    if (visible && historyRequest) setHistory({ projectId: historyRequest.projectId })
  }, [historyRequest])

  useEffect(() => {
    if (visible && responseArea.current) responseArea.current.scrollTop = responseArea.current.scrollHeight
  }, [id, conversation?.turns, activePending, visible])

  function replaceConversations(items: AiConversation[]) {
    conversationsRef.current = items
    setConversations(items)
  }

  function persist(item: AiConversation) {
    const files = unsavedFiles.current.get(item.id)
    void saveAiConversation(item, files).then(() => {
      if (files && unsavedFiles.current.get(item.id) === files) unsavedFiles.current.delete(item.id)
      if (conversationsRef.current.find(value => value.id === item.id) === item) {
        setWriteFailures(all => ({ ...all, [item.id]: '' }))
      }
    }, error => {
      if (conversationsRef.current.find(value => value.id === item.id) === item) {
        setWriteFailures(all => ({ ...all, [item.id]: errorMessage(error) }))
      }
    })
  }

  function put(item: AiConversation) {
    replaceConversations(sortConversations([item, ...conversationsRef.current.filter(value => value.id !== item.id)]))
    persist(item)
  }

  function activate(id: string) {
    setActive(id)
    setNotice('')
    agent.clearFeedback()
    try { localStorage.setItem(activeChatKey, id) } catch { /* The conversation itself is stored in IndexedDB. */ }
  }

  function create(copyDraft = false) {
    const item: AiConversation = { id: makeId(), title: '新对话', updatedAt: Date.now(), turns: [] }
    setComposers(all => copyDraft ? { ...all, '': emptyComposer, [item.id]: composer } :
      { ...all, [item.id]: { ...emptyComposer, engine: agentMode && warning ? localEngine : engineId, mode: agentMode ? 'agent' : 'chat' } })
    put(item)
    activate(item.id)
    input.current?.focus()
    return item
  }

  function updateComposer(id: string, change: Partial<Composer>) {
    setComposers(all => ({ ...all, [id]: { ...(all[id] ?? emptyComposer), ...change } }))
  }

  function appendTurn(id: string, turn: Omit<AiTurn, 'id'>, files?: GeneratedFile[], retainDraft = false) {
    const item = conversationsRef.current.find(value => value.id === id)
    if (!item) return
    if (files?.length) unsavedFiles.current.set(id, [...(unsavedFiles.current.get(id) ?? []), ...files])
    put({ ...item, title: !item.turns.length && item.title === '新对话' ? titleFrom(turn.prompt) : item.title,
      updatedAt: Date.now(), turns: [...item.turns, { ...turn, id: makeId() }] })
    if (!retainDraft) updateComposer(id, { draft: '', reference: undefined })
  }

  function handleAnalysis(projectId: string, run: AgentRun, request?: AgentRequest) {
    const analysis = { projectId, runId: run.id }
    const answer = run.answer || `${runStatuses[run.status]}。统计结果 ${run.resultIds.length} 项，图表 ${run.charts.length} 幅。`
    if (request) {
      appendTurn(request.conversationId, { prompt: request.prompt, answer, model: run.model, analysis })
      updateComposer(request.conversationId, { attached: false })
      return
    }
    for (const item of conversationsRef.current) {
      if (!item.turns.some(turn => turn.analysis?.projectId === projectId && turn.analysis.runId === run.id)) continue
      put({ ...item, updatedAt: Date.now(), turns: item.turns.map(turn =>
        turn.analysis?.projectId === projectId && turn.analysis.runId === run.id ? { ...turn, answer, model: run.model } : turn) })
    }
  }

  const agent = useProjectAgent<AgentRequest>({ projects, currentProjectId, profile, secret, sourceBusy, changed,
    enabled: visible && attached && !checkingDesign, source: { ...source, projectId: sourceProjectId }, local: onDevice,
    toolLabels: [],
    changeSource: source => { agent.clearFeedback(); updateComposer(id, { source, reference: undefined }) },
    answered: (request, answer) => appendTurn(request.conversationId, { prompt: request.prompt, answer, model, clarification: true }),
    saved: (project, run, request) => handleAnalysis(project.id, run, request) })

  const target = !checkingDesign && attached && agent.sourceSheet ? agent.sourceSheet : undefined
  const selectedSource = () => ({ ...source, projectId: sourceProjectId, worksheetId: source.worksheetId ?? target?.dataset.id })
  function prepare(goal: string, attach: boolean) {
    if (locked || agent.busy) return
    agent.clearFeedback()
    setNotice('')
    setProblem(undefined)
    updateComposer(id, { reference: undefined, compact: false, draft: goal, attached: attach, source: selectedSource() })
    input.current?.focus()
  }
  function followUp(turn: AiTurn, goal: string, mode: 'follow' | 'retry' | 'local' | 'resume' = 'follow') {
    const binding = turn.task?.binding
    const paper = turn.task?.designProject
    const choose = turn.task?.clarification === 'sheet'
    updateComposer(id, { mode: 'agent', engine: mode === 'local' || turn.task?.local ? localEngine : turn.task?.engineId ?? engineId,
      compact: false, draft: goal, attached: !!binding || !!paper || choose,
      reference: (mode === 'follow' || mode === 'resume') && !choose ? turn.id : undefined,
      source: binding ? { projectId: binding.projectId, worksheetId: binding.worksheetId, scope: binding.scope } : { projectId: paper?.id, scope: 'filtered' } })
    setNotice('')
    setProblem(undefined)
    agent.clearFeedback()
    input.current?.focus()
  }
  function savedTask(project: Project, turn: AiTurn) {
    changed(project)
    const thread = conversationsRef.current.find(item => item.turns.some(entry => entry.id === turn.id))
    if (thread && turn.task) {
      const analysis: AgentLink = { projectId: project.id, runId: turn.task.id }
      put({ ...thread, updatedAt: Date.now(), turns: thread.turns.map(item => item.id === turn.id ? { ...item, analysis } : item) })
    }
  }

  const inProgress = !!preview || !!publication || !!pending || agent.busy || deleting || Object.values(composers).some(item => item.draft.trim()) ||
    Object.values(writeFailures).some(Boolean)
  useEffect(() => working(inProgress), [working, inProgress])
  const request = requestedDocument(draft, reference ?? lastAnswer)
  const previous = last?.documentSource ? conversation?.turns.find(turn => turn.id === last.documentSource) : last
  const reusable = previous && !previous.clarification && (!previous.task || previous.task.status === 'completed')
  const priorScope = previous?.task?.binding
  const sameSelection = !attached || !!(priorScope && target && target.projectId === priorScope.projectId &&
    target.dataset.id === priorScope.worksheetId && (target.dataset.revision ?? 0) === priorScope.revision &&
    source.scope === priorScope.scope)
  const priorDocument = request?.previous && reusable && !reference && !checkingDesign &&
    (request.explicitSource || sameSelection) ? previous : undefined
  const localFile = !!(request && (priorDocument || documentBody(draft)))
  const canSend = !locked && !!draft.trim() && !agent.busy && (localFile || !warning &&
    (!attached || (agentMode ? !!(target || paperProject) && !sourceBusy : agent.canPlan)))

  async function send(exportTurn?: AiTurn, format?: Format|'formal') {
    if (current.current || (exportTurn ? locked || agent.busy : !canSend)) return
    const prompt = Object.values(secrets).filter(entry => entry.value.length >= 8)
      .reduce((text, entry) => redactAiSecret(text, entry.value), exportTurn ? (format === 'formal' ? '生成正式科技报告 Word 和 PDF' : format === 'pdf' ? '生成 PDF' : '生成 Word') : redactAiSecret(draft.trim(), secret))
    const intent = requestedDocument(prompt, reference ?? lastAnswer)
    const prior = exportTurn?.documentSource ? conversation?.turns.find(v => v.id === exportTurn.documentSource) : exportTurn ?? priorDocument
    const material = !exportTurn && intent ? documentBody(prompt) : undefined
    if (intent && (exportTurn || prior)) {
      intent.limited ||= !!(exportTurn ?? last)?.limited
    }
    const thread = conversation ?? create(true)
    setProblem(undefined)
    setNotice('')
    agent.clearFeedback()
    if (attached && !agentMode && !prior && !material) {
      const task: AgentRequest = { conversationId: thread.id, prompt, goal: analysisGoal(thread.turns, prompt) }
      void agent.plan(task)
      return
    }

    const controller = new AbortController()
    current.current = controller
    const start = { id: thread.id, prompt }
    const reportProgress = (activity: AgentActivity) => {
      if (current.current === controller) setPending({ ...start, activity })
    }
    async function finish(turn: Omit<AiTurn,'id'>, source?: AiTurn) {
      if (!intent || turn.clarification || (turn.task && turn.task.status !== 'completed')) {
        appendTurn(thread.id, turn)
        return
      }
      const item = source ?? { ...turn, id: makeId() }
      const notify = (label: string) => reportProgress({ label, steps: [], requests: turn.task?.requests ?? 0 })
      notify('正在核对报告内容')
      try {
        const report = await prepareDocument(item,intent,lastProduct.current,controller.signal)
        controller.signal.throwIfAborted()
        const attach = (files:GeneratedFile[]) => {
          const documents = files.map(({ id, name, format, size }) => ({ id, name, format, size }))
          const details = [documents.map(file => file.format === 'pdf' ? 'PDF' : 'Word').join('、')]
          if (intent.formal) details.push('正式科技报告')
          if (report.blocks.some(b => b.kind === 'table')) details.push('三线表')
          if (report.blocks.some(b => b.kind === 'chart')) details.push('矢量图')
          if (turn.task) turn.task.steps.push({label:'生成报告',stage:'verify',detail:details.join(' · ')})
          appendTurn(thread.id,{...turn,documents,tableStyle:intent.tableStyle,limited:intent.limited,documentLayout:intent},files,!!exportTurn)
        }
        if (intent.formal) {
          // The author fills in publication details locally after the analysis.
          // Keep the analytical answer if they decide to leave without files.
          setPublication({report,formats:intent.formats,finish:files => {
            setPublication(undefined)
            if (files) attach(files)
            else if (!source && turn.model !== '本机排版') appendTurn(thread.id,turn)
          }})
          return
        }
        const files = await renderDocuments(report,intent.formats,controller.signal,notify)
        controller.signal.throwIfAborted()
        attach(files)
      } catch (e) {
        const text = controller.signal.aborted ? '已停止生成文件。' : errorMessage(e)
        if (source) { setProblem({ id: thread.id, text }); return }
        appendTurn(thread.id, { ...turn, documentIssue: text })
      }
    }
    setPending(agentMode ? { ...start, activity: { label: '准备任务', steps: [], requests: 0 } } : start)
    try {
      if (prior && !material && !exportTurn && !intent?.explicitSource && attached && prior.task?.binding) {
        const scope = prior.task.binding
        const active = await bindAgent(await loadProject(scope.projectId), scope, controller.signal)
        if (!sameAgentScope(scope, active.binding)) throw new Error(staleTask)
      }
      if (prior || material) {
        await finish({ prompt, model: '本机排版', documentSource: material ? undefined : prior?.id, answer: material || '' }, material ? undefined : prior)
        return
      }
      if (agentMode) {
        const selection = target && { projectId: target.projectId, worksheetId: target.dataset.id, scope: source.scope }
        if (selection) updateComposer(thread.id, { source: selection })
        const workspace = selection && await bindAgent(await loadProject(selection.projectId), selection, controller.signal)
        if (workspace && target && (workspace.binding.revision !== (target.dataset.revision ?? 0) ||
            source.scope === 'filtered' && JSON.stringify(workspace.scope.rules) !== JSON.stringify(target.rules))) throw new Error(staleTask)
        if (reference?.task?.binding && !sameAgentScope(reference.task.binding, workspace?.binding)) throw new Error(staleTask)
        const turns = reference ? thread.turns.slice(0, thread.turns.indexOf(reference) + 1) : thread.turns
        const result = await runAssistant({ prompt, turns, workspace, profile, secret, resumeFrom: resuming ? reference?.id : undefined,
          designProject: paperProject && { id: paperProject.id, name: paperProject.name },
          signal: controller.signal, progress: reportProgress })
        if (current.current !== controller) return
        if (result.product) lastProduct.current = result.product
        await finish({ prompt, answer: result.answer, model: result.task.model, task: result.task })
        if (selection) updateComposer(thread.id, { compact: result.task.status === 'completed' })
        if (paperProject && result.task.status !== 'failed' && result.task.status !== 'stopped') {
          updateComposer(thread.id, { attached: false, compact: false, source: { projectId: paperProject.id, scope: 'filtered' } })
        }
        if (result.task.status === 'stopped' || result.task.status === 'failed') updateComposer(thread.id, { draft: prompt })
        return
      }
      if (!profile) return
      const chatContext = await fingerprint([profile.id, profile.model.trim(), aiSecretTarget(profile)])
      const messages = thread.turns.filter(turn => !turn.task && !turn.analysis && turn.chatContext === chatContext).slice(-6).flatMap(({ prompt, answer }) =>
        [{ role: 'user' as const, content: prompt }, { role: 'assistant' as const, content: answer }])
      const answer = await requestAi(profile, secret, instruction + (intent ? '\n' + documentGuidance : ''), [...messages, { role: 'user', content: prompt }], controller.signal)
      if (!controller.signal.aborted) await finish({ prompt, answer, model, chatContext })
    } catch (error) {
      if (!controller.signal.aborted) setProblem({ id: thread.id, text: errorMessage(error) })
    } finally {
      if (current.current === controller) {
        current.current = undefined
        setPending(undefined)
      }
    }
  }

  function stopChat() {
    current.current?.abort()
    if (activePending?.activity) return
    current.current = undefined
    setPending(undefined)
    setNotice('已停止等待，输入已保留。')
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setNotice('已复制回答。')
    } catch { setNotice('复制失败，请选中文本后复制。') }
  }

  function rename(title: string) {
    const item = conversationsRef.current.find(value => value.id === id)
    if (item) put({ ...item, title })
    setManage(undefined)
  }

  async function remove() {
    setDeleting(true)
    setDeleteProblem('')
    try {
      await deleteAiConversation(id)
      unsavedFiles.current.delete(id)
      if (lastProduct.current && conversation?.turns.some(turn => turn.task?.id === lastProduct.current?.run.id)) lastProduct.current = undefined
      const remaining = conversationsRef.current.filter(item => item.id !== id)
      replaceConversations(remaining)
      setComposers(all => {
        const next = { ...all }
        delete next[id]
        return next
      })
      activate(remaining[0]?.id ?? '')
      setManage(undefined)
    } catch (error) { setDeleteProblem(errorMessage(error)) }
    finally { setDeleting(false) }
  }

  const waitForAgent = agent.stage === 'planning' || agent.stage === 'running' || agent.stage === 'summarizing'
  return <>
    {(storageProblem || writeFailures[id]) && <p className="error" role="alert">
      {storageProblem ? t('读取对话记录失败。') + storageProblem : t('此对话尚未保存。') + writeFailures[id]}
      {!storageProblem && conversation && <button className="text-button" type="button" onClick={() => persist(conversation)}>{t('重试保存')}</button>}
    </p>}
    <div className="ai-layout">
      <section className="ai-conversation" aria-label={t('AI 对话')} data-blank={!conversation?.turns.length && !activePending}>
        <div className="ai-conversation-header">
          <div className="ai-conversation-title">
            <AssistantMenu className="ai-recents" trigger={<History size={19} />} label={t('历史记录')}>
        {loading ? <p className="muted" role="status">{t('正在读取对话…')}</p> :
          !conversations.length ? <p className="muted">{t('暂无对话')}</p> :
            <ul className="ai-chat-list">{conversations.map(item => <li key={item.id}>
              <button type="button" title={item.title} aria-current={item.id === id ? 'true' : undefined}
                disabled={agent.busy && item.id !== id} onClick={() => activate(item.id)}>
                <MessageSquare size={16} aria-hidden="true" /><span>{item.title}</span>
                {pending?.id === item.id && <small>{t(pending.activity ? '执行中' : '等待中')}</small>}
              </button>
            </li>)}</ul>}
            </AssistantMenu>
            <h1>{conversation?.title ?? t('新对话')}</h1>
          </div>
          <div className="actions">
            {agentMode ? <select className="ai-call-picker" aria-label={t('Agent 执行方式')} value={engineId}
              disabled={locked || agent.busy} onChange={event => { updateComposer(id, { engine: event.target.value, reference: undefined }); setProblem(undefined); setNotice('') }}>
              <option value={localEngine}>{t('本机工具')}</option>
              {config.profiles.map(item => <option key={item.id} value={item.id}>
                {aiProfileLabel(item)}{!item.toolsVerified ? t('（需测试工具）') : ''}</option>)}
              {!profile && !onDevice && <option value={engineId}>{t('模型配置已移除')}</option>}
            </select> : <AiCallPicker config={config} usage="chat" selected={selected} disabled={!!pending || agent.busy}
              change={selectProfile} label={t('对话调用模型')} />}
            <button type="button" className="icon-button" title={t('新建对话')} aria-label={t('新建对话')}
              disabled={loading || agent.busy || deleting} onClick={() => create()}><Plus size={20} /></button>
            <AssistantMenu label={t('对话选项')} className="ai-options" trigger={<Ellipsis size={20} />}>
              <div className="assistant-switch" role="group" aria-label={t('工作模式')}>
      {(['agent', 'chat'] as const).map(mode => <button type="button" key={mode} aria-pressed={agentMode === (mode === 'agent')}
        disabled={locked || agent.busy} onClick={() => {
          agent.clearFeedback()
          setNotice('')
          setProblem(undefined)
          if (agentMode !== (mode === 'agent')) updateComposer(id, { mode, compact: false, attached: false, reference: undefined })
        }}>{mode === 'agent' ? 'Agent' : t('普通对话')}</button>)}
    </div>
              <button type="button" disabled={!!pending || agent.busy} onClick={openSettings}><Settings2 size={16} />{t('模型设置')}</button>
              <button type="button" disabled={agent.busy} onClick={() => setHistory({ projectId: source.projectId ?? currentProjectId })}>
                <History size={16} />{t('项目分析记录')}
              </button>
              {conversation && <>
                <button type="button" disabled={agent.busy} onClick={() => setManage('rename')}><Pencil size={16} />{t('重命名对话')}</button>
                <button type="button" disabled={!!activePending || agent.busy} onClick={() => { setDeleteProblem(''); setManage('delete') }}>
                  <Trash2 size={16} />{t('删除对话')}</button>
              </>}
            </AssistantMenu>
          </div>
        </div>
        <div className="ai-messages" aria-label={t('对话记录')} ref={responseArea}>
          {!conversation?.turns.length && !activePending && (agentMode ?
            <AgentStart /> :
            <div className="ai-start"><p>{t('有什么想讨论的？')}</p></div>)}
          {conversation?.turns.map(turn => <div className="ai-turn" key={turn.id}>
            <article className="ai-message ai-message-user"><p>{turn.prompt}</p></article>
            <article className={'ai-message ai-message-assistant' + (turn.task ? ' agent-response' : '')}>
              {turn.task ? <AgentOutcome task={turn.task} turn={turn} openCard={openCard} checkSource={checkSource} disabled={locked || agent.busy} preview={() => setPreview(turn)}
                hasDraft={!!draft.trim() && draft.trim() !== turn.prompt} retry={mode => followUp(turn, turn.task?.goal || turn.prompt, mode)}
                history={() => setHistory({ link: turn.analysis })}
                followUp={text => followUp(turn, text)} /> : turn.answer && <AiAnswer text={turn.answer} style={turn.tableStyle} />}
              <FileLinks id={id} turn={turn} pending={unsavedFiles.current.get(id)} />
              {!!turn.answer && <div className="ai-message-actions">
                <button type="button" className="icon-button" title={t('复制')} aria-label={t('复制')} onClick={() => void copy(turn.answer)}>
                  <Copy size={15} aria-hidden="true" />
                </button>
                {!turn.clarification && (!turn.task || turn.task.status === 'completed') &&
                  <AssistantMenu trigger={<><FileDown size={16} />{t('生成文件')}</>} label={t('生成文件')} className="ai-export">
                    {!turn.documents?.some(f => f.format === 'docx') &&
                      <button type="button" disabled={locked || agent.busy} onClick={() => void send(turn, 'docx')}>{t('生成 Word')}</button>}
                    {!turn.documents?.some(f => f.format === 'pdf') &&
                      <button type="button" disabled={locked || agent.busy} onClick={() => void send(turn, 'pdf')}>{t('生成 PDF')}</button>}
                    <button type="button" disabled={locked || agent.busy} onClick={() => void send(turn, 'formal')}>{t('正式科技报告')}</button>
                  </AssistantMenu>}
              </div>}
              {!turn.task && turn.analysis && <button type="button" className="button secondary ai-result-link" disabled={agent.busy}
                onClick={() => setHistory({ link: turn.analysis })}><History size={15} aria-hidden="true" />{t('查看分析结果')}</button>}
            </article>
          </div>)}
          {activePending && <>
            <article className="ai-message ai-message-user"><p>{activePending.prompt}</p></article>
            {activePending.activity ? <AgentProgress activity={activePending.activity} /> :
              <p className="muted ai-wait" role="status">{t('正在等待模型回答…')}</p>}
          </>}
        </div>
        <form className="ai-composer" onSubmit={event => { event.preventDefault(); void send() }}>
          {warning && !localFile && <p className="notice">{t(warning)} <button className="text-button" type="button" onClick={openSettings}>{t('模型设置')}</button></p>}
          {problem?.id === id && <p className="error" role="alert">{t(problem.text)}</p>}
          {agent.feedback}
          {attached && <fieldset className="assistant-source" disabled={locked || agent.busy}>
            {checkingDesign ? <label className="agent-design-project">{t('论文所在项目')}
              <select value={paperProject?.id ?? ''} onChange={event => updateComposer(id, {
                source: { scope: 'filtered', projectId: event.target.value }, reference: undefined,
              })}>
                {!paperProject && <option value="">{t(projects.length ? '请选择项目' : '暂无项目')}</option>}
                {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </label> : agentMode && composer.compact && target ?
              <button type="button" className="task-source-line" aria-expanded={false}
                onClick={() => updateComposer(id, { compact: false })}>
                <Database size={15} /><span>{projects.find(item => item.id === target.projectId)?.name} / {agent.sourceName}</span>
                <small>{t(source.scope === 'filtered' ? '按样本规则' : '全部记录')} · {t('{n} 条', { n: agent.sample })}</small>
                <span>{t('调整范围')}</span><ChevronDown size={15} />
              </button> : agent.sourceControls}
            {agentMode && target && !composer.compact && !checkingDesign && <div className="agent-fields" aria-label={t('插入字段名')}>
              <span>{t('插入字段')}</span>
              {target.dataset.variables.filter(field => field.type !== 'identifier').map(field => <button key={field.id} type="button"
                title={field.name} onClick={() => {
                  updateComposer(id, { draft: (draft.trimEnd() + ' ' + field.name + ' ').trimStart().slice(0, maxAiInput) })
                  input.current?.focus()
                }}>{field.name}</button>)}
              {target.question && <button type="button" onClick={() => prepare(target.question!, true)} disabled={!!draft.trim()}>{t('使用项目研究问题')}</button>}
            </div>}
          </fieldset>}
          {agentMode && reference && <div className="task-reference">
            <span title={reference.prompt}>{t(resuming ? '复核原结果后续做' : '接续任务')} · {reference.prompt}</span>
            <button className="text-button" type="button" disabled={locked} onClick={() => {
              updateComposer(id, { reference: undefined })
              setProblem(undefined)
            }}>{t('取消引用')}</button>
          </div>}
          <textarea aria-label={agentMode ? t('任务目标') : attached ? t('分析任务') : t('输入问题')} ref={input} rows={3} value={draft} maxLength={maxAiInput}
            placeholder={agentMode ? t((reference ?? last)?.task?.status === 'question' ? '补充信息后继续执行' : '输入研究任务，或粘贴要整理的内容') :
              attached ? t('输入想分析的问题或要绘制的图表') : t('输入你的研究问题')}
            onKeyDown={event => {
              if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && event.key === 'Enter' && !event.shiftKey && !event.altKey) {
                event.preventDefault()
                void send()
              }
            }}
            readOnly={loading || !!activePending || agent.busy} onChange={event => {
              updateComposer(id, { draft: event.target.value })
              setNotice('')
            }} />
          <div className="ai-composer-footer">
            {agentMode && <AgentTools prepare={prepare} disabled={locked || !!draft.trim()} />}
            <button type="button" className="button secondary ai-source-toggle" aria-pressed={attached} aria-label={t('使用项目数据')}
              disabled={locked || agent.busy} onClick={() => {
                agent.clearFeedback()
                setProblem(undefined)
                updateComposer(id, { compact: false, attached: !attached, source: selectedSource(), reference: undefined })
              }}><Database size={16} aria-hidden="true" />{t(attached ? '移除数据' : '项目数据')}</button>
            {destination && !localFile && <AssistantMenu className="ai-destination" label={t('查看发送范围')}
              trigger={<span>{destination}</span>}>
              <p>{agentMode ? t(checkingDesign ? '发送任务和提纲核对摘要' : attached ? '发送任务、字段名与统计摘要' : '发送任务和相关上下文') :
                t(attached ? '发送任务目标与字段、样本摘要' : '发送当前问题与同一模型最近最多 6 轮普通对话')}</p>
              {agentMode && !checkingDesign && <p>{t('使用同一工作表和模型最近最多 4 轮任务。单次最多调用模型 10 次，可随时停止。')}</p>}
            </AssistantMenu>}
            <div className="actions wrap">
              {activePending ? <button type="button" className="button secondary" onClick={stopChat}><Square size={15} />{t(activePending.activity ? '停止任务' : '停止等待')}</button> :
                waitForAgent ? <button type="button" className="button secondary" onClick={agent.stop}><Square size={15} />{t('停止')}</button> :
                  <button className="button primary ai-submit" type="submit" disabled={!canSend}
                    aria-label={agentMode ? t(resuming ? '开始续做' : '开始执行') : attached ? t('生成分析计划') : t('发送')}
                    title={agentMode ? t(resuming ? '开始续做' : '开始执行') : attached ? t('生成分析计划') : t('发送')}>
                    <Send size={17} aria-hidden="true" />{resuming ? t('开始续做') : !agentMode && attached ? t('生成分析计划') : null}
                  </button>}
            </div>
          </div>
          {checkingDesign && destination && <span className="task-disclosure">{t('正文、实验记录和工作表内容留在本机。')}</span>}
          {notice && <p className="ai-feedback" role="status">{t(notice)}</p>}
        </form>
      </section>
    </div>
    {visible && agent.dialog}
    {visible && publication && <PublicationDialog {...publication}/>}
    {visible && preview && <AgentPreview turn={preview} cached={lastProduct.current} sourceBusy={sourceBusy}
      saved={savedTask} close={() => setPreview(undefined)} />}
    {visible && history && <AgentHistoryDialog projects={projects} {...history} close={() => setHistory(undefined)}
      openResult={openResult} retry={agent.reviewRetry} local={onDevice} retryDisabled={!agent.canRetry || !!pending} />}
    {visible && manage === 'rename' && conversation && <RenameConversation title={conversation.title} save={rename} close={() => setManage(undefined)} />}
    {visible && manage === 'delete' && conversation && <Modal title={t('删除对话')} close={() => setManage(undefined)} closeDisabled={deleting}>
      <div className="dialog-body form-stack">
        <p>{t('删除「{name}」及其中的对话内容？项目里已保存的分析结果会保留。', { name: conversation.title })}</p>
        {deleteProblem && <p className="error" role="alert">{deleteProblem}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" disabled={deleting} onClick={() => setManage(undefined)}>{t('取消')}</button>
        <button type="button" className="button danger" disabled={deleting} onClick={() => void remove()}>{deleting ? t('正在删除…') : t('删除对话')}</button>
      </div>
    </Modal>}
  </>
}

function RenameConversation({ title, save, close }: { title: string; save: (title: string) => void; close: () => void }) {
  const t = useTranslation()
  const [name, setName] = useState(title)
  return <Modal title={t('重命名对话')} close={close}>
    <form onSubmit={event => { event.preventDefault(); if (name.trim()) save(name.trim()) }}>
      <div className="dialog-body"><label>{t('对话名称')}<input autoFocus maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label></div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button className="button primary" type="submit" disabled={!name.trim()}>{t('保存名称')}</button>
      </div>
    </form>
  </Modal>
}
