import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from './interface-language'
import { applyEntry, needsEntryCopy, pasteRecords, pastedRows, repeatedIds, type EntryMode, type Field } from './manual-worksheet'
import { profileOf } from './project-profile'
import { projectWorksheets, worksheetName } from './project-worksheets'
import { numberText, type Project } from './research'
import { parseClipboard } from './text-table'
import { workerTask } from './worker-task'
import { errorMessage, Modal } from './ui'
import { variableTypes } from './variable-dictionary'
import './manual-worksheet.css'

const titles = { 'new-sheet': '手工建表', 'add-rows': '追加记录', 'add-field': '添加变量' }
const defaults: Field[] = [{ name: '案号', type: 'identifier' }, { name: '案由', type: 'category' }, { name: '裁判年份', type: 'number' }]
const blank = (): Field => ({ name: '', type: 'category' })

const largePasteAt = 64 * 1024

type PasteResult = { text: string; rows: string[][] } | { text: string; issue: string }

function useLargePaste(text: string) {
  const [result, setResult] = useState<PasteResult>()
  const large = text.length >= largePasteAt
  useEffect(() => {
    if (!large) { setResult(undefined); return }
    const abort = new AbortController()
    const handle = window.setTimeout(() => {
      void workerTask<string[][]>(() => new Worker(new URL('./text-table.worker.ts', import.meta.url), { type: 'module' }),
        () => ({ text }), () => parseClipboard(text), abort.signal).then(
        rows => { if (!abort.signal.aborted) setResult({ text, rows }) },
        issue => { if (!abort.signal.aborted) setResult({ text, issue: errorMessage(issue) }) },
      )
    }, 80)
    return () => { clearTimeout(handle); abort.abort() }
  }, [large, text])
  // A previous paste must never enable the submit button for the next input.
  return large ? result?.text === text ? result : 'pending' : undefined
}

