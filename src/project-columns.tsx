import { useMemo, useState } from 'react'
import { ArrowUpRight, Check, ChevronRight, Link2, RotateCcw } from 'lucide-react'
import { useTranslation } from './interface-language'
import { type ColumnChoices, type Profile, profilePath, resolveColumns, saveColumnChoices, suggestedSettings } from './project-profile'
import { completeCaseCount, methodName, numberText, type Dataset, type Project, type RecordRow } from './research'
import { Modal } from './ui'
import { variableTypes } from './variable-dictionary'
import type { AnalysisLink } from './design-workspace'

export type SheetContext = {
  names: string[]; index: number; sample: RecordRow[]; activate: (index: number) => void
}

function ColumnDialog({ data, topic, sheet, close, save }: {
  data: Dataset; topic: Profile; sheet: string; close: () => void; save: (next: Dataset) => void
}) {
  const t = useTranslation()
  const [edited, setEdited] = useState<ColumnChoices | 'auto'>()
  const selections = edited === 'auto' ? {} : edited
  const rows = resolveColumns(data, topic, t, selections)
  const picked = Object.fromEntries(rows.map(({ field, variable }) => [field.name, variable?.id ?? null]))
  const used = new Set(Object.values(picked))
  const options = useMemo(() => {
    const items = data.variables.map((variable, index) => ({ variable, index }))
    return {
      number: items.filter(item => item.variable.type === 'number'),
      category: items.filter(item => item.variable.type === 'category'),
      identifier: items.filter(item => item.variable.type === 'identifier'),
    }
  }, [data.variables])
  return <Modal title={t('对应研究字段')} className="column-dialog" close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      save(saveColumnChoices(data, topic, edited === 'auto' ? undefined : picked))
      close()
    }}>
      <div className="dialog-body">
        <h3>{profilePath(topic.id, t)} · {sheet}</h3>
        <p className="muted">{t('对应关系只用于当前大类和工作表，保留原列名与数据。')}</p>
        <div className="column-list">
          {rows.map(({ field, variable, wrongType }) => {
            const choices = options[field.type]
            return <label key={field.name}>
              <span>{t(field.name)}<small>{t(variableTypes[field.type])}</small></span>
              <select aria-label={t(field.name)} value={variable?.id ?? ''} disabled={!choices.length}
                onChange={event => setEdited({ ...picked, [field.name]: event.target.value || null })}>
                <option value="">{t(!choices.length ? '没有同类型列' : wrongType ? '类型不符，请重新选择' : '暂不对应')}</option>
                {choices.map(({ variable: item, index }) =>
                  <option key={item.id} value={item.id} disabled={used.has(item.id) && item.id !== variable?.id}>
                    {t('第 {n} 列', { n: index + 1 }) + ' · ' + item.name}
                  </option>)}
              </select>
            </label>
          })}
        </div>
        <div className="column-helpers">
          <button type="button" className="text-button" onClick={() => setEdited('auto')}><RotateCcw size={14} />{t('恢复自动匹配')}</button>
          <span role="status">{t('已对应 {n} / {total}', { n: rows.filter(row => row.variable).length, total: rows.length })}</span>
        </div>
        <p className="muted">{t('同一列只用一次。缺少对应类型时可在变量视图调整。')}</p>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button type="submit" className="button primary">{t('保存对应关系')}</button>
      </div>
    </form>
  </Modal>
}

export function ProjectColumns({ project, topic, model, save, sheet }: {
  project: Project; topic: Profile; model: AnalysisLink; save: (next: Project) => void; sheet: SheetContext
}) {
  const t = useTranslation()
  const [editing, setEditing] = useState(false)
  const data = project.dataset!
  const rows = useMemo(() => resolveColumns(data, topic, t), [data, topic, t])
  const recommendations = useMemo(() => topic.analyses.map(advice => {
    const [method, ...names] = advice
    const matched = suggestedSettings(data, advice, t, topic.id)
    const columns = names.map(name => rows.find(r => r.field.name === name)?.variable)
    const fields = columns.filter(v => v !== undefined)
    const missing = names.filter((_, index) => !columns[index])
    const count = matched ? completeCaseCount(sheet.sample, fields) : undefined
    return { method, advice, count, names: fields.map(v => v.name), missing }
  }), [data, topic, t, rows, sheet.sample])
  const assigned = rows.filter(row => row.variable).length
  return <>
    <div className="column-source">
      {sheet.names.length > 1 ? <select aria-label={t('分析工作表')} value={sheet.index}
        onChange={event => sheet.activate(Number(event.target.value))}>
        {sheet.names.map((name, i) => <option key={i} value={i}>{i + 1} · {name}</option>)}
      </select> : <strong title={sheet.names[0]}>{sheet.names[0]}</strong>}
      <button type="button" className="text-button" onClick={() => setEditing(true)}><Link2 size={14} />{t('对应字段')}</button>
    </div>
    <div className="column-info">
      <span>{t('已对应 {n} / {total}', { n: assigned, total: rows.length })}</span>
      <span>{t('纳入样本')} {numberText(sheet.sample.length)} / {numberText(data.records.length)}</span>
    </div>
    <div className="design-methods">
      {recommendations.map(({ method, advice, count, names, missing }) =>
        <button key={method} type="button" onClick={() => model(method, advice)}>
          <span><strong>{t(methodName(method))}</strong>
            {count !== undefined ? <>
              <small>{names.join(' · ')}</small>
              <small className="method-count" data-empty={!count}>
                {!!count && <Check size={13} />}{t('完整记录 {n} / {total}', { n: numberText(count), total: numberText(sheet.sample.length) })}
              </small>
            </> : <small>{missing.length ? t('待对应 {fields}', { fields: missing.map(name => t(name)).join(' · ') }) :
              t('打开后核对变量')}</small>}
          </span>{count !== undefined ? <ArrowUpRight size={16} /> : <ChevronRight size={16} />}
        </button>)}
    </div>
    {editing && <ColumnDialog data={data} sheet={sheet.names[sheet.index]} topic={topic} close={() => setEditing(false)}
      save={dataset => save({ ...project, dataset })} />}
  </>
}
