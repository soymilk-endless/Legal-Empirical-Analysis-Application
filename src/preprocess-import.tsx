import { profileOf } from './project-profile'
import { ProfileFields } from './direction-picker'
import { useTranslation } from './interface-language'
import { useEffect, useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { dataFileExtension, importDataset, previewDataFile, readFile } from './files'
import type { FilePreview } from './files'
import type { Dataset } from './research'
import type { ProjectSummary, SourceSnapshot } from './storage'
import { Modal, errorMessage } from './ui'

export type PreparedWorksheet = { data: Dataset; source?: SourceSnapshot }
export type PreprocessInput = { files: File[] } | { data: Dataset }

type DraftSheet = { id: number; file: FilePreview; title: string; header: number; use: boolean; unit?: string }
type Drafts = { sheets: DraftSheet[]; errors: string[] }

function canImport(file: FilePreview, header: number) {
  return !!file.rows[header]?.some(value => value !== null) &&
    (file.sourceRows ? file.sourceRows.length > 0 : file.rows.some((row, index) => index > header && row.some(value => value !== null)))
}

async function previews(files: File[]): Promise<Drafts> {
  const sheets: DraftSheet[] = []
  const errors: string[] = []
  function add(file: FilePreview) {
    const header = Math.max(0, file.rows.findIndex(row => row.some(value => value !== null)))
    sheets.push({ id: sheets.length, file, header, title: file.sheet || file.name, unit: file.workbook?.unit, use: canImport(file, header) })
  }
  for (const file of files) {
    try {
      const first = await readFile(file)
      if (!first.sheetNames.length) add(first)
      else for (const name of first.sheetNames) {
        try { add(name === first.sheet ? first : await previewDataFile(first, name)) }
        catch (error) { errors.push(`${file.name} · ${name}。 ${errorMessage(error)}`) }
      }
    } catch (error) { errors.push(`${file.name}。 ${errorMessage(error)}`) }
  }
  return { sheets, errors }
}

export function PreprocessImport({ input, projects, currentProject, close, commit }: {
  input: PreprocessInput; projects: ProjectSummary[]; currentProject?: string; close: () => void
  commit: (worksheets: PreparedWorksheet[], target: string, name: string, profile: string) => Promise<void>
}) {
  const t = useTranslation()
  const initialData = 'data' in input ? input.data : undefined
  const [drafts, setDrafts] = useState<Drafts>()
  const [previewId, setPreviewId] = useState<number>()
  const [profile, setProfile] = useState('')
  const [target, setTarget] = useState(currentProject ?? '')
  const [name, setName] = useState(() => 'files' in input
    ? input.files[0]?.name.replace(dataFileExtension, '').slice(0, 80) || '新建项目' : input.data.source.slice(0, 80))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!('files' in input)) return
    let current = true
    void previews(input.files).then(value => { if (current) setDrafts(value) })
    return () => { current = false }
  }, [input])
  const targetProfile = target ? projects.find(p => p.id === target)?.profile : profile
  const fallbackUnit = t(profileOf(targetProfile)?.unit ?? '案件')
  const available = (drafts?.sheets ?? []).map(sheet => ({ ...sheet, unit: sheet.unit ?? fallbackUnit }))
  const selected = available.filter(item => item.use)
  const active = available.find(item => item.id === previewId) ?? selected[0] ?? available[0]
  const pending = 'files' in input && !drafts
  const count = initialData ? 1 : selected.length
  const headings = initialData ? initialData.variables.map(variable => variable.name) : active?.file.rows[active.header]
  const previewRows = initialData ? initialData.records.slice(0, 4).map(row => initialData.variables.map(variable => row.values[variable.id]))
    : active?.file.rows.slice(active.header + 1, active.header + 5)
  const canSave = count > 0 && (!!target || !!name.trim() && !!profile) && (!!initialData || selected.every(item => item.unit.trim())) && !saving

  function changeDraft(item: DraftSheet, update: Partial<Pick<DraftSheet, 'use' | 'header' | 'unit'>>) {
    setDrafts(previous => previous && { ...previous, sheets: previous.sheets.map(sheet => sheet.id === item.id ? { ...sheet, ...update } : sheet) })
  }

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError('')
    try {
      const worksheets = initialData ? [{ data: initialData }] : selected.map(({ file, title, header, unit }) => {
        try {
          const data = importDataset(file, header, unit.trim())
          return { data, source: { id: data.id, original: file.original } }
        } catch (error) { throw new Error(`${title}。 ${errorMessage(error)}`) }
      })
      await commit(worksheets, target, name.trim(), profile)
    } catch (error) { setError(errorMessage(error)); setSaving(false) }
  }

  return <Modal title={t('导入项目')} close={close} closeDisabled={saving} className="preprocess-import-dialog">
    <form onSubmit={event => { event.preventDefault(); void save() }}>
      <div className="dialog-body form-stack preprocess-import-body">
        <div className="form-grid">
          <label>{t('目标项目')}<select value={target} disabled={saving} onChange={event => setTarget(event.target.value)}>
            <option value="">{t('新建项目')}</option>
            {projects.map(project => <option value={project.id} key={project.id}>{project.name}</option>)}
          </select></label>
          {!target && <label>{t('项目名称')}<input required maxLength={80} value={name} disabled={saving}
            onChange={event => setName(event.target.value)} /></label>}
          {!target && <ProfileFields disabled={saving} value={profile} change={setProfile} />}
        </div>
        {pending && <p role="status">{t('正在读取文件和工作表…')}</p>}
        {!!available.length && <section aria-label={t('待导入工作表')} className="preprocess-sheet-picker">
          <h3>{t('待导入工作表')} <small>{t('已选 {n} 张', { n: count })}</small></h3>
          <ul>
            {available.map(item => <li key={item.id} data-current={item.id === active?.id}>
              <input type="checkbox" aria-label={t('导入 {name}', { name: item.title })} disabled={saving || !canImport(item.file, item.header)}
                checked={item.use} onChange={event => changeDraft(item, { use: event.target.checked })} />
              <button type="button" className="text-button" aria-current={item.id === active?.id ? 'true' : undefined}
                onClick={() => setPreviewId(item.id)}>
                <FileSpreadsheet size={16} aria-hidden="true" /><span>{item.title}
                  <small>{[item.file.sheet && item.file.name, item.unit.trim() || t('请补充数据单位'), item.file.workbook?.synthetic && t('模拟数据')].filter(Boolean).join(' · ')}</small></span>
              </button>
              {!canImport(item.file, item.header) && <small>{t('没有数据行')}</small>}
            </li>)}
          </ul>
        </section>}
        {(active || initialData) && <section className="form-stack" aria-label={t('工作表预览')}>
          <div className="actions wrap">
            <h3>{active?.title ?? initialData?.source}</h3>
            {active && !active.file.sourceRows && <label className="batch-select">{t('标题行')}<select value={active.header} disabled={saving}
              onChange={event => {
                const header = Number(event.target.value)
                changeDraft(active, { header, use: canImport(active.file, header) })
              }}>
              {active.file.rows.slice(0, Math.max(20, active.header + 1)).map((_, index) => <option value={index} key={index}>{t('第 {number} 行', { number: active.file.rowNumbers?.[index] ?? index + 1 })}</option>)}
            </select></label>}
          </div>
          {active && <div className="actions wrap">
            <label className="batch-select">{t('每行代表的单位')}<input required={active.use} maxLength={30} value={active.unit} disabled={saving}
              onChange={event => changeDraft(active, { unit: event.target.value })} /></label>
            {available.length > 1 && <button type="button" className="text-button"
              disabled={saving || !active.unit.trim() || !selected.some(item => item.unit !== active.unit)}
              onClick={() => setDrafts(previous => previous && { ...previous,
                sheets: previous.sheets.map(item => item.use ? { ...item, unit: active.unit } : item) })}>{t('将单位应用到已选表')}</button>}
          </div>}
          <div className="table-scroll import-preview" role="region" aria-label={t('导入预览')} tabIndex={0}>
            <table><thead><tr>{headings?.slice(0, 100).map((cell, index) => <th scope="col" key={index}>{cell ?? `列 ${index + 1}`}</th>)}</tr></thead>
              <tbody>{previewRows?.map((row, index) => <tr key={index}>{headings?.slice(0, 100).map((_, column) => <td key={column}>{row[column] ?? '—'}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </section>}
        {drafts?.errors.map((message, index) => <p key={index} className="error" role="alert">{message}</p>)}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={close} disabled={saving}>{t('取消')}</button>
        <button type="submit" className="button primary" disabled={!canSave}>{saving ? t('正在导入…') : t('导入项目')}</button>
      </footer>
    </form>
  </Modal>
}
