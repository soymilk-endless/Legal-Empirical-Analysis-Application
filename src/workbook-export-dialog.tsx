import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, Search } from 'lucide-react'
import { downloadFile } from './files'
import { useTranslation } from './interface-language'
import { projectWorksheets, worksheetName } from './project-worksheets'
import { numberText, sampleRecords, type Project, type Variable } from './research'
import { errorMessage, Modal } from './ui'
import { variableTypes } from './variable-dictionary'
import { workbookMime, workbookNames } from './xlsx-workbook'
import { buildWorkbook, sheetForExport, workbookFilename } from './workbook-export'
import './workbook-export.css'

export default function WorkbookExportDialog({ project, close }: { project: Project; close: () => void }) {
  const t = useTranslation()
  const active = project.dataset!.id
  const [selected, setSelected] = useState(new Set([active]))
  const [columns, setColumns] = useState(new Map<string, Set<string>>())
  const [editing, setEditing] = useState<string>()
  const [minimal, setMinimal] = useState(false)
  const [sample, setSample] = useState(true)
  const [issue, setIssue] = useState('')
  const [busy, setBusy] = useState(false)
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  const rows = useMemo(() => projectWorksheets(project).map(({ dataset, rules }, i) => ({
    data: dataset, name: worksheetName(dataset, i), rules: rules.length,
    included: sampleRecords(dataset, rules).included,
  })), [project])
  const filtered = sample && rows.some(r => r.rules && selected.has(r.data.id))
  const items = rows.filter(row => selected.has(row.data.id))
  const titles = workbookNames(items.map(item => item.name))
  const names = new Map(items.map((item, i) => [item.data.id, titles[i]]))
  const empty = items.some(item => !(sample ? item.included : item.data.records).length)
  const noColumns = items.some(({ data }) => columns.get(data.id)?.size === 0 || !data.variables.length)
  const size = items.reduce((total, item) => total + (sample ? item.included : item.data.records).length, 0)
  const disabled = busy || !items.length || empty || noColumns

  function stop() {
    job.current?.abort()
    if (!busy) close()
  }
  async function download() {
    if (disabled) return
    const control = new AbortController()
    job.current = control
    setBusy(true)
    setIssue('')
    try {
      const sheets = items.map(r => sheetForExport(r.data, r.name, filtered && r.rules ? r.included : undefined,
        { fields: columns.get(r.data.id), minimal }))
      const bytes = await buildWorkbook(sheets, control.signal)
      if (control.signal.aborted) return
      const base = workbookFilename(sheets.length > 1 ? project.name : sheets[0].name, sheets.some(s => s.synthetic))
      downloadFile(base + (filtered ? '-样本' : '-工作表') + '.xlsx', [bytes], workbookMime)
      close()
    } catch (error) {
      if (!control.signal.aborted) setIssue(errorMessage(error))
    } finally {
      job.current = null
      setBusy(false)
    }
  }

  return <Modal title={t('选表导出 Excel')} className="result-export workbook-export" close={stop}>
    <fieldset className="dialog-body form-stack" disabled={busy}>
      <div className="actions wrap">
        <h3 aria-live="polite">{t('已选 {n} 张表 · {rows} 行', { n: items.length, rows: numberText(size) })}</h3>
        {rows.length > 1 && <button type="button" className="text-button" onClick={() => setSelected(
          selected.size === rows.length ? new Set([active]) : new Set(rows.map(r => r.data.id)))}>
          {t(selected.size === rows.length ? '只选当前表' : '全选工作表')}</button>}
      </div>
      <div className="result-options">
        {rows.map(({ data, name, rules, included }) => <div className="export-sheet" key={data.id}>
          <div className="export-sheet-head">
            <label className="checkbox">
              <input type="checkbox" checked={selected.has(data.id)} onChange={event => {
                const next = new Set(selected)
                if (event.target.checked) next.add(data.id)
                else next.delete(data.id)
                setSelected(next)
              }} />
              <span>{data.synthetic ? name.replace(/^模拟数据\s*·\s*/u, '') || name : name}{data.id === active && ' · ' + t('当前表')}{data.synthetic && <span className="pill">{t('模拟数据')}</span>}
                <small>{t('导出 {n} / {total} 行', { n: numberText(sample ? included.length : data.records.length),
                  total: numberText(data.records.length) })} · {data.unit} · {t('{n} 条样本规则', { n: rules })}</small>
                {names.has(data.id) && names.get(data.id) !== name && <small>{t('Excel 表名为「{name}」', { name: names.get(data.id)! })}</small>}
              </span>
            </label>
            {selected.has(data.id) && <button type="button" className="text-button" aria-expanded={editing === data.id}
              aria-label={t('选择「{name}」的导出列', { name })} onClick={() => setEditing(editing === data.id ? undefined : data.id)}>
              {t('选列 {n}/{total}', { n: columns.get(data.id)?.size ?? data.variables.length, total: data.variables.length })}
              <ChevronDown size={15} />
            </button>}
          </div>
          {selected.has(data.id) && editing === data.id && <ColumnPicker variables={data.variables} fields={columns.get(data.id)}
            change={next => setColumns(current => new Map(current).set(data.id, next))} />}
        </div>)}
      </div>
      {rows.some(row => row.rules) && <label className="checkbox"><input type="checkbox" checked={sample}
        onChange={e => setSample(e.target.checked)} />{t('逐表应用样本规则，只导出入选记录')}</label>}
      <label className="checkbox"><input type="checkbox" checked={minimal}
        onChange={e => setMinimal(e.target.checked)} />{t('变量字典省略原列名和取值标签，保留类型与缺失代码')}</label>
      <small className="muted">{t('默认导出全部列，包括隐藏列。用“选列”排除无需分享的字段。另请核对表名、剩余列和缺失代码中的敏感信息。')}</small>
      {noColumns && <p role="alert" className="notice">{t('每张选中的工作表至少需要一列。')}</p>}
      {empty && <p className="notice">{t('选中的表有一张没有可导出记录。请调整样本范围或取消勾选该表。')}</p>}
      {busy && <p role="status">{t('正在生成 Excel…')}</p>}
      {issue && <p role="alert" className="error">{t(issue)}</p>}
    </fieldset>
    <footer className="dialog-actions wrap">
      <button type="button" className="button secondary" onClick={stop}>{t(busy ? '停止导出' : '取消')}</button>
      <button type="button" className="button primary" disabled={disabled} onClick={() => void download()}>
        <Download size={16} />{t('导出 Excel')}</button>
    </footer>
  </Modal>
}

