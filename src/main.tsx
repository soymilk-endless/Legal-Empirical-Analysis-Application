import { TechnicalText } from './technical-text'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Database, Download, FileSpreadsheet, FileStack, FileText,
  Folder, FolderOpen, LayoutGrid, Menu, PanelLeftClose, PanelLeftOpen, Plus, Scale,
  Settings as SettingsIcon, Sparkles, Table2, Trash2, X,
} from 'lucide-react'
import type { AiSecrets } from './ai-models'
import type { AgentSource } from './agent-page'
import { AnalysisPage, ResultsPage, resultTitle } from './analysis-pages'
import type { FormulaId } from './analysis-formulas'
import { settingsForMethod } from './analysis-methods'
import { ChartWorkspace } from './chart-editor'
import { DocumentBatchPage } from './document-batch-page'
import { DataPage, ImportDialog, SamplePage, VariablesPage } from './data-pages'
import { caseTemplateUrl, dataFileExtension, dataFormats, downloadWorksheetData, readFile } from './files'
import type { DataFormat, FilePreview, TextDataFormat } from './files'
import { loadPreferences, PageSizeContext, savePreferences } from './preferences'
import type { WorkspacePage } from './preferences'
import { ProjectDrop } from './project-drop'
import { ProjectMenu } from './project-menu'
import type { ProjectMenuGroup } from './project-menu'
import { PreprocessImport } from './preprocess-import'
import type { PreparedWorksheet, PreprocessInput } from './preprocess-import'
import { appendProjectWorksheets, projectWorksheets, selectProjectWorksheet, worksheetName } from './project-worksheets'
import { datasetIssues, dateTime, defaultSettings, makeId, numberText, sampleRecords } from './research'
import type { Dataset, Project, Settings } from './research'
import { attachWorkbook, connectImportedWorkbook, downloadSourceBackup, downloadWorkbook, editDataCells, editVariable, hasWorkbookConnection,
  pickWritableWorkbook, syncWorkbook, writableWorkbookAvailable, type WorkbookConnection } from './workbook-sync'
import { cachedProjectSummaries, deleteProject, deleteProjectContent, listProjectIds, loadProject, onProjectSummaryChanged, projectSummary, saveProject } from './storage'
import type { ProjectSummary, SourceSnapshot } from './storage'
import { SettingsWindow } from './settings-window'
import type { StorageSettingsActions } from './settings-storage'
import type { StorageProjectTarget } from './storage-inventory'
import { TechnicalTooltip } from './technical-tooltip'
import type { WorksheetAction, WorksheetCommand } from './worksheet-grid'
import { Empty, errorMessage, Metrics, Modal, PageHeading, Paginated } from './ui'
import './styles.css'

declare const __BUILD_TIME__: string
declare const __APP_VERSION__: string

const projectViews = [
  { id: 'overview', title: '项目概览', icon: LayoutGrid },
  { id: 'data', title: '数据', icon: Database },
  { id: 'results', title: '结果', icon: Table2 },
] as const
type Page = WorkspacePage | 'knowledge' | 'ai' | 'report'
const KnowledgePage = lazy(() => import('./knowledge-page'))
const AiPage = lazy(() => import('./ai-page'))
const ReportPage = lazy(() => import('./report-page'))

function upsertById<T extends { id: string }>(items: T[], entry: T): T[] {
  return items.some(item => item.id === entry.id) ? items.map(item => item.id === entry.id ? entry : item) : [entry, ...items]
}

