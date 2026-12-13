import { useEffect, useRef, useState } from 'react'
import { Copy, Database, History, MessageSquare, Pencil, Plus, Send, Settings2, Square, Trash2 } from 'lucide-react'
import { AgentHistoryDialog, useProjectAgent } from './agent-page'
import { runStatuses } from './empirical-report'
import type { AgentRequest, AgentSource } from './agent-page'
import type { AgentRun } from './agent-types'
import { deleteAiConversation, listAiConversations, saveAiConversation } from './ai-conversations'
import type { AgentLink, AiConversation, AiTurn } from './ai-conversations'
import { aiEndpoint, aiPresets, aiReadiness, aiSecret } from './ai-models'
import type { AiPreferences, AiSecrets } from './ai-models'
import { maxAiInput, requestAi } from './ai-service'
import { makeId } from './research'
import type { Project } from './research'
import type { ProjectSummary } from './storage'
import { errorMessage, Modal, PageHeading } from './ui'

const instruction = [
  '你是法学实证分析助手。根据问题协助研究设计、数据处理、统计解读和研究写作。',
  '区分用户提供的事实、统计结果、推断和建议。解释统计量时说明样本口径、方法前提和局限。',
  '不要编造案例、引文或统计量。用户希望你直接使用其项目数据时，请引导其在输入区选择使用项目数据。',
].join(' ')
const activeChatKey = 'legal-empirical-active-conversation'

type Composer = { draft: string; attached: boolean; source: AgentSource }
const emptyComposer: Composer = { draft: '', attached: false, source: { scope: 'filtered' } }
type HistorySelection = { link?: AgentLink; projectId?: string }

function lastConversation() {
  try { return localStorage.getItem(activeChatKey) ?? '' } catch { return '' }
}

function sortConversations(items: AiConversation[]) {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt)
}

function titleFrom(prompt: string) {
  return [...prompt.replace(/\s+/gu, ' ').trim()].slice(0, 34).join('') || '新对话'
}

function analysisGoal(turns: AiTurn[], prompt: string) {
  const exchange: string[] = []
  let remaining = maxAiInput - prompt.length
  for (let i = turns.length - 1; i >= 0 && turns[i].clarification; i--) {
    const portion = `任务目标：${turns[i].prompt}\n澄清问题：${turns[i].answer}\n`
    if (portion.length > remaining) break
    exchange.unshift(portion)
    remaining -= portion.length
  }
  return exchange.length ? exchange.join('') + '补充说明：' + prompt : prompt
}