function ColumnPicker({ variables, fields, change }: {
  variables: Variable[]; fields?: Set<string>; change: (next: Set<string>) => void
}) {
  const t = useTranslation()
  const [query, setQuery] = useState('')
  const words = query.normalize('NFKC').toLowerCase().trim().split(/\s+/u)
  const matches = variables.filter(v => {
    const content = [v.name, v.sourceName, t(variableTypes[v.type])].join(' ').normalize('NFKC').toLowerCase()
    return words.every(word => content.includes(word))
  })
  const ids = fields ?? new Set(variables.map(v => v.id))
  function toggle(list: Variable[], checked: boolean) {
    const next = new Set(ids)
    for (const item of list) {
      if (checked) next.add(item.id)
      else next.delete(item.id)
    }
    change(next)
  }
  return <div className="export-columns">
    <div className="actions wrap">
      <label className="search"><Search size={15} /><input type="search" value={query} aria-label={t('查找导出列')}
        placeholder={t('列名或类型')} onChange={e => setQuery(e.target.value)} /></label>
      <button type="button" className="text-button" disabled={!matches.length} onClick={() => toggle(matches, true)}>
        {t(query.trim() ? '全选匹配列' : '全选列')}</button>
      <button type="button" className="text-button" disabled={!matches.length} onClick={() => toggle(matches, false)}>
        {t(query.trim() ? '取消匹配列' : '取消全选')}</button>
      {variables.some(v => v.type === 'identifier') && <button type="button" className="text-button"
        onClick={() => toggle(variables.filter(v => v.type === 'identifier'), false)}>{t('排除编号列')}</button>}
    </div>
    <div className="export-field-list">
      {matches.map(v => <label className="checkbox" key={v.id}>
        <input type="checkbox" checked={ids.has(v.id)} aria-label={v.name} onChange={e => toggle([v], e.target.checked)} />
        <span>{v.name}</span><small>{t(variableTypes[v.type])}</small>
      </label>)}
    </div>
    {!matches.length && <p className="muted" role="status">{t('没有匹配的列')}</p>}
  </div>
}