function App() {
  useEffect(() => {
    const launch = document.getElementById('launch-screen')
    if (!launch) return
    launch.dataset.ready = 'true'
    launch.setAttribute('aria-hidden', 'true')
    const timeout = setTimeout(() => launch.remove(), 220)
    return () => clearTimeout(timeout)
  }, [])
  const [projects, setProjects] = useState<Project[]>([])
  const [projectList, setProjectList] = useState(cachedProjectSummaries)
  const initialProjectList = useRef(projectList)
  const [active, setActive] = useState('')
  const [page, setPage] = useState<Page>('overview')
  const [knowledgeEntry, setKnowledgeEntry] = useState<{ card: FormulaId; from: 'analysis' | 'results' }>()
  const [modal, setModal] = useState<'import' | 'template' | 'create-from-file' | 'report-import' | 'settings' | null>(null)
  const [importFormat, setImportFormat] = useState<DataFormat>()
  const [settingsSection, setSettingsSection] = useState<'workspace' | 'api'>('workspace')
  const [naming, setNaming] = useState<'create' | 'rename' | null>(null)
  const [fileDraft, setFileDraft] = useState<{ filename: string; preview: Promise<FilePreview>; name: string }>()
  const [preferences, setPreferences] = useState(loadPreferences)
  const [aiSecrets, setAiSecrets] = useState<AiSecrets>({})
  const [aiMounted, setAiMounted] = useState(false)
  const [aiHistoryRequest, setAiHistoryRequest] = useState<{ projectId: string }>()
  const [reportMounted, setReportMounted] = useState(false)
  const [reportSource, setReportSource] = useState<AgentSource>()
  const [reportProjectName, setReportProjectName] = useState('')
  const [worksheetCommand, setWorksheetCommand] = useState<WorksheetCommand>()
  const worksheetSerial = useRef(0)
  const [settings, setSettings] = useState<Settings>(defaultSettings(null))
  const [chartSelection, setChartSelection] = useState<string>()
  const [selectedResult, setSelectedResult] = useState('')
  const [menu, setMenu] = useState(false)
  const [projectTreeOpen, setProjectTreeOpen] = useState(true)
  const [sidebarOverride, setSidebarOverride] = useState<boolean>()
  const [preprocessInput, setPreprocessInput] = useState<PreprocessInput>()
  const [preprocessMounted, setPreprocessMounted] = useState(false)
  const [workbookStatus, setWorkbookStatus] = useState('')
  const [workbookBusy, setWorkbookBusy] = useState(false)
  const [catalogEmpty, setCatalogEmpty] = useState(false)
  const [openingProject, setOpeningProject] = useState('')
  const [projectOpenError, setProjectOpenError] = useState('')
  const projectOpenRequest = useRef<{ id: string }>(undefined)
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary>()
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deleteNotice, setDeleteNotice] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const [pendingSave, setPendingSave] = useState<{ project: Project; existingOnly: boolean; sync: boolean }>()
  const preferencesRef = useRef(preferences)
  preferencesRef.current = preferences
  const desktop = '__TAURI_INTERNALS__' in window
  const project = projects.find(item => item.id === active)
  const currentProject = useRef(project)
  currentProject.current = project
  const worksheets = useMemo(() => project ? projectWorksheets(project) : [], [project])
  const worksheetPage = !!project && (page === 'data' || page === 'variables')
  const sidebarExpanded = sidebarOverride ?? (!worksheetPage || preferences.worksheetNav === 'expanded')
  const sidebarLabel = sidebarExpanded ? '收起功能栏' : '展开功能栏'
  const projectBusy = saveState === 'saving' || saveState === 'failed' || workbookBusy || workbookStatus === '正在同步 Excel…'

  useEffect(() => {
    let current = true
    const initial = new Map(initialProjectList.current.map(item => [item.id, item]))
    const stopListening = onProjectSummaryChanged((id, item) => {
      if (item) setProjectList(all => upsertById(all, item))
      else forgetProject(id)
    })

    async function restoreCatalog() {
      const keys = await listProjectIds().catch(() => undefined)
      if (!current || !keys) return
      const ids = new Set(keys)
      setCatalogEmpty(ids.size === 0)
      setProjectList(all => all.filter(item => ids.has(item.id) || item !== initial.get(item.id)))
      for (const id of ids) {
        if (!current) break
        if (initial.has(id)) continue
        const item = await loadProject(id).catch(() => undefined)
        if (item && current) {
          const summary = projectSummary(item)
          setProjectList(all => all.some(entry => entry.id === id) ? all : [...all, summary])
        }
      }
    }
    void restoreCatalog()
    return () => { current = false; stopListening() }
  }, [])

  useEffect(() => {
    if (!pendingSave) return
    const { project } = pendingSave
    let current = true
    saveProject(project, undefined, pendingSave.existingOnly).then(async () => {
      if (current) setSaveState('saved')
      const data = project.dataset
      if (!current || !pendingSave.sync || !data || !hasWorkbookConnection(data)) return
      if (!preferencesRef.current.excelAutoSync) {
        setWorkbookStatus('Excel 设为手动同步')
        return
      }
      try {
        setWorkbookStatus('正在同步 Excel…')
        if (await syncWorkbook(data) && current) setWorkbookStatus('原 Excel 已同步')
      } catch (error) {
        if (current) setWorkbookStatus(errorMessage(error))
      }
    }, () => { if (current) setSaveState('failed') })
    return () => { current = false }
  }, [pendingSave])

  function navigate(next: Page) {
    cancelProjectOpen()
    setProjectOpenError('')
    setPage(next)
    setWorksheetCommand(undefined)
    if (next === 'ai') setAiMounted(true)
    if (next === 'report') setReportMounted(true)
    if (next === 'documents') setPreprocessMounted(true)
    if (next === 'charts') setChartSelection(undefined)
    setMenu(false)
    setNaming(null)
    setFileDraft(undefined)
    window.scrollTo({ top: 0 })
  }

  function cancelProjectOpen() {
    projectOpenRequest.current = undefined
    setOpeningProject('')
  }

  function openProject(item: Project, destination: Page = preferences.projectView) {
    setActive(item.id)
    setSettings(defaultSettings(item.dataset))
    setSelectedResult('')
    setPendingSave(undefined)
    setSaveState('idle')
    setWorkbookStatus('')
    navigate(destination)
  }

  function openProjectList() {
    setActive('')
    setProjectTreeOpen(true)
    navigate('overview')
  }

  function openReportWorkspace() {
    if (project && page !== 'report') setReportSource({ projectId: project.id, worksheetId: project.dataset?.id, scope: 'filtered' })
    navigate('report')
  }

  function startNewProject() {
    openProjectList()
    setNaming('create')
  }

  function toggleProjectTree() {
    if (!sidebarExpanded && !menu) {
      setSidebarOverride(true)
      setProjectTreeOpen(true)
    } else setProjectTreeOpen(!projectTreeOpen)
  }

  async function selectProject(id: string) {
    const cached = projects.find(item => item.id === id)
    if (cached) {
      openProject(cached)
      return
    }
    const request = { id }
    projectOpenRequest.current = request
    setOpeningProject(id)
    setProjectOpenError('')
    try {
      const item = await loadProject(id)
      if (projectOpenRequest.current !== request) return
      if (!item) {
        setProjectList(all => all.filter(entry => entry.id !== id))
        throw new Error('找不到该项目。')
      }
      keepProject(item)
      openProject(item)
    } catch (error) {
      if (projectOpenRequest.current === request) {
        setProjectOpenError(errorMessage(error))
        cancelProjectOpen()
      }
    }
  }

  function keepProject(item: Project) {
    setProjects(all => upsertById(all, item))
    const summary = projectSummary(item)
    setProjectList(all => upsertById(all, summary))
  }

  function forgetProject(id: string, keepSettings = false) {
    if (projectOpenRequest.current?.id === id) cancelProjectOpen()
    setProjects(all => all.filter(item => item.id !== id))
    setProjectList(all => all.filter(item => item.id !== id))
    if (currentProject.current?.id === id) {
      setActive('')
      setPendingSave(undefined)
      if (!keepSettings) setModal(null)
      navigate('overview')
    }
  }

  function askToDelete(item: ProjectSummary) {
    cancelProjectOpen()
    setDeleteNotice('')
    setDeleteError('')
    setDeleteTarget(item)
  }

  async function confirmProjectDeletion() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      const backupRemoved = await deleteProject(deleteTarget.id)
      forgetProject(deleteTarget.id)
      setDeleteNotice(backupRemoved ? `已删除「${deleteTarget.name}」。` : `已删除「${deleteTarget.name}」。旧版存储中的导入备份清理失败。`)
      setDeleteTarget(undefined)
    } catch (error) {
      setDeleteError(errorMessage(error))
    } finally {
      setDeleting(false)
    }
  }

  function update(item: Project, existingOnly = true, sync = true) {
    keepProject(item)
    setSaveState('saving')
    setPendingSave({ project: item, existingOnly, sync })
  }

  async function commitPreprocess(sheets: PreparedWorksheet[], target: string, name: string) {
    const current = currentProject.current
    const saved = target ? current?.id === target ? current : await loadProject(target) : undefined
    if (target && !saved) throw new Error('指定的项目已不存在，请重新选择。')
    const base: Project = saved ?? { id: makeId(), name, dataset: null, rules: [], results: [] }
    const item = appendProjectWorksheets(base, sheets.map(sheet => sheet.data))
    await saveProject(item, sheets.flatMap(sheet => sheet.source ? [sheet.source] : []), !!saved)
    keepProject(item)
    openProject(item, 'data')
    setSaveState('saved')
    setPreprocessInput(undefined)
  }

  function closeDialog() {
    setModal(null)
    setImportFormat(undefined)
  }

  function openImport(format?: DataFormat) {
    setImportFormat(format)
    setModal('import')
  }

  function useProjectFile(file: File) {
    cancelProjectOpen()
    const name = file.name.replace(dataFileExtension, '').trim().slice(0, 80) || '新建项目'
    const preview = readFile(file)
    void preview.catch(() => {})
    setFileDraft({ filename: file.name, preview, name })
    setNaming(null)
    setModal('create-from-file')
  }

  async function importProjectFile(name: string, data: Dataset, source: SourceSnapshot, connection?: WorkbookConnection,
    existing?: Project, destination: 'data' | 'report' = 'data') {
    const item = existing ? { ...existing, dataset: data, rules: [] } : { id: makeId(), name, dataset: data, rules: [], results: [] }
    await saveProject(item, source, !!existing)
    connectImportedWorkbook(data, connection)
    keepProject(item)
    if (destination === 'report') setReportSource({ projectId: item.id, worksheetId: data.id, scope: 'filtered' })
    openProject(item, destination)
    setSaveState('saved')
    closeDialog()
  }

  function createProject(name: string, dataset: Dataset | null) {
    const item = { id: makeId(), name, dataset, rules: [], results: [] }
    openProject(item, 'data')
    update(item, false)
    setModal(null)
  }

  function saveName(name: string) {
    if (naming === 'rename' && project) {
      update({ ...project, name })
      setNaming(null)
      return
    }
    createProject(name, null)
  }

  function selectWorksheet(index: number) {
    if (!project) return
    setWorksheetCommand(undefined)
    const next = selectProjectWorksheet(project, index)
    if (project === next) return
    setSettings(defaultSettings(next.dataset))
    setWorkbookStatus('')
    update(next, true, false)
  }

  async function openStorageProject(id: string, destination?: WorkspacePage, target?: StorageProjectTarget) {
    setModal(null)
    try {
      const current = currentProject.current
      const stored = current?.id === id ? current : await loadProject(id)
      if (!stored) throw new Error('找不到此项目。')
      let item = stored
      if (target?.kind === 'worksheet') {
        const index = projectWorksheets(item).findIndex(sheet => sheet.dataset.id === target.id)
        if (index < 0) throw new Error('找不到此工作表。')
        item = selectProjectWorksheet(item, index)
      }
      keepProject(item)
      openProject(item, destination)
      if (item !== stored) update(item, true, false)
      if (target?.kind === 'result' || target?.kind === 'result-chart') setSelectedResult(target.id)
    } catch (error) { setProjectOpenError(errorMessage(error)) }
  }

  const storageActions: StorageSettingsActions = {
    open(target) {
      const destination = target.kind === 'worksheet' ? 'data' : target.kind === 'project' ? undefined : 'results'
      void openStorageProject(target.projectId, destination, target)
    },
    add(category, projectId) {
      if (category === 'projects' || !projectId && (category === 'graphics' || category === 'results')) {
        setModal(null)
        startNewProject()
      } else if (category === 'batches' || !projectId) {
        setModal(null)
        navigate('documents')
      } else void openStorageProject(projectId, category === 'graphics' ? 'charts' : category === 'worksheets' ? 'documents' : 'analysis')
    },
    async remove(target) {
      if (target.kind === 'project') {
        const cleanup = await deleteProject(target.projectId)
        forgetProject(target.projectId, true)
        if (!cleanup) return '项目已删除，部分导入备份未能清理。'
        return
      }
      const { project: item, cleanup } = await deleteProjectContent(target)
      const current = currentProject.current
      if (current?.id === item.id) {
        if (item.dataset?.id !== current.dataset?.id) {
          setSettings(defaultSettings(item.dataset))
          setChartSelection(undefined)
          setWorkbookStatus('')
        }
        if (target.kind === 'result' && selectedResult === target.id) setSelectedResult('')
        setPendingSave(undefined)
        setSaveState('saved')
      }
      keepProject(item)
      if (!cleanup) return '工作表已删除，导入备份未能清理。'
    },
  }

  async function doWorkbookAction(action: 'link' | 'download' | 'backup' | TextDataFormat) {
    const data = project?.dataset
    if (!data || !project || workbookBusy) return
    setWorkbookBusy(true)
    setWorkbookStatus('')
    try {
      if (action === 'download') {
        await downloadWorkbook(data)
        setWorkbookStatus('已生成 Excel 下载')
      } else if (action === 'backup') {
        await downloadSourceBackup(data)
        setWorkbookStatus('已下载导入备份')
      } else if (action !== 'link') {
        downloadWorksheetData(data, action, worksheetName(data, project.worksheetIndex ?? 0))
        setWorkbookStatus('已生成 ' + dataFormats[action].label + ' 下载')
      } else {
        let connected = data
        if (!hasWorkbookConnection(data)) {
          const connection = await pickWritableWorkbook()
          if (!connection) return
          const latest = currentProject.current
          if (latest?.id !== project.id || latest.dataset?.id !== data.id) return
          connected = await attachWorkbook(latest.dataset, connection)
        }
        const latest = currentProject.current
        if (latest?.id !== project.id || latest.dataset?.id !== data.id) return
        if (connected.workbook !== latest.dataset.workbook) {
          update({ ...latest, dataset: connected })
          if (preferencesRef.current.excelAutoSync) return
        }
        if (await syncWorkbook(connected)) setWorkbookStatus('原 Excel 已同步')
      }
    } catch (error) { setWorkbookStatus(errorMessage(error)) }
    finally { setWorkbookBusy(false) }
  }

  const workbookControls = {
    download: () => void doWorkbookAction('download'),
    backup: project?.dataset?.sourceFileName || project?.dataset?.workbook ? () => void doWorkbookAction('backup') : undefined,
    link: writableWorkbookAvailable() && (project?.dataset?.workbook || /\.xlsx · /u.test(project?.dataset?.source ?? ''))
      ? () => void doWorkbookAction('link') : undefined,
  }

  function openAnalysis(method: Settings['method']) {
    setSettings(current => settingsForMethod(project?.dataset ?? null, method, current))
    navigate('analysis')
  }

  function openKnowledge(card?: FormulaId) {
    if (page === 'knowledge' && card === undefined) { setMenu(false); return }
    setKnowledgeEntry(card && (page === 'analysis' || page === 'results') ? { card, from: page } : undefined)
    navigate('knowledge')
  }

  function openSettings(section: 'workspace' | 'api' = 'workspace') {
    setMenu(false)
    setSettingsSection(section)
    setModal('settings')
  }

  function sheetCommand(action: WorksheetAction) {
    if (page !== 'data') navigate('data')
    setWorksheetCommand({ action, serial: ++worksheetSerial.current })
  }

  const sheetItem = (label: string, action: WorksheetAction, divider = false) => ({ label, action: () => sheetCommand(action), divider })

  const groups: ProjectMenuGroup[] = [
    { name: '文件', items: [
      { label: '导入', items: [
        ...(['xlsx', 'csv', 'json', 'jsonl'] as const).map(format => ({
          label: dataFormats[format].label, action: () => openImport(format),
        })),
        { label: '添加工作表', action: () => navigate('documents'), divider: true },
      ] },
      { label: '下载', items: [
        ...(project?.dataset ? [
          { label: 'Excel', action: workbookControls.download, disabled: workbookBusy },
          ...(['csv', 'json', 'jsonl'] as const).map(format => ({
            label: dataFormats[format].label, action: () => void doWorkbookAction(format), disabled: workbookBusy,
          })),
        ] : []),
        { label: 'Excel 模板', href: caseTemplateUrl, filename: '裁判文书导入模板.xlsx', divider: !!project?.dataset },
        ...(workbookControls.backup ? [{ label: '导入备份', action: workbookControls.backup, disabled: workbookBusy }] : []),
      ] },
      { label: '返回项目列表', action: openProjectList },
    ] },
    { name: '编辑', items: [
      ...(project?.dataset ? [
        sheetItem('撤销', 'undo'), sheetItem('重做', 'redo'),
        sheetItem('复制', 'copy', true), sheetItem('复制含列名', 'copy-headers'), sheetItem('复制显示值', 'copy-display'),
        sheetItem('粘贴', 'paste'), sheetItem('向下填充', 'fill-down', true), sheetItem('向右填充', 'fill-right'),
        sheetItem('清空选区', 'clear'),
        sheetItem('查找和替换', 'find', true), sheetItem('定位单元格', 'locate'), sheetItem('全选工作表', 'select-all'),
      ] : []),
      { label: '重命名项目', divider: !!project?.dataset, action: () => {
        if (page === 'data') navigate('overview')
        setNaming('rename')
      } },
    ] },
    { name: '视图', items: [
      { label: '数据视图', action: () => navigate('data') },
      { label: '变量视图', action: () => navigate('variables') },
      { label: '项目概览', action: () => navigate('overview') },
      ...(project?.dataset ? [
        sheetItem('工作表信息', 'info', true), sheetItem('整列查看', 'inspect'), sheetItem('查看活动单元格', 'view-cell'), sheetItem('列显示设置', 'columns'), sheetItem('切换取值标签', 'labels'),
        sheetItem('隐藏所选列', 'hide-columns'), sheetItem('显示全部列', 'show-columns'), sheetItem('切换首列冻结', 'freeze'),
        sheetItem('设置列宽', 'width', true), sheetItem('自动列宽', 'fit-width'), sheetItem('设置行高', 'height'),
        sheetItem('自动行高', 'fit-height'), sheetItem('恢复默认行高', 'reset-height'),
      ] : []),
    ] },
    { name: '数据', items: [
      { label: '数据预处理', action: () => navigate('documents') },
      { label: '筛选样本', action: () => navigate('sample') },
      ...(workbookControls.link ? [{ label: '同步原表', action: workbookControls.link, disabled: workbookBusy }] : []),
      ...(project?.dataset ? [
        sheetItem('搜索表内数据', 'search-data', true), sheetItem('列筛选', 'filter'), sheetItem('清除表格筛选', 'reset-filters'),
        sheetItem('排序记录', 'sort', true), sheetItem('恢复原顺序', 'reset-sort'),
      ] : []),
    ] },
    { name: '转换', items: [
      { label: '变量编码', action: () => navigate('variables') },
      { label: '计算变量' },
    ] },
    { name: '分析', items: [
      { label: '描述性分析', action: () => openAnalysis('describe') },
      { label: '探索诊断', action: () => openAnalysis('distribution') },
      { label: '差异检验', action: () => openAnalysis('welch') },
      { label: '关联分析', action: () => openAnalysis('pearson') },
      { label: '多变量模型', action: () => openAnalysis('linear') },
    ] },
    { name: '图表', items: [
      { label: '查看结果图表', action: () => navigate('results') },
      { label: '图表库', action: () => navigate('charts') },
    ] },
  ]
  const nameField = naming && <ProjectNameField key={`${naming}:${active}`}
    defaultName={naming === 'rename' ? project?.name : undefined}
    action={naming === 'rename' ? '保存名称' : '创建项目'}
    save={saveName} cancel={() => {
      setNaming(null)
      setFileDraft(undefined)
    }} />

  let body
  if (page === 'documents' || page === 'ai' || page === 'report') body = null
  else if (page === 'knowledge') body = <Suspense fallback={<p role="status">正在打开知识卡片…</p>}>
    <KnowledgePage initialCard={knowledgeEntry?.card} returnTo={project && knowledgeEntry && {
      label: knowledgeEntry.from === 'analysis' ? '分析' : '结果', open: () => navigate(knowledgeEntry.from),
    }} />
  </Suspense>
  else if (!project) body = <>
    <PageHeading title="项目" actions={<>
      <button className="button secondary" onClick={() => navigate('documents')}><FileStack size={17} /><TechnicalText text="数据预处理" passive /></button>
      <a className="button secondary" href={caseTemplateUrl} download="裁判文书导入模板.xlsx"><Download size={17} /><TechnicalText text="下载 Excel 模板" passive /></a>
      {!naming && <button className="button primary" onClick={startNewProject}>
        <Plus size={18} />新建项目</button>}
    </>}><TechnicalText text="在本机整理数据、定义样本并保存分析结果。" /></PageHeading>
    <ProjectDrop filename={fileDraft?.filename} useFile={useProjectFile}>{nameField}</ProjectDrop>
    {deleteNotice && <p className="notice" role="status">{deleteNotice}</p>}
    {catalogEmpty && projectList.length === 0 && <p className="notice">本机暂无保存的项目。</p>}
    {projectList.length > 0 && <section className="panel project-list" aria-label="项目列表">
      <Paginated count={projectList.length}>{(start, end) => projectList.slice(start, end).map(item =>
        <div className="project-row" key={item.id}>
          <button className="project-item" onClick={() => void selectProject(item.id)} disabled={openingProject === item.id}>
            <span className="small-tile"><Folder size={21} /></span>
            <span><strong>{item.name}</strong><small>{openingProject === item.id ? '正在打开…' :
              item.recordCount === null ? '待导入数据' : `${numberText(item.recordCount)} 条记录 · ${item.resultCount} 项结果`}</small></span>
            <ChevronRight size={18} />
          </button>
          <button type="button" className="icon-button project-delete" title="删除项目" aria-label={`删除项目 ${item.name}`}
            onClick={() => askToDelete(item)}><Trash2 size={17} /></button>
        </div>)}</Paginated>
    </section>}
  </>
  else if (page === 'overview') body = <Overview project={project} navigate={navigate} edit={() => setNaming('rename')} />
  else if (page === 'data') body = <DataPage key={project.dataset?.id ?? 'empty'} data={project.dataset}
    openImport={() => openImport()} openTemplate={() => { const a = document.createElement('a'); a.href = caseTemplateUrl; a.download = '裁判文书导入模板.xlsx'; a.click() }}
    workbookStatus={workbookStatus} defaultLabels={preferences.showValueLabels}
    worksheetCommand={worksheetCommand} edit={(changes, restore) => {
      if (!project.dataset) throw new Error('此工作表已不存在。')
      const result = editDataCells(project.dataset, changes, restore)
      if (result.data !== project.dataset) update({ ...project, dataset: result.data })
      return result
    }} />
  else if (page === 'variables') body = <VariablesPage key={project.dataset?.id ?? 'empty'} data={project.dataset}
    openData={() => navigate('data')} workbookStatus={workbookStatus} update={variable => {
      if (!project.dataset) return
      const next = editVariable(project.dataset, variable)
      if (next !== project.dataset) update({ ...project, dataset: next })
    }} />
  else if (page === 'sample') body = <SamplePage data={project.dataset} rules={project.rules} makeId={makeId}
    saveRules={rules => update({ ...project, rules })} openData={() => navigate('data')} />
  else if (page === 'analysis') body = <AnalysisPage project={project} settings={settings} setSettings={setSettings}
    openData={() => navigate('data')} openKnowledge={openKnowledge} save={result => {
      update({ ...project, results: [result, ...project.results] })
      setSelectedResult(result.id)
      navigate('results')
    }} />
  else if (page === 'charts') body = <ChartWorkspace key={project.id} project={project} selection={chartSelection} select={setChartSelection}
    openData={() => navigate('data')} openAnalysis={openAnalysis} />
  else {
    const result = project.results.find(item => item.id === selectedResult) ?? project.results[0]
    const source = worksheets.findIndex(sheet => sheet.dataset.id === result?.dataId)
    body = <ResultsPage results={project.results} selected={selectedResult} select={setSelectedResult} data={worksheets[source]?.dataset ?? null}
      openAgent={project.agentRuns?.length ? () => {
        setAiHistoryRequest({ projectId: project.id })
        navigate('ai')
      } : undefined}
      openAnalysis={() => navigate('analysis')} openKnowledge={openKnowledge} reuse={next => {
        if (source >= 0) selectWorksheet(source)
        setSettings(next)
        navigate('analysis')
      }} />
  }

  const openIssue = projectOpenError && <p className="error" role="alert">{projectOpenError}</p>
  const saveIssue = saveState === 'failed' && project && <p className="error" role="alert">
    更改暂存在当前窗口。请检查存储空间后 <button className="text-button" onClick={() => update(project, pendingSave?.existingOnly, pendingSave?.sync)}>重试保存</button>。
  </p>

  return <PageSizeContext.Provider value={preferences}><div className={sidebarExpanded ? 'shell' : 'shell sidebar-compact'}
    data-table-density={preferences.tableDensity} data-table-grid={preferences.tableGrid ? 'on' : 'off'}>
    <a className="skip" href="#work-area">跳到工作区</a>
    <button type="button" className="scrim" aria-label="关闭导航" data-visible={menu} aria-hidden={!menu}
      tabIndex={menu ? 0 : -1} onClick={() => setMenu(false)} />
    <aside id="app-sidebar" className={`sidebar ${menu ? 'sidebar-open' : ''}`}>
      <button className="brand" title="法学实证分析" onClick={openProjectList}>
        <span className="brand-icon"><Scale size={23} strokeWidth={1.65} /></span><span className="nav-label"><TechnicalText text="法学实证分析" passive /></span>
      </button>
      <nav aria-label="工作导航">
        {project ? <>
          <button type="button" className="all-projects" title="返回项目列表" onClick={openProjectList}>
            <ChevronLeft size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label">返回项目列表</span>
          </button>
          {projectViews.map(({ id, title, icon: Icon }) => <button type="button" key={id} title={title}
            aria-current={page === id ? 'page' : undefined} onClick={() => navigate(id)}>
            <Icon size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label"><TechnicalText text={title} passive /></span>
          </button>)}
        </> : <>
          <button type="button" className="project-tree-toggle" title="项目" aria-expanded={(sidebarExpanded || menu) && projectTreeOpen}
            aria-controls="project-tree" data-active={page === 'overview'} onClick={toggleProjectTree}>
            {projectTreeOpen && (sidebarExpanded || menu) ? <FolderOpen size={19} strokeWidth={1.8} /> : <Folder size={19} strokeWidth={1.8} />}
            <span className="nav-label">项目</span><ChevronDown size={15} className="project-tree-chevron" aria-hidden="true" />
          </button>
          <ul className="sidebar-projects" id="project-tree" aria-label="项目" hidden={!projectTreeOpen || (!sidebarExpanded && !menu)}>
            {projectList.map(item => <li key={item.id}>
              <button type="button" title={item.name} disabled={openingProject === item.id} onClick={() => void selectProject(item.id)}>
                <span>{item.name}</span>
              </button>
            </li>)}
            <li><button type="button" className="sidebar-new-project" onClick={startNewProject}>
              <Plus size={15} /><span>新建项目</span>
            </button></li>
          </ul>
          <button type="button" title="数据预处理" aria-current={page === 'documents' ? 'page' : undefined} onClick={() => navigate('documents')}>
            <FileStack size={19} strokeWidth={1.8} /><span className="nav-label"><TechnicalText text="数据预处理" passive /></span>
          </button>
        </>}
        <button type="button" title="一站式实证分析" aria-current={page === 'report' ? 'page' : undefined} onClick={openReportWorkspace}>
          <FileText size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label">一站式实证分析</span>
        </button>
        <button type="button" title="知识卡片" aria-current={page === 'knowledge' ? 'page' : undefined} onClick={() => openKnowledge()}>
          <BookOpen size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label">知识卡片</span>
        </button>
        <button type="button" title="AI 辅助" aria-current={page === 'ai' ? 'page' : undefined} onClick={() => navigate('ai')}>
          <Sparkles size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label"><TechnicalText text="AI 辅助" passive /></span>
        </button>
      </nav>
      <div className="sidebar-bottom">
        <button type="button" className="settings-trigger" title="设置" aria-haspopup="dialog" onClick={() => openSettings()}>
          <SettingsIcon size={19} strokeWidth={1.8} /><span className="nav-label">设置</span></button>
        <footer className="sidebar-foot">
          <span>{desktop ? '桌面版' : '网页版'}</span><span title={`更新时间 ${dateTime(__BUILD_TIME__)}（北京时间）`}>v{__APP_VERSION__}</span>
          <button type="button" className="sidebar-toggle" onClick={() => setSidebarOverride(!sidebarExpanded)}
            title={sidebarLabel} aria-label={sidebarLabel} aria-expanded={sidebarExpanded} aria-controls="app-sidebar">
            {sidebarExpanded ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
          <button type="button" className="sidebar-dismiss" onClick={() => setMenu(false)} title="收起功能栏" aria-label="收起功能栏">
            <PanelLeftClose size={17} />
          </button>
        </footer>
      </div>
    </aside>
    <div className="app">
      <header className="topbar">
        <div className="breadcrumbs">
          <button className="icon-button menu-button" onClick={() => setMenu(!menu)} aria-label={menu ? '关闭导航' : '打开导航'} aria-expanded={menu} aria-controls="app-sidebar">
            {menu ? <X size={21} /> : <Menu size={21} />}</button>
          {page === 'knowledge' ? <strong>统计方法与公式</strong> : page === 'ai' || page === 'report' ? <strong>研究工作区</strong> : project ? <><button type="button" className="text-button" title="项目列表" onClick={openProjectList}>项目列表</button><ChevronRight size={14} />
            <strong title={project.name}>{project.name}</strong></> : <strong><TechnicalText text={page === 'documents' ? '数据预处理' : '项目工作区'} /></strong>}
        </div>
        <span className={`save-state ${saveState === 'failed' ? 'save-failed' : ''}`} role="status">
          {project && saveState === 'saving' ? '正在保存…' : project && saveState === 'failed' ? '保存失败' :
            <><CircleCheck size={16} />{project && saveState === 'saved' ? '已保存到本机' : '本机存储'}</>}
        </span>
      </header>
      {project && page !== 'documents' && page !== 'knowledge' && page !== 'ai' && page !== 'report' && <ProjectMenu key={project.id} groups={groups} />}
      <main id="work-area" className={`workspace${worksheetPage ? ' spreadsheet-workspace' : page === 'knowledge' ? ' knowledge-work-area' : ''}`} tabIndex={-1}>
        {project && workbookStatus && !worksheetPage && page !== 'knowledge' && page !== 'documents' && page !== 'ai' && page !== 'report' && <p className="notice" role="status">{workbookStatus}</p>}
        {!worksheetPage && <>{openIssue}{saveIssue}</>}
        {(project || page === 'documents') && nameField}
        {body}
        {aiMounted && <div hidden={page !== 'ai'}>
          <Suspense fallback={<p role="status">正在打开 AI 辅助…</p>}>
            <AiPage config={preferences.ai} secrets={aiSecrets} visible={page === 'ai'} openSettings={() => openSettings('api')} historyRequest={aiHistoryRequest}
              projects={projectList} currentProjectId={project?.id} sourceBusy={projectBusy} changed={keepProject}
              openResult={(projectId, id) => void openStorageProject(projectId, 'results', { kind: 'result', projectId, id })} />
          </Suspense>
        </div>}
        {reportMounted && <div hidden={page !== 'report'}>
          <Suspense fallback={<p role="status">正在打开分析工作流…</p>}>
            <ReportPage config={preferences.ai} secrets={aiSecrets} visible={page === 'report'} openSettings={() => openSettings('api')}
              projects={projectList} currentProjectId={project?.id} sourceBusy={projectBusy} requestedSource={reportSource}
              changed={keepProject} openImport={() => { setReportProjectName(''); setModal('report-import') }}
              openResult={(projectId, id) => void openStorageProject(projectId, 'results', { kind: 'result', projectId, id })} />
          </Suspense>
        </div>}
        {worksheetPage && project && worksheets.length > 0 && <WorksheetTabs project={project} select={selectWorksheet}
          add={() => navigate('documents')} busy={workbookBusy} />}
        {worksheetPage && <>{openIssue}{saveIssue}</>}
        {preprocessMounted && <section className="preprocess-documents" hidden={page !== 'documents'}>
          <DocumentBatchPage importData={data => setPreprocessInput({ data })} importTables={files => setPreprocessInput({ files })}
            projectActions={project?.dataset
              ? <button type="button" className="button secondary" onClick={() => navigate('data')}>打开项目数据</button>
              : <a className="button secondary" href={caseTemplateUrl} download="裁判文书导入模板.xlsx"><Download size={16} /><TechnicalText text="下载 Excel 模板" passive /></a>} />
        </section>}
      </main>
    </div>
    {deleteTarget && <Modal title="删除项目" close={() => setDeleteTarget(undefined)} closeDisabled={deleting}>
      <div className="dialog-body form-stack">
        <p>删除「{deleteTarget.name}」？这会移除应用内的项目、数据表、分析结果和关联的导入备份。</p>
        {deleteError && <p className="error" role="alert">{deleteError}</p>}
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => setDeleteTarget(undefined)} disabled={deleting}>取消</button>
        <button type="button" className="button danger" onClick={() => void confirmProjectDeletion()} disabled={deleting}>
          {deleting ? '正在删除…' : '确认删除'}
        </button>
      </footer>
    </Modal>}
    {preprocessInput && <PreprocessImport input={preprocessInput} projects={projectList} currentProject={project?.id}
      close={() => setPreprocessInput(undefined)} commit={commitPreprocess} />}
    {(modal === 'import' || modal === 'template') && project && <ImportDialog
      close={closeDialog} commit={(data, source, connection) => importProjectFile(project.name, data, source, connection, project)}
      replacing={!!project.dataset} fromTemplate={modal === 'template'} format={modal === 'import' ? importFormat : undefined} />}
    {modal === 'create-from-file' && fileDraft && <ImportDialog initialPreview={fileDraft.preview}
      projectName={fileDraft.name} changeProjectName={name => setFileDraft({ ...fileDraft, name })}
      close={() => { setFileDraft(undefined); closeDialog() }}
      commit={(data, source, connection) => importProjectFile(fileDraft.name.trim(), data, source, connection)} />}
    {modal === 'report-import' && <ImportDialog close={closeDialog} projectName={reportProjectName} changeProjectName={setReportProjectName}
      commit={(data, source, connection) => importProjectFile(reportProjectName.trim(), data, source, connection, undefined, 'report')} />}
    {modal === 'settings' && <SettingsWindow preferences={preferences} aiSecrets={aiSecrets} initialSection={settingsSection} projects={projectList} currentProject={project?.id}
      projectBusy={projectBusy} storageActions={storageActions} desktop={desktop} canRestart={!projectBusy}
      close={() => setModal(null)} save={(next, secret) => {
        savePreferences(next)
        if (next.worksheetNav !== preferences.worksheetNav) setSidebarOverride(undefined)
        setPreferences(next)
        setAiSecrets(secret)
        setModal(null)
      }} />}
  </div></PageSizeContext.Provider>
}

