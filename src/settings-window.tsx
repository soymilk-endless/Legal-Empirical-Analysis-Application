import { TechnicalText } from './technical-text'
import { lazy, Suspense, useState } from 'react'
import { Database, Monitor, SlidersHorizontal, Workflow } from 'lucide-react'
import { defaultPreferences, maxPageSize, pageSizes, validPageSize } from './preferences'
import type { Preferences } from './preferences'
import { Modal } from './ui'
import { DesktopUpdate } from './desktop-update'
import type { StorageSettingsActions } from './settings-storage'
import type { ProjectSummary } from './storage'
import { AiSettings } from './ai-settings'
import { aiEndpoint } from './ai-models'
import type { AiSecrets } from './ai-models'

const SettingsStorage = lazy(() => import('./settings-storage').then(module => ({ default: module.SettingsStorage })))

const sections = [
  { id: 'workspace', label: '工作区', icon: Workflow },
  { id: 'worksheet', label: '表格显示', icon: Monitor },
  { id: 'storage', label: '本地存储', icon: Database },
  { id: 'api', label: 'AI 模型配置', icon: SlidersHorizontal },
] as const
type Section = typeof sections[number]['id']

export function SettingsWindow({ preferences, aiSecrets, initialSection, projects, currentProject, projectBusy, storageActions, desktop, canRestart, close, save }: {
  preferences: Preferences
  aiSecrets: AiSecrets
  initialSection: Section
  projects: ProjectSummary[]
  currentProject?: string
  projectBusy: boolean
  storageActions: StorageSettingsActions
  desktop: boolean
  canRestart: boolean
  close: () => void
  save: (preferences: Preferences, secrets: AiSecrets) => void
}) {
  const [draft, setDraft] = useState(preferences)
  const [rows, setRows] = useState({ pageSize: String(preferences.pageSize), worksheetPageSize: String(preferences.worksheetPageSize) })
  const [secrets, setSecrets] = useState(aiSecrets)
  const [section, setSection] = useState<Section>(initialSection)
  const [error, setError] = useState('')
  const [updating, setUpdating] = useState(false)
  const selected = sections.find(item => item.id === section)!

  function resetDisplay() {
    const { pageSize, worksheetPageSize, tableDensity, tableGrid, showValueLabels, worksheetNav } = defaultPreferences
    setRows({ pageSize: String(pageSize), worksheetPageSize: String(worksheetPageSize) })
    setDraft(current => ({ ...current, tableDensity, tableGrid, showValueLabels, worksheetNav }))
    setError('')
  }

  function submit() {
    const pageSize = Number(rows.pageSize)
    const worksheetPageSize = Number(rows.worksheetPageSize)
    if (!validPageSize(pageSize) || !validPageSize(worksheetPageSize)) {
      setSection('worksheet')
      setError(`每页行数请输入 1 到 ${maxPageSize} 之间的整数。`)
      return
    }
    const profiles = draft.ai.profiles.map(profile => ({ ...profile, name: profile.name.trim(), endpoint: profile.endpoint.trim(), model: profile.model.trim() }))
    if (draft.ai !== preferences.ai) {
      const invalid = profiles.find(profile => {
        if (!profile.name) return true
        if (!profile.endpoint) return false
        try { aiEndpoint(profile.endpoint); return false } catch { return true }
      })
      if (invalid) {
        setSection('api')
        setError(invalid.name ? `请检查「${invalid.name}」的 API 地址。远程服务使用 HTTPS，本机模型可使用 HTTP。` : '请为每套配置填写名称。')
        return
      }
    }
    try {
      const keys: AiSecrets = Object.fromEntries(Object.entries(secrets).filter(([, item]) => item.value.trim()).map(([id, item]) =>
        [id, { ...item, value: item.value.trim() }]))
      save({ ...draft, pageSize, worksheetPageSize, ai: { ...draft.ai, profiles } }, keys)
    } catch {
      setError('设置保存失败，请检查浏览器是否允许本机存储。')
    }
  }

  function pageSize(field: 'worksheetPageSize' | 'pageSize', label: string) {
    return <label><TechnicalText text={label} passive /><input type="number" inputMode="numeric" min={1} max={maxPageSize} step={1} required
      list="settings-page-sizes" aria-describedby="settings-page-size-range" value={rows[field]} onChange={event => {
        setRows({ ...rows, [field]: event.target.value })
        setError('')
      }} /></label>
  }

  return <Modal title="工作区设置" close={close} closeDisabled={updating} className={'settings-dialog' + (section === 'storage' ? ' settings-storage-dialog' : '')}>
    <form className="settings-form" noValidate onSubmit={event => {
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      if (!updating) submit()
    }}>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="设置类别">
          {sections.map(({ id, label, icon: Icon }) => <button type="button" key={id}
            disabled={updating} aria-pressed={section === id} onClick={() => { setSection(id); setError('') }}>
            <Icon size={17} strokeWidth={1.8} /><span><TechnicalText text={label} passive /></span>
          </button>)}
        </nav>
        <section className="settings-content" aria-label={selected.label}>
          <div className="settings-section-heading">
            <h3><TechnicalText text={selected.label} /></h3>
            {section === 'storage' && <p className="muted">存储变更即时生效</p>}
          </div>
          {section === 'worksheet' && <>
            <div className="form-grid">
              {pageSize('worksheetPageSize', '数据视图每页')}
              {pageSize('pageSize', '其他列表每页')}
              <label><TechnicalText text="工作表行距" passive /><select value={draft.tableDensity} onChange={event =>
                setDraft({ ...draft, tableDensity: event.target.value === 'comfortable' ? 'comfortable' : 'compact' })}>
                <option value="compact">紧凑</option><option value="comfortable">舒展</option>
              </select></label>
              <label><TechnicalText text="工作表默认功能栏" passive /><select value={draft.worksheetNav} onChange={event =>
                setDraft({ ...draft, worksheetNav: event.target.value === 'expanded' ? 'expanded' : 'compact' })}>
                <option value="compact">默认收起</option><option value="expanded">默认展开</option>
              </select></label>
            </div>
            <datalist id="settings-page-sizes">{pageSizes.map(size => <option value={size} key={size} />)}</datalist>
            <p className="muted" id="settings-page-size-range">每页可输入 1 至 {maxPageSize} 行。</p>
            <div className="settings-checks">
              <label className="checkbox"><input type="checkbox" checked={draft.tableGrid}
                onChange={event => setDraft({ ...draft, tableGrid: event.target.checked })} /><TechnicalText text="显示工作表网格线" passive /></label>
              <label className="checkbox"><input type="checkbox" checked={draft.showValueLabels}
                onChange={event => setDraft({ ...draft, showValueLabels: event.target.checked })} /><TechnicalText text="数据视图默认显示取值标签" passive /></label>
            </div>
            <button type="button" className="text-button" onClick={resetDisplay}>恢复表格显示默认值</button>
          </>}
          {section === 'workspace' && <>
            <div className="form-grid">
              <label>打开项目时<select data-tip-options value={draft.projectView} onChange={event => {
                const value = event.target.value
                setDraft({ ...draft, projectView: value === 'overview' ? 'overview' : 'data' })
              }}>
                <option value="data">数据视图</option><option value="overview">项目概览</option>
              </select></label>
            </div>
            <div className="settings-option">
              <label className="checkbox"><input type="checkbox" checked={draft.excelAutoSync}
                onChange={event => setDraft({ ...draft, excelAutoSync: event.target.checked })} /><TechnicalText text="保存编辑后自动同步已关联的 Excel" passive /></label>
              <p className="muted"><TechnicalText text="关闭后，编辑照常保存在本机。需要写回工作簿时可点击「同步原表」。" /></p>
            </div>
            <DesktopUpdate available={desktop && /Macintosh|Mac OS X/i.test(navigator.userAgent)} canRestart={canRestart} reportBusy={setUpdating} />
          </>}
          {section === 'storage' && <Suspense fallback={<p role="status">正在打开本地存储…</p>}>
            <SettingsStorage actions={storageActions} projects={projects} currentProject={currentProject} projectBusy={projectBusy} />
          </Suspense>}
          {section === 'api' && <AiSettings config={draft.ai} secrets={secrets} changeSecrets={setSecrets} change={ai => {
            setDraft(current => ({ ...current, ai }))
            setError('')
          }} />}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={close} disabled={updating}>取消</button>
        <button className="button primary" disabled={updating}>保存设置</button>
      </footer>
    </form>
  </Modal>
}
