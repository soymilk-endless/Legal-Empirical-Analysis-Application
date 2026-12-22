import { lazy, useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpenCheck, FilePenLine, FlaskConical, History, ListTree, Scale, Search, Upload } from 'lucide-react'
import { useTranslation } from '../interface-language'
import type { StudyTool } from '../study-ai'
import { profileOf } from '../project-profile'
import { projectWorksheets, worksheetName } from '../project-worksheets'
import { makeId, numberText, ruleName, sampleRecords } from '../research'
import type { Dataset, Project } from '../research'
import { loadProject } from '../storage'
import type { ProjectSummary } from '../storage'
import { errorMessage, Modal } from '../ui'
import type { Corpus } from './corpus'
import { DesignPage } from './design-page'
import { ResearchProject, StudyLibrary } from './lab-ui'
import type { ModelAccess } from './model-review'
import { benchNames, latestPaper } from './notebook'
import type { Bench, Entry } from './notebook'
import { newPaper, researchTitle } from './protocol'
import type { Paper } from './protocol'
import { tracks } from './topics'
import type { Track } from './topics'
import './lab.css'

const AnnotationPage = lazy(() => import('./annotation-page').then(m => ({ default: m.AnnotationPage })))
const ContractPage = lazy(() => import('./contract-page').then(m => ({ default: m.ContractPage })))
const PredictPage = lazy(() => import('./predict-page').then(m => ({ default: m.PredictPage })))
const SearchPage = lazy(() => import('./search-page').then(m => ({ default: m.SearchPage })))
const trackIcons = { predict: Scale, search: Search, contract: FilePenLine }
type Tool = Exclude<Bench, 'design'>
export type ResearchRequest = { kind: 'overview' | 'import'; project: Project; target?: StudyTool } | { kind: 'restore'; entry: Entry }
type Source = { project?: Project; sheetId?: string; filtered: boolean }
type OpenPaper = { value: Paper; dirty: boolean }
// A blank outline needs no data. Data tools render only after the project has a worksheet.
const empty: Corpus = {
  dataset: { id: '', variables: [], records: [], source: '', unit: '' },
  rows: [], projectName: '', filtered: false, filters: [],
}

function corpusOf({ project, sheetId, filtered }: Source): Corpus {
  if (!project) return empty
  const sheet = projectWorksheets(project).find(item => item.dataset.id === (sheetId ?? project.dataset?.id))
  if (!sheet) throw new Error('项目没有可用工作表，请先导入数据。')
  const { dataset, rules } = sheet
  return { projectId: project.id, projectName: project.name, dataset, filtered,
    filters: filtered ? rules.map(rule => ruleName(dataset, rule)) : [],
    rows: filtered ? sampleRecords(dataset, rules).included : dataset.records }
}

