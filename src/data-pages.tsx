import { TechnicalText } from './technical-text'
import { useEffect, useMemo, useState } from 'react'
import { Download, FileSpreadsheet, Plus, Trash2, Upload, X } from 'lucide-react'
import { caseTemplateUrl, dataFileAccept, dataFileFormats, dataFormats, importDataset, previewDataFile, readCaseTemplate, readFile } from './files'
import type { DataFormat, FilePreview } from './files'
import { categories, datasetIssues, displayValue, isMissing, numberText, operatorNames, ruleName, sampleRecords } from './research'
import type { Dataset, Rule, Variable } from './research'
import { pickWritableWorkbook, writableWorkbookAvailable, type WorkbookConnection } from './workbook-sync'
import type { SourceSnapshot } from './storage'
import { Empty, errorMessage, Metrics, Modal, PageHeading, Paginated, RecordTable } from './ui'
import { WorksheetGrid } from './worksheet-grid'
import type { WorksheetCommand } from './worksheet-grid'
import type { WorksheetChange, WorksheetEdit } from './workbook-sync'

export function ImportDialog({ close, commit, replacing, fromTemplate = false, initialPreview, projectName, changeProjectName, format }: {
  close: () => void
  commit: (dataset: Dataset, source: SourceSnapshot, connection?: WorkbookConnection) => Promise<void>
  replacing?: boolean; fromTemplate?: boolean; initialPreview?: Promise<FilePreview>
  projectName?: string; changeProjectName?: (name: string) => void; format?: DataFormat
}) {
  const [file, setFile] = useState<FilePreview>()
  const [connection, setConnection] = useState<WorkbookConnection>()
  const [unit, setUnit] = useState(fromTemplate ? '文书' : '案件')
  const [header, setHeader] = useState(0)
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

  async function open(reading: Promise<FilePreview>, linked?: WorkbookConnection) {
    setPending(true)
    setError('')
    try {
      setFile(await reading)
      setConnection(linked)
      setHeader(0)
    } catch (error) {
      setFile(undefined)
      setConnection(undefined)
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
    if (!file || pending || saving || (projectName !== undefined && !projectName.trim())) return
    setSaving(true)
    setError('')
    try {
      const data = importDataset(file, header, unit.trim())
      await commit(data, { id: data.id, original: file.original }, connection)
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setSaving(false)
    }
  }
  const descriptor = format && dataFormats[format]
  const structured = format === 'json' || format === 'jsonl' ? dataFormats[format] : undefined
  const title = initialPreview ? '导入数据并创建项目' : fromTemplate ? '导入 Excel 模板' :
    descriptor ? '导入 ' + descriptor.label : replacing ? '更换数据' : '导入数据'
  const busy = pending || saving
  return <Modal title={title} close={close} closeDisabled={saving}>
    <form onSubmit={event => {
      event.preventDefault()
      void confirm()
    }}>
      <div className="dialog-body form-stack">
        {replacing && <p className="notice"><TechnicalText text="新数据会重置当前变量和筛选规则。既有结果可继续在历史记录中查看。" /></p>}
        {changeProjectName && <label>项目名称<input value={projectName} maxLength={80} required disabled={busy}
          onChange={event => changeProjectName(event.target.value)} /></label>}
        <label>数据文件<input type="file" accept={descriptor ? descriptor.extension : dataFileAccept} disabled={busy} onChange={event => {
          const selected = event.target.files?.[0]
          event.currentTarget.value = ''
          if (!selected) return
          if (descriptor && !selected.name.toLowerCase().endsWith(descriptor.extension)) {
            setFile(undefined)
            setConnection(undefined)
            setError('请选择 ' + descriptor.extension + ' 文件。')
          } else void open(readFile(selected))
        }} /></label>
        {structured && <p className="muted">{structured.hint} 对象字段会成为列名，嵌套内容以文本保存。</p>}
        {(!format || format === 'xlsx') && writableWorkbookAvailable() && <button type="button" className="button secondary" disabled={busy} onClick={() => void openWritable()}>
          <TechnicalText text="打开并关联原 Excel" passive />
        </button>}
        {connection && <p className="muted">已关联 {connection.name}，可将项目编辑写回原表。</p>}
        {busy && <p role="status">{saving ? '正在保存数据与导入备份…' : '正在读取数据文件…'}</p>}
        {file && <>
          <p className="muted">预览文件 {file.name}</p>
          <div className="form-grid">
            {file.sheetNames.length > 0 && <label><TechnicalText text="工作表" passive /><select value={file.sheet} disabled={busy}
              onChange={event => void open(previewDataFile(file, event.target.value), connection)}>
              {file.sheetNames.map(sheet => <option key={sheet}>{sheet}</option>)}</select></label>}
            {!file.sourceRows && <label><TechnicalText text="标题行" passive /><select value={header} disabled={busy} onChange={event => setHeader(Number(event.target.value))}>
              {file.rows.slice(0, 20).map((_, index) => <option value={index} key={index}>第 {index + 1} 行</option>)}
            </select></label>}
            <label>每行代表的单位<input value={unit} maxLength={30} required disabled={busy} onChange={event => setUnit(event.target.value)} /></label>
          </div>
          {file.sourceRows ? <Paginated key={file.name} count={file.sourceRows.length}>
            {(start, end) => <ImportPreview file={file} header={header} start={start} end={end} />}
          </Paginated> : <ImportPreview file={file} header={header} start={0} end={4} />}
        </>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <footer className="dialog-actions">
        <button className="button secondary" type="button" onClick={close} disabled={saving}>取消</button>
        <button className="button primary" disabled={busy || !file || !unit.trim() || projectName?.trim() === ''}>确认导入</button>
      </footer>
    </form>
  </Modal>
}

function ImportPreview({ file, header, start, end }: { file: FilePreview; header: number; start: number; end: number }) {
  const columns = file.rows[header]?.slice(0, 100) ?? []
  return <div className="table-scroll import-preview" tabIndex={0} role="region" aria-label="导入预览">
    <table><thead><tr>{file.sourceRows && <th scope="col">{/\.jsonl$/iu.test(file.name) ? '来源行' : '记录序号'}</th>}
      {columns.map((cell, i) => <th scope="col" key={i}>{cell ?? `列 ${i + 1}`}</th>)}</tr></thead>
      <tbody>{file.rows.slice(header + 1 + start, header + 1 + end).map((row, i) => <tr key={start + i}>
        {file.sourceRows && <td className="row-index">{file.sourceRows[start + i]}</td>}
        {columns.map((_, column) => <td key={column}>{row[column] ?? '—'}</td>)}
      </tr>)}</tbody></table>
  </div>
}

export function DataPage({ data, openImport, openTemplate, edit, workbookStatus, defaultLabels, worksheetCommand }: {
  data: Dataset | null; openImport: () => void; openTemplate: () => void
  edit: (changes: WorksheetEdit[], restore?: boolean) => WorksheetChange; workbookStatus: string; defaultLabels: boolean
  worksheetCommand?: WorksheetCommand
}) {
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
  const issues = useMemo(() => data && datasetIssues(data), [data])
  const rows = useMemo(() => {
    if (!data || !issues) return []
    const keyword = query.trim().toLowerCase()
    return data.records.filter(row => (!onlyDuplicates || issues.duplicateGroupRows.has(row.row)) &&
      (!keyword || data.variables.some(v => String(row.values[v.id] ?? '').toLowerCase().includes(keyword) ||
        displayValue(row.values[v.id], v).toLowerCase().includes(keyword))))
  }, [data, issues, query, onlyDuplicates])
  if (!data || !issues) return <>
    <PageHeading title="数据视图" actions={<>
      <button className="button primary" type="button" onClick={openImport}><Upload size={17} />导入数据</button>
      <button type="button" className="button secondary" onClick={openTemplate}>
        <FileSpreadsheet size={17} /><TechnicalText text="导入 Excel 模板" passive /></button>
      <a className="button secondary" href={caseTemplateUrl} download><Download size={17} /><TechnicalText text="下载 Excel 模板" passive /></a>
    </>}>导入 {dataFileFormats} 并检查记录。</PageHeading>
    <Empty title="尚未导入数据" icon={<FileSpreadsheet size={29} />}>
      <TechnicalText text={`支持 ${dataFileFormats}。文件在当前设备内读取。`} />
    </Empty>
  </>

  return <>
    <h1 className="worksheet-view-title">数据视图</h1>
    <section className="panel worksheet" aria-label="项目数据工作表">
      <WorksheetGrid data={data} sourceRows={rows} labels={showLabels} edit={edit} command={worksheetCommand} resetSearch={resetSearch}
        viewRestricted={!!query.trim() || onlyDuplicates} searchKey={JSON.stringify([query, onlyDuplicates])}
        workbookStatus={workbookStatus} showInfo={() => setInfoOpen(true)} />
    </section>
    {infoOpen && <Modal title="工作表信息" close={() => setInfoOpen(false)}>
      <div className="dialog-body form-stack">
        <p className="muted">{data.source}</p>
        <Metrics items={[
          { label: '数据行', value: data.records.length }, { label: '字段', value: data.variables.length },
          { label: '含缺失值的行', value: issues.incompleteRows },
          { label: issues.identifier ? '编号重复的行' : '内容重复的行', value: issues.duplicateGroupRows.size },
          { label: '无效数值', value: issues.invalidNumeric },
        ]} />
        {!!data.workbook?.protectedCells.length && Object.keys(data.workbook.edits).length > 0 &&
          <p className="muted">Excel 在打开更新后的文件时会重新计算公式。</p>}
        {workbookStatus && <p role="status" className="muted">{workbookStatus}</p>}
      </div>
    </Modal>}
    {searchOpen && <WorksheetSearchDialog initial={{ query, onlyDuplicates }} close={() => setSearchOpen(false)}
      apply={(text, duplicates) => { setQuery(text); setOnlyDuplicates(duplicates); setSearchOpen(false) }} />}
  </>
}

function WorksheetSearchDialog({ initial, close, apply }: {
  initial: { query: string; onlyDuplicates: boolean }; close: () => void; apply: (query: string, duplicates: boolean) => void
}) {
  const [keyword, setKeyword] = useState(initial.query)
  const [duplicates, setDuplicates] = useState(initial.onlyDuplicates)
  return <Modal title="搜索表内数据" close={close}>
    <form onSubmit={event => { event.preventDefault(); apply(keyword.trim(), duplicates) }}>
      <div className="dialog-body form-stack">
        <label>搜索数据<input type="search" autoFocus value={keyword} onChange={event => setKeyword(event.target.value)} /></label>
        <label className="checkbox"><input type="checkbox" checked={duplicates} onChange={event => setDuplicates(event.target.checked)} />仅显示重复</label>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => apply('', false)}>清除搜索</button>
        <button type="submit" className="button primary">应用</button>
      </div>
    </form>
  </Modal>
}

const types = { category: '分类', number: '数值', identifier: '编号' } as const

export function VariablesPage({ data, update, openData, workbookStatus }: {
  data: Dataset | null; update: (variable: Variable) => void; openData: () => void; workbookStatus: string
}) {
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const variable = data?.variables.find(v => v.id === selected)
  const missingCounts = useMemo(() => data?.variables.map(v =>
    data.records.reduce((total, row) => total + Number(isMissing(row.values[v.id], v)), 0)), [data])
  function apply(next: Variable) {
    setError('')
    try { update(next) } catch (problem) { setError(errorMessage(problem)); throw problem }
  }
  if (!data) return <>
    <PageHeading title="变量视图" />
    <NeedsData openData={openData} />
  </>
  return <>
    <h1 className="worksheet-view-title">变量视图</h1>
    <section className="panel worksheet variable-sheet">
      <div className="table-scroll worksheet-scroll" tabIndex={0} role="region" aria-label="变量字典">
        <table><thead><tr>{['列', '变量名称', '原字段', '类型', '缺失值代码', '取值标签', '缺失数'].map((title, index) =>
          <th scope="col" key={title} className={index === 6 ? 'numeric' : ''}><TechnicalText text={title} /></th>)}</tr></thead>
          <tbody>{data.variables.map((v, index) => <tr key={v.id}>
            <td className="row-index">{index + 1}</td>
            <td><VariableName variable={v} save={apply} /></td>
            <td><span className="worksheet-cell" title={v.sourceName}>{v.sourceName}</span></td>
            <td><select data-tip-options aria-label={v.name + ' 类型'} value={v.type} onChange={event => {
              try { apply({ ...v, type: event.target.value as Variable['type'] }) } catch { /* The inline error explains the failed change. */ }
            }}>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
            <td><button className="worksheet-cell" type="button" aria-label={v.name + ' 编辑缺失值代码'} onClick={() => setSelected(v.id)}>
              {v.missing.join('、') || '添加'}
            </button></td>
            <td><button className="worksheet-cell" type="button" aria-label={v.name + ' 编辑取值标签'} onClick={() => setSelected(v.id)}>
              {v.codes.length ? v.codes.length + ' 个标签' : '添加'}
            </button></td>
            <td className="numeric">{numberText(missingCounts?.[index] ?? 0)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {error && <p className="sheet-editor-error" role="alert">{error}</p>}
      <div className="sheet-status"><span>{data.variables.length} <TechnicalText text="个变量" /></span>
        {workbookStatus && <span role="status" className="sheet-sync-status">{workbookStatus}</span>}
      </div>
    </section>
    {variable && <VariableEditor key={variable.id} initial={variable} data={data}
      update={next => { apply(next); setSelected('') }} close={() => setSelected('')} />}
  </>
}

function VariableName({ variable, save }: { variable: Variable; save: (variable: Variable) => void }) {
  const [text, setText] = useState<string>()
  return <input aria-label={variable.name + ' 变量名称'} value={text ?? variable.name} maxLength={100}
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
  const [draft, setDraft] = useState(initial)
  const [missingText, setMissingText] = useState(initial.missing.join('，'))
  const [error, setError] = useState('')
  const updateDraft = (patch: Partial<Variable>) => setDraft({ ...draft, ...patch })
  const values = useMemo(() => categories(data, initial).slice(0, 6), [data, initial])
  return <Modal title={initial.name + ' · 变量设置'} close={close}>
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
      <label><TechnicalText text="变量名称" passive /><input required value={draft.name} maxLength={100} onChange={e => updateDraft({ name: e.target.value })} /></label>
      <label><TechnicalText text="变量类型" passive /><select data-tip-options value={draft.type} onChange={e => updateDraft({ type: e.target.value as Variable['type'] })}>
        {Object.entries(types).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <label><TechnicalText text="缺失值代码" passive /><input value={missingText} onChange={event => setMissingText(event.target.value)} placeholder="用逗号分隔多个代码" /></label>
      <div className="form-stack"><h3><TechnicalText text="取值标签" /></h3>
        {values.length > 0 && <p className="muted"><TechnicalText text="原始取值包括" /> {values.join('、')}</p>}
        {draft.codes.map((code, index) => <div key={index} className="code-row">
          <input aria-label={`原始取值 ${index + 1}`} value={code.value} placeholder="取值" onChange={e =>
            updateDraft({ codes: draft.codes.map((item, i) => i === index ? { ...item, value: e.target.value } : item) })} />
          <input aria-label={`取值标签 ${index + 1}`} value={code.label} placeholder="标签" onChange={e =>
            updateDraft({ codes: draft.codes.map((item, i) => i === index ? { ...item, label: e.target.value } : item) })} />
          <button type="button" className="icon-button" aria-label="移除标签" onClick={() =>
            updateDraft({ codes: draft.codes.filter((_, i) => i !== index) })}><Trash2 size={17} /></button>
        </div>)}
        <button type="button" className="button secondary" onClick={() =>
          updateDraft({ codes: [...draft.codes, { value: '', label: '' }] })}><Plus size={16} />添加标签</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary"><TechnicalText text="保存变量" passive /></button>
    </form>
  </Modal>
}

export function NeedsData({ openData }: { openData: () => void }) {
  return <Empty title="请先导入数据" icon={<FileSpreadsheet size={29} />} action={
    <button className="button primary" onClick={openData}>转到数据页</button>
  } />
}

export function SamplePage({ data, rules, saveRules, makeId, openData }: {
  data: Dataset | null; rules: Rule[]; saveRules: (rules: Rule[]) => void; makeId: () => string; openData: () => void
}) {
  const [editing, setEditing] = useState<Rule>()
  const [excluded, setExcluded] = useState(false)
  const sample = useMemo(() => data && sampleRecords(data, rules), [data, rules])
  if (!data || !sample) return <><PageHeading title="样本" /><NeedsData openData={openData} /></>
  const reasons = new Map(sample.steps.flatMap(step => step.excluded.map(row => [row, ruleName(data, step.rule)] as const)))
  return <>
    <PageHeading title="样本" actions={<button className="button primary" onClick={() =>
      setEditing({ id: makeId(), variable: data.variables.find(v => v.type === 'category')?.id ?? data.variables[0].id, operator: 'is', value: '' })}>
      <Plus size={17} /><TechnicalText text="添加筛选条件" passive /></button>}><TechnicalText text="按顺序应用筛选条件，记录纳入与排除情况。" /></PageHeading>
    <Metrics items={[
      { label: '原始记录', value: data.records.length },
      { label: '纳入样本', value: sample.included.length },
      { label: '排除记录', value: sample.excluded.length },
    ]} />
    <div className={editing ? 'work-grid' : ''}>
      <div className="section-stack">
        <section className="panel">
          <div className="panel-header"><h2><TechnicalText text="筛选规则" /></h2></div>
          {sample.steps.length ? <ul className="rule-list">{sample.steps.map(step => <li key={step.rule.id}>
            <button className="text-button" onClick={() => setEditing(step.rule)}>{ruleName(data, step.rule)}</button>
            <span className="muted">剩余 {numberText(step.count)} 条</span>
            <button className="icon-button" onClick={() => {
              saveRules(rules.filter(rule => rule.id !== step.rule.id))
              if (editing?.id === step.rule.id) setEditing(undefined)
            }} aria-label={`删除规则 ${ruleName(data, step.rule)}`}><Trash2 size={17} /></button>
          </li>)}</ul> : <p className="panel-body muted">当前纳入全部记录。</p>}
        </section>
        <section className="panel">
          <div className="panel-header wrap"><h2><TechnicalText text="样本记录" /></h2><div className="segmented" aria-label="记录范围">
            <button type="button" aria-pressed={!excluded} onClick={() => setExcluded(false)}>已纳入</button>
            <button type="button" aria-pressed={excluded} onClick={() => setExcluded(true)}>已排除</button>
          </div></div>
          <RecordTable key={String(excluded)} data={data} records={excluded ? sample.excluded : sample.included}
            reasons={excluded ? reasons : undefined} />
        </section>
      </div>
      {editing && <RuleEditor key={editing.id} initial={editing} data={data} close={() => setEditing(undefined)}
        save={rule => { saveRules(rules.some(r => r.id === rule.id) ? rules.map(r => r.id === rule.id ? rule : r) : [...rules, rule]); setEditing(undefined) }} />}
    </div>
  </>
}

function RuleEditor({ initial, data, close, save }: { initial: Rule; data: Dataset; close: () => void; save: (rule: Rule) => void }) {
  const [draft, setDraft] = useState(initial)
  const variable = data.variables.find(v => v.id === draft.variable) ?? data.variables[0]
  const operators: Rule['operator'][] = variable.type === 'number' ? ['is', 'isNot', 'gte', 'lte', 'present'] : ['is', 'isNot', 'present']
  const values = useMemo(() => categories(data, variable), [data, variable])
  return <section className="panel settings">
    <div className="panel-header"><h2>规则设置</h2><button className="icon-button" onClick={close} aria-label="关闭规则设置"><X size={18} /></button></div>
    <form className="panel-body form-stack" onSubmit={event => {
      event.preventDefault()
      if (draft.operator === 'present' || (draft.value.trim() && (variable.type !== 'number' || Number.isFinite(Number(draft.value))))) save(draft)
    }}>
      <label><TechnicalText text="变量" passive /><select value={draft.variable} onChange={e => setDraft({ ...draft, variable: e.target.value, operator: 'is', value: '' })}>
        {data.variables.map(v => <option value={v.id} key={v.id}>{v.name}</option>)}
      </select></label>
      <label>关系<select value={draft.operator} onChange={e => setDraft({ ...draft, operator: e.target.value as Rule['operator'] })}>
        {operators.map(operator => <option value={operator} key={operator}>{operatorNames[operator]}</option>)}
      </select></label>
      {draft.operator !== 'present' && <label>取值{variable.type !== 'number' && values.length <= 200 ?
        <select required value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })}>
          <option value="">请选择取值</option>
          {values.map(value => <option key={value} value={value}>{displayValue(value, variable)}</option>)}
        </select> : <input required value={draft.value} type={variable.type === 'number' ? 'number' : 'text'} step="any"
          onChange={e => setDraft({ ...draft, value: e.target.value })} />}
      </label>}
      <button className="button primary">应用条件</button>
    </form>
  </section>
}
