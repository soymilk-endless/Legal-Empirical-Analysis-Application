import { downloadProjectTemplate } from './project-template'
import { profileOf, profilePath } from './project-profile'
import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronRight, FileStack, Download, FileCheck2, FileSpreadsheet, Plus, Search, Table2, Trash2, Upload } from 'lucide-react'
import { templateName, caseTemplateUrl, dataFileAccept, dataFileExtension, dataFormats, downloadCsv, importDataset, importWithTypes, previewDataFile, readCaseTemplate, readFile } from './files'
import type { DataFormat, FilePreview, ImportTypes } from './files'
import { categories, cellIssue, datasetIssues, dateTime, displayValue, numberText, worksheetSource } from './research'
import type { Dataset, Variable } from './research'
import { pickWritableWorkbook, writableWorkbookAvailable, type WorkbookConnection } from './workbook-sync'
import type { SourceSnapshot } from './storage'
import { Empty, errorMessage, Metrics, Modal, PageHeading, Paginated } from './ui'
import { columnCounter, dictionaryRows, filterEntries, variableEntries, variableTypes as types } from './variable-dictionary'
import { ProjectDrop } from './project-drop'
import { WorksheetGrid } from './worksheet-grid'
import type { SheetActions, WorksheetCommand } from './worksheet-grid'
import type { WorksheetChange, WorksheetEdit } from './workbook-sync'

