import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Download, Plus, Trash2, X } from 'lucide-react'
import { NeedsData } from './data-pages'
import { downloadCsv } from './files'
import { useTranslation } from './interface-language'
import {
  availableOperators, categories, compatibleRule, displayValue, makeId, needsRuleValue, numberText,
  operatorNames, ruleName, sampleAuditRows, sampleRecords, type Dataset, type RecordRow, type Rule, worksheetSource,
} from './research'
import { Metrics, PageHeading, RecordTable } from './ui'

export default function SamplePage({ data, rules, saveRules, openData, jump }: {
  data: Dataset | null; rules: Rule[]; saveRules: (rules: Rule[]) => void; openData: () => void; jump: (row: number) => void
}) {
  const t = useTranslation()
  const [editing, setEditing] = useState<Rule>()
  const [excluded, setExcluded] = useState(false)
  const sample = useMemo(() => data && sampleRecords(data, rules), [data, rules])
  const reasons = useMemo(() => {
    if (!excluded || !sample || !data) return
    const names = new Map<RecordRow, string>()
    sample.steps.forEach((step, index) => {
      const reason = (index + 1) + '. ' + ruleName(data, step.rule)
      for (const row of step.excluded) names.set(row, reason)
    })
    return names
  }, [sample, data, excluded])
  if (!data || !sample) return <><PageHeading title={t('样本')} /><NeedsData openData={openData} /></>
  function move(index: number, direction: number) {
    const items = [...rules]
    items.splice(index + direction, 0, ...items.splice(index, 1))
    saveRules(items)
  }
  return <>
    <PageHeading title={t('筛选样本')} compact actions={<>
      <button type="button" className="button secondary" onClick={() => downloadCsv('样本筛选记录.csv', sampleAuditRows(data, sample))}>
        <Download size={16} />{t('导出筛选记录')}</button>
      <button type="button" className="button primary" disabled={!!editing} onClick={() => setEditing({
        id: makeId(), variable: data.variables.find(v => v.type === 'category')?.id ?? data.variables[0].id, operator: 'is', value: '',
      })}><Plus size={17} />{t('添加筛选条件')}</button>
    </>}>{worksheetSource(data)} · {t('每条记录只计入首次排除它的步骤。')}</PageHeading>
    <Metrics items={[
      { label: '原始记录', value: data.records.length },
      { label: '纳入样本', value: sample.included.length },
      { label: '排除记录', value: sample.excluded.length },
    ]} />
    <div className={editing ? 'work-grid sample-grid' : ''}>
      <div className="section-stack">
        <section className="panel">
          <div className="panel-header"><h2>{t('筛选规则')}</h2></div>
          {sample.steps.length ? <ol className="rule-list">{sample.steps.map((step, i) => <li key={step.rule.id}>
            <button className="text-button" disabled={!!editing} onClick={() => setEditing(step.rule)}>{i + 1}. {ruleName(data, step.rule)}</button>
            <span className="muted">{t('排除 {removed} · 剩余 {count}', {
              removed: numberText(step.excluded.length), count: numberText(step.count),
            })}</span>
            <div className="actions">
              {rules.length > 1 && <>
                <button type="button" className="icon-button" disabled={!!editing || !i} aria-label={t('上移第 {n} 条规则', { n: i + 1 })}
                  onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                <button type="button" className="icon-button" disabled={!!editing || i === rules.length - 1} aria-label={t('下移第 {n} 条规则', { n: i + 1 })}
                  onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
              </>}
              <button className="icon-button" disabled={!!editing} onClick={() => saveRules(rules.filter(rule => rule.id !== step.rule.id))}
                aria-label={t('删除规则 {name}', { name: ruleName(data, step.rule) })}><Trash2 size={17} /></button>
            </div>
          </li>)}</ol> : <p className="panel-body muted">{t('当前纳入全部记录。')}</p>}
        </section>
        <section className="panel">
          <div className="panel-header wrap"><h2>{t('样本记录')}</h2><small className="muted">{t('点击来源行号可回查原表。')}</small><div className="segmented" aria-label={t('记录范围')}>
            <button type="button" aria-pressed={!excluded} onClick={() => setExcluded(false)}>{t('已纳入')}</button>
            <button type="button" aria-pressed={excluded} onClick={() => setExcluded(true)}>{t('已排除')}</button>
          </div></div>
          <RecordTable key={String(excluded)} data={data} records={excluded ? sample.excluded : sample.included} reasons={reasons} jump={jump} />
        </section>
      </div>
      {editing && <RuleEditor key={editing.id} initial={editing} data={data} rules={rules} count={sample.included.length} close={() => setEditing(undefined)}
        save={next => { saveRules(next); setEditing(undefined) }} />}
    </div>
  </>
}