export default function AiPage({ config, secrets, openSettings, visible, projects, currentProjectId, sourceBusy, changed, openResult, historyRequest }: {
  config: AiPreferences; secrets: AiSecrets; openSettings: () => void; visible: boolean
  projects: ProjectSummary[]; currentProjectId?: string; sourceBusy: boolean
  changed: (project: Project) => void; openResult: (projectId: string, id: string) => void
  historyRequest?: { projectId: string }
}) {
  const [conversations, setConversations] = useState<AiConversation[]>([])
  const conversationsRef = useRef<AiConversation[]>([])
  const [active, setActive] = useState(lastConversation)
  const [loading, setLoading] = useState(true)
  const [storageProblem, setStorageProblem] = useState('')
  const [writeFailures, setWriteFailures] = useState<Record<string, string>>({})
  const [composers, setComposers] = useState<Record<string, Composer>>({})
  const [selected, selectProfile] = useState('')
  const [pending, setPending] = useState<{ id: string; prompt: string }>()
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
  const profile = config.profiles.find(item => item.id === selected) ??
    config.profiles.find(item => item.id === config.defaultId) ?? config.profiles[0]
  const secret = profile ? aiSecret(profile, secrets) : ''
  const warning = profile ? aiReadiness(profile, secret) : '请先在设置中添加模型配置。'
  const model = profile ? profile.name || profile.model : ''
  const destination = profile && !warning ? aiEndpoint(profile.endpoint.trim()).host : ''
  const activePending = pending?.id === id ? pending : undefined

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
    void saveAiConversation(item).then(() => {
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
    if (copyDraft) setComposers(all => ({ ...all, '': emptyComposer, [item.id]: composer }))
    put(item)
    activate(item.id)
    input.current?.focus()
    return item
  }

  function updateComposer(id: string, change: Partial<Composer>) {
    setComposers(all => ({ ...all, [id]: { ...(all[id] ?? emptyComposer), ...change } }))
  }

  function appendTurn(id: string, turn: Omit<AiTurn, 'id'>) {
    const item = conversationsRef.current.find(value => value.id === id)
    if (!item) return
    put({ ...item, title: !item.turns.length && item.title === '新对话' ? titleFrom(turn.prompt) : item.title,
      updatedAt: Date.now(), turns: [...item.turns, { ...turn, id: makeId() }] })
    updateComposer(id, { draft: '' })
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
    enabled: visible && attached, source, changeSource: source => updateComposer(id, { source }),
    answered: (request, answer) => appendTurn(request.conversationId, { prompt: request.prompt, answer, model, clarification: true }),
    saved: (project, run, request) => handleAnalysis(project.id, run, request) })

  const canSend = !loading && !!draft.trim() && !warning && !pending && !agent.busy && (!attached || agent.canPlan)

  async function send() {
    if (!canSend || !profile || current.current) return
    const prompt = draft.trim()
    const thread = conversation ?? create(true)
    setProblem(undefined)
    setNotice('')
    agent.clearFeedback()
    if (attached) {
      const task: AgentRequest = { conversationId: thread.id, prompt, goal: analysisGoal(thread.turns, prompt) }
      void agent.plan(task)
      return
    }

    const controller = new AbortController()
    current.current = controller
    setPending({ id: thread.id, prompt })
    try {
      const messages = thread.turns.slice(-6).flatMap(({ prompt, answer }) =>
        [{ role: 'user' as const, content: prompt }, { role: 'assistant' as const, content: answer }])
      const answer = await requestAi(profile, secret, instruction, [...messages, { role: 'user', content: prompt }], controller.signal)
      if (!controller.signal.aborted) appendTurn(thread.id, { prompt, answer, model })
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
    <PageHeading title="AI 辅助" />
    {(storageProblem || writeFailures[id]) && <p className="error" role="alert">
      {storageProblem ? '读取对话记录失败。' + storageProblem : '此对话尚未保存。' + writeFailures[id]}
      {!storageProblem && conversation && <button className="text-button" type="button" onClick={() => persist(conversation)}>重试保存</button>}
    </p>}
    <div className="ai-layout">
      <aside className="panel ai-chat-sidebar" aria-label="对话列表">
        <div className="ai-chat-list-heading">
          <h2>对话</h2>
          <button type="button" className="button secondary" disabled={loading || agent.busy} onClick={() => create()}>
            <Plus size={16} aria-hidden="true" />新建对话
          </button>
        </div>
        {loading ? <p className="muted" role="status">正在读取对话…</p> :
          !conversations.length ? <p className="muted">暂无对话</p> :
            <ul className="ai-chat-list">{conversations.map(item => <li key={item.id}>
              <button type="button" title={item.title} aria-current={item.id === id ? 'true' : undefined}
                disabled={agent.busy && item.id !== id} onClick={() => activate(item.id)}>
                <MessageSquare size={16} aria-hidden="true" /><span>{item.title}</span>
                {pending?.id === item.id && <small>等待中</small>}
              </button>
            </li>)}</ul>}
      </aside>
      <section className="panel ai-conversation" aria-label="AI 对话">
        <div className="ai-conversation-header">
          <div className="ai-conversation-title">
            <h2>{conversation?.title ?? '新对话'}</h2>
            {conversation && <>
              <button type="button" className="icon-button" aria-label="重命名对话" title="重命名对话" disabled={agent.busy}
                onClick={() => setManage('rename')}><Pencil size={15} aria-hidden="true" /></button>
              <button type="button" className="icon-button" aria-label="删除对话" title="删除对话" disabled={!!activePending || agent.busy}
                onClick={() => { setDeleteProblem(''); setManage('delete') }}><Trash2 size={15} aria-hidden="true" /></button>
            </>}
          </div>
          <div className="actions wrap">
            {profile && <select aria-label="使用的模型" value={profile.id} disabled={!!pending || agent.busy} onChange={event => selectProfile(event.target.value)}>
              {config.profiles.map(item => <option key={item.id} value={item.id}>
                {item.name || aiPresets[item.provider].label}{item.model && ' · ' + item.model}{item.id === config.defaultId ? '（默认）' : ''}
              </option>)}
            </select>}
            <button type="button" className="icon-button" aria-label="项目分析记录" title="项目分析记录"
              disabled={agent.busy} onClick={() => setHistory({ projectId: source.projectId ?? currentProjectId })}>
              <History size={17} aria-hidden="true" />
            </button>
            <button type="button" className="icon-button" aria-label="模型设置" title="模型设置" disabled={!!pending || agent.busy}
              onClick={openSettings}><Settings2 size={17} aria-hidden="true" /></button>
          </div>
        </div>
        <div className="ai-messages" aria-label="对话记录" ref={responseArea}>
          {!conversation?.turns.length && !activePending && <div className="ai-start">
            <p>可以直接提问，也可以选择项目数据生成分析计划。</p>
          </div>}
          {conversation?.turns.map(turn => <div className="ai-turn" key={turn.id}>
            <article className="ai-message ai-message-user"><p>{turn.prompt}</p></article>
            <article className="ai-message ai-message-assistant">
              <div className="ai-message-header">
                <strong>{turn.model || '模型回答'}{turn.clarification ? ' · 待补充信息' : ''}</strong>
                <button type="button" className="text-button" onClick={() => void copy(turn.answer)}>
                  <Copy size={14} aria-hidden="true" />复制
                </button>
              </div>
              <p>{turn.answer}</p>
              {turn.analysis && <button type="button" className="button secondary ai-result-link" disabled={agent.busy}
                onClick={() => setHistory({ link: turn.analysis })}><History size={15} aria-hidden="true" />查看分析结果</button>}
            </article>
          </div>)}
          {activePending && <>
            <article className="ai-message ai-message-user"><p>{activePending.prompt}</p></article>
            <p className="muted ai-wait" role="status">正在等待模型回答…</p>
          </>}
        </div>
        <form className="ai-composer" onSubmit={event => { event.preventDefault(); void send() }}>
          {warning && <p className="notice">{warning}</p>}
          {problem?.id === id && <p className="error" role="alert">{problem.text}</p>}
          {agent.feedback}
          {agent.sourceControls}
          <textarea aria-label={attached ? '分析任务' : '输入问题'} ref={input} rows={3} value={draft} maxLength={maxAiInput}
            placeholder={attached ? '输入想分析的问题或要绘制的图表' : '输入你的研究问题'}
            readOnly={loading || !!activePending || agent.busy} onChange={event => {
              updateComposer(id, { draft: event.target.value })
              setNotice('')
            }} />
          <div className="ai-composer-footer">
            <button type="button" className="button secondary ai-source-toggle" aria-pressed={attached}
              disabled={loading || !!activePending || agent.busy} onClick={() => {
                agent.clearFeedback()
                updateComposer(id, { attached: !attached })
              }}><Database size={16} aria-hidden="true" />使用项目数据</button>
            {destination && <span className="muted ai-destination">{destination}
              {attached ? ' · 发送任务目标与字段、样本摘要' : conversation?.turns.length ? ' · 发送当前问题与本对话最近最多 6 轮内容' : ''}</span>}
            <div className="actions wrap">
              {activePending ? <button type="button" className="button secondary" onClick={stopChat}><Square size={15} />停止等待</button> :
                waitForAgent ? <button type="button" className="button secondary" onClick={agent.stop}><Square size={15} />停止</button> :
                  <button className="button primary" type="submit" disabled={!canSend}>
                    <Send size={15} aria-hidden="true" />{attached ? '生成分析计划' : '发送'}
                  </button>}
            </div>
          </div>
          {notice && <p className="ai-feedback" role="status">{notice}</p>}
        </form>
      </section>
    </div>
    {visible && agent.dialog}
    {visible && history && <AgentHistoryDialog projects={projects} {...history} close={() => setHistory(undefined)}
      openResult={openResult} retry={agent.reviewRetry} retryDisabled={!agent.canRetry || !!pending} />}
    {visible && manage === 'rename' && conversation && <RenameConversation title={conversation.title} save={rename} close={() => setManage(undefined)} />}
    {visible && manage === 'delete' && conversation && <Modal title="删除对话" close={() => setManage(undefined)} closeDisabled={deleting}>
      <div className="dialog-body form-stack">
        <p>删除「{conversation.title}」及其中的对话内容？项目里已保存的分析结果会保留。</p>
        {deleteProblem && <p className="error" role="alert">{deleteProblem}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" disabled={deleting} onClick={() => setManage(undefined)}>取消</button>
        <button type="button" className="button danger" disabled={deleting} onClick={() => void remove()}>{deleting ? '正在删除…' : '删除对话'}</button>
      </div>
    </Modal>}
  </>
}

function RenameConversation({ title, save, close }: { title: string; save: (title: string) => void; close: () => void }) {
  const [name, setName] = useState(title)
  return <Modal title="重命名对话" close={close}>
    <form onSubmit={event => { event.preventDefault(); if (name.trim()) save(name.trim()) }}>
      <div className="dialog-body"><label>对话名称<input autoFocus maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label></div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>取消</button>
        <button className="button primary" type="submit" disabled={!name.trim()}>保存名称</button>
      </div>
    </form>
  </Modal>
}