export default function ResearchPage({ projectId, summary, retain, current, sourceBusy, access, add, openImport, request, consume }: {
  projectId: string; summary?: ProjectSummary; retain: (id: string, keep: boolean) => void
  current?: Project; sourceBusy: boolean; access: ModelAccess
  add: (data: Dataset) => void; openImport: () => void; request?: ResearchRequest; consume: () => void
}) {
  const t = useTranslation()
  const primaryTrack = profileOf(current?.profile ?? summary?.profile)?.track
  const [jump, setJump] = useState<StudyTool>()
  const [papers, setPapers] = useState<OpenPaper[]>(() => [{ value: newPaper(primaryTrack ?? 'predict'), dirty: false }])
  const [activeId, setActiveId] = useState(papers[0].value.id)
  const previousTrack = useRef(primaryTrack)
  const [detailed, setDetailed] = useState(false)
  const [closing, setClosing] = useState(false)
  const { value: paper, dirty } = papers.find(item => item.value.id === activeId) ?? papers[0]
  const track = paper.plan.track
  const [library, setLibrary] = useState(false)
  const [tool, setTool] = useState<Tool>()
  const [visited, setVisited] = useState<Set<Tool>>(new Set())
  const [source, setSource] = useState<Source>(() => ({ project: current?.dataset ? current : undefined, filtered: true }))
  useEffect(() => {
    if (!source.project && current?.dataset && !request) setSource({ project: current, filtered: true })
  }, [current, source.project, request])
  const corpus = useMemo(() => corpusOf(source), [source])
  const [original, setOriginal] = useState<Entry>()
  const [contract, setContract] = useState<Extract<Entry, { kind: 'contract' }>>()
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState('')
  const [pending, setPending] = useState<{ apply: () => void }>()
  const [dirtyNotes, setDirtyNotes] = useState(false)
  const [dirtyContract, setDirtyContract] = useState(false)
  const [instance, setInstance] = useState(0)
  const [contractInstance, setContractInstance] = useState(0)
  const working = papers.some(item => item.dirty) || dirtyNotes || dirtyContract
  useLayoutEffect(() => retain(projectId, working), [projectId, working, retain])
  useEffect(() => {
    let active = true
    const blank = papers[0]
    void latestPaper(projectId, primaryTrack).then(saved => {
      if (active && saved) {
        setPapers(all => all.length === 1 && all[0] === blank
          ? [{ value: { ...saved, id: blank.value.id }, dirty: false }] : all)
      }
    }).catch(issue => { if (active) setProblem(errorMessage(issue)) })
    return () => { active = false }
  }, [projectId])
  useEffect(() => {
    if (!working) return
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [working])

  function saveInTab(item: Paper, dirty: boolean) {
    setPapers(all => all.map(entry => entry.value.id === item.id ? { value: item, dirty } : entry))
  }
  function openPaper(item: Paper, changed = false) {
    setPapers(all => [...all, { value: item, dirty: changed }])
    setActiveId(item.id); setTool(undefined)
    window.scrollTo({ top: 0 })
  }
  function closePaper() {
    const next = papers.filter(item => item.value.id !== paper.id)
    if (!next.length) next.push({ value: newPaper(track), dirty: false })
    setPapers(next)
    setActiveId(next.at(-1)!.value.id)
    setClosing(false)
  }
  function selectTrack(next: Track) {
    if (next === track) return
    const position = papers.findLastIndex(entry => entry.value.plan.track === next)
    if (position >= 0) setActiveId(papers[position].value.id)
    else openPaper(newPaper(next))
  }
  // The lab can stay mounted while the profile is changed in Overview.
  // Keep every edited tab and activate the newly selected specialty.
  useEffect(() => {
    if (primaryTrack === previousTrack.current) return
    previousTrack.current = primaryTrack
    if (!primaryTrack) return
    setTool(undefined)
    selectTrack(primaryTrack)
  }, [primaryTrack])
  function openTool(next: Tool) {
    setDetailed(true); setTool(next)
    setVisited(prev => new Set([...prev, next]))
  }
  function chooseSource(next: Source, record?: Entry, target?: StudyTool) {
    const apply = () => {
      setDirtyNotes(false); setSource(next); setOriginal(record); setInstance(value => value + 1)
      if (target) followRoute(target)
      else if (record && record.kind !== 'design') openTool(record.kind)
      setProblem('')
    }
    if (dirtyNotes) setPending({ apply })
    else apply()
  }
  function followRoute(target: StudyTool) {
    setJump(target)
    if (target.screen === 'annotation') { openTool('annotation'); return }
    selectTrack(target.track)
    if (target.screen === 'pilot') openTool(target.track)
    else { setTool(undefined); setDetailed(true) }
  }
  const received = useRef<ResearchRequest>(undefined)
  useEffect(() => {
    if (!request) { received.current = undefined; return }
    if (received.current === request) return
    received.current = request
    setJump(undefined)
    if (request.kind === 'restore') {
      void restore(request.entry).catch(error => setProblem(errorMessage(error)))
      consume()
      return
    }
    if (request.project.id !== projectId) return
    if (request.target) {
      const { target, project } = request
      const data = project.dataset
      const needsWorksheet = target.screen !== 'pilot' || target.track !== 'contract'
      if (!needsWorksheet || !data) followRoute(target)
      else if (source.filtered && corpus.dataset.id === data.id && corpus.dataset.revision === data.revision &&
        JSON.stringify(corpus.filters) === JSON.stringify(project.rules.map(rule => ruleName(data, rule)))) {
        setSource({ project, filtered: true })
        followRoute(target)
      } else chooseSource({ project, filtered: true }, undefined, target)
      consume()
      return
    }
    if (request.kind === 'overview') {
      setTool(undefined)
      const preferred = profileOf(request.project.profile)?.track
      if (preferred) selectTrack(preferred)
    }
    if (request.project.dataset && (request.kind === 'import' || !source.project)) {
      chooseSource({ project: request.project, filtered: true })
    }
    consume()
  }, [request])

  async function openSource() {
    setLoading(true); setProblem('')
    try {
      const project = await loadProject(projectId)
      if (!project?.dataset) throw new Error('项目没有可用工作表，请先导入数据。')
      const sheetId = projectWorksheets(project).some(s => s.dataset.id === source.sheetId) ? source.sheetId : undefined
      chooseSource({ project, sheetId, filtered: source.filtered })
    } catch (issue) { setProblem(errorMessage(issue)) } finally { setLoading(false) }
  }
  async function restore(record: Entry) {
    if (record.projectId !== projectId) throw new Error('记录与当前项目不匹配，请重新打开工作台。')
    if (record.kind === 'design') {
      if (papers.length === 1 && !dirty && !paper.plan.title && !paper.plan.question && !paper.plan.treatment) {
        setTool(undefined)
        setPapers([{ value: { ...record.paper, id: paper.id }, dirty: false }])
      } else openPaper({ ...record.paper, id: makeId() })
    } else if (record.kind === 'contract') {
      const apply = () => {
        setDirtyContract(false); setContract(record); setContractInstance(n => n + 1); openTool('contract')
      }
      if (dirtyContract) setPending({ apply })
      else apply()
    } else {
      const { origin } = record
      if (origin.projectId !== projectId) throw new Error('记录与当前项目不匹配，请重新打开工作台。')
      const project = await loadProject(projectId)
      if (origin.projectId && !project) throw new Error('来源项目已删除，可继续查看或导出这份记录。')
      const next = { project, sheetId: origin.datasetId, filtered: origin.filtered }
      const selected = corpusOf(next)
      if (selected.dataset.id !== origin.datasetId || (selected.dataset.revision ?? 0) !== origin.revision ||
        selected.rows.length !== origin.size || JSON.stringify(origin.filters) !== JSON.stringify(selected.filters)) {
        throw new Error('工作表或样本规则已改变。请基于新版本另做实验，原记录仍可查看和导出。')
      }
      chooseSource(next, record)
    }
    setLibrary(false)
  }
  const selection = source.project
  const sheets = selection ? projectWorksheets(selection) : []
  const changed = selection && summary && (summary.saveVersion !== selection?.saveVersion || summary.updatedAt !== selection?.updatedAt)
  const dataKey = corpus.dataset.id + '-' + instance
  const contractMetric = papers.findLast(entry => entry.value.plan.track === 'contract')?.value.plan.metric ?? 'violation'
  const picker = <section className="panel lab-source">
        <div className="lab-source-fields">
          {selection && <label>{t('工作表')}<select disabled={loading} value={corpus.dataset.id}
            onChange={event => chooseSource({ ...source, sheetId: event.target.value })}>
            {sheets.map((sheet, i) => <option key={sheet.dataset.id} value={sheet.dataset.id}>{worksheetName(sheet.dataset, i)}</option>)}
          </select></label>}
          {selection && <label>{t('样本范围')}<select disabled={loading} value={source.filtered ? 'filtered' : 'all'}
            onChange={event => chooseSource({ ...source, filtered: event.target.value === 'filtered' })}>
            <option value="filtered">{t('应用筛选条件')}</option><option value="all">{t('全部记录')}</option></select></label>}
          <button className="button secondary" disabled={loading || sourceBusy} onClick={openImport}><Upload size={15} />{t('导入语料')}</button>
          {summary && !!summary.worksheetCount && <button className="text-button" disabled={loading || sourceBusy} onClick={() => void openSource()}>{t('重新读取')}</button>}
        </div>
        <small className="muted">{selection ? t('{n} 条记录', { n: numberText(corpus.rows.length) }) + ' · ' +
          t(corpus.dataset.synthetic ? '模拟语料仅供试用，不能用作实证证据。' : '已载入本机快照，编辑项目后请重新读取。') :
          t('使用当前项目的工作表，论文设计可直接填写。')}</small>
        {selection && !summary && <p className="notice" role="status">{t('来源项目已不在项目列表中。当前仅保留本次载入的快照，请核对后再使用。')}</p>}
        {changed && <p className="notice" role="status">{t('来源项目已更新，工作台仍在使用先前快照。可重新读取最新版本。')}</p>}
        {loading && <p role="status">{t('正在读取项目…')}</p>}
        {problem && <p className="error" role="alert">{t(problem)}</p>}
      </section>
  return <ResearchProject.Provider value={projectId}><div className="lab">
    <header className="lab-heading">
      <div><h1>{t('人工智能研究')}</h1>
        <p>{t(tool ? '用本机语料试验方法、检查错误并记录结果。' : detailed ? '从法律问题提出优化假设，设计对照实验，检验论文结论。' : '写下研究问题、改进思路和验证办法。')}</p>
      </div>
      <div className="actions wrap">
        <button className="button secondary" onClick={() => setLibrary(true)}><History size={16} />{t('研究记录')}</button>
        {!tool && <button type="button" className="button secondary lab-design-mode" onClick={() => setDetailed(!detailed)}>
          <ListTree size={16} />{t(detailed ? '返回简明设计' : '详细设计')}</button>}
        {(tool || detailed) && <button className="button secondary" onClick={() => tool ? setTool(undefined) : openTool(track)}>
          {tool ? <BookOpenCheck size={16} /> : <FlaskConical size={16} />}{t(tool ? '返回论文设计' : '预实验工具')}</button>}
      </div>
    </header>
    <div hidden={!!tool}>
      <nav className="lab-tracks" aria-label={t('论文研究方向')}>
        {(Object.keys(tracks) as Track[]).map(id => {
          const Icon = trackIcons[id]
          return <button type="button" key={id} aria-current={track === id ? 'page' : undefined} onClick={() => selectTrack(id)}>
            <Icon size={18} />{t(tracks[id])}</button>
        })}
      </nav>
      {!!problem && !tool && <p className="error" role="alert">{t(problem)}</p>}
      {papers.length > 1 && (detailed || papers.some(p => p.dirty && p.value.id !== paper.id) || papers.filter(p => p.value.plan.track === track).length > 1) && <div className="lab-open-papers">
        <select aria-label={t('本次打开的方案')} value={paper.id} onChange={e => setActiveId(e.target.value)}>
          {papers.map((item, i) => <option key={item.value.id} value={item.value.id}>{i + 1}. {researchTitle(item.value.plan)}{item.dirty ? ' *' : ''}</option>)}
        </select>
        <button type="button" className="text-button" onClick={() => dirty ? setClosing(true) : closePaper()}>{t('关闭当前方案')}</button>
      </div>}
      <DesignPage detailed={detailed} key={paper.id} evaluation={jump?.screen === 'evaluate' && jump.track === track ? jump : undefined} paper={paper} access={access} projectQuestion={current?.dataset?.synthetic ? undefined : current?.question} source={{ corpus, picker, busy: loading || sourceBusy }} change={next => saveInTab(next, true)}
        create={() => openPaper(newPaper(track))} discard={papers.length === 1 && dirty ? () => setClosing(true) : undefined}
        saved={next => saveInTab(next, false)} fork={item => openPaper(item, true)} />
    </div>
    <div hidden={!tool}>
      <nav className="lab-tracks" aria-label={t('预实验工具')}>
        {(['predict', 'search', 'contract', 'annotation'] as const).filter(id =>
          jump?.screen !== 'pilot' || id === track || id === tool || (id === 'annotation' && track !== 'contract')).map(id =>
          <button key={id} type="button" aria-current={tool === id ? 'page' : undefined} onClick={() => openTool(id)}>{t(benchNames[id])}</button>)}
      </nav>
      {tool !== 'contract' && picker}
      {selection && visited.has('predict') && <div hidden={tool !== 'predict'}>
        <PredictPage key={dataKey} corpus={corpus} initial={original?.kind === 'predict' ? original.config : undefined} />
      </div>}
      {selection && visited.has('search') && <div hidden={tool !== 'search'}>
        <SearchPage key={dataKey} corpus={corpus} initial={original?.kind === 'search' ? original : undefined} />
      </div>}
      {selection && visited.has('annotation') && <div hidden={tool !== 'annotation'}>
        <AnnotationPage key={dataKey} corpus={corpus} initial={original?.kind === 'annotation' ? original : undefined} add={add} dirty={setDirtyNotes} />
      </div>}
      {visited.has('contract') && <div hidden={tool !== 'contract'}>
        <ContractPage key={contractInstance} access={access} initial={contract} dirty={setDirtyContract} metric={contractMetric} />
      </div>}
    </div>
    {closing && <Modal title={t('关闭当前方案')} close={() => setClosing(false)}>
      <p className="dialog-body">{t('当前修改尚未保存。关闭会丢失本次修改，已保存的版本仍可在研究记录中打开。')}</p>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => setClosing(false)}>{t('取消')}</button>
        <button type="button" className="button danger" onClick={closePaper}>{t('放弃修改并关闭')}</button>
      </footer>
    </Modal>}
    {library && <StudyLibrary close={() => setLibrary(false)} restore={restore} current={paper}
      importDraft={next => { openPaper(next, true); setLibrary(false) }} />}
    {pending && <Modal title={t('有未保存改动')} close={() => setPending(undefined)}>
      <p className="dialog-body">{t('继续将替换当前工具中的未保存内容。可以取消并先保存研究记录。')}</p>
      <footer className="dialog-actions">
        <button className="button secondary" onClick={() => setPending(undefined)}>{t('取消')}</button>
        <button className="button danger" onClick={() => { pending.apply(); setPending(undefined) }}>{t('放弃更改并继续')}</button>
      </footer>
    </Modal>}
  </div></ResearchProject.Provider>
}
