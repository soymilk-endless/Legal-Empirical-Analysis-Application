import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy, Download, FilePenLine, Table2, Upload, Map as MapIcon, PencilRuler, CalendarDays, Play, Plus,
  Cpu, Link2, Undo2, Redo2, Network, Trophy, Flag, X, Expand, Minimize } from 'lucide-react'
import { downloadFile } from './files'
import { studyVector } from './study-vector'
import { copyToClipboard } from './copy-text'
import { directionName } from './project-direction'
import { readStudyStep, rememberStudyStep, readStudyView, rememberStudyView, savedStudyStep } from './study-position'
import { downloadProjectTemplate } from './project-template'
import { useTranslation } from './interface-language'
import { ProjectColumns, type SheetContext } from './project-columns'
import { type Advice, profileOf, profilePath, studySteps } from './project-profile'
import { makeId, type Project, type Settings } from './research'
import { Modal } from './ui'
import {
  addNode, blankBoard, changeNode, connect, describeLink, disconnect, makeStudyNode, maxLinks, maxNodes, moveToLink,
  nextMission, nodeRoles, parallelNode, removeNode, type Connection, type NodeRole, type StudyBoard,
  type StudyNode, type StudyTool, type StudyView,
} from './study-board'
import { researchTarget, toolNames } from './study-ai'
import { StudyMap, nodeTitle } from './study-map'
import { CopyRoute, EdgeEditor, EffectReview, Mission, NodeEditor, RoutePlan, type PatchNode } from './study-schedule'
import './study-board.css'

export type AnalysisLink = (method: Settings['method'], advice?: Advice) => void

const prompts = {
  empirical: ['想研究什么法律问题？', '记录样本范围、资料来源和变量口径', '记录主要发现与核验过程', '总结发现、适用范围和局限'],
  economics: ['想考察哪项法律制度及其影响？', '记录比较基准和成本、收益的衡量方式', '记录估计结果与替代解释', '总结制度影响和结论边界'],
  ai: ['想解决什么法律研究问题？', '记录研究思路和验证方案', '记录实验结果与误差分析', '总结研究发现和局限'],
}

function StudySummary({ title, category, values, close, edit }: {
  title: string; category: string; values: string[]; close: () => void; edit: (index: number) => void
}) {
  const t = useTranslation()
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'failed'>('ready')
  const sections = studySteps.flatMap((label, index) =>
    values[index].trim() ? [{ label: t(label), value: values[index], index }] : [])
  async function copyNotes() {
    const parts = sections.map(({ label, value }) => label + '\n' + value)
    setStatus('copying')
    try {
      await copyToClipboard([title + '\n' + category, ...parts].join('\n\n'))
      setStatus('copied')
    } catch { setStatus('failed') }
  }
  return <Modal title={t('研究笔记')} close={close} className="study-summary">
    <div className="dialog-body">
      <h3>{title}</h3><p className="muted">{category}</p>
      {sections.map(({ label, value, index }) => <section key={index}>
        <button type="button" className="text-button" onClick={() => edit(index)}>
          {label}<ChevronRight size={14} /></button>
        <p>{value}</p>
      </section>)}
    </div>
    <footer className="dialog-actions">
      <span role="status">{status === 'failed' ? t('复制失败，请选中文本后复制。') : status === 'copied' ? t('已复制') : ''}</span>
      <button type="button" className="button secondary" onClick={copyNotes} disabled={status === 'copying'}>
        <Copy size={15} />{t('复制笔记')}</button>
    </footer>
  </Modal>
}

type WorkspaceProps = {
  project: Project; save: (next: Project, typing?: boolean) => void; sheet: SheetContext; model: AnalysisLink
  createSheet: () => void; importData: () => void; report: () => void; dataPage: () => void; results: () => void
  research: (target?: StudyTool) => void; coding: () => void; sample: () => void
}