function RuleEditor({ initial, data, close, save, rules, count }: {
  initial: Rule; data: Dataset; close: () => void; save: (rules: Rule[]) => void; rules: Rule[]; count: number
}) {
  const t = useTranslation()
  const [draft, setDraft] = useState(initial)
  const variable = data.variables.find(v => v.id === draft.variable) ?? data.variables[0]
  const operators = availableOperators(variable)
  const needsInput = needsRuleValue(draft.operator)
  const exact = draft.operator === 'is' || draft.operator === 'isNot'
  const values = useMemo(() => {
    if (!exact || variable.type === 'number') return
    const options = new Set<string>()
    for (const row of data.records) {
      options.add(String(row.values[variable.id]))
      if (options.size > 200) return
    }
    return categories(data, variable)
  }, [data, variable, exact])
  const preview = useMemo(() => {
    if (!compatibleRule(variable, draft)) return
    const current = needsRuleValue(draft.operator) ? draft : { ...draft, value: '' }
    const exists = rules.some(rule => rule.id === draft.id)
    const next = exists ? rules.map(rule => rule.id === draft.id ? current : rule) : [...rules, current]
    const result = sampleRecords(data, next)
    return { rules: next, count: result.included.length, removed: result.steps.find(s => s.rule.id === draft.id)!.excluded.length }
  }, [data, rules, draft, variable])
  return <section className="panel settings rule-editor">
    <div className="panel-header"><h2>{t('规则设置')}</h2><button className="icon-button" onClick={close} aria-label={t('关闭规则设置')}><X size={18} /></button></div>
    <form className="panel-body form-stack" onSubmit={event => {
      event.preventDefault()
      if (preview) save(preview.rules)
    }}>
      <label>{t('变量')}<select autoFocus value={draft.variable} onChange={e => setDraft({ ...draft, variable: e.target.value, operator: 'is', value: '' })}>
        {data.variables.map(v => <option value={v.id} key={v.id}>{v.name}</option>)}
      </select></label>
      <label>{t('关系')}<select value={draft.operator} onChange={e => {
        const op = e.target.value as Rule['operator']
        setDraft({ ...draft, operator: op, value: needsRuleValue(op) && (variable.type === 'number' || exact === (op === 'is' || op === 'isNot')) ? draft.value : '' })
      }}>
        {operators.map(operator => <option value={operator} key={operator}>{t(operatorNames[operator])}</option>)}
      </select></label>
      {needsInput && <label>{t('取值')}{values?.length ?
        <select required value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })}>
          <option value="">{t('请选择取值')}</option>
          {values.map(value => <option key={value} value={value}>{displayValue(value, variable)}</option>)}
        </select> : <input required value={draft.value} type={variable.type === 'number' ? 'number' : 'text'} step="any"
          onChange={e => setDraft({ ...draft, value: e.target.value })} />}
      </label>}
      {draft.operator === 'missing' && <p className="muted">{t('包括空单元格和变量字典中的缺失值代码。')}</p>}
      {draft.operator === 'invalid' && <p className="muted">{t('仅纳入非空、未标为缺失且无法用作数值的记录。')}</p>}
      {(draft.operator === 'contains' || draft.operator === 'excludes') && <p className="muted">{t('按原始文本匹配，忽略英文字母大小写。')}</p>}
      {preview && <p role="status" className={preview.count ? 'notice' : 'error'}>{t('本步排除 {removed} 条，最终纳入 {count} 条，当前为 {old} 条。',
        { removed: numberText(preview.removed), count: numberText(preview.count), old: numberText(count) })}</p>}
      <button className="button primary" disabled={!preview}>{t('应用条件')}</button>
    </form>
  </section>
}
