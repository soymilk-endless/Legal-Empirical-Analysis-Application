import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Download, Save, Trash2, Upload } from 'lucide-react'
import { downloadCsv, downloadFile } from '../files'
import { useTranslation } from '../interface-language'
import { dateTime, numberText } from '../research'
import type { AnalysisTable, Variable } from '../research'
import { Empty, errorMessage, Modal, Paginated } from '../ui'
import { benchNames, listStudies, readStudy, removeStudy, saveStudy, studyRows } from './notebook'
import type { Bench, Entry, EntryInfo, Study } from './notebook'
import type { Paper } from './protocol'
import { comparisonContext, draftFromRecord, versionDifference } from './paper-version'

export const ResearchProject = createContext('')
export const ratio = (n: number) => (n * 100).toFixed(1) + '%'

export function FieldSelect({ label, values, selected, change, blank }: {
  label: string; values: Variable[]; selected: string; change: (id: string) => void; blank?: string
}) {
  const t = useTranslation()
  return <label>{t(label)}<select value={selected} onChange={event => change(event.target.value)}>
    {blank !== undefined && <option value="">{t(blank)}</option>}
    {values.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
  </select></label>
}

export function FieldChecks({ label, values, selected, change }: {
  label: string; values: Variable[]; selected: string[]; change: (ids: string[]) => void
}) {
  const t = useTranslation()
  return <fieldset className="lab-checks"><legend>{t(label)} · {selected.length}</legend>
    <div>{values.map(v => <label key={v.id} className="checkbox">
      <input type="checkbox" checked={selected.includes(v.id)}
        onChange={event => change(event.target.checked ? [...selected, v.id] : selected.filter(id => id !== v.id))} />
      <span>{v.name}</span>
    </label>)}</div>
    {!values.length && <small>{t('没有可选字段')}</small>}
  </fieldset>
}

export function LabMetrics({ items }: { items: [string, string | number][] }) {
  const t = useTranslation()
  return <dl className="lab-metrics">
    {items.map(([label, value]) => <div key={label}><dt>{t(label)}</dt>
      <dd>{typeof value === 'number' ? numberText(value) : value}</dd></div>)}
  </dl>
}

export function LabTable({ table }: { table: AnalysisTable }) {
  const t = useTranslation()
  function render(start: number, end: number) {
    return <div className="table-scroll" tabIndex={0} role="region" aria-label={t(table.title)}>
      <table><thead><tr>{table.columns.map((col, i) => <th key={i} scope="col">{t(col)}</th>)}</tr></thead>
        <tbody>{table.rows.slice(start, end).map((row, i) => <tr key={start + i}>
          {row.map((value, j) => <td key={j}>{value ?? '—'}</td>)}</tr>)}</tbody>
      </table></div>
  }
  return <section className="lab-table"><h3>{t(table.title)}</h3>
    {table.rows.length > 10 ? <Paginated count={table.rows.length}>{render}</Paginated> : render(0, table.rows.length)}
    {!table.rows.length && <p className="muted">{t('没有符合条件的记录')}</p>}
  </section>
}

function filename(study: Study) {
  return [...study.title.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').trim()].slice(0, 64).join('') || '研究记录'
}

function exportStudy(study: Study, format: 'csv' | 'json') {
  if (format === 'csv') downloadCsv(filename(study) + '.csv', studyRows(study))
  else downloadFile(filename(study) + '.json', [JSON.stringify(study, null, 2)], 'application/json;charset=utf-8')
}

export function StudyActions({ build, disabled = false, onSaved }: { build: () => Study; disabled?: boolean; onSaved?: () => void }) {
  const t = useTranslation()
  const projectId = useContext(ResearchProject)
  const [draft, setDraft] = useState<Study>()
  const [name, setName] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const close = () => { setDraft(undefined); setProblem('') }
  async function save() {
    if (!draft || busy || !name.trim()) return
    setBusy(true)
    try {
      await saveStudy({ ...draft, title: name.trim() }, projectId)
      onSaved?.()
      setSaved(name.trim())
      close()
    } catch (error) { setProblem(errorMessage(error)) }
    finally { setBusy(false) }
  }
  return <>
    <div className="actions wrap lab-study-actions">
      <button type="button" className="button secondary" disabled={disabled} onClick={() => {
        const study = build()
        setName(study.title.slice(0, 100)); setDraft(study)
      }}><Save size={15} />{t('保存研究记录')}</button>
      <button type="button" className="button secondary" disabled={disabled}
        onClick={() => exportStudy(build(), 'csv')}><Download size={15} />{t('导出 CSV')}</button>
      {saved && <small role="status" className="success">{t('上次保存')} · {saved}</small>}
    </div>
    {draft && <Modal title={t('保存研究记录')} close={close} closeDisabled={busy}>
      <form onSubmit={event => { event.preventDefault(); void save() }}>
        <div className="dialog-body form-stack">
          <label>{t('记录名称')}<input autoFocus required maxLength={100} value={name} disabled={busy} onChange={e => setName(e.target.value)} /></label>
          <p>{draft.summary}</p>
          <p className="muted">{t('记录单独保存在本机，删除来源项目后仍可查看。可在研究记录中删除。')}</p>
          <p className="muted">{t(draft.kind === 'contract' ? '保存表单和当前草稿。' : draft.kind === 'search' ? '保存查询、字段、命中片段与相关性判断。' :
            draft.kind === 'annotation' ? '保存来源行、标注和复核备注。' : '保存字段、切分参数、来源行和评估结果。')}</p>
          {problem && <p className="error" role="alert">{t(problem)}</p>}
        </div>
        <footer className="dialog-actions">
          <button type="button" className="button secondary" onClick={close} disabled={busy}>{t('取消')}</button>
          <button className="button primary" disabled={busy || !name.trim()}>{t('保存到本机')}</button>
        </footer>
      </form>
    </Modal>}
  </>
}

function VersionCompare({ selected, entries, current }: { selected: Paper; entries: EntryInfo[]; current: Paper }) {
  const t = useTranslation()
  const [reference, setReference] = useState(() => entries.find(item => item.id === selected.revision?.parentId)?.id ?? '')
  const [diff, setDiff] = useState<{ note: string; table: AnalysisTable }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function compare() {
    setBusy(true); setError('')
    try {
      const item = reference ? await readStudy(reference) : undefined
      const other = item?.kind === 'design' ? item.paper : current
      setDiff({ table: versionDifference(other, selected), note: comparisonContext(other, selected) })
    } catch (issue) { setError(errorMessage(issue)) }
    finally { setBusy(false) }
  }
  return <section className="lab-compare form-stack">
    <div className="lab-library-fields">
      <label>{t('参照版本')}<select value={reference} disabled={busy} onChange={e => {
        setReference(e.target.value); setDiff(undefined); setError('')
      }}>
        <option value="">{t('当前编辑中的方案')} · {current.plan.title}</option>
        {entries.map(item => <option value={item.id} key={item.id}>{item.title} · {dateTime(item.createdAt)}</option>)}
      </select></label>
      <button type="button" className="button secondary" disabled={busy} onClick={() => void compare()}>{t('比较方案')}</button>
    </div>
    {error && <p className="error" role="alert">{t(error)}</p>}
    {diff && <>
      <p className="notice" role="status">{t(diff.note)}</p>
      {diff.table.rows.length ? <LabTable table={diff.table} /> : <p className="muted">{t('所比较的方案字段一致。')}</p>}
    </>}
  </section>
}

export function StudyArchive({ initialId, close, restore }: {
  initialId?: string; close: () => void; restore: (entry: Entry) => Promise<void>
}) {
  return <StudyLibrary initialId={initialId} close={close} restore={restore} />
}

export function StudyLibrary({ close, restore, current, importDraft, initialId }: {
  initialId?: string; close: () => void; restore?: (item: Entry) => Promise<void>; current?: Paper; importDraft?: (paper: Paper) => void
}) {
  const t = useTranslation()
  const projectId = useContext(ResearchProject)
  const fileInput = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<Paper>()
  const [entries, setEntries] = useState<EntryInfo[]>()
  const [selected, setSelected] = useState<Entry>()
  const [kind, setKind] = useState<Bench | ''>('')
  const [removing, setRemoving] = useState<EntryInfo>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let active = true
    void listStudies(projectId).then(async items => {
      const entry = initialId && items.some(item => item.id === initialId) ? await readStudy(initialId).catch(error => {
        if (active) setProblem(errorMessage(error))
      }) : undefined
      if (active) { setEntries(items); setSelected(entry || undefined) }
    }, error => { if (active) { setEntries([]); setProblem(errorMessage(error)) } })
    return () => { active = false }
  }, [initialId, projectId])
  async function act(action: () => Promise<void>) {
    if (busy) return
    setBusy(true); setProblem('')
    try { await action() } catch (error) { setProblem(errorMessage(error)) } finally { setBusy(false) }
  }
  const needle = query.trim().toLowerCase()
  const filtered = entries?.filter(item => (!kind || kind === item.kind) && [item.title, item.summary].join(' ').toLowerCase().includes(needle))
  async function read(file: File) {
    if (file.size > 32_000_000) throw new Error('论文 JSON 超出 32 MB 的导入上限。')
    setDraft(draftFromRecord(await file.text()))
  }
  return <Modal title={t('研究记录')} close={close} closeDisabled={busy} className="lab-library">
    <div className="dialog-body form-stack">
      {selected ? <>
        <div className="actions wrap">
          <button className="text-button" disabled={busy} onClick={() => { setSelected(undefined); setProblem('') }}>
            <ArrowLeft size={15} />{t('所有记录')}</button>
          <small className="muted">{t(benchNames[selected.kind])} · {dateTime(selected.createdAt)}</small>
        </div>
        <h3>{selected.title}</h3><p>{selected.summary}</p>
        {'origin' in selected && <p className="muted">{selected.origin.projectName} · {selected.origin.source} ·
          {t('工作表版本')} {selected.origin.revision} · {selected.origin.filters.join(' / ') || t('全部记录')}</p>}
        <div className="actions wrap">
          {restore && selected.projectId && <button className="button primary" disabled={busy} onClick={() => void act(() => restore(selected))}>
            <ArrowUpRight size={15} />{t(selected.kind === 'design' ? '打开论文方案' : selected.kind === 'contract' ? '载入草稿' : selected.kind === 'annotation' ? '继续标注' : '复用实验设置')}</button>}
          <button className="button secondary" onClick={() => exportStudy(selected, 'csv')}>{t('导出 CSV')}</button>
          <button className="button secondary" onClick={() => exportStudy(selected, 'json')}>{t('导出 JSON')}</button>
        </div>
        {problem && <p className="error" role="alert">{t(problem)}</p>}
        <small className="muted">{t('JSON 包含本机研究记录的完整内容。分享前请核对配对数据、备注和原文片段。')}</small>
        {current && selected.kind === 'design' && <VersionCompare selected={selected.paper} current={current}
          entries={entries?.filter(item => item.kind === 'design' && item.id !== selected.id) ?? []} />}
        {selected.notes.map((note, index) => <small key={index}>{note}</small>)}
        {selected.kind === 'contract' && <div className="lab-long-text">{selected.draft}</div>}
        {selected.kind === 'design' && <div className="lab-long-text">{selected.document}</div>}
        {selected.tables.map((table, i) => <LabTable key={i} table={table} />)}
      </> : <>
        <div className="lab-library-fields">
          <label>{t('查找记录')}<input type="search" placeholder={t('题目或摘要')} value={query} onChange={e => setQuery(e.target.value)} /></label>
          <label>{t('按工作台筛选')}<select value={kind} onChange={event => setKind(event.target.value as Bench | '')}>
            <option value="">{t('所有记录')}</option>
            {Object.entries(benchNames).map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
          </select></label>
          {importDraft && <button type="button" className="button secondary" disabled={busy} onClick={() => fileInput.current?.click()}>
            <Upload size={15} />{t('导入论文 JSON')}</button>}
          <input type="file" hidden accept=".json,application/json" ref={fileInput} onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void act(() => read(file))
          }} />
        </div>
        {problem && <p className="error" role="alert">{t(problem)}</p>}
        {!filtered ? <p role="status">{t('正在读取记录…')}</p> : !filtered.length ?
          <Empty title={t(kind || needle ? '没有符合条件的记录' : '暂无研究记录')}>
            {t(kind || needle ? '修改筛选条件或清除搜索词。' : '在工作台保存实验后，可在这里查看和复用。')}</Empty> :
          <Paginated key={kind + needle} count={filtered.length}>{(start, end) => filtered.slice(start, end).map(item =>
            <div className="lab-history-item" key={item.id}>
              <button className="text-button" disabled={busy} onClick={() => void act(async () => setSelected(await readStudy(item.id)))}>
                <strong>{item.title}</strong><small>{t(benchNames[item.kind])} · {dateTime(item.createdAt)}</small>
                <span>{item.summary}</span>
              </button>
              <button className="icon-button" disabled={busy} onClick={() => setRemoving(item)} aria-label={t('删除记录 {name}', { name: item.title })}>
                <Trash2 size={15} /></button>
            </div>)}</Paginated>}
      </>}
    </div>
    {draft && importDraft && <Modal title={t('作为复核草稿导入')} close={() => setDraft(undefined)}>
      <div className="dialog-body form-stack">
        <h3>{draft.plan.title}</h3><p>{draft.plan.question}</p>
        <p className="notice">{t('新建独立草稿，保留设计、文献条目、开发记录和配对表。需重新核读文献、确认开发记录并计算结果。')}</p>
        <p className="muted">{t('不沿用旧的锁定时间、审计结论、模型评审或项目关联。当前方案保持打开。')}</p>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => setDraft(undefined)}>{t('取消')}</button>
        <button type="button" className="button primary" onClick={() => importDraft(draft)}>{t('打开复核草稿')}</button>
      </footer>
    </Modal>}
    {removing && <Modal title={t('删除研究记录')} close={() => setRemoving(undefined)} closeDisabled={busy}>
      <p className="dialog-body">{t('确认删除「{name}」的本机记录？', { name: removing.title })}</p>
      <footer className="dialog-actions">
        <button className="button secondary" disabled={busy} onClick={() => setRemoving(undefined)}>{t('取消')}</button>
        <button className="button danger" disabled={busy} onClick={() => void act(async () => {
          const id = removing.id
          setRemoving(undefined)
          await removeStudy(id); setEntries(items => items?.filter(item => item.id !== id))
        })}>{t('确认删除')}</button>
      </footer>
    </Modal>}
  </Modal>
}