function WorksheetTabs({ project, select, add, busy }: {
  project: Project; select: (index: number) => void; add: () => void; busy: boolean
}) {
  const names = new Map<string, number>()
  return <nav className="worksheet-tabs" aria-label="项目工作表">
    {projectWorksheets(project).map(({ dataset }, index) => {
      const name = worksheetName(dataset, index)
      const occurrence = (names.get(name) ?? 0) + 1
      names.set(name, occurrence)
      return <button type="button" key={dataset.id} aria-current={project.dataset?.id === dataset.id ? 'true' : undefined}
        title={dataset.source} disabled={busy} onClick={() => select(index)}>{name}{occurrence > 1 && `（${occurrence}）`}</button>
    })}
    <button type="button" className="worksheet-add" onClick={add}><Plus size={15} aria-hidden="true" />添加工作表</button>
  </nav>
}

function ProjectNameField({ defaultName = '', action, cancel, save }: {
  defaultName?: string; action: string; cancel: () => void; save: (name: string) => void
}) {
  const [edited, setEdited] = useState<string>()
  const name = edited ?? defaultName
  return <form className="panel project-name-field" onSubmit={event => {
    event.preventDefault()
    if (name.trim()) save(name.trim())
  }} onKeyDown={event => { if (event.key === 'Escape') cancel() }}>
    <label>项目名称<input autoFocus required maxLength={80} value={name} onChange={event => setEdited(event.target.value)} /></label>
    <div className="actions">
      <button className="button primary" disabled={!name.trim()}>{action}</button>
      <button type="button" className="button secondary" onClick={cancel}>取消</button>
    </div>
  </form>
}