function TypeSelect({ field, index, change }: { field: Field; index: number; change: (type: Field['type']) => void }) {
  const t = useTranslation()
  return <select aria-label={t('第 {n} 列类型', { n: index + 1 })} value={field.type}
    onChange={event => change(event.target.value as Field['type'])}>
    {Object.entries(variableTypes).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
  </select>
}

export default function ManualWorksheetDialog({ project, mode, close, apply }: {
  project: Project; mode: EntryMode; close: () => void
  apply: (edit: (current: Project) => ReturnType<typeof applyEntry>, more: boolean) => void
}) {
  const t = useTranslation()
  const create = mode === 'new-sheet'
  const addColumn = mode === 'add-field'
  const source = create ? undefined : project.dataset ?? undefined
  const copy = source && needsEntryCopy(source)
  const [title, setTitle] = useState(() => t('工作表 {n}', { n: projectWorksheets(project).length + 1 }))
  const template = create && profileOf(project.profile) || undefined
  const [unit, setUnit] = useState(t(template?.unit ?? '案件'))
  const [fields, setFields] = useState<Field[]>(() => addColumn ? [blank()] : source?.variables ?? (template?.fields ?? defaults).map(v => ({ ...v, name: t(v.name) })))
  const [values, setValues] = useState<string[]>(() => fields.map(() => ''))
  const [pasting, setPasting] = useState(false)
  const [text, setText] = useState('')
  const [header, setHeader] = useState(true)
  const [types, setTypes] = useState<Record<number, Field['type']>>({})
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const pasteTarget = useRef<HTMLTextAreaElement>(null)
  const compactPaste = text.length >= largePasteAt
  const largePaste = useLargePaste(pasting ? text : '')
  const parsed = useMemo(() => {
    if (!pasting || largePaste === 'pending' || !text.trim()) return {}
    if (largePaste && 'issue' in largePaste) return { issue: largePaste.issue }
    try {
      return { draft: largePaste ? pastedRows(largePaste.rows, source, header, t) : pasteRecords(text, source, header, t) }
    } catch (problem) { return { issue: errorMessage(problem) } }
  }, [pasting, text, source, header, t, largePaste])
  const draft = useMemo(() => !pasting ? { fields, rows: [values] } : parsed.draft && {
    fields: parsed.draft.fields.map((field, i) => types[i] ? { ...field, type: types[i] } : field),
    rows: parsed.draft.rows,
  }, [pasting, parsed, types, fields, values])
  const duplicates = useMemo(() => draft && !addColumn ? repeatedIds(source, draft.fields, draft.rows) : 0, [draft, source, addColumn])
  const valid = addColumn ? !!fields[0].name.trim() : !!draft && draft.rows.some(row => row.some(v => v.trim()))
  function focusFirst() {
    form.current?.querySelector<HTMLInputElement>('[data-entry-start]')?.focus()
  }
  useEffect(focusFirst, [mode, pasting])
  function changeText(content: string) {
    setText(content)
    setTypes({})
    setError('')
    setConfirmation('')
  }
  function intercept(target: HTMLTextAreaElement, content: string | null) {
    if (!content) return false
    const next = target.readOnly ? content :
      target.value.slice(0, target.selectionStart) + content + target.value.slice(target.selectionEnd)
    if (!target.readOnly && next.length < largePasteAt) return false
    changeText(next)
    return true
  }
  useEffect(() => {
    const target = pasteTarget.current
    if (!target) return
    // Some system input methods send bulk text without a paste event.
    function before(event: InputEvent) {
      if (event.cancelable && !event.isComposing && event.data && event.data.length >= largePasteAt &&
        intercept(event.currentTarget as HTMLTextAreaElement, event.data)) event.preventDefault()
    }
    target.addEventListener('beforeinput', before)
    return () => target.removeEventListener('beforeinput', before)
  }, [pasting])
  function editField(index: number, patch: Partial<Field>) {
    setFields(fields.map((v, i) => i === index ? { ...v, ...patch } : v))
  }
  function commit(more: boolean) {
    if (!valid) return
    try {
      apply(current => {
        if (source && (current.dataset?.id !== source.id || current.dataset.revision !== source.revision)) {
          throw new Error('工作表已改变，请重新打开。')
        }
        if (addColumn) return applyEntry(current, { mode, field: fields[0] }, t)
        if (create) return applyEntry(current, { mode, title, unit, draft: draft! }, t)
        return applyEntry(current, { mode, rows: draft!.rows }, t)
      }, more)
      if (more) {
        setValues(values.map(() => ''))
        setError('')
        setConfirmation(t('记录已加入，继续填写下一条。'))
        focusFirst()
      }
    } catch (problem) { setError(errorMessage(problem)) }
  }
  return <Modal title={t(titles[mode])} className={'entry-dialog' + (addColumn ? ' entry-field' : '')} close={close}>
    <form ref={form} onChange={() => { setError(''); setConfirmation('') }}
      onSubmit={event => { event.preventDefault(); commit(false) }}>
      <div className="dialog-body form-stack">
        {create && <div className="entry-meta">
          <label>{t('工作表名称')}<input autoComplete="off" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label>{t('每行代表的单位')}<input maxLength={30} value={unit} onChange={e => setUnit(e.target.value)} /></label>
        </div>}
        {source && <div className="entry-source">
          <strong>{worksheetName(source, project.worksheetIndex ?? 0)}</strong>
          <small>{t('{rows} 行 · {columns} 列', { rows: numberText(source.records.length), columns: source.variables.length })}</small>
          {copy && <p>{t('将在独立副本中录入，保留原工作表和导入备份。')}</p>}
          {!addColumn && (!!source.derivations?.length || !!source.joins?.length || !!source.workbook?.protectedCells.length) &&
            <p>{t('新增记录需自行填写关联值和计算值，公式不会自动重算。')}</p>}
          {!addColumn && !!project.rules.length && <p>{t('沿用当前样本规则，新增记录可能被排除。')}</p>}
          {source.synthetic && <p>{t('本表含模拟数据，新增内容也按模拟数据标记。')}</p>}
        </div>}
        {addColumn ? <>
          <div className="entry-meta">
            <label>{t('变量名称')}<input data-entry-start maxLength={80} value={fields[0].name}
              onChange={e => editField(0, { name: e.target.value })} /></label>
            <label>{t('类型')}<TypeSelect field={fields[0]} index={0} change={type => editField(0, { type })} /></label>
          </div>
          <p className="muted">{t('新列加在表尾，原有记录留空。可在数据视图中粘贴整列值。')}</p>
        </> : <>
          <div className="segmented" role="group" aria-label={t('录入方式')}>
            {[false, true].map(value => <button type="button" key={String(value)} aria-pressed={pasting === value}
              onClick={() => { setPasting(value); setError(''); setConfirmation('') }}>{t(value ? '粘贴表格' : '逐条录入')}</button>)}
          </div>
          {pasting ? <>
            <label>{t('从 Excel 复制单元格后粘贴')}
              <textarea ref={pasteTarget} rows={compactPaste ? 2 : 4} data-entry-start spellCheck={false}
                value={compactPaste ? '' : text} readOnly={compactPaste}
                placeholder={compactPaste ? t('已接收 {n} 个字符，已折叠原文。', { n: numberText(text.length) }) :
                  t(create ? '首行放变量名，每列用制表符分隔。' : '每列用制表符分隔，空白行将跳过。')}
                onPaste={event => {
                  // Skip the native text-area layout of thousands of lines.
                  if (intercept(event.currentTarget, event.clipboardData.getData('text/plain'))) event.preventDefault()
                }}
                onChange={event => changeText(event.target.value)} /></label>
            {compactPaste && <button type="button" className="text-button" onClick={() => {
              changeText('')
              requestAnimationFrame(focusFirst)
            }}>{t('清空并重新粘贴')}</button>}
            {!create && <label className="checkbox"><input type="checkbox" checked={header} onChange={event => setHeader(event.target.checked)} />
              {t('首行是变量名')}</label>}
            <small className="muted">{t(create ? '第一行用作变量名。请核对列类型，纯空白行会跳过。' : header ?
              '按变量名匹配全部列，允许换序，纯空白行会跳过。' : '按以下顺序粘贴全部列，包含隐藏列。纯空白行会跳过。')}</small>
            {!header && source && <p className="entry-order">{source.variables.map(v => v.name).join(' · ')}</p>}
            {largePaste === 'pending' && <p role="status" className="muted">{t('正在解析粘贴内容…')}</p>}
            {parsed.issue && <p role="alert" className="error">{t(parsed.issue)}</p>}
            {draft && <>
              <strong role="status">{t('将录入 {n} 条，预览前 {k} 条', { n: numberText(draft.rows.length), k: Math.min(4, draft.rows.length) })}</strong>
              <div className="table-scroll entry-preview" tabIndex={0} role="region" aria-label={t('粘贴预览')}>
                <table><thead><tr>{draft.fields.map((field, i) => <th key={i} scope="col"><div>{field.name}</div>
                  {create ? <TypeSelect field={field} index={i} change={type => setTypes({ ...types, [i]: type })} /> :
                    <small className="muted">{t(variableTypes[field.type])}</small>}</th>)}</tr></thead>
                  <tbody>{draft.rows.slice(0, 4).map((row, r) => <tr key={r}>{row.map((cell, c) =>
                    <td key={c} title={cell}>{cell.trim() || '—'}</td>)}</tr>)}</tbody></table>
              </div>
            </>}
          </> : <>
            <div className={'entry-list' + (create ? ' entry-create' : '')}>
              <div className="entry-line entry-head" aria-hidden="true"><span>{t('变量名称')}</span><span>{t('类型')}</span>
                <span>{t(create ? '第一条记录' : '本条取值')}</span></div>
              {fields.map((field, i) => <div key={i} className="entry-line">
                {create ? <>
                  <input aria-label={t('第 {n} 列名称', { n: i + 1 })} maxLength={80} value={field.name}
                    onChange={e => editField(i, { name: e.target.value })} />
                  <TypeSelect field={field} index={i} change={type => editField(i, { type })} />
                </> : <><strong>{field.name}</strong><small className="muted">{t(variableTypes[field.type])}</small></>}
                <input className="entry-value" data-entry-start={i === 0 || undefined} autoComplete="off"
                  aria-label={t('第 {n} 列取值', { n: i + 1 }) + ' · ' + field.name} value={values[i]}
                  placeholder={t(field.type === 'number' ? '输入数值' : field.type === 'identifier' ? '保留前导零' : '输入原始值')}
                  onChange={event => setValues(values.map((v, j) => i === j ? event.target.value : v))} />
                {create && <button type="button" className="icon-button" disabled={fields.length === 1}
                  aria-label={t('移除第 {n} 列', { n: i + 1 })} onClick={() => {
                    setFields(fields.filter((_, j) => j !== i))
                    setValues(values.filter((_, j) => j !== i))
                    setError('')
                  }}><Trash2 size={15} /></button>}
              </div>)}
            </div>
            {create && <button type="button" className="text-button" disabled={fields.length >= 100} onClick={() => {
              setFields([...fields, blank()])
              setValues([...values, ''])
              setError('')
              requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('.entry-line:last-child input')?.focus())
            }}><Plus size={15} />{t('增加一列')}</button>}
            <small className="muted">{t('空白记为缺失。每条记录至少填写一项。')}</small>
          </>}
          {duplicates > 0 && <p role="status" className="notice">{t('有 {n} 条记录的编号重复，提交后将全部保留。', { n: duplicates })}</p>}
        </>}
      </div>
      {error && <p role="alert" className="error">{t(error)}</p>}
      {confirmation && <p role="status" className="success">{confirmation}</p>}
      <footer className="dialog-actions wrap">
        <button type="button" className="button secondary" onClick={close}>{t(confirmation ? '完成' : '取消')}</button>
        {!pasting && !addColumn && <button type="button" className="button secondary" disabled={!valid}
          onClick={() => commit(true)}>{t('保存并继续')}</button>}
        <button type="submit" className="button primary" disabled={!valid}>
          <Check size={16} />{t(create ? '创建工作表' : copy ? '在副本中添加' : titles[mode])}</button>
      </footer>
    </form>
  </Modal>
}