function StudyNotes({ project, save, sheet, model, createSheet, importData, report, dataPage, results }: WorkspaceProps) {
  const t = useTranslation()
  const topic = profileOf(project.profile)
  const direction = project.direction ?? 'empirical'
  const notes = project.designNotes?.[direction] ?? ['', '', '']
  const values = [project.question ?? '', ...notes]
  const [step, setStep] = useState(() => readStudyStep(project.id, direction, values))
  const lastStored = useRef<number | undefined>(undefined)
  const restoreFocus = useRef(false)
  const [summary, setSummary] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const data = project.dataset
  const filled = values.filter(value => value.trim()).length
  const finalStep = studySteps.length - 1

  useLayoutEffect(() => {
    if (!summary && restoreFocus.current) {
      restoreFocus.current = false
      field.current?.focus()
    }
  }, [summary])

  function remember(index: number) {
    if (lastStored.current === index) return
    lastStored.current = index
    rememberStudyStep(project.id, direction, index)
  }

  function change(value: string) {
    remember(step)
    if (!step) save({ ...project, question: value }, true)
    else {
      const updated = notes.map((note, i) => i === step - 1 ? value : note)
      save({ ...project, designNotes: { ...project.designNotes, [direction]: updated } }, true)
    }
  }
  function show(index: number) {
    setStep(index)
    remember(index)
    if (summary) {
      restoreFocus.current = true
      setSummary(false)
    } else field.current?.focus({ preventScroll: true })
  }

  return <div className="design-workspace">
    <section className="panel design-notes">
      <div className="panel-header">
        <h2><FilePenLine size={17} />{t('研究笔记')}</h2>
        <div className="actions">
          {!!filled && <button className="text-button" type="button" onClick={() => setSummary(true)}>{t('查看笔记')}</button>}
          <span className="muted">{filled} / {studySteps.length}</span>
        </div>
      </div>
      <div className="design-writing">
        <nav aria-label={t('研究步骤')}>
          {studySteps.map((label, index) => <button type="button" key={label} aria-current={index === step ? 'step' : undefined}
            onClick={() => show(index)}>
            <span data-done={!!values[index].trim()}>{values[index].trim() ? <Check size={13} aria-label={t('已填写')} /> : index + 1}</span>
            {t(label)}
          </button>)}
        </nav>
        <div className="design-edit">
          <label>{t(studySteps[step])}
            <textarea ref={field} value={values[step]} rows={6} maxLength={step === 0 ? 1500 : 3000}
              placeholder={t(prompts[direction][step])} onChange={event => change(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing && step < finalStep) {
                  event.preventDefault(); show(step + 1)
                }
              }} />
          </label>
          <div className="actions wrap study-navigation">
            {step > 0 && <button className="text-button" onClick={() => show(step - 1)}><ChevronLeft size={14} />{t('上一步')}</button>}
            {step < finalStep && <button className="text-button next-step" onClick={() => show(step + 1)}>{t('下一步')}<ChevronRight size={14} /></button>}
          </div>
          {(step === 1 || step === 2 && !data && direction !== 'ai') &&
            <div className="study-actions actions wrap">
              {data ? <button className="button secondary" onClick={dataPage}><Table2 size={15} />{t('查看数据')}</button> :
                <button className="button secondary" onClick={createSheet}><Table2 size={15} />{t('手工建表')}</button>}
              <button className="button secondary" onClick={importData}><Upload size={15} />{t('导入数据')}</button>
              {topic && <button className="text-button" onClick={() => downloadProjectTemplate(topic.id, t)}><Download size={15} />{t('下载 Excel 模板')}</button>}
            </div>}
          {step === 2 && data && topic && direction !== 'ai' && <div className="study-actions study-columns">
            <ProjectColumns key={data.id} project={project} topic={topic} model={model} save={save} sheet={sheet} />
          </div>}
          {step === finalStep && ((data && direction !== 'ai') || !!project.results.length) && <div className="study-actions actions wrap">
            {!!project.results.length && <button className="button secondary" onClick={results}>{t('查看结果')}</button>}
            {data && direction !== 'ai' && <button className="button primary" onClick={report}>{t('生成分析报告')}<ArrowRight size={14} /></button>}
          </div>}
        </div>
      </div>
    </section>
    {summary && <StudySummary title={project.name} category={profilePath(project.profile, t) || t(directionName(direction))}
      values={values} close={() => setSummary(false)} edit={show} />}
  </div>
}

