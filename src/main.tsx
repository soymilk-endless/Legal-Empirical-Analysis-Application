import { directionName, projectWorkbench } from './project-direction'
import { creationProfile, profileOf, profilePath, suggestedSettings, type Advice } from './project-profile'
import { NavigationGroup, disclosureKey, useNavigationDrawer } from './project-navigation'
import { downloadProjectTemplate } from './project-template'
import type { ProjectDraft, ProjectStart } from './project-builder'
import { ProjectSession, useProjectSessions } from './project-sessions'
import { TechnicalText } from './technical-text'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import {
  BookOpen, ChartNoAxesCombined, ChartPie, Columns3, Filter, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CircleHelp, Database, Download, FileStack, FileText,
  FlaskConical, Folder, FolderOpen, LayoutGrid, Menu, PanelLeftClose, PanelLeftOpen, Plus, Scale,
  Search, Settings as SettingsIcon, Sparkles, Table2, X,
} from 'lucide-react'
import type { AiSecrets } from './ai-models'
import type { AgentSource } from './agent-page'
import { LanguageContext, useInterface, useTranslation } from './interface-language'
import type { ResearchRequest } from './lab/research-page'
import type { KnowledgeModule } from './knowledge-home'
import type { FormulaId } from './analysis-formulas'
import { methods, settingsForMethod, type AnalysisMethod } from './analysis-methods'
import { chartCatalog } from './chart-catalog'
import type { ChartTarget } from './chart-view'
import { hiddenChartTemplates } from './local-graphics'
import { DesktopDownloads } from './desktop-download'
import { DesktopUpdateStatus, useDesktopUpdate } from './desktop-update'
import { templateName, caseTemplateUrl, dataFileExtension, dataFormats, downloadWorksheetData, readFile } from './files'
import type { DataFormat, FilePreview, TextDataFormat } from './files'
import { loadPreferences, PageSizeContext, savePreferences } from './preferences'
import type { WorkspacePage } from './preferences'
import { ProjectRecovery, SaveNotice, useProjectEditor } from './project-editor'
import type { Destination } from './quick-find'
import { WorkspaceHome } from './workspace-home'
import { ProjectMenu } from './project-menu'
import type { ProjectMenuGroup } from './project-menu'
import type { PreparedWorksheet, PreprocessInput } from './preprocess-import'
import { appendProjectWorksheets, projectWorksheets, selectProjectWorksheet, worksheetName } from './project-worksheets'
import { compatibleRule, dateTime, defaultSettings, makeId, methodName, resultTitle, sameRules } from './research'
import type { Dataset, Project, Settings } from './research'
import { attachWorkbook, connectImportedWorkbook, downloadSourceBackup, downloadWorkbook, editDataCells, editVariable, hasWorkbookConnection,
  pickWritableWorkbook, syncWorkbook, writableWorkbookAvailable, type WorkbookConnection } from './workbook-sync'
import { cachedProjectSummaries, cleanupReplacedBackups, deleteProject, deleteProjectContent, listProjectIds, loadProject, onProjectSummaryChanged, projectSummary, saveProject } from './storage'
import type { ProjectSummary, SourceSnapshot } from './storage'
import type { StorageSettingsActions } from './settings-storage'
import type { StorageProjectTarget } from './storage-inventory'
import { TechnicalTooltip } from './technical-tooltip'
import type { EntryMode } from './manual-worksheet'
import type { WorksheetAction, WorksheetCommand } from './worksheet-grid'
import { errorMessage, Modal } from './ui'
import './styles.css'
import './workspace.css'
import './project-workspace.css'

declare const __BUILD_TIME__: string
declare const __APP_VERSION__: string

const projectViews = [
  { id: 'overview', title: '项目概览', icon: LayoutGrid },
  { id: 'report', title: '一站式实证分析', icon: FileText },
  { id: 'research', title: '人工智能研究', icon: FlaskConical },
  { id: 'data', title: '数据', icon: Database },
  { id: 'variables', title: '变量视图', icon: Columns3 },
  { id: 'sample', title: '筛选样本', icon: Filter },
  { id: 'analysis', title: '统计分析', icon: ChartNoAxesCombined },
  { id: 'charts', title: '图表库', icon: ChartPie },
  { id: 'results', title: '结果', icon: Table2 },
] as const
type Page = WorkspacePage | 'knowledge' | 'ai' | 'report' | 'research'
const WorkspaceHelp = lazy(() => import('./workspace-help'))
const QuickFind = lazy(() => import('./quick-find'))
const ProjectPackageDialog = lazy(() => import('./project-package-dialog'))
const Overview = lazy(() => import('./project-overview'))
const KnowledgeHome = lazy(() => import('./knowledge-home'))
const AiPage = lazy(() => import('./ai-page'))
const ReportPage = lazy(() => import('./report-page'))
const DataPage = lazy(() => import('./data-pages').then(m => ({ default: m.DataPage })))
const ImportDialog = lazy(() => import('./data-pages').then(m => ({ default: m.ImportDialog })))
const VariablesPage = lazy(() => import('./data-pages').then(m => ({ default: m.VariablesPage })))
const PreprocessImport = lazy(() => import('./preprocess-import').then(m => ({ default: m.PreprocessImport })))
const SettingsWindow = lazy(() => import('./settings-window').then(m => ({ default: m.SettingsWindow })))
const SamplePage = lazy(() => import('./sample-page'))
const AnalysisPage = lazy(() => import('./analysis-pages').then(m => ({ default: m.AnalysisPage })))
const ResultsPage = lazy(() => import('./analysis-pages').then(m => ({ default: m.ResultsPage })))
const ChartWorkspace = lazy(() => import('./chart-editor').then(m => ({ default: m.ChartWorkspace })))
const DocumentBatchPage = lazy(() => import('./document-batch-page').then(m => ({ default: m.DocumentBatchPage })))
const WorkbookExportDialog = lazy(() => import('./workbook-export-dialog'))
const WorksheetManager = lazy(() => import('./worksheet-manager'))
const JoinDialog = lazy(() => import('./join-dialog'))
const ManualWorksheetDialog = lazy(() => import('./manual-worksheet-dialog'))
const ComputeDialog = lazy(() => import('./compute-dialog'))
const StudyArchive = lazy(() => import('./lab/lab-ui').then(m => ({ default: m.StudyArchive })))
const ResearchPage = lazy(() => import('./lab/research-page'))

function upsertById<T extends { id: string }>(items: T[], entry: T): T[] {
  return items.some(item => item.id === entry.id) ? items.map(item => item.id === entry.id ? entry : item) : [entry, ...items]
}

