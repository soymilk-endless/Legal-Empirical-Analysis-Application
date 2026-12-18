import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, TableProperties } from 'lucide-react'
import { useTranslation } from '../interface-language'
import type { Dataset } from '../research'
import { errorMessage } from '../ui'
import { agreement, finalLabel, labeledWorksheet } from './annotation'
import type { Annotation, Labels } from './annotation'
import { fieldValue, textField } from './corpus'
import type { Corpus } from './corpus'
import { FieldSelect, LabMetrics, ratio, StudyActions } from './lab-ui'
import { sourceInfo } from './notebook'
import type { Study } from './notebook'

type Pass = 'first' | 'second' | 'resolved'
const passes = { first: '标注 A', second: '标注 B', resolved: '分歧复核' }

export function AnnotationPage({ corpus, initial, add, dirty }: {
  corpus: Corpus; initial?: Extract<Study, { kind: 'annotation' }>; add: (data: Dataset) => void; dirty: (value: boolean) => void
}) {
  const t = useTranslation()
  const { dataset, rows } = corpus
  const [field, setField] = useState(initial?.field ?? textField(dataset)?.id ?? dataset.variables[0].id)
  const [choices, setChoices] = useState(initial?.choices ?? '')
  const [column, setColumn] = useState(initial?.column ?? '标注结果')
  const [pass, setPass] = useState<Pass>('first')
  const [labels, setLabels] = useState<Labels>(initial?.labels ?? {})
  const [position, setPosition] = useState(0)
  const [error, setError] = useState('')
  const variable = dataset.variables.find(v => v.id === field)!
  const options = [...new Set(choices.split(/[，,、\r\n]/u).map(s => s.trim()).filter(Boolean))]
  const invalid = options.length < 2 || options.length > 20 || options.some(opt => opt.length > 80)
  const stats = useMemo(() => agreement(rows, labels), [rows, labels])
  const active = rows[position]
  const item = labels[active?.row] ?? {}
  const status = (n: number) => labels[n]?.first && labels[n]?.second && labels[n].first !== labels[n].second && !labels[n]?.resolved
  const todo = (n: number) => pass === 'resolved' ? !!status(n) : !labels[n]?.[pass]
  const remaining = rows.reduce((sum, r) => sum + Number(todo(r.row)), 0)
  const used = useMemo(() => [...new Set(Object.values(labels).flatMap(item => [item.first, item.second, item.resolved]).filter(Boolean))], [labels])
  const removed = used.filter(value => value && !options.includes(value))
  function update(patch: Partial<Annotation>) {
    if (!active) return
    setError('')
    dirty(true)
    setLabels({ ...labels, [active.row]: { ...item, ...patch } })
  }
  function nextPending() {
    for (let offset = 1; offset <= rows.length; offset++) {
      const index = (position + offset) % rows.length
      if (todo(rows[index].row)) { setPosition(index); break }
    }
  }
  function build(): Study {
    return {
      kind: 'annotation', title: column.trim() + ' · ' + variable.name, summary: '已标注 ' + stats.ready + ' / ' + rows.length + ' · 待复核 ' + stats.conflicts,
      column, labels, choices, field, origin: sourceInfo(corpus),
      notes: ['文本字段 ' + variable.name, '标签集 ' + choices, '双人标注 ' + stats.paired + ' 条，Cohen κ ' + (stats.kappa?.toFixed(4) ?? '未定义')],
      tables: [{ title: '语料标注', columns: ['来源行', '标注 A', '标注 B', '复核标签', column.trim(), '备注'],
        rows: rows.map(({ row }) => [row, labels[row]?.first ?? '', labels[row]?.second ?? '', labels[row]?.resolved ?? '',
          finalLabel(labels[row]), labels[row]?.note ?? '']) }],
    }
  }
  return <div className="lab-grid">
    <section className="panel">
      <div className="panel-header"><h2>{t('标注设置')}</h2></div>
      <div className="panel-body form-stack">
        <FieldSelect label="展示文本" selected={field} values={dataset.variables} change={id => { setField(id); dirty(true) }} />
        <label>{t('标签列名')}<input maxLength={80} value={column} onChange={e => { setColumn(e.target.value); dirty(true) }} /></label>
        <label>{t('标签集')}<textarea rows={3} value={choices} maxLength={1600} onChange={e => { setChoices(e.target.value); dirty(true) }} /></label>
        <small className={invalid ? 'save-failed' : 'muted'}>{t('用逗号或换行分隔 2 至 20 个标签，每项最多 80 个字符。')}</small>
        {!!removed.length && <p className="notice">{t('已有标注使用了移除的标签。请恢复这些标签或重新标注。')} {removed.join('、')}</p>}
        <details className="lab-help" open>
          <summary>{t('标注与复核规则')}</summary>
          <p>{t('两轮标注互相隐藏选择。仅有一轮时采用该轮标签，意见不同时留空，直至复核。变更原始标注会清除该行复核结论。')}</p>
          <p>{t('Cohen κ 仅按两轮都完成的原始判断计算。若两轮始终给出同一个类别，则 κ 无定义。')}</p>
        </details>
      </div>
    </section>
    <section className="panel">
      <div className="panel-header wrap">
        <h2>{t('逐条编码')}</h2>
        <div className="segmented" role="group" aria-label={t('标注轮次')}>
          {Object.entries(passes).map(([key, title]) => <button type="button" key={key} aria-pressed={key === pass}
            onClick={() => { setPass(key as Pass); setPosition(0) }}>{t(title)}</button>)}
        </div>
      </div>
      <div className="panel-body form-stack">
        <LabMetrics items={[['已定标签', stats.ready + ' / ' + rows.length], ['待复核', stats.conflicts],
          ['双人一致率', stats.observed === null ? '—' : ratio(stats.observed)], ['Cohen κ', stats.kappa?.toFixed(3) ?? '—']]} />
        {active ? <>
          <div className="lab-row-nav">
            <small>{t('来源行')} {active.row} · {position + 1} / {rows.length}</small>
            <div className="actions">
              <button type="button" className="icon-button" aria-label={t('上一条')} disabled={!position} onClick={() => setPosition(position - 1)}><ChevronLeft size={16} /></button>
              <button type="button" className="icon-button" aria-label={t('下一条')} disabled={position >= rows.length - 1} onClick={() => setPosition(position + 1)}><ChevronRight size={16} /></button>
              <button className="text-button" type="button" disabled={!remaining} onClick={nextPending}>{t('下一条待处理')} ({remaining})</button>
            </div>
          </div>
          <div className="lab-text-sample">{fieldValue(active, variable) || t('此行文本为空')}</div>
          {pass === 'resolved' && <p>{t('标注 A')} · {item.first || '—'}　{t('标注 B')} · {item.second || '—'}</p>}
          <div className="actions wrap" role="group" aria-label={t(passes[pass])}>
            {!invalid && options.map(opt => <button className="button secondary" type="button" key={opt}
              aria-pressed={item[pass] === opt} disabled={pass === 'resolved' && (!item.first || !item.second || item.first === item.second)}
              onClick={() => update({ [pass]: opt, ...pass !== 'resolved' ? { resolved: undefined } : {} })}>{opt}</button>)}
            <button type="button" className="text-button" disabled={!item[pass]} onClick={() => update({ [pass]: undefined, resolved: undefined })}>
              {t('清除本轮标签')}</button>
          </div>
          {pass === 'resolved' && <label>{t('复核备注')}<input maxLength={500} value={item.note ?? ''} onChange={event => update({ note: event.target.value })} /></label>}
          <StudyActions build={build} disabled={!column.trim() || invalid} onSaved={() => dirty(false)} />
          <button className="button primary" type="button" disabled={!stats.ready || invalid || !!removed.length || !column.trim()} onClick={() => {
            try { setError(''); add(labeledWorksheet(dataset, rows, labels, column)) } catch (error) { setError(errorMessage(error)) }
          }}><TableProperties size={16} />{t('生成带标签的工作表')}</button>
          <small className="muted">{t('生成副本，保留当前语料全部记录。未完成标注或存在分歧的行会留空。')}</small>
          {error && <p className="error" role="alert">{t(error)}</p>}
        </> : <p>{t('当前语料没有可标注记录。')}</p>}
      </div>
    </section>
  </div>
}