const views = [
  { id: 'design', label: '设计', icon: PencilRuler }, { id: 'plan', label: '计划', icon: CalendarDays },
  { id: 'work', label: '实施', icon: Play },
] as const
type Snapshot = { board: StudyBoard; selected?: string }
type ViewState = { view: StudyView; selected?: string }

export function DesignWorkspace(props: WorkspaceProps) {
  const { project, save } = props
  const direction = project.direction ?? 'empirical'
  const board = project.studyBoards?.[direction] ?? blankBoard
  const t = useTranslation()
  const [position, setPosition] = useState<ViewState>(() => {
    const remembered = readStudyView(project.id, direction)
    if (!remembered.saved && !project.studyBoards?.[direction] &&
      savedStudyStep(project.id, direction) !== undefined) return { view: 'notes' }
    return remembered
  })
  const [edgeKey, setEdgeKey] = useState<Connection>()
  const [keepRoute, setKeepRoute] = useState(false)
  const [linking, setLinking] = useState<string>()
  const [large, setLarge] = useState(false)
  const [message, setMessage] = useState('')
  const [layoutVersion, setLayoutVersion] = useState(0)
  const [focus, setFocus] = useState<string>()
  const history = useRef<{ past: Snapshot[]; future: Snapshot[]; group?: string; at: number }>({ past: [], future: [], at: 0 })
  const { view } = position
  const work = view === 'work'
  const design = view === 'design'
  const selected = board.nodes.find(n => n.id === position.selected)
  const current = selected ?? (view === 'plan' || work ? nextMission(board) ?? board.nodes[0] : undefined)
  const edge = edgeKey && board.links.find(e => e.from === edgeKey.from && e.to === edgeKey.to)
  const canAdd = board.nodes.length < maxNodes
  const done = board.nodes.filter(n => n.status === 'done').length
  const complete = done === board.nodes.length
  useLayoutEffect(() => {
    if (!large) return
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function exit(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) { if (linking) setLinking(undefined); else setLarge(false) }
    }
    window.addEventListener('keydown', exit)
    return () => { document.body.style.overflow = original; window.removeEventListener('keydown', exit) }
  }, [large, linking])

  function visit(next: StudyView, id?: string) {
    rememberStudyView(project.id, direction, next, id)
    setPosition({ view: next, selected: id })
    setEdgeKey(undefined)
    setKeepRoute(false)
    setMessage('')
    setLinking(undefined)
    setFocus(undefined)
    if (next === 'notes') setLarge(false)
  }
  function select(id?: string) { visit(view, id) }
  function write(next: StudyBoard, typing = false) {
    save({ ...project, studyBoards: { ...project.studyBoards, [direction]: next } }, typing)
  }
  function apply(next: StudyBoard, group?: string) {
    if (next === board) return
    const store = history.current
    const now = Date.now()
    // A typing burst is one undo step. Never retain datasets or secrets here.
    if (!group || group !== store.group || now - store.at > 1250)
      store.past = [...store.past.slice(-59), { board, selected: current?.id }]
    store.future = []
    store.group = group
    store.at = now
    setMessage('')
    write(next, !!group)
  }
  function travel(undo: boolean) {
    const store = history.current
    const previous = (undo ? store.past : store.future).pop()
    if (!previous) return
    const destination = undo ? store.future : store.past
    destination.push({ board, selected: current?.id })
    store.group = undefined
    write(previous.board)
    select(previous.selected)
    setLayoutVersion(n => n + 1)
  }
  const update: PatchNode = (patch, group) => {
    if (!current) return
    apply(changeNode(board, current.id, patch), group && current.id + '/' + group)
  }
  function saveDiagram() {
    const svg = studyVector(board, project.name, {
      names: board.nodes.map(node => nodeTitle(node, board, t)),
      roles: board.nodes.map(node => t(nodeRoles[node.role])),
      feedback: t('反馈'),
    })
    downloadFile(t('研究流程图') + '.svg', [svg], 'image/svg+xml;charset=utf-8')
  }
  function insert(role: NodeRole, along?: Connection, keepOriginal = false) {
    const node = makeStudyNode(makeId(), role)
    const from = !along ? current?.id : undefined
    const next = addNode(board, node, from, along, keepOriginal)
    if (next === board) { setMessage(t('流程已达到容量上限。')); return }
    apply(next)
    visit('design', node.id)
    setFocus(node.id)
  }
  function fork() {
    if (!current) return
    const id = makeId()
    const name = t('{name} 副本', { name: nodeTitle(current, board, t) }).slice(0, 100)
    const next = parallelNode(board, current, id, name)
    if (next === board) { setMessage(t('流程已达到容量上限。')); return }
    apply(next)
    select(id)
    setFocus(id)
  }
  function join(from: string, to: string) {
    const next = connect(board, from, to)
    setLinking(undefined)
    if (next === board) {
      setMessage(t(board.links.length >= maxLinks ? '流程已达到容量上限。' : '请选择另一个尚未连接的节点。'))
      return
    }
    apply(next)
    select(to)
    if (next.links.at(-1)?.feedback) setMessage(t('已标记为反馈线，不改变实施顺序。'))
  }
  function tools(node: StudyNode) {
    const tool = node.tool
    if (!tool) return
    const button = (label: string, action: () => void) =>
      <button className="button secondary" type="button" onClick={() => { setLarge(false); action() }}>{t(label)}<ArrowRight size={15}/></button>
    const target = researchTarget(tool)
    if (target && direction === 'ai') return button(toolNames[tool], () => props.research(target))
    if (tool === 'results') return button('查看结果', props.results)
    if (tool === 'report' && direction !== 'ai') return button(toolNames[tool], props.report)
    if (!project.dataset) return <>{button('手工建表', props.createSheet)}{button('导入数据', props.importData)}</>
    if (tool === 'data') return button('查看数据', props.dataPage)
    if (tool === 'coding') return button('变量视图', props.coding)
    if (tool === 'sample') return button('筛选样本', props.sample)
    const method = tool === 'crosstab' ? 'crosstab' : tool === 'comparison' ? 'welch' :
      tool === 'cost' || tool === 'grouped' ? 'grouped' : 'describe'
    const advice = profileOf(project.profile)?.analyses.find(([key]) => key === method)
    return button(toolNames[tool], () => props.model(method, advice))
  }
  const tab = (id: StudyView) => {
    if (id === view) return
    visit(id, current?.id ?? nextMission(board)?.id)
  }
  const addHere = () => insert('study')
  return <div className="study-shell">
    <section className="panel research-board" data-large={large}
      onKeyDown={event => {
        if (event.target instanceof Element && event.target.closest('dialog')) return
        if (event.key === 'Escape') setLinking(undefined)
        if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable]')) return
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault(); travel(!event.shiftKey)
        }
      }}>
      <div className="panel-header flow-heading">
        <h2><MapIcon size={18}/>{t('研究沙盘')}</h2>
        <div className="study-tabs" role="group" aria-label={t('研究视图')}>
          {views.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={view === id}
            onClick={() => tab(id)}><Icon size={15}/>{t(label)}</button>)}
        </div>
        <div className="actions board-header-actions">
          <button type="button" className="text-button open-notes" aria-pressed={view === 'notes'}
            onClick={() => tab(view === 'notes' ? 'design' : 'notes')}><FilePenLine size={15}/>{t(view === 'notes' ? '返回流程' : '笔记')}</button>
          {view !== 'notes' && <button type="button" className="flow-icon" title={t(large ? '退出全屏' : '全屏编辑')}
            aria-label={t(large ? '退出全屏' : '全屏编辑')} onClick={() => setLarge(!large)}>
            {large ? <Minimize size={16}/> : <Expand size={16}/>}</button>}
        </div>
      </div>
      {view === 'notes' ? <StudyNotes {...props}/> : <>
        {design && <div className="flow-bar">
          <div className="actions wrap branch-tools">
            <button type="button" className="button primary" disabled={!canAdd} onClick={() => insert('study', edge, keepRoute)}>
              <Plus size={16}/>{t('加节点')}</button>
            <button type="button" className="button secondary" disabled={!canAdd} onClick={() => insert('technology', edge, keepRoute)}>
              <Cpu size={16}/>{t('加技术')}</button>
            {!!board.nodes.length && <button type="button" className="text-button" aria-pressed={!!linking}
              disabled={!current || board.nodes.length < 2} onClick={() => { setMessage(''); setLinking(linking ? undefined : current?.id) }}>
              {linking ? <X size={15}/> : <Link2 size={15}/>}{t(linking ? '取消连线' : '连线')}</button>}
          </div>
          <div className="actions canvas-tools">
            {!!board.nodes.length && <button type="button" className="text-button" onClick={saveDiagram}
              title={t('导出矢量流程图（SVG）')}><Download size={15}/>{t('导出流程图')}</button>}
            {!!board.nodes.length && <button type="button" className="text-button" onClick={() => {
              if (board.nodes.some(n => n.position)) apply({ ...board, nodes: board.nodes.map(({ position: _, ...node }) => node) })
              setLayoutVersion(n => n + 1)
            }}><Network size={15}/>{t('自动排布')}</button>}
            <button type="button" className="flow-icon" title={t('撤销')} aria-label={t('撤销')}
              disabled={!history.current.past.length} onClick={() => travel(true)}><Undo2 size={16}/></button>
            <button type="button" className="flow-icon" title={t('重做')} aria-label={t('重做')}
              disabled={!history.current.future.length} onClick={() => travel(false)}><Redo2 size={16}/></button>
          </div>
        </div>}
        {!design && !!board.nodes.length && <div className="flow-bar run-progress" data-complete={work && complete}>
          {work ? <>
            <strong role="status">{complete ? <><Trophy size={18}/>{t('全程完成')}</> :
              <><Flag size={15}/>{t('完成 {n} / {total}', { n: done, total: board.nodes.length })}</>}</strong>
            <progress max={board.nodes.length} value={done} aria-label={t('实施进度')} />
          </> : <strong>{t('研究计划')} · {t('{n} 项', { n: board.nodes.length })}</strong>}
          <div className="actions wrap mission-actions">
            {work && <EffectReview board={board} select={select}/>}
            <CopyRoute key={view} title={project.name} board={board} work={work}/>
          </div>
        </div>}
        {view === 'plan' && current ? <RoutePlan board={board} current={current} select={select} update={update} begin={() => visit('work', current.id)}/> :
          <div className="flow-grid" data-editor={!!(current || edge)}>
            <div className="map-frame">
              <StudyMap key={layoutVersion} board={board} current={current} edge={edge} work={work} linking={linking}
                select={select} setLinking={setLinking} join={join} pickEdge={link => { select(undefined); setEdgeKey(link) }}
                move={(node, point) => {
                  apply(changeNode(board, node.id, { position: point }), 'move-' + node.id)
                  select(node.id)
                }} start={addHere}/>
              {board.nodes.length > 0 && <div className="map-hint" role="status">
                {message || (linking ? t('点击另一个节点作为终点。') :
                  work ? t('选择节点，记录实际效果。') : edge ? t('在连线上插入节点，或修改传递内容。') :
                  current ? t('从当前节点向后添加。重复选择起点可以分支。') : t('点击节点继续，或添加独立起点。'))}
              </div>}
            </div>
            {design && edge && <EdgeEditor key={edge.from + edge.to} board={board} edge={edge} keep={keepRoute} setKeep={setKeepRoute}
              close={() => select(undefined)} insert={(role, keep) => insert(role, edge, keep)}
              change={label => apply(describeLink(board, edge, label), edge.from + edge.to)}
              remove={() => { apply(disconnect(board, edge)); select(edge.from) }}/>}
            {current && (work ?
              <Mission key={current.id} board={board} current={current} update={update} select={select} tools={tools(current)}
                design={() => visit('design', current.id)}/> :
              <NodeEditor key={current.id} current={current} board={board}
                bypass={link => {
                  const next = connect(board, link.from, link.to, link.label)
                  if (next === board) setMessage(t('流程已达到容量上限。'))
                  else apply(next)
                }} relocate={link => {
                  const next = moveToLink(board, current.id, link)
                  if (next === board) { setMessage(t('流程已达到容量上限。')); return }
                  apply(next)
                  setLayoutVersion(value => value + 1)
                }} direction={direction} update={update} fork={fork} focusName={focus === current.id}
                remove={() => { apply(removeNode(board, current.id)); select(undefined) }} close={() => select(undefined)}/>)}
          </div>}
      </>}
    </section>
  </div>
}