function App() {
  useEffect(() => {
    if (location.protocol === 'tauri:' && '__TAURI_INTERNALS__' in window) {
      void invoke('workspace_ready').catch(() => { /* Older or test hosts can omit the startup hook. */ })
    }
    const launch = document.getElementById('launch-screen')
    if (!launch) return
    launch.dataset.ready = 'true'
    launch.setAttribute('aria-hidden', 'true')
    const timeout = setTimeout(() => launch.remove(), 220)
    return () => clearTimeout(timeout)
  }, [])
  const [projectList, setProjectList] = useState(cachedProjectSummaries)
  const initialProjectList = useRef(projectList)
  const [requestedPage, setPage] = useState<Page>('overview')
  const [knowledgeModule, setKnowledgeModule] = useState<KnowledgeModule>()
  const [knowledgeEntry, setKnowledgeEntry] = useState<{ card: string; from: 'analysis' | 'results' | 'ai' }>()
  const [modal, setModal] = useState<'import' | 'template' | 'create-from-file' | 'report-import' | 'research-import' | 'settings' | 'compute' | 'join' | 'sheets' | 'workbook-export' | 'package-export' | 'package-import' | 'quick' | 'help' | EntryMode | null>(null)
  const [importFormat, setImportFormat] = useState<DataFormat>()
  const [settingsSection, setSettingsSection] = useState<'workspace' | 'api'>('workspace')
  const [naming, setNaming] = useState<'create' | 'rename' | null>(null)
  const [packageFile, setPackageFile] = useState<File>()
  const [fileDraft, setFileDraft] = useState<{ filename: string; preview: Promise<FilePreview>; name: string; profile?: string }>()
  const [preferences, setPreferences] = useState(loadPreferences)
  const t = useInterface(preferences.language)
  const [aiSecrets, setAiSecrets] = useState<AiSecrets>({})
  const [aiBusy, setAiBusy] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const [aiMounted, setAiMounted] = useState(false)
  const [aiHistoryRequest, setAiHistoryRequest] = useState<{ projectId: string }>()
  const reports = useProjectSessions()
  const studies = useProjectSessions()
  const [archive, setArchive] = useState<{ id?: string }>()
  const [builderDraft, setBuilderDraft] = useState<ProjectDraft>()
  const [builderRequest, setBuilderRequest] = useState<ProjectStart>()
  const [researchRequest, setResearchRequest] = useState<ResearchRequest>()
  const [reportSource, setReportSource] = useState<AgentSource>()
  const [worksheetCommand, setWorksheetCommand] = useState<WorksheetCommand>()
  const worksheetSerial = useRef(0)
  const [settings, setSettings] = useState<Settings>(defaultSettings(null))
  const [chartSelection, setChartSelection] = useState<ChartTarget>()
  const [selectedResult, setSelectedResult] = useState('')
  const [menu, setMenu] = useState(false)
  const { drawer, trigger } = useNavigationDrawer(menu, setMenu)
  const [projectTreeOpen, setProjectTreeOpen] = useState(true)
  const [sidebarOverride, setSidebarOverride] = useState<boolean>()
  const [preprocessInput, setPreprocessInput] = useState<PreprocessInput>()
  const [preprocessMounted, setPreprocessMounted] = useState(false)
  const [workbookStatus, setWorkbookStatus] = useState('')
  const [workbookBusy, setWorkbookBusy] = useState(false)
  const [openingProject, setOpeningProject] = useState('')
  const [projectOpenError, setProjectOpenError] = useState('')
  const projectOpenRequest = useRef<{ id: string }>(undefined)
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary>()
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deleteNotice, setDeleteNotice] = useState('')
  const preferencesRef = useRef(preferences)
  preferencesRef.current = preferences
  const shortcut = /mac/i.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
  const desktop = '__TAURI_INTERNALS__' in window
  const editor = useProjectEditor({ keepSummary, preferences: preferencesRef, setWorkbookStatus })
  const { project, currentProject, saveState, update } = editor
  const workbench = projectWorkbench(project?.direction)
  const views = projectViews.filter(view => view.id !== 'report' && view.id !== 'research' || view.id === workbench)
  const page = (requestedPage === 'research' || requestedPage === 'report') &&
    (!project || requestedPage !== workbench) ? 'overview' : requestedPage
  const worksheets = useMemo(() => project ? projectWorksheets(project) : [],
    [project?.dataset, project?.otherWorksheets, project?.rules, project?.worksheetIndex])
  const recentProjects = useMemo(() => [...projectList].sort((a, b) =>
    (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')), [projectList])
  const worksheetPage = !!project && (page === 'data' || page === 'variables')
  const sidebarExpanded = sidebarOverride ?? (!worksheetPage || preferences.worksheetNav === 'expanded')
  const sidebarLabel = t(sidebarExpanded ? '收起功能栏' : '展开功能栏')
  const projectBusy = saveState === 'saving' || saveState === 'failed' || workbookBusy || workbookStatus === '正在同步 Excel…'
  // The mounted research workspaces can retain drafts and continue tasks while hidden.
  const pendingWork = reports.pending || studies.pending || aiBusy || batchBusy
  const cleanProjectList = page === 'overview' && !project && !openingProject && !builderDraft && !naming && !fileDraft && !modal &&
    !deleteTarget && !deleting && !preprocessInput && !pendingWork && !archive
  const desktopUpdate = useDesktopUpdate(desktop && /Macintosh|Mac OS X/i.test(navigator.userAgent), !projectBusy && !pendingWork, cleanProjectList, modal === 'settings')

  useEffect(() => {
    document.documentElement.lang = preferences.language
    document.title = t('法学实证分析')
  }, [preferences.language, t])

  useEffect(() => {
    let current = true
    const initial = new Map(initialProjectList.current.map(item => [item.id, item]))
    const stopListening = onProjectSummaryChanged((id, item) => {
      if (item) setProjectList(all => upsertById(all, item))
      else setProjectList(all => all.filter(item => item.id !== id))
      editor.externalChange(id, item)
    })

    async function restoreCatalog() {
      const keys = await listProjectIds().catch(error => {
        if (current) setProjectOpenError(errorMessage(error))
      })
      if (!current || !keys) return
      const ids = new Set(keys)
      setProjectList(all => all.filter(item => ids.has(item.id) || item !== initial.get(item.id)))
      for (const id of ids) {
        if (!current) break
        if (initial.get(id)?.worksheetCount !== undefined) continue
        const item = await loadProject(id).catch(error => {
          if (current) setProjectOpenError(errorMessage(error))
        })
        if (item && current) {
          const summary = projectSummary(item)
          setProjectList(all => all.some(entry => entry.id === id && entry !== initial.get(id)) ? all : upsertById(all, summary))
        }
      }
    }
    void restoreCatalog()
    return () => { current = false; stopListening() }
  }, [])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      if ((event.metaKey || event.ctrlKey) && event.key === '\\' && !event.altKey && !event.shiftKey &&
        !modal && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        if (window.matchMedia('(max-width: 740px)').matches) setMenu(value => !value)
        else setSidebarOverride(!sidebarExpanded)
        return
      }
      const help = event.key === 'F1' && !event.metaKey && !event.ctrlKey
      if (event.altKey || event.shiftKey || !help && ((!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'k')) return
      if (modal || document.querySelector('dialog[open]') || event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('td.editing-cell'))) return
      event.preventDefault()
      setMenu(false)
      setModal(help ? 'help' : 'quick')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [menu, modal, sidebarExpanded])

  function navigate(next: Page) {
    if ((next === 'research' || next === 'report') && (!currentProject.current ||
      projectWorkbench(currentProject.current.direction) !== next)) next = 'overview'
    cancelProjectOpen()
    setProjectOpenError('')
    setPage(next)
    setWorksheetCommand(undefined)
    if (next === 'ai') setAiMounted(true)
    if (next === 'report') reports.open(currentProject.current?.id)
    if (next === 'research') studies.open(currentProject.current?.id)
    if (next === 'documents') setPreprocessMounted(true)
    if (next === 'charts') setChartSelection(undefined)
    setMenu(false)
    setNaming(null)
    setBuilderRequest(undefined)
    setFileDraft(undefined)
    window.scrollTo({ top: 0 })
  }

  function cancelProjectOpen() {
    projectOpenRequest.current = undefined
    setOpeningProject('')
  }

  function openProject(item: Project, destination?: Page, saved = false) {
    const specialty = projectWorkbench(item.direction)
    const resume = (specialty === 'research' ? studies : reports).retained.includes(item.id) ? specialty : undefined
    const start = item.dataset ? preferences.projectView : 'overview'
    studies.close(item.id)
    reports.close(item.id)
    if (item.id !== currentProject.current?.id) {
      setResearchRequest(undefined)
      setReportSource(undefined)
    }
    editor.activate(item, saved)
    setSettings(defaultSettings(item.dataset))
    setSelectedResult('')
    navigate(destination ?? resume ?? start)
  }

  async function openProjectList() {
    if (editor.writer.dirty && !await editor.writer.flush()) {
      editor.setRecovery('copy')
      return false
    }
    editor.activate()
    studies.close()
    reports.close()
    setResearchRequest(undefined)
    setReportSource(undefined)
    setProjectTreeOpen(true)
    navigate('overview')
    return true
  }

  function openReportWorkspace() {
    if (!project || workbench !== 'report') return
    if (page !== 'report' && !reports.retained.includes(project.id) && (
      reportSource?.projectId !== project.id || reportSource?.worksheetId !== project.dataset?.id)) {
      setReportSource({ projectId: project.id, worksheetId: project.dataset?.id, scope: 'filtered' })
    }
    navigate('report')
  }

  function openView(id: typeof projectViews[number]['id']) {
    if (id === 'report') openReportWorkspace()
    else navigate(id)
  }

  async function startNewProject() { return beginProject(false) }

  async function beginProject(withFile: boolean) {
    if (await openProjectList()) {
      setBuilderRequest({ withFile })
      setNaming('create')
    }
  }

  function toggleProjectTree() {
    if (!sidebarExpanded && !menu) {
      setSidebarOverride(true)
      setProjectTreeOpen(true)
    } else if (page !== 'overview') { setProjectTreeOpen(true); navigate('overview') }
    else setProjectTreeOpen(!projectTreeOpen)
  }

  async function selectProject(id: string, destination?: 'overview') {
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
      openProject(item, destination)
    } catch (error) {
      if (projectOpenRequest.current === request) {
        setProjectOpenError(errorMessage(error))
        cancelProjectOpen()
      }
    }
  }

  function keepSummary(item: Project) {
    const summary = projectSummary(item)
    setProjectList(all => upsertById(all, summary))
  }

  function forgetProject(id: string, keepSettings = false) {
    if (projectOpenRequest.current?.id === id) cancelProjectOpen()
    reports.remove(id)
    studies.remove(id)
    setProjectList(all => all.filter(item => item.id !== id))
    if (currentProject.current?.id === id) {
      editor.activate()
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
      const backupRemoved = await deleteProject(deleteTarget.id, deleteTarget)
      forgetProject(deleteTarget.id)
      setDeleteNotice(t(backupRemoved ? '已删除「{name}」。' : '已删除「{name}」。旧版存储中的导入备份清理失败。', { name: deleteTarget.name }))
      setDeleteTarget(undefined)
    } catch (error) {
      setDeleteError(errorMessage(error))
    } finally {
      setDeleting(false)
    }
  }

  async function commitPreprocess(sheets: PreparedWorksheet[], target: string, name: string, profile: string) {
    await editor.flush()
    const current = currentProject.current
    const saved = target ? current?.id === target ? current : await loadProject(target) : undefined
    if (target && !saved) throw new Error('指定的项目已不存在，请重新选择。')
    const base = saved ?? blankProject(name, profile)
    const item = appendProjectWorksheets(base, sheets.map(sheet => sheet.data))
    const committed = await saveProject(item, sheets.flatMap(sheet => sheet.source ? [sheet.source] : []), !!saved)
    openProject(committed, 'data', true)
    setPreprocessInput(undefined)
  }

  function closeDialog() {
    setModal(null)
    setFileDraft(undefined)
    setImportFormat(undefined)
  }

  function openImport(format?: DataFormat) {
    setImportFormat(format)
    setModal('import')
  }

  function openPackage(file?: File) {
    cancelProjectOpen()
    setPackageFile(file)
    if (project) setNaming(null)
    setModal('package-import')
  }

  function useProjectFile(file: File, current = false, proposed = '', profile?: string) {
    if (/\.lawproj$/iu.test(file.name)) { openPackage(file); return }
    cancelProjectOpen()
    const name = proposed || file.name.replace(dataFileExtension, '').trim().slice(0, 80) || '新建项目'
    const preview = readFile(file)
    void preview.catch(() => {})
    setFileDraft({ filename: file.name, preview, name, profile })
    if (current) setNaming(null)
    setModal(current ? 'import' : 'create-from-file')
  }

  async function importProjectFile(name: string, data: Dataset, source: SourceSnapshot, connection?: WorkbookConnection,
    existing?: Project, destination: 'data' | 'report' | 'research' = 'data', replace = false, profile?: string) {
    await editor.flush()
    const base = existing && currentProject.current
    if (existing && (base?.id !== existing.id || base.dataset?.id !== existing.dataset?.id)) {
      throw new Error('项目已切换，请重新打开。')
    }
    const draft: Project = !base ? { ...blankProject(name, profile), dataset: data }
      : replace ? { ...base, dataset: data, rules: [] } : appendProjectWorksheets(base, [data])
    const item = await saveProject(draft, source, !!base)
    if (!base) setBuilderDraft(undefined)
    connectImportedWorkbook(data, connection)
    if (destination === 'report') setReportSource({ projectId: item.id, worksheetId: data.id, scope: 'filtered' })
    if (destination === 'research') setResearchRequest({ kind: 'import', project: item })
    openProject(item, destination, true)
    if (replace && base && !await cleanupReplacedBackups(base, item) && currentProject.current?.id === item.id) {
      setWorkbookStatus('工作表已替换，旧导入备份未能清理。')
    }
    closeDialog()
  }

  function blankProject(name: string, profile?: string): Project {
    const topic = creationProfile(profile)
    if (!topic) throw new Error(t('请选择项目大类。'))
    return { id: makeId(), name, profile, direction: topic.direction, dataset: null, rules: [], results: [] }
  }

  function createProject(name: string, profile: string) {
    const item = blankProject(name, profile)
    setBuilderDraft(undefined)
    openProject(item)
    update(item, false)
    setModal(null)
  }

  function addDerivedSheet(data: Dataset, rules: Project['rules']) {
    const current = currentProject.current
    if (!project || !current || current.id !== project.id) throw new Error('项目已切换，请重新打开。')
    update({ ...appendProjectWorksheets(current, [data]), rules: rules.map(rule => ({ ...rule })) }, true, false)
    setSettings(defaultSettings(data))
    setWorkbookStatus('')
    navigate('data')
    closeDialog()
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

  async function openStorageProject(id: string, destination?: WorkspacePage | 'research', target?: StorageProjectTarget, record?: ResearchRequest, action?: WorksheetAction) {
    setModal(null)
    const request = { id }
    projectOpenRequest.current = request
    setOpeningProject(id)
    setProjectOpenError('')
    try {
      await editor.flush()
      if (projectOpenRequest.current !== request) return
      const current = currentProject.current
      const stored = current?.id === id ? current : await loadProject(id)
      if (projectOpenRequest.current !== request) return
      if (currentProject.current !== current) {
        throw new Error('当前项目已变动，请保存后重新打开。')
      }
      if (!stored) throw new Error('找不到此项目。')
      if (destination === 'research' && projectWorkbench(stored.direction) !== 'research')
        throw new Error('这份记录可查看或导出。要继续编辑，请先将来源项目切换为法律人工智能。')
      let item = stored
      if (target?.kind === 'worksheet') {
        const index = projectWorksheets(item).findIndex(sheet => sheet.dataset.id === target.id)
        if (index < 0) throw new Error('找不到此工作表。')
        item = selectProjectWorksheet(item, index)
      }
      openProject(item, destination)
      if (record) setResearchRequest(record)
      if (action && target?.kind === 'worksheet' && destination === 'data') setWorksheetCommand({ action, serial: ++worksheetSerial.current })
      if (item !== stored) update(item, true, false)
      if (target?.kind === 'result' || target?.kind === 'result-chart') setSelectedResult(target.id)
    } catch (error) {
      if (projectOpenRequest.current === request) {
        setProjectOpenError(errorMessage(error))
        cancelProjectOpen()
      }
    }
  }

  const storageActions: StorageSettingsActions = {
    showStudy(id) {
      setModal(null)
      setArchive({ id })
    },
    open(target) {
      const destination = target.kind === 'worksheet' ? 'data' : target.kind === 'project' ? undefined : 'results'
      void openStorageProject(target.projectId, destination, target)
    },
    add(category, projectId) {
      if (category === 'studies') {
        setModal(null)
        setArchive({})
      } else if (category === 'projects' || !projectId && (category === 'graphics' || category === 'results')) {
        setModal(null)
        startNewProject()
      } else if (category === 'batches' || !projectId) {
        setModal(null)
        navigate('documents')
      } else void openStorageProject(projectId, category === 'graphics' ? 'charts' : category === 'worksheets' ? 'documents' : 'analysis')
    },
    async remove(target) {
      await editor.flush()
      const active = currentProject.current
      const summary = active?.id === target.projectId ? projectSummary(active) : projectList.find(item => item.id === target.projectId)
      if (target.kind === 'project') {
        const cleanup = await deleteProject(target.projectId, summary)
        forgetProject(target.projectId, true)
        if (!cleanup) return '项目已删除，部分导入备份未能清理。'
        return
      }
      const { project: item, cleanup } = await deleteProjectContent(target, summary)
      const current = currentProject.current
      if (current?.id === item.id) {
        if (item.dataset?.id !== current.dataset?.id) {
          setSettings(defaultSettings(item.dataset))
          setChartSelection(undefined)
          setWorkbookStatus('')
        }
        if (target.kind === 'result' && selectedResult === target.id) setSelectedResult('')
        editor.activate(item, true)
      } else keepSummary(item)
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
        if (!desktop) setWorkbookStatus('已生成 Excel 下载')
      } else if (action === 'backup') {
        await downloadSourceBackup(data)
        if (!desktop) setWorkbookStatus('已下载导入备份')
      } else if (action !== 'link') {
        downloadWorksheetData(data, action, worksheetName(data, project.worksheetIndex ?? 0))
        if (!desktop) setWorkbookStatus(t('已生成 {format} 下载', { format: dataFormats[action].label }))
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
    link: writableWorkbookAvailable() && !project?.dataset?.detached && (project?.dataset?.workbook || /\.xlsx · /u.test(project?.dataset?.source ?? ''))
      ? () => void doWorkbookAction('link') : undefined,
  }

  function jumpToSource(row: number, index?: number) {
    if (index !== undefined && index >= 0) selectWorksheet(index)
    navigate('data')
    setWorksheetCommand({ action: 'locate', row, serial: ++worksheetSerial.current })
  }

  function openAnalysis(method: Settings['method'], advice?: Advice) {
    const preferred = project?.dataset && advice ? suggestedSettings(project.dataset, advice, t, project.profile) : undefined
    setSettings(current => advice && !preferred ? { method, group: '', outcome: '', extra: [] } :
      settingsForMethod(project?.dataset ?? null, method, preferred ?? current))
    navigate('analysis')
  }

  function openKnowledge(card?: FormulaId) {
    setKnowledgeEntry(card && (page === 'analysis' || page === 'results') ? { card: 'formula:' + card, from: page } : undefined)
    setKnowledgeModule(card ? 'statistics' : undefined)
    navigate('knowledge')
  }

  function selectKnowledgeModule(module?: KnowledgeModule) {
    setKnowledgeEntry(undefined)
    setKnowledgeModule(module)
    window.scrollTo({ top: 0 })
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

  const currentTopic = profileOf(project?.profile)
  const groups: ProjectMenuGroup[] = [
    { name: '文件', items: [
      { label: '导入', items: [
        ...(['xlsx', 'csv', 'json', 'jsonl'] as const).map(format => ({
          label: dataFormats[format].label, action: () => openImport(format),
        })),
        { label: '添加工作表', action: () => navigate('documents'), divider: true },
        ...(currentTopic ? [{ label: '按此结构建表', action: () => setModal('new-sheet') }] : []),
        { label: currentTopic ? '裁判文书模板' : 'Excel 模板', action: () => setModal('template') },
      ] },
      { label: '下载', items: [
        ...(project?.dataset ? [
          { label: 'Excel', action: workbookControls.download, disabled: workbookBusy },
          ...(['csv', 'json', 'jsonl'] as const).map(format => ({
            label: dataFormats[format].label, action: () => void doWorkbookAction(format), disabled: workbookBusy,
          })),
        ] : []),
        currentTopic ? { label: 'Excel 模板', action: () => downloadProjectTemplate(currentTopic.id, t), divider: !!project?.dataset }
          : { label: 'Excel 模板', href: caseTemplateUrl, download: templateName, divider: !!project?.dataset },
        ...(workbookControls.backup ? [{ label: '导入备份', action: workbookControls.backup, disabled: workbookBusy }] : []),
      ] },
      ...(project?.dataset ? [{ label: '选表导出 Excel', action: () => setModal('workbook-export') }] : []),
      { label: '备份项目', action: () => setModal('package-export') },
      { label: '另存为项目副本', action: () => editor.setRecovery('copy') },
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
      { label: '手工建表', action: () => setModal('new-sheet') },
      { label: '追加记录', disabled: !project?.dataset, action: () => setModal('add-rows') },
      { label: '添加变量', disabled: !project?.dataset, action: () => setModal('add-field') },
      { label: '管理工作表', divider: true, disabled: !project?.dataset, action: () => setModal('sheets') },
      { label: '匹配工作表', disabled: !project?.dataset, action: () => setModal('join') },
      { label: '筛选样本', action: () => navigate('sample') },
      ...(workbookControls.link ? [{ label: '同步原表', action: workbookControls.link, disabled: workbookBusy }] : []),
      ...(project?.dataset ? [
        sheetItem('检查数据', 'check', true), sheetItem('搜索表内数据', 'search-data', true), sheetItem('列筛选', 'filter'), sheetItem('清除表格筛选', 'reset-filters'),
        sheetItem('排序记录', 'sort', true), sheetItem('恢复原顺序', 'reset-sort'),
      ] : []),
    ] },
    { name: '转换', items: [
      { label: '变量编码', action: () => navigate('variables') },
      { label: '计算变量', disabled: !project?.dataset, action: () => setModal('compute') },
    ] },
    { name: '分析', items: [
      { label: '描述性分析', action: () => openAnalysis('describe') },
      { label: '探索诊断', action: () => openAnalysis('distribution') },
      { label: '差异检验', action: () => openAnalysis('welch') },
      { label: '关联分析', action: () => openAnalysis('pearson') },
      { label: '多变量模型', action: () => openAnalysis('linear') },
      workbench === 'research'
        ? { label: '人工智能研究', action: () => navigate('research'), divider: true }
        : { label: '一站式实证分析', action: openReportWorkspace, divider: true },
    ] },
    { name: '图表', items: [
      { label: '查看结果图表', action: () => navigate('results') },
      { label: '图表库', action: () => navigate('charts') },
    ] },
  ]
  function quickItems(commandsOnly = false) {
    const items: Destination[] = []
    function add(section: string, label: string, run: () => void, keywords?: string) {
      items.push({ section: t(section), label: t(label), command: label, keywords: [label, keywords].join(' '), run })
    }
    const recent = commandsOnly ? [] : recentProjects.filter(item => item.id !== project?.id).map(item => ({
      section: t('项目'), label: item.name, keywords: profilePath(item.profile) + ' ' + profilePath(item.profile, t),
      detail: item.recordCount === null ? profilePath(item.profile, t) || t('研究设计') :
        t('{records} 条记录 · {results} 项结果', { records: item.recordCount, results: item.resultCount }),
      run: () => { if (project) void openStorageProject(item.id); else void selectProject(item.id) },
    }))
    if (project) {
      for (const view of views) add('当前项目', view.title, () => openView(view.id),
        view.id === 'report' ? '报告 工作流' : view.id === 'research' ? 'AI 论文 预测 检索 合同' : undefined)
      add('数据', '手工建表', () => setModal('new-sheet'), '新建工作表 手动录入 粘贴表格')
      if (project.dataset) {
        add('数据', '追加记录', () => setModal('add-rows'), '加行 新增记录 录入数据 粘贴表格')
        add('数据', '添加变量', () => setModal('add-field'), '加列 新增字段')
        add('文件', '选表导出 Excel', () => setModal('workbook-export'), '多表 合集 下载 样本 工作簿 工作表 xlsx')
        add('数据', '管理工作表', () => setModal('sheets'), '重命名 改名 移动 顺序 复制 副本 删除')
        add('数据', '匹配工作表', () => setModal('join'), '合并 多表 编号 匹配 补充')
        add('数据', '检查数据', () => sheetCommand('check'), '重复 无效 缺失')
        add('数据', '计算变量', () => setModal('compute'), '转换')
        add('数据', '查找和替换', () => sheetCommand('find'))
        add('数据', '搜索表内数据', () => sheetCommand('search-data'))
        add('数据', '定位单元格', () => sheetCommand('locate'))
        add('数据', '列显示设置', () => sheetCommand('columns'))
      }
      add('文件', '导入数据', () => openImport(), 'Excel CSV TSV JSON JSONL')
      add('文件', '备份项目', () => setModal('package-export'), 'lawproj')
      add('项目', '返回项目列表', openProjectList)
    } else {
      items.push(...recent.slice(0, 4))
      if (page !== 'overview') add('项目', '返回项目列表', openProjectList)
      add('文件', '导入数据', () => beginProject(true), 'Excel CSV TSV JSON JSONL')
      add('项目', '恢复项目包', () => openPackage(), 'lawproj')
    }
    add('项目', '新建项目', startNewProject)
    add('工具', '数据预处理', () => navigate('documents'), '裁判文书 批处理 清洗 表格')
    add('工具', '知识卡片', () => openKnowledge())
    add('工具', 'AI 辅助', () => navigate('ai'), 'Agent 智能体 任务 对话 检查数据')
    add('工具', '设置', () => openSettings(), '语言 存储 偏好')
    add('设置', '模型配置', () => openSettings('api'), 'API')
    if (commandsOnly) return items
    add('工具', '操作帮助', () => setModal('help'), '使用指南 入门 教程 help F1')
    if (project) {
      worksheets.forEach(({ dataset }, index) => items.push({
        section: t('工作表'), label: worksheetName(dataset, index), detail: t('{n} 条记录', { n: dataset.records.length }),
        run: () => { selectWorksheet(index); navigate('data') },
      }))
      for (const key of Object.keys(methods) as AnalysisMethod[]) {
        const info = methods[key]
        items.push({ section: t(info.group), label: t(info.label), detail: t(info.purpose), keywords: key + ' ' + info.label,
          run: () => openAnalysis(key) })
      }
      const hidden = hiddenChartTemplates()
      for (const view of project.dataset?.chartViews ?? []) {
        if (hidden.has(view.template)) continue
        items.push({ section: t('已保存的图表'), label: view.title, detail: t(view.template),
          run: () => { navigate('charts'); setChartSelection({ name: view.template, viewId: view.id }) } })
      }
      for (const group of chartCatalog) for (const [name, purpose, fields, options] of group.charts) {
        if (hidden.has(name)) continue
        items.push({ section: t('图表库'), label: t(name), detail: t(purpose), keywords: [group.title, name, fields, options?.aliases].join(' '),
          run: () => { navigate('charts'); setChartSelection({ name }) } })
      }
      project.results.forEach(result => items.push({ section: t('分析结果'), label: resultTitle(result),
        detail: t(methodName(result.settings.method)) + ' · ' + dateTime(result.createdAt), keywords: result.source,
        run: () => { setSelectedResult(result.id); navigate('results') } }))
    }
    return items.concat(recent.slice(project ? 0 : 4))
  }

  const nameField = naming === 'rename' && project && <ProjectNameField key={project.id} defaultName={project.name}
    save={name => { update({ ...project, name }); setNaming(null) }} cancel={() => setNaming(null)} />

  let body
  if (page === 'documents' || page === 'ai' || page === 'report' || page === 'research') body = null
  else if (page === 'knowledge') body = <Suspense fallback={<p role="status">{t('正在打开知识卡片…')}</p>}>
    <KnowledgeHome selected={knowledgeModule} select={selectKnowledgeModule} initialCard={knowledgeEntry?.card} returnTo={knowledgeEntry && (project || knowledgeEntry.from === 'ai') ? {
      label: knowledgeEntry.from === 'ai' ? 'AI 辅助' : knowledgeEntry.from === 'analysis' ? '分析' : '结果',
      open: () => navigate(knowledgeEntry.from),
    } : undefined} />
  </Suspense>
  else if (!project) body = <WorkspaceHome projects={projectList}
    unfinished={{ research: studies.retained, report: reports.retained }} opening={openingProject} select={selectProject} askToDelete={askToDelete}
    restore={() => openPackage()} notice={deleteNotice} builder={{ request: builderRequest, create: createProject,
      draft: builderDraft, changeDraft: setBuilderDraft,
      editing: active => setNaming(active ? 'create' : null), useFile: (file, name, profile) => useProjectFile(file, false, name, profile) }}
    example={async item => { openProject(await saveProject(item), 'overview', true) }} />
  else if (page === 'overview') body = <Overview key={project.id} project={project} navigate={navigate} activateSheet={selectWorksheet} model={openAnalysis} importData={() => openImport()} report={openReportWorkspace}
    save={(next, typing) => update(next, true, false, typing)} openResult={id => { setSelectedResult(id); navigate('results') }}
    createSheet={() => setModal('new-sheet')} manage={() => setModal('sheets')} selectSheet={index => { selectWorksheet(index); navigate('data') }} research={target => {
      setResearchRequest({ kind: 'overview', project, target })
      navigate('research')
    }} />
  else if (page === 'data') body = <DataPage key={project.dataset?.id ?? 'empty'} data={project.dataset} profile={project.profile}
    tools={{ create: () => setModal('new-sheet'), append: () => setModal('add-rows'),
      restructure: dataset => {
        const current = currentProject.current
        if (!current?.dataset || current.dataset.id !== dataset.id || current.dataset.revision !== project.dataset?.revision ||
          current.rules.some(rule => !dataset.variables.some(v => v.id === rule.variable))) throw new Error('工作表已改变，请重新打开。')
        update({ ...current, dataset }, true, false)
      },
      variables: () => navigate('variables'), compute: () => setModal('compute'), download: workbookBusy ? undefined : workbookControls.download }}
    openImport={file => file ? useProjectFile(file, true) : openImport()} openTemplate={() => setModal('template')}
    openDocuments={() => navigate('documents')}
    workbookStatus={workbookStatus} defaultLabels={preferences.showValueLabels}
    worksheetCommand={worksheetCommand} edit={(changes, restore) => {
      if (!project.dataset) throw new Error('此工作表已不存在。')
      const result = editDataCells(project.dataset, changes, restore)
      if (result.data !== project.dataset) update({ ...project, dataset: result.data })
      return result
    }} />
  else if (page === 'variables') body = <VariablesPage key={project.dataset?.id ?? 'empty'} data={project.dataset}
    add={() => setModal('add-field')} openData={() => navigate('data')} workbookStatus={workbookStatus} update={variable => {
      if (!project.dataset) return
      if (project.rules.some(rule => rule.variable === variable.id && !compatibleRule(variable, rule))) {
        throw new Error('该变量仍有不兼容的样本筛选条件。请先在“数据 → 筛选样本”中调整相关规则。')
      }
      const next = editVariable(project.dataset, variable)
      if (next !== project.dataset) {
        setSettings(current => settingsForMethod(next, current.method, current))
        update({ ...project, dataset: next })
      }
    }} />
  else if (page === 'sample') body = <SamplePage key={project.dataset?.id} data={project.dataset} rules={project.rules}
    saveRules={rules => update({ ...project, rules }, true, false)} openData={() => navigate('data')} jump={jumpToSource} />
  else if (page === 'analysis') body = <AnalysisPage project={project} settings={settings} setSettings={setSettings}
    openData={() => navigate('data')} openKnowledge={openKnowledge} save={result => {
      const latest = currentProject.current
      if (!latest || latest.id !== project.id || latest.dataset?.id !== result.dataId ||
        (latest.dataset.revision ?? 0) !== (result.dataRevision ?? 0) || !sameRules(latest.rules, project.rules)) {
        throw new Error('数据或样本已变化。请核对当前工作表后重新分析。')
      }
      update({ ...latest, results: [result, ...latest.results] }, true, false)
      setSelectedResult(result.id)
      navigate('results')
    }} />
  else if (page === 'charts') body = <ChartWorkspace key={project.dataset?.id ?? project.id} project={project} selection={chartSelection} select={setChartSelection}
    changeViews={chartViews => {
      const current = currentProject.current
      if (!current?.dataset || current.dataset.id !== project.dataset?.id) return
      update({ ...current, dataset: { ...current.dataset, chartViews } }, true, false)
    }}
    openData={() => navigate('data')} openAnalysis={openAnalysis} />
  else {
    const result = project.results.find(item => item.id === selectedResult) ?? project.results[0]
    const source = worksheets.findIndex(sheet => sheet.dataset.id === result?.dataId)
    body = <ResultsPage results={project.results} selected={selectedResult} select={setSelectedResult} data={worksheets[source]?.dataset ?? null}
      rules={worksheets[source]?.rules ?? []} jump={row => jumpToSource(row, source)}
      openAgent={project.agentRuns?.length ? () => {
        setAiHistoryRequest({ projectId: project.id })
        navigate('ai')
      } : undefined}
      openAnalysis={() => navigate('analysis')} openKnowledge={openKnowledge} reuse={(next, restoredRules) => {
        if (source < 0) return
        const worksheet = selectProjectWorksheet(project, source)
        if (restoredRules || worksheet !== project) {
          update(restoredRules ? { ...worksheet, rules: restoredRules } : worksheet, true, false)
          setWorkbookStatus('')
        }
        setSettings(next)
        navigate('analysis')
      }} />
  }

  const compactNav = !sidebarExpanded && !menu
  const treeVisible = !compactNav && projectTreeOpen
  const viewButton = ({ id, title, icon: Icon }: typeof projectViews[number]) =>
    <button type="button" key={id} title={t(title)} className={id === 'data' ? 'project-data-entry' : undefined}
      aria-current={page === id ? 'page' : undefined} onClick={() => openView(id)}>
      <Icon size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label"><TechnicalText text={t(title)} passive /></span>
    </button>
  const projectTools = views.filter(view => view.id === 'overview' || view.id === workbench)
  const dataViews = views.filter(view => ['data', 'variables', 'sample'].includes(view.id))
  const resultViews = views.filter(view => ['analysis', 'charts', 'results'].includes(view.id))
  const openIssue = projectOpenError && <p className="error" role="alert">{t(projectOpenError)}</p>
  const saveIssue = <SaveNotice editor={editor} />

  return <LanguageContext.Provider value={t}><PageSizeContext.Provider value={preferences}><div className={sidebarExpanded ? 'shell' : 'shell sidebar-compact'}
    data-table-density={preferences.tableDensity} data-table-grid={preferences.tableGrid ? 'on' : 'off'}>
    <a className="skip" inert={menu} href="#work-area">{t('跳到工作区')}</a>
    <button type="button" className="scrim" aria-label={t('关闭导航')} data-visible={menu} aria-hidden={!menu}
      tabIndex={-1} onClick={() => setMenu(false)} />
    <aside ref={drawer} id="app-sidebar" role={menu ? 'dialog' : undefined} aria-modal={menu || undefined} aria-label={t('工作导航')} className={`sidebar ${menu ? 'sidebar-open' : ''}`}>
      <button className="brand" title={t('法学实证分析')} onClick={openProjectList}>
        <span className="brand-icon"><Scale size={23} strokeWidth={1.65} /></span><span className="nav-label"><TechnicalText text={t('法学实证分析')} passive /></span>
      </button>
      <nav aria-label={t('工作导航')}>
        {project ? <>
          <button type="button" className="all-projects" title={t('返回项目列表')} onClick={openProjectList}>
            <ChevronLeft size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label">{t('返回项目列表')}</span>
          </button>
          <span className="nav-section nav-label" title={profilePath(project.profile, t)}>
            {profilePath(project.profile, t) || t(directionName(project.direction))}
          </span>
          {projectTools.map(viewButton)}
          <NavigationGroup label="数据管理" compact={compactNav} current={dataViews.find(v => v.id === page)?.id}>
            {dataViews.map(viewButton)}
          </NavigationGroup>
          <NavigationGroup label="分析与结果" compact={compactNav} current={resultViews.find(v => v.id === page)?.id}>
            {resultViews.map(viewButton)}
          </NavigationGroup>
        </> : <>
          <button type="button" className="project-tree-toggle" title={t('项目')} aria-expanded={treeVisible} onKeyDown={event => disclosureKey(event, treeVisible, toggleProjectTree)}
            aria-controls="project-tree" data-active={page === 'overview'} onClick={toggleProjectTree}>
            {projectTreeOpen && (sidebarExpanded || menu) ? <FolderOpen size={19} strokeWidth={1.8} /> : <Folder size={19} strokeWidth={1.8} />}
            <span className="nav-label">{t('项目')}</span><ChevronDown size={15} className="project-tree-chevron" aria-hidden="true" />
          </button>
          <div className="unfold recent-disclosure" id="project-tree" data-open={treeVisible} inert={!treeVisible}>
          <div><ul className="sidebar-projects" aria-label={t('项目')}>
            {recentProjects.slice(0, 4).map(item => <li key={item.id}>
              <button type="button" title={item.name} disabled={openingProject === item.id} onClick={() => void selectProject(item.id)}>
                <span>{item.name}</span>
              </button>
            </li>)}
            {projectList.length > 4 && <li><button type="button" onClick={openProjectList}>
              <span>{t('查看全部项目')} · {projectList.length}</span></button></li>}
            <li><button type="button" className="sidebar-new-project" onClick={startNewProject}>
              <Plus size={15} /><span>{t('新建项目')}</span>
            </button></li>
          </ul></div></div>
          <button type="button" title={t('数据预处理')} aria-current={page === 'documents' ? 'page' : undefined} onClick={() => navigate('documents')}>
            <FileStack size={19} strokeWidth={1.8} /><span className="nav-label"><TechnicalText text={t('数据预处理')} passive /></span>
          </button>
        </>}
        <span className="nav-divider" aria-hidden="true" />
        <button type="button" title={t('知识卡片')} aria-current={page === 'knowledge' ? 'page' : undefined} onClick={() => openKnowledge()}>
          <BookOpen size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label">{t('知识卡片')}</span>
        </button>
        <button type="button" title={t('AI 辅助')} aria-current={page === 'ai' ? 'page' : undefined} onClick={() => navigate('ai')}>
          <Sparkles size={19} strokeWidth={1.8} aria-hidden="true" /><span className="nav-label"><TechnicalText text={t('AI 辅助')} passive /></span>
        </button>
      </nav>
      <div className="sidebar-bottom">
        <button type="button" className="settings-trigger" title={t('设置')} aria-haspopup="dialog" onClick={() => openSettings()}>
          <SettingsIcon size={19} strokeWidth={1.8} /><span className="nav-label">{t('设置')}</span></button>
        <footer className="sidebar-foot">
          <span>{desktop ? t('桌面版') : t('网页版')}</span><span title={t('更新时间 {time}（北京时间）', { time: dateTime(__BUILD_TIME__) })}>v{__APP_VERSION__}</span>
          <button type="button" className="sidebar-toggle" aria-keyshortcuts={'Control+\\ Meta+\\'} onClick={() => setSidebarOverride(!sidebarExpanded)}
            title={sidebarLabel} aria-label={sidebarLabel} aria-expanded={sidebarExpanded} aria-controls="app-sidebar">
            {sidebarExpanded ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
          <button type="button" className="sidebar-dismiss" onClick={() => setMenu(false)} title={t('收起功能栏')} aria-label={t('收起功能栏')}>
            <PanelLeftClose size={17} />
          </button>
        </footer>
      </div>
    </aside>
    <div className="app" inert={menu}>
      <header className="topbar">
        <div className="breadcrumbs">
          <button ref={trigger} className="icon-button menu-button" onClick={() => setMenu(!menu)} aria-label={menu ? t('关闭导航') : t('打开导航')} aria-expanded={menu} aria-controls="app-sidebar">
            {menu ? <X size={21} /> : <Menu size={21} />}</button>
          {page === 'knowledge' ? <strong>{t('知识卡片')}</strong> : page === 'ai' ? <strong>{t('AI 辅助')}</strong> : project ? <><button type="button" className="text-button" title={t('项目列表')} onClick={openProjectList}>{t('项目列表')}</button><ChevronRight size={14} />
            <strong title={project.name}>{project.name}</strong>
            {(page === 'report' || page === 'research') && <span className="project-breadcrumb"><ChevronRight size={14} />{t(page === 'report' ? '一站式实证分析' : '人工智能研究')}</span>}</> : <strong>{page === 'documents' ? t('数据预处理') : t('项目工作区')}</strong>}
        </div>
        <button type="button" className="quick-trigger" aria-label={t('快速查找')} title={t('快速查找') + ' ' + shortcut}
          aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" onClick={() => setModal('quick')}>
          <Search size={15} /><span>{t('快速查找')}</span><kbd>{shortcut}</kbd>
        </button>
        <button type="button" className="help-trigger" aria-label={t('操作帮助')} title={t('操作帮助') + ' F1'}
          aria-haspopup="dialog" aria-keyshortcuts="F1" onClick={() => setModal('help')}><CircleHelp size={18} /></button>
        <span className={`save-state ${saveState === 'failed' ? 'save-failed' : ''}`} role="status">
          {project && saveState === 'saving' ? t('正在保存…') : project && saveState === 'failed' ? t('保存失败') :
            project && page === 'research' && studies.retained.includes(project.id) ? t('研究草稿待保存') :
            desktopUpdate.progress?.stage === 'building' ? t('正在构建更新…') :
            desktopUpdate.pending ? <button type="button" className="text-button" onClick={() => openSettings()}
              title={desktopUpdate.pending.kind === 'source' ? t('已检测到本机代码变化。') :
                t('发现本机版本 {version}', { version: desktopUpdate.pending.version })}>{t('有可用更新')}</button> :
            <><CircleCheck size={16} />{project && saveState === 'saved' ? t('已保存到本机') : t('本机存储')}</>}
        </span>
      </header>
      {project && page !== 'documents' && page !== 'knowledge' && page !== 'ai' && page !== 'report' && page !== 'research' && <ProjectMenu key={project.id} groups={groups} />}
      <main id="work-area" className={`workspace${worksheetPage ? ' spreadsheet-workspace' : page === 'knowledge' ? ' knowledge-work-area' : ''}`} tabIndex={-1}>
        {project && workbookStatus && !worksheetPage && page !== 'knowledge' && page !== 'documents' && page !== 'ai' && page !== 'report' && page !== 'research' && <p className="notice" role="status">{t(workbookStatus)}</p>}
        {!worksheetPage && <>{openIssue}{saveIssue}</>}
        {(project || page === 'documents') && nameField}
        <Suspense fallback={<p role="status">{t('正在加载…')}</p>}>{body}</Suspense>
        {archive && <Suspense fallback={<p role="status">{t('正在加载…')}</p>}>
          <StudyArchive initialId={archive.id} close={() => setArchive(undefined)} restore={async entry => {
            if (!entry.projectId || !projectList.some(item => item.id === entry.projectId)) {
              throw new Error('来源项目已不存在，可查看或导出这份记录。')
            }
            const origin = project?.id === entry.projectId ? project : projectList.find(item => item.id === entry.projectId)
            if (projectWorkbench(origin?.direction) !== 'research')
              throw new Error('这份记录可查看或导出。要继续编辑，请先将来源项目切换为法律人工智能。')
            setArchive(undefined)
            await openStorageProject(entry.projectId, 'research', undefined, { kind: 'restore', entry })
          }} />
        </Suspense>}
        {studies.ids.map(id => <ProjectSession key={id} visible={project?.id === id && page === 'research'}>
          <Suspense fallback={<p role="status">{t('正在打开人工智能研究…')}</p>}>
            <ResearchPage access={{ config: preferences.ai, secrets: aiSecrets, openSettings: () => openSettings('api') }}
              projectId={id} retain={studies.retain} summary={projectList.find(p => p.id === id)}
              current={project?.id === id ? project : undefined} sourceBusy={projectBusy}
              request={project?.id === id ? researchRequest : undefined} consume={() => setResearchRequest(undefined)}
              openImport={() => setModal('research-import')} add={data => setPreprocessInput({ data })} />
          </Suspense>
        </ProjectSession>)}
        {aiMounted && <div hidden={page !== 'ai'}>
          <Suspense fallback={<p role="status">{t('正在打开 AI 辅助…')}</p>}>
            <AiPage working={setAiBusy} config={preferences.ai} secrets={aiSecrets} visible={page === 'ai'} openSettings={() => openSettings('api')} historyRequest={aiHistoryRequest}
              projects={projectList} currentProjectId={project?.id} sourceBusy={projectBusy} changed={editor.agentChanged}
              openCard={citation => {
                setKnowledgeEntry({ card: citation.key, from: 'ai' })
                setKnowledgeModule(citation.subject)
                navigate('knowledge')
              }}
              checkSource={(projectId, id) => void openStorageProject(projectId, 'data', { kind: 'worksheet', projectId, id }, undefined, 'check')}
              openResult={(projectId, id) => void openStorageProject(projectId, 'results', { kind: 'result', projectId, id })} />
          </Suspense>
        </div>}
        {reports.ids.map(id => <ProjectSession key={id} visible={project?.id === id && page === 'report'}>
          <Suspense fallback={<p role="status">{t('正在打开分析工作流…')}</p>}>
            <ReportPage config={preferences.ai} secrets={aiSecrets} visible={page === 'report' && project?.id === id}
              retain={reports.retain} openSettings={() => openSettings('api')}
              summary={projectList.find(p => p.id === id)} currentProjectId={id} sourceBusy={projectBusy}
              requestedSource={reportSource?.projectId === id ? reportSource : undefined}
              changed={editor.agentChanged} openImport={() => setModal('report-import')}
              openData={(projectId, id) => void openStorageProject(projectId, 'data', { kind: 'worksheet', projectId, id })}
              openResult={(projectId, id) => void openStorageProject(projectId, 'results', { kind: 'result', projectId, id })} />
          </Suspense>
        </ProjectSession>)}
        {worksheetPage && project && worksheets.length > 0 && <WorksheetTabs project={project} select={selectWorksheet}
          manage={() => setModal('sheets')} add={() => openImport()} busy={workbookBusy} />}
        {worksheetPage && <>{openIssue}{saveIssue}</>}
        {preprocessMounted && <section className="preprocess-documents" hidden={page !== 'documents'}>
          <Suspense fallback={<p role="status">{t('正在加载…')}</p>}>
          <DocumentBatchPage pendingWork={setBatchBusy} importData={data => setPreprocessInput({ data })} importTables={files => setPreprocessInput({ files })}
            projectActions={project?.dataset
              ? <button type="button" className="button secondary" onClick={() => navigate('data')}>{t('打开项目数据')}</button>
              : <a className="button secondary" href={caseTemplateUrl} download={templateName}><Download size={16} /><TechnicalText text={t('下载 Excel 模板')} passive /></a>} />
          </Suspense>
        </section>}
      </main>
    </div>
    {project && editor.recovery && <ProjectRecovery editor={editor} project={project} done={stored => {
      if (stored) openProject(stored, page, true)
      else forgetProject(project.id)
    }} />}
    {deleteTarget && <Modal title={t('删除项目')} close={() => setDeleteTarget(undefined)} closeDisabled={deleting}>
      <div className="dialog-body form-stack">
        <p>{t('删除「{name}」？这会移除应用内的项目、数据表、分析结果和关联的导入备份。', { name: deleteTarget.name })}</p>
        {(studies.retained.includes(deleteTarget.id) || reports.retained.includes(deleteTarget.id)) &&
          <p className="notice">{t('此项目还有未完成的工作，删除后未保存的更改会丢失。')}</p>}
        {deleteError && <p className="error"  role="alert">{deleteError}</p>}
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => setDeleteTarget(undefined)} disabled={deleting}>{t('取消')}</button>
        <button type="button" className="button danger" onClick={() => void confirmProjectDeletion()} disabled={deleting}>
          {deleting ? t('正在删除…') : t('确认删除')}
        </button>
      </footer>
    </Modal>}
    {modal === 'compute' && project?.dataset && <Suspense fallback={<p role="status">{t('正在加载…')}</p>}>
      <ComputeDialog data={project.dataset} close={closeDialog} apply={data => addDerivedSheet(data, project.rules)} />
    </Suspense>}
    {modal === 'join' && project?.dataset && <Suspense fallback={<p role="status">{t('正在加载…')}</p>}>
      <JoinDialog worksheets={worksheets} active={project.worksheetIndex ?? 0} close={closeDialog}
        openImport={() => openImport()} add={sheet => addDerivedSheet(sheet.dataset, sheet.rules)} />
    </Suspense>}
    <Suspense fallback={<p className="modal-loading" role="status">{t('正在加载…')}</p>}>
    {project && (modal === 'new-sheet' || modal === 'add-rows' || modal === 'add-field') &&
      <ManualWorksheetDialog project={project} mode={modal} close={closeDialog} apply={(edit, more) => {
        const current = currentProject.current
        if (!current || current.id !== project.id) throw new Error('项目已切换，请重新打开。')
        const { project: next, row, column, added, included, change } = edit(current)
        update(next, true, false)
        if (current.dataset?.id !== next.dataset?.id) {
          setSettings(defaultSettings(next.dataset))
          setChartSelection(undefined)
        }
        setWorkbookStatus('')
        navigate('data')
        setWorksheetCommand({ action: 'locate', row, column, change, serial: ++worksheetSerial.current,
          notice: column ? t('已在表尾添加变量。') : t('已录入 {n} 条，纳入样本 {included} 条。', { n: added, included }) })
        if (more) setModal('add-rows')
        else closeDialog()
      }} />}
    {modal === 'workbook-export' && project?.dataset && <WorkbookExportDialog project={project} close={closeDialog} />}
    {modal === 'sheets' && project?.dataset && <WorksheetManager project={project} busy={projectBusy}
      close={closeDialog} apply={edit => {
        const current = currentProject.current
        if (!current || current.id !== project.id) throw new Error('项目已切换，请重新打开。')
        const next = edit(current)
        if (current !== next) update(next, true, false)
        if (current.dataset?.id !== next.dataset?.id) {
          setSettings(defaultSettings(next.dataset))
          setChartSelection(undefined)
          setWorksheetCommand(undefined)
          setWorkbookStatus('')
          navigate('data')
        }
        closeDialog()
      }} remove={async id => {
        const warning = await storageActions.remove({ kind: 'worksheet', projectId: project.id, id })
        setWorksheetCommand(undefined)
        if (warning) setWorkbookStatus(warning)
        closeDialog()
      }} />}
    {modal === 'help' && <WorkspaceHelp context={page} workbench={project ? workbench : undefined} items={quickItems(true)} shortcut={shortcut} close={closeDialog}
      quick={() => setModal('quick')} />}
    {modal === 'quick' && <QuickFind items={quickItems()} close={closeDialog} />}
    {(modal === 'package-export' && project || modal === 'package-import') &&
      <ProjectPackageDialog project={modal === 'package-export' ? project : undefined} file={packageFile}
        close={() => { setPackageFile(undefined); closeDialog() }}
        restored={result => { setPackageFile(undefined); closeDialog(); openProject(result, 'overview', true) }} />}
    {preprocessInput && <PreprocessImport input={preprocessInput} projects={projectList} currentProject={project?.id}
      close={() => setPreprocessInput(undefined)} commit={commitPreprocess} />}
    {(modal === 'import' || modal === 'template') && project && <ImportDialog profile={project.profile}
      initialPreview={modal === 'import' ? fileDraft?.preview : undefined} close={closeDialog} commit={(data, source, connection, replace) => importProjectFile(project.name, data, source, connection, project, 'data', replace)}
      replacing={!!project.dataset} fromTemplate={modal === 'template'} format={modal === 'import' ? importFormat : undefined} />}
    {modal === 'create-from-file' && fileDraft && <ImportDialog profile={fileDraft.profile} initialPreview={fileDraft.preview}
      projectName={fileDraft.name} changeProjectName={name => setFileDraft({ ...fileDraft, name })}
      close={() => { setFileDraft(undefined); closeDialog() }}
      commit={(data, source, connection) => importProjectFile(fileDraft.name.trim(), data, source, connection, undefined, 'data', false, fileDraft.profile)} />}
    {(modal === 'report-import' || modal === 'research-import') && project && <ImportDialog profile={project.profile} close={closeDialog}
      commit={(data, source, connection) => importProjectFile(project.name, data, source, connection, project,
        modal === 'report-import' ? 'report' : 'research')} />}
    {modal === 'settings' && <SettingsWindow preferences={preferences} aiSecrets={aiSecrets} initialSection={settingsSection} projects={projectList} currentProject={project?.id}
      projectBusy={projectBusy} storageActions={storageActions} desktopUpdate={desktopUpdate}
      close={() => setModal(null)} save={(next, secret) => {
        savePreferences(next)
        if (next.worksheetNav !== preferences.worksheetNav) setSidebarOverride(undefined)
        setPreferences(next)
        setAiSecrets(secret)
        setModal(null)
      }} />}
    </Suspense>
    {desktop && <DesktopDownloads />}
    <DesktopUpdateStatus state={desktopUpdate} />
  </div></PageSizeContext.Provider></LanguageContext.Provider>
}

function WorksheetTabs({ project, select, add, manage, busy }: {
  project: Project; select: (index: number) => void; add: () => void; manage: () => void; busy: boolean
}) {
  const t = useTranslation()
  const names = new Map<string, number>()
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const bar = nav.current
    const current = bar?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!bar || !current) return
    const bounds = bar.getBoundingClientRect()
    const tab = current.getBoundingClientRect()
    const offset = bar.firstElementChild?.getBoundingClientRect().right ?? bounds.left
    if (tab.left < offset) bar.scrollLeft -= offset - tab.left + 6
    else if (tab.right > bounds.right) bar.scrollLeft += tab.right - bounds.right + 6
  }, [project.dataset?.id, project.dataset?.alias, project.worksheetIndex])
  return <nav ref={nav} className="worksheet-tabs" aria-label={t('项目工作表')}>
    <button type="button" className="worksheet-manage" aria-label={t('管理工作表')} title={t('管理工作表')}
      onClick={manage} disabled={busy}><FileStack size={15} aria-hidden="true" /></button>
    {projectWorksheets(project).map(({ dataset }, index) => {
      const name = worksheetName(dataset, index)
      const occurrence = (names.get(name) ?? 0) + 1
      names.set(name, occurrence)
      return <button type="button" className="worksheet-tab" key={dataset.id} aria-current={project.dataset?.id === dataset.id ? 'true' : undefined}
        title={dataset.source} disabled={busy} onClick={() => select(index)}>{name}{occurrence > 1 && `（${occurrence}）`}</button>
    })}
    <button type="button" className="worksheet-add" onClick={add}><Plus size={15} aria-hidden="true" />{t('添加工作表')}</button>
  </nav>
}

function ProjectNameField({ defaultName, cancel, save }: {
  defaultName: string; cancel: () => void; save: (name: string) => void
}) {
  const t = useTranslation()
  const [edited, setEdited] = useState<string>()
  const name = edited ?? defaultName
  return <form className="panel project-name-field" onSubmit={event => {
    event.preventDefault()
    if (name.trim()) save(name.trim())
  }} onKeyDown={event => { if (event.key === 'Escape') cancel() }}>
    <label>{t('项目名称')}<input autoFocus required maxLength={80} value={name} onChange={event => setEdited(event.target.value)} /></label>
    <div className="actions">
      <button className="button primary" disabled={!name.trim()}>{t('保存名称')}</button>
      <button type="button" className="button secondary" onClick={cancel}>{t('取消')}</button>
    </div>
  </form>
}

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p role="status">Loading…</p>}><App /><TechnicalTooltip /></Suspense>,
)