function Overview({ project, navigate, edit }: { project: Project; navigate: (page: Page) => void; edit: () => void }) {
  const data = project.dataset
  const sample = data ? sampleRecords(data, project.rules).included.length : 0
  return <>
    <PageHeading title={project.name} actions={<>
      <button className="button secondary" onClick={edit}>重命名项目</button>
      <button className="button primary" onClick={() => navigate(data ? 'analysis' : 'data')}>{data ? '开始分析' : '导入数据'}</button>
    </>}>{project.question || '项目概览'}</PageHeading>
    <Metrics items={[
      { label: '来源记录', value: data?.records.length ?? 0 },
      { label: '纳入样本', value: sample },
      { label: '分析结果', value: project.results.length },
    ]} />
    <div className="overview-grid">
      <section className="panel">
        <div className="panel-header"><h2>项目资料</h2></div>
        <dl className="panel-body facts">
          <div><dt>数据来源</dt><dd>{data?.source ?? '待导入'}</dd></div>
          <div><dt><TechnicalText text="数据单位" /></dt><dd>{data?.unit ?? '—'}</dd></div>
          <div><dt><TechnicalText text="筛选条件" /></dt><dd>{project.rules.length} 条</dd></div>
          {project.description && <div><dt>项目说明</dt><dd>{project.description}</dd></div>}
        </dl>
      </section>
      <section className="panel">
        <div className="panel-header"><h2>最近分析</h2></div>
        {project.results.length ? <ul className="recent-list">{project.results.slice(0, 3).map(result =>
          <li key={result.id}><span className="small-tile"><FileSpreadsheet size={19} /></span>
            <div><strong>{resultTitle(result)}</strong><small>{dateTime(result.createdAt)}</small></div>
          </li>)}</ul> : <p className="panel-body muted">暂无分析结果。</p>}
        {project.results.length > 0 && <div className="panel-footer"><button className="text-button" onClick={() => navigate('results')}>
          查看结果 <ArrowUpRight size={15} /></button></div>}
      </section>
    </div>
  </>
}

createRoot(document.getElementById('root')!).render(<><App /><TechnicalTooltip /></>)
