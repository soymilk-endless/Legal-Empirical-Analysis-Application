import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from './interface-language'
import { projectCopy } from './project-copy'
import { ProjectWriter, projectRemoved, versionConflict } from './project-save'
import { projectWorksheets } from './project-worksheets'
import type { Project } from './research'
import { getSourceSnapshot, loadProject, preserveAgentWork, saveProject } from './storage'
import { errorMessage, Modal } from './ui'
import { hasWorkbookConnection, syncWorkbook } from './workbook-sync'

type Recovery = 'copy' | 'reload'
type EditorOptions = {
  keepSummary: (project: Project) => void
  preferences: RefObject<{ excelAutoSync: boolean }>
  setWorkbookStatus: (status: string) => void
}

export function useProjectEditor({ keepSummary, preferences, setWorkbookStatus }: EditorOptions) {
  const [project, setProject] = useState<Project>()
  const currentProject = useRef<Project | undefined>(undefined)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const [saveError, setSaveError] = useState('')
  const [external, setExternal] = useState('')
  const [recovery, setRecovery] = useState<Recovery>()
  const syncSerial = useRef(0)
  function display(item?: Project) {
    currentProject.current = item
    setProject(item)
  }

  async function syncSavedSheets(item: Project, ids: ReadonlySet<string>) {
    const sheets = projectWorksheets(item).filter(({ dataset }) => ids.has(dataset.id) && hasWorkbookConnection(dataset))
    if (!sheets.length) return
    const serial = ++syncSerial.current
    if (!preferences.current.excelAutoSync) {
      setWorkbookStatus('Excel 设为手动同步')
      return
    }
    setWorkbookStatus('正在同步 Excel…')
    const writes = await Promise.allSettled(sheets.map(({ dataset }) => syncWorkbook(dataset)))
    if (serial !== syncSerial.current || currentProject.current?.id !== item.id) return
    const failure = writes.find(write => write.status === 'rejected')
    setWorkbookStatus(failure ? errorMessage(failure.reason) : writes.every(write => write.status === 'fulfilled' && write.value)
      ? '原 Excel 已同步' : '项目已保存，请重新关联原 Excel 后同步。')
  }

  const [writer] = useState(() => new ProjectWriter({
    write: (item, existing) => saveProject(item, undefined, existing),
    committed(item, sync) {
      keepSummary(item)
      if (currentProject.current?.id !== item.id) return
      display(item)
      setSaveError('')
      setSaveState('saved')
      void syncSavedSheets(item, sync)
    },
    failed(problem) {
      setSaveState('failed')
      setSaveError(errorMessage(problem))
    },
  }))

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!writer.dirty) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [writer])

  function activate(item?: Project, saved = false) {
    ++syncSerial.current
    display(item)
    setSaveState(saved ? 'saved' : 'idle')
    setSaveError('')
    setExternal('')
    setWorkbookStatus('')
    setRecovery(undefined)
    if (item) keepSummary(item)
  }

  function externalChange(id: string, summary?: Pick<Project, 'saveVersion'>) {
    const current = currentProject.current
    if (current?.id !== id) return
    if (!summary || summary.saveVersion !== current.saveVersion) setExternal(summary ? versionConflict : projectRemoved)
  }

  function agentChanged(item: Project) {
    keepSummary(item)
    const current = currentProject.current
    if (current?.id !== item.id) return
    if (item.saveVersion !== current.saveVersion) {
      if (!writer.dirty) setExternal(versionConflict)
      return
    }
    if (!writer.dirty) display({ ...preserveAgentWork(item, current), updatedAt: item.updatedAt })
  }

  function update(item: Project, existingOnly = true, sync = true, coalesceText = false) {
    // Ignore a delayed callback from a worksheet that has already been closed.
    if (item.id !== currentProject.current?.id) return
    display(item)
    if (!writer.failed) setSaveState('saving')
    writer.submit(item, existingOnly, sync, coalesceText)
  }
  function retry() {
    setSaveState('saving')
    writer.retry()
  }
  async function flush() {
    if (!await writer.flush()) throw new Error('请先在当前项目中重试保存或另存副本。')
  }

  return { project, currentProject, saveState, activate, update, agentChanged, externalChange, writer, flush,
    saveError: saveError || external, retry, recovery, setRecovery }
}

type Editor = ReturnType<typeof useProjectEditor>

export function SaveNotice({ editor }: { editor: Editor }) {
  const t = useTranslation()
  if (!editor.project || !editor.saveError) return null
  return <div className="save-notice" role="alert">
    <span>{t(editor.saveError)}</span>
    {editor.saveState === 'failed' && <button type="button" className="text-button" onClick={editor.retry}>{t('重试保存')}</button>}
    <button type="button" className="text-button" onClick={() => editor.setRecovery('copy')}>{t('另存为项目副本')}</button>
    <button type="button" className="text-button" onClick={() => editor.setRecovery('reload')}>{t('重读本机版本')}</button>
  </div>
}

export function ProjectRecovery({ editor, project, done }: { editor: Editor; project: Project; done: (item?: Project) => void }) {
  const t = useTranslation()
  const [name, setName] = useState(project.name.slice(0, 76) + t(' 副本'))
  const [missing, setMissing] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const copying = editor.recovery === 'copy'
  async function commit() {
    if (busy || copying && !name.trim()) return
    setBusy(true)
    setError('')
    try {
      await editor.writer.flush()
      const current = editor.currentProject.current
      if (!current || current.id !== project.id) throw new Error('项目已切换，请重新打开。')
      let stored: Project | undefined
      if (copying) {
        const result = await projectCopy(current, name, getSourceSnapshot, missing > 0)
        if (!result.copy) { setMissing(result.missing.length); return }
        stored = await saveProject(result.copy, result.snapshots)
      } else stored = await loadProject(project.id)
      editor.writer.discard()
      done(stored)
    } catch (problem) { setError(errorMessage(problem)) }
    finally { setBusy(false) }
  }
  const close = () => editor.setRecovery(undefined)
  return <Modal title={t(copying ? '另存为项目副本' : '重读本机版本')} close={close} closeDisabled={busy}>
    <form onSubmit={event => { event.preventDefault(); void commit() }}>
      <div className="dialog-body form-stack">
        {copying ? <>
          <label>{t('副本名称')}<input value={name} maxLength={80} required disabled={busy} onChange={event => setName(event.target.value)} /></label>
          <p>{t('保存本窗口的工作表、筛选规则、历史结果和可用的导入备份。副本不会自动写回原 Excel。')}</p>
          {!!missing && <p role="alert" className="notice">{t('有 {count} 份导入备份无法读取。仍可保存当前表内数据，相关工作表将失去原文件关联。', { count: missing })}</p>}
        </> : <p>{t('将放弃本窗口尚未保存的修改，打开本机最新版本。若项目已删除，将返回项目列表。')}</p>}
        {error && <p role="alert" className="error">{t(error)}</p>}
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={close}>{t('取消')}</button>
        <button className={copying ? 'button primary' : 'button danger'} disabled={busy || copying && !name.trim()}>
          {t(busy ? '正在处理…' : !copying ? '放弃修改并重读' : missing ? '继续保存副本' : '保存并打开副本')}
        </button>
      </footer>
    </form>
  </Modal>
}