export function ImportDialog({ close, commit, replacing, fromTemplate = false, initialPreview, projectName, changeProjectName, format, profile }: {
  close: () => void
  commit: (dataset: Dataset, source: SourceSnapshot, connection?: WorkbookConnection, replace?: boolean) => Promise<void>
  replacing?: boolean; fromTemplate?: boolean; initialPreview?: Promise<FilePreview>
  projectName?: string; changeProjectName?: (name: string) => void; format?: DataFormat; profile?: string
}) {
  const t = useTranslation()
  const [file, setFile] = useState<FilePreview>()
  const [connection, setConnection] = useState<WorkbookConnection>()
  const [replace, setReplace] = useState(false)
  const [unitOverride, setUnit] = useState<string>()
  const unit = unitOverride ?? file?.workbook?.unit ?? (fromTemplate ? '文书' : t(profileOf(profile)?.unit ?? '案件'))
  const [header, setHeader] = useState(0)
  const [overrides, setOverrides] = useState<ImportTypes>({})
  const parsed = useMemo(() => {
    if (!file) return
    try { return { data: importDataset(file, header, '') } }
    catch (problem) { return { problem: errorMessage(problem) } }
  }, [file, header])
  const prepared = useMemo(() => parsed?.data && importWithTypes(parsed.data, '', overrides), [parsed, overrides])
  const review = useMemo(() => {
    if (!prepared || !file) return
    const fields = prepared.variables
    const original = file.rows[header].map(v => String(v ?? '').trim().toLowerCase())
    let empty = 0, invalid = 0
    for (const row of prepared.records) for (const v of fields) {
      const kind = cellIssue(row.values[v.id] ?? null, v)
      if (kind === 'invalid') invalid++
      else if (kind) empty++
    }
    return { empty, invalid, renamed: fields.some((v, i) => original[i] !== v.name.toLowerCase()) }
  }, [prepared, file, header])
  const [pending, setPending] = useState(fromTemplate || !!initialPreview)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!fromTemplate && !initialPreview) return
    let current = true
    const reading = initialPreview ?? readCaseTemplate()
    reading.then(
      data => { if (current) setFile(data) },
      error => { if (current) setError(errorMessage(error)) },
    ).finally(() => { if (current) setPending(false) })
    return () => { current = false }
  }, [fromTemplate, initialPreview])

  async function open(reading: Promise<FilePreview>, linked?: WorkbookConnection, keepCurrent = false) {
    setPending(true)
    setError('')
    try {
      const next = await reading
      if (changeProjectName && (!projectName?.trim() || projectName === file?.name.replace(dataFileExtension, '').trim().slice(0, 80))) {
        changeProjectName(next.name.replace(dataFileExtension, '').trim().slice(0, 80))
      }
      if (next.sheet !== file?.sheet || !keepCurrent) setUnit(undefined)
      setFile(next)
      setOverrides({})
      setConnection(linked)
      setHeader(0)
    } catch (error) {
      if (!keepCurrent) { setFile(undefined); setConnection(undefined) }
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }
  async function openWritable() {
    try {
      const linked = await pickWritableWorkbook()
      if (!linked) return
      await open(linked.read().then(original => previewDataFile({ name: linked.name, original })), linked)
    } catch (problem) { setError(errorMessage(problem)) }
  }
  async function confirm() {
    if (!file || !prepared || !unit.trim() || pending || saving || (projectName !== undefined && !projectName.trim())) return
    setSaving(true)
    setError('')
    try {
      const data = { ...prepared, unit: unit.trim() }
      await commit(data, { id: data.id, original: file.original }, connection, replace)
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setSaving(false)
    }
  }
  const descriptor = format && dataFormats[format]
  const accept = format === 'csv' ? '.csv,.tsv' : descriptor?.extension ?? dataFileAccept
  const structured = format === 'json' || format === 'jsonl' ? dataFormats[format] : undefined
  const title = descriptor && !initialPreview && !fromTemplate ? t('导入 {format}', { format: descriptor.label }) :
    t(initialPreview && changeProjectName ? '导入数据并创建项目' : fromTemplate ? '导入 Excel 模板' : '导入数据')
  const busy = pending || saving
  return <Modal title={title} close={close} closeDisabled={saving} className="import-dialog">
    <form onSubmit={event => {
      event.preventDefault()
      void confirm()
    }}>
      <div className="dialog-body form-stack">
        <div className="form-grid import-naming">
        {replacing && <label>{t('导入位置')}<select disabled={saving} value={replace ? 'replace' : 'add'}
          onChange={event => setReplace(event.target.value === 'replace')}>
          <option value="add">{t('添加为新工作表')}</option>
          <option value="replace">{t('替换当前工作表')}</option>
        </select></label>}
        {changeProjectName && <label>{t('项目名称')}<input value={projectName} maxLength={80} required disabled={busy}
          onChange={event => changeProjectName(event.target.value)} /></label>}
        {changeProjectName && profile && <strong className="import-profile">{profilePath(profile, t)}</strong>}
        </div>
        {replace && <p className="notice" role="alert">{t('当前表的数据、变量、筛选规则和导入备份将被移除。历史分析结果会保留。')}</p>}
        <div className="import-file">
        {file && <span><FileCheck2 size={18} /><strong>{file.name}</strong></span>}
        <label className="button secondary"><Upload size={15} />{t(file ? '更换文件' : '选择文件')}
          <input aria-label={t('数据文件')} type="file" accept={accept} disabled={busy} onChange={event => {
          const selected = event.target.files?.[0]
          event.currentTarget.value = ''
          if (!selected) return
          if (descriptor && !accept.split(',').some(ext => selected.name.toLowerCase().endsWith(ext))) {
            setFile(undefined)
            setConnection(undefined)
            setError(t('请选择 {format} 文件。', { format: accept }))
          } else void open(readFile(selected))
        }} /></label>
        {(!format || format === 'xlsx') && (!file || file.sheetNames.length > 0) && writableWorkbookAvailable() && <button type="button" className="button secondary" disabled={busy} onClick={() => void openWritable()}>
          <TechnicalText text={t('打开并关联原 Excel')} passive />
        </button>}
        </div>
        {structured && !file && <p className="muted">{t(structured.hint)} {t('对象字段会成为列名，嵌套内容以文本保存。')}</p>}
        {connection && <p className="muted">{t('已关联 {file}，可将项目编辑写回原表。', { file: connection.name })}</p>}
        {busy && <p role="status">{saving ? t('正在保存数据与导入备份…') : t('正在读取数据文件…')}</p>}
        {file && <>
          <div className="form-grid">
            {file.separator && <label>{t('分隔符')}<select value={file.separator} disabled={busy}
              onChange={event => void open(previewDataFile(file, '', event.target.value), undefined, true)}>
              <option value=",">{t('逗号')}</option><option value={'\t'}>{t('制表符')}</option><option value=";">{t('分号')}</option>
            </select></label>}
            {file.sheetNames.length > 0 && <label><TechnicalText text={t('工作表')} passive /><select value={file.sheet} disabled={busy}
              onChange={event => void open(previewDataFile(file, event.target.value), connection, true)}>
              {file.sheetNames.map(sheet => <option key={sheet}>{sheet}</option>)}</select></label>}
            {!file.sourceRows && <label><TechnicalText text={t('标题行')} passive /><select value={header} disabled={busy} onChange={event => { setOverrides({}); setError(''); setHeader(Number(event.target.value)) }}>
              {file.rows.slice(0, 20).map((_, index) => <option value={index} key={index}>{t('第 {number} 行', { number: file.rowNumbers?.[index] ?? index + 1 })}</option>)}
            </select></label>}
            <label>{t('每行代表的单位')}<input value={unit} maxLength={30} required disabled={busy} onChange={event => setUnit(event.target.value)} /></label>
          </div>
          {parsed?.problem && <p className="error" role="alert">{t(parsed.problem)}</p>}
          {review && prepared && <>
            <div className="import-counts">
              <strong>{t('{rows} 行 · {fields} 列', { rows: numberText(prepared.records.length), fields: prepared.variables.length })}</strong>
              {prepared.synthetic && <span className="pill">{t('模拟数据')}</span>}
              <span>{t('缺失单元格')} {numberText(review.empty)}</span>
              {!!review.invalid && <span className="error">{t('无效数值')} {numberText(review.invalid)}</span>}
              <small>{t('点击列名下方可修改类型')}</small>
            </div>
            {review.renamed && <small className="notice">{t('已为缺少标题或重名的列补充名称。原文件备份保持不变。')}</small>}
            {!!review.invalid && <small>{t('无效数值会保留原文，数值分析将排除这些值。')}</small>}
          </>}
          <Paginated key={file.name + file.sheet + header} count={prepared?.records.length ?? Math.max(0, file.rows.length - header - 1)}>
            {(start, end) => <ImportPreview file={file} header={header} data={prepared} start={start} end={end}
              change={(id, type) => setOverrides(current => ({ ...current, [id]: type }))} />}
          </Paginated>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <footer className="dialog-actions">
        <button className="button secondary" type="button" onClick={close} disabled={saving}>{t('取消')}</button>
        <button className="button primary" disabled={busy || !prepared || !unit.trim() || projectName?.trim() === ''}>{t('确认导入')}</button>
      </footer>
    </form>
  </Modal>
}

function ImportPreview({ file, data, header, start, end, change }: {
  file: FilePreview; data?: Dataset; header: number; start: number; end: number
  change: (id: string, type: Variable['type']) => void
}) {
  const t = useTranslation()
  const columns = file.rows[header]?.slice(0, 100) ?? []
  const rows = data ? data.records.slice(start, end).map(record => ({
    source: record.row, cells: data.variables.map(v => record.values[v.id]),
  })) : file.rows.slice(header + start + 1, header + end + 1).map((cells, i) => ({
    source: file.rowNumbers?.[i + header + start + 1] ?? i + header + start + 2, cells,
  }))
  return <div className="table-scroll import-preview" tabIndex={0} role="region" aria-label={t('导入预览')}>
    <table><thead><tr><th scope="col">{t(file.sourceRows && !/\.jsonl$/iu.test(file.name) ? '记录序号' : '来源行')}</th>
      {columns.map((cell, i) => {
        const variable = data?.variables[i]
        return <th scope="col" key={i}>{variable ? <>
          <div title={variable.name}>{variable.name}</div>
          <select aria-label={t('{name} 导入类型', { name: variable.name })} value={variable.type} onChange={e => change(variable.id, e.target.value as Variable['type'])}>
            {Object.entries(types).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select></> : cell ?? t('列 {number}', { number: i + 1 })}</th>
      })}</tr></thead>
      <tbody>{rows.map(({ source, cells }) => <tr key={source}>
        <td className="row-index">{source}</td>
        {columns.map((_, i) => <td key={i} className={data && cellIssue(cells[i] ?? null, data.variables[i]) === 'invalid' ? 'import-invalid' : ''}>
          {cells[i] ?? '—'}</td>)}
      </tr>)}</tbody></table>
  </div>
}

export function DataPage({ data, profile, tools, openImport, openTemplate, openDocuments, edit, workbookStatus, defaultLabels, worksheetCommand }: {
  profile?: string; data: Dataset | null; tools: SheetActions; openImport: (file?: File) => void; openTemplate: () => void; openDocuments: () => void
  edit: (changes: WorksheetEdit[], restore?: boolean) => WorksheetChange; workbookStatus: string; defaultLabels: boolean
  worksheetCommand?: WorksheetCommand
}) {
  const t = useTranslation()
  const [query, setQuery] = useState('')
  const [onlyDuplicates, setOnlyDuplicates] = useState(false)
  const [showLabels, setShowLabels] = useState(defaultLabels)
  const [searchOpen, setSearchOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  useEffect(() => setShowLabels(defaultLabels), [defaultLabels])
  useEffect(() => {
    if (worksheetCommand?.action === 'info') setInfoOpen(true)
    if (worksheetCommand?.action === 'search-data') setSearchOpen(true)
    if (worksheetCommand?.action === 'labels') setShowLabels(value => !value)
  }, [worksheetCommand])
  function resetSearch() {
    setQuery('')
    setOnlyDuplicates(false)
  }
  const issues = useMemo(() => data && (onlyDuplicates || infoOpen) ? datasetIssues(data) : undefined, [data, infoOpen, onlyDuplicates])
  const rows = useMemo(() => {
    if (!data) return []
    if (!onlyDuplicates && !query.trim()) return data.records
    const keyword = query.trim().toLowerCase()
    return data.records.filter(row => (!onlyDuplicates || issues?.duplicateGroupRows.has(row.row)) &&
      (!keyword || data.variables.some(v => String(row.values[v.id] ?? '').toLowerCase().includes(keyword) ||
        displayValue(row.values[v.id], v).toLowerCase().includes(keyword))))
  }, [data, issues, query, onlyDuplicates])
  if (!data) return <div className="data-start">
    <div className="work-title">
      <div><h1>{t('数据视图')}</h1><p>{t('添加第一张工作表。每行对应一条记录，每列对应一个变量。')}</p></div>
    </div>
    <div className="home-start">
      <ProjectDrop openImport={() => openImport()} useFile={openImport} />
      <div className="panel home-quick">
        <button type="button" onClick={tools.create}><Plus size={18} />{t('手工建表')}<ChevronRight size={15} /></button>
        {profile && profileOf(profile) ? <button type="button" onClick={() => downloadProjectTemplate(profile, t)}>
          <FileSpreadsheet size={18} />{t('下载 Excel 模板')}<Download size={15} /></button> : <>
        <button type="button" onClick={openTemplate}><FileSpreadsheet size={18} />{t('导入 Excel 模板')}<ChevronRight size={15} /></button>
        <a href={caseTemplateUrl} download={templateName}><FileSpreadsheet size={18} />{t('下载 Excel 模板')}<Download size={15} /></a>
        </>}
      </div>
    </div>
    <div className="data-start-note">
      <FileStack size={20} aria-hidden="true" />
      <span>{t(profile && !profileOf(profile) ? '在数据预处理中可一次选择多张工作表，逐表核对后加入项目。'
        : '只有裁判文书？可先提取字段，复核后将记录添加到这个项目。')}</span>
      <button type="button" className="text-button" onClick={openDocuments}>{t('数据预处理')} <ArrowRight size={15} /></button>
    </div>
  </div>

  return <>
    <h1 className="worksheet-view-title">{t('数据视图')}</h1>
    <section className="panel worksheet" aria-label={t('项目数据工作表')}>
      <WorksheetGrid data={data} tools={tools} openImport={() => openImport()} search={() => setSearchOpen(true)} sourceRows={rows} labels={showLabels} edit={edit} command={worksheetCommand} resetSearch={resetSearch}
        viewRestricted={!!query.trim() || onlyDuplicates} searchKey={JSON.stringify([query, onlyDuplicates])}
        workbookStatus={workbookStatus} showInfo={() => setInfoOpen(true)} />
    </section>
    {infoOpen && issues && <Modal title={t('工作表信息')} close={() => setInfoOpen(false)}>
      <div className="dialog-body form-stack">
        <p className="muted">{worksheetSource(data)}</p>
        <Metrics items={[
          { label: '数据行', value: data.records.length }, { label: '字段', value: data.variables.length },
          { label: '含缺失值的行', value: issues.incompleteRows },
          { label: issues.identifier ? '编号重复的行' : '内容重复的行', value: issues.duplicateGroupRows.size },
          { label: '无效数值', value: issues.invalidNumeric },
        ]} />
        {!!data.joins?.length && <section className="form-stack">
          <h3>{t('匹配记录')}</h3>
          {data.joins.map((log, i) => <div className="compute-summary" key={i}>
            <strong>{log.leftName} (v{log.leftRevision}) + {log.rightName} (v{log.rightRevision})</strong>
            <p>{dateTime(log.createdAt)} · {log.keys.join('、')} · {t('匹配成功')} {log.matched} / {log.total}</p>
            <p>{t('补充字段')}　{log.fields.join('、')}</p>
            <button type="button" className="text-button" onClick={() => downloadCsv('匹配来源.csv',
              [['主表来源行', '补充表来源行'], ...log.sourceRows])}>{t('下载匹配来源行')}</button>
          </div>)}
        </section>}
        {!!data.derivations?.length && <section className="form-stack">
          <h3>{t('计算记录')}</h3>
          {data.derivations.map((d, i) => <div className="compute-summary" key={i}>
            <strong>{d.field} = {d.formula}</strong>
            <p className="muted">{d.sourceName} · {t('工作表版本')} {d.sourceRevision} · {dateTime(d.createdAt)} · {t('缺失')} {d.omitted}</p>
          </div>)}
          <small className="muted">{t('计算记录保留生成时的公式，后续编辑不会自动重算。')}</small>
        </section>}
        {!!data.workbook?.protectedCells.length && Object.keys(data.workbook.edits).length > 0 &&
          <p className="muted">{t('Excel 在打开更新后的文件时会重新计算公式。')}</p>}
        {workbookStatus && <p role="status" className="muted">{t(workbookStatus)}</p>}
      </div>
    </Modal>}
    {searchOpen && <WorksheetSearchDialog initial={{ query, onlyDuplicates }} close={() => setSearchOpen(false)}
      apply={(text, duplicates) => { setQuery(text); setOnlyDuplicates(duplicates); setSearchOpen(false) }} />}
  </>
}

function WorksheetSearchDialog({ initial, close, apply }: {
  initial: { query: string; onlyDuplicates: boolean }; close: () => void; apply: (query: string, duplicates: boolean) => void
}) {
  const t = useTranslation()
  const [keyword, setKeyword] = useState(initial.query)
  const [duplicates, setDuplicates] = useState(initial.onlyDuplicates)
  return <Modal title={t('搜索表内数据')} close={close}>
    <form onSubmit={event => { event.preventDefault(); apply(keyword.trim(), duplicates) }}>
      <div className="dialog-body form-stack">
        <label>{t('搜索数据')}<input type="search" autoFocus value={keyword} onChange={event => setKeyword(event.target.value)} /></label>
        <label className="checkbox"><input type="checkbox" checked={duplicates} onChange={event => setDuplicates(event.target.checked)} />{t('仅显示重复')}</label>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => apply('', false)}>{t('清除搜索')}</button>
        <button type="submit" className="button primary">{t('应用')}</button>
      </div>
    </form>
  </Modal>
}

export function VariablesPage({ data, update, add, openData, workbookStatus }: {
  add: () => void
  data: Dataset | null; update: (variable: Variable) => void; openData: () => void; workbookStatus: string
}) {
  const t = useTranslation()
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const variable = data?.variables.find(v => v.id === selected)
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [issues, setIssues] = useState(false)
  const count = useMemo(() => columnCounter(data?.records ?? []), [data?.records])
  const entries = useMemo(() => variableEntries(data?.variables ?? [], count), [data?.variables, count])
  const visible = useMemo(() => filterEntries(entries, query, type, issues), [entries, query, type, issues])
  function reset() { setQuery(''); setType(''); setIssues(false) }
  function apply(next: Variable) {
    setError('')
    try { update(next) } catch (problem) { setError(errorMessage(problem)); throw problem }
  }
  if (!data) return <>
    <PageHeading title={t('变量视图')} />
    <NeedsData openData={openData} />
  </>
  return <>
    <h1 className="worksheet-view-title">{t('变量视图')}</h1>
    <section className="panel worksheet variable-sheet">
      <div className="sheet-tools variable-tools" role="group" aria-label={t('查找变量')}>
        <button type="button" onClick={openData}><Table2 size={15} />{t('返回数据')}</button>
        <button type="button" onClick={add}><Plus size={15} />{t('添加变量')}</button>
        <span className="sheet-spacer" />
        <label className="catalog-search"><Search size={15} aria-hidden="true" />
          <input aria-label={t('查找变量')} type="search" placeholder={t('变量名称、原字段或标签')}
            value={query} onChange={e => setQuery(e.target.value)} onKeyDown={event => {
              if (event.key === 'Escape') setQuery('')
            }} />
        </label>
        <select aria-label={t('筛选变量类型')} value={type} onChange={e => setType(e.target.value)}>
          <option value="">{t('全部类型')}</option>
          {Object.entries(types).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
        </select>
        <label className="checkbox"><input type="checkbox" checked={issues} onChange={e => setIssues(e.target.checked)} />
          {t('仅看缺失或无效')}</label>
        {(type || query || issues) && <button type="button" className="reset" onClick={reset}>{t('清除筛选')}</button>}
        <button type="button" className="sheet-more" onClick={() => downloadCsv('变量字典.csv', dictionaryRows(entries))}>
          <Download size={15} />{t('导出完整字典')}</button>
      </div>
      <div className="table-scroll worksheet-scroll" tabIndex={0} role="region" aria-label={t('变量字典')}>
        <table><thead><tr>{['列', '变量名称', '原字段', '类型', '缺失值代码', '取值标签', '缺失数', '无效数值'].map((title, index) =>
          <th scope="col" key={title} className={index >= 6 ? 'numeric' : ''}><TechnicalText text={title} /></th>)}</tr></thead>
          <tbody>{visible.map(({ v, index, missing, invalid }) => <tr key={v.id}>
            <td className="row-index">{index + 1}</td>
            <td><VariableName variable={v} save={apply} /></td>
            <td><span className="worksheet-cell" title={v.sourceName}>{v.sourceName}</span></td>
            <td><select data-tip-options aria-label={v.name + ' ' + t('类型')} value={v.type} onChange={event => {
              try { apply({ ...v, type: event.target.value as Variable['type'] }) } catch { /* The inline error explains the failed change. */ }
            }}>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></td>
            <td><button className="worksheet-cell" type="button" aria-label={t('{name} 编辑缺失值代码', { name: v.name })} onClick={() => setSelected(v.id)}>
              {v.missing.join('、') || t('添加')}
            </button></td>
            <td><button className="worksheet-cell" type="button" aria-label={t('{name} 编辑取值标签', { name: v.name })} onClick={() => setSelected(v.id)}>
              {v.codes.length ? t('{n} 个标签', { n: v.codes.length }) : t('添加')}
            </button></td>
            <td className="numeric" data-flag={missing > 0}>{numberText(missing)}</td>
            <td className="numeric" data-flag={invalid > 0}>{numberText(invalid)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!visible.length && <p className="variable-no-match">{t('没有匹配的变量。')}
        <button type="button" className="text-button" onClick={reset}>{t('显示全部变量')}</button></p>}
      {error && <p className="sheet-editor-error" role="alert">{error}</p>}
      <div className="sheet-status"><span role="status">{t('显示 {n} / {total} 个变量', { n: visible.length, total: entries.length })}</span>
        <span>{t('缺失数包含空白和缺失值代码。')}</span>
        {workbookStatus && <span role="status" className="sheet-sync-status">{t(workbookStatus)}</span>}
      </div>
    </section>
    {variable && <VariableEditor key={variable.id} initial={variable} data={data}
      update={next => { apply(next); setSelected('') }} close={() => setSelected('')} />}
  </>
}

function VariableName({ variable, save }: { variable: Variable; save: (variable: Variable) => void }) {
  const t = useTranslation()
  const [text, setText] = useState<string>()
  return <input aria-label={t('{name} 变量名称', { name: variable.name })} value={text ?? variable.name} maxLength={100}
    onChange={event => setText(event.target.value)} onBlur={() => {
      if (text !== undefined) {
        try { save({ ...variable, name: text.trim() }) } catch { /* Keep the saved name when validation fails. */ }
        setText(undefined)
      }
    }} onKeyDown={event => {
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') setText(undefined)
    }} />
}

function VariableEditor({ initial, data, update, close }: { initial: Variable; data: Dataset; update: (v: Variable) => void; close: () => void }) {
  const t = useTranslation()
  const [draft, setDraft] = useState(initial)
  const [missingText, setMissingText] = useState(initial.missing.join('，'))
  const [error, setError] = useState('')
  const updateDraft = (patch: Partial<Variable>) => setDraft({ ...draft, ...patch })
  const values = useMemo(() => categories(data, initial).slice(0, 6), [data, initial])
  return <Modal title={initial.name + ' · ' + t('变量设置')} close={close}>
    <form className="dialog-body form-stack" onSubmit={event => {
      event.preventDefault()
      const codes = draft.codes.map(code => ({ value: code.value.trim(), label: code.label.trim() }))
      if (!draft.name.trim()) return setError('请输入变量名称。')
      if (codes.some(code => !code.value || !code.label)) return setError('请补全取值和标签，或移除空行。')
      if (new Set(codes.map(code => code.value)).size !== codes.length) return setError('每个原始取值只能设置一个标签。')
      setError('')
      try {
        update({ ...draft, name: draft.name.trim(), codes, missing: [...new Set(missingText.split(/[,，\n]/).map(value => value.trim()).filter(Boolean))] })
      } catch (problem) { setError(errorMessage(problem)) }
    }}>
      <label><TechnicalText text={t('变量名称')} passive /><input required value={draft.name} maxLength={100} onChange={e => updateDraft({ name: e.target.value })} /></label>
      <label><TechnicalText text={t('变量类型')} passive /><select data-tip-options value={draft.type} onChange={e => updateDraft({ type: e.target.value as Variable['type'] })}>
        {Object.entries(types).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
      </select></label>
      <label><TechnicalText text={t('缺失值代码')} passive /><input value={missingText} onChange={event => setMissingText(event.target.value)} placeholder={t('用逗号分隔多个代码')} /></label>
      <div className="form-stack"><h3><TechnicalText text={t('取值标签')} /></h3>
        {values.length > 0 && <p className="muted"><TechnicalText text={t('原始取值包括')} /> {values.join('、')}</p>}
        {draft.codes.map((code, index) => <div key={index} className="code-row">
          <input aria-label={`原始取值 ${index + 1}`} value={code.value} placeholder={t('取值')} onChange={e =>
            updateDraft({ codes: draft.codes.map((item, i) => i === index ? { ...item, value: e.target.value } : item) })} />
          <input aria-label={`取值标签 ${index + 1}`} value={code.label} placeholder={t('标签')} onChange={e =>
            updateDraft({ codes: draft.codes.map((item, i) => i === index ? { ...item, label: e.target.value } : item) })} />
          <button type="button" className="icon-button" aria-label={t('移除标签')} onClick={() =>
            updateDraft({ codes: draft.codes.filter((_, i) => i !== index) })}><Trash2 size={17} /></button>
        </div>)}
        <button type="button" className="button secondary" onClick={() =>
          updateDraft({ codes: [...draft.codes, { value: '', label: '' }] })}><Plus size={16} />{t('添加标签')}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" aria-label={t('保存变量')}><TechnicalText text={t('保存变量')} passive /></button>
    </form>
  </Modal>
}

export function NeedsData({ openData }: { openData: () => void }) {
  const t = useTranslation()
  return <Empty title={t('请先导入数据')} icon={<FileSpreadsheet size={29} />} action={
    <button className="button primary" onClick={openData}>{t('转到数据页')}</button>
  } />
}
