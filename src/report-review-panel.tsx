import { useTranslation } from './interface-language'
import { useState } from 'react'
import { FilePenLine } from 'lucide-react'
import { describeTreatment, treatmentLabels } from './report-data-review'
import type { inspectReportData, Treatment, TreatmentEffect } from './report-data-review'
import { numberText } from './research'
import { Metrics, Paginated } from './ui'

export function ReportReviewPanel({ review, advice, issue, checking, choices, setChoice, confirm, confirmed, disabled, openData }: {
  review: ReturnType<typeof inspectReportData>; advice?: string; issue?: string; checking: boolean
  choices: Record<string, Treatment>; setChoice: (id: string, method: Treatment) => void
  confirm: () => void; confirmed?: TreatmentEffect[]; disabled: boolean; openData: () => void
}) {
  const t = useTranslation()
  const [showAll, setShowAll] = useState(false)
  const affected = review.fields.filter(field => field.blank + field.missingCode + field.invalid > 0)
  const fields = showAll ? review.fields : affected
  return <div className="report-data-review form-stack">
    <Metrics items={[
      { label: '筛选后记录', value: review.counts.rows },
      { label: '含缺失或无效值的记录', value: review.counts.incompleteRows },
      { label: '无效数值', value: review.counts.invalidNumeric },
      { label: '可能重复的记录', value: review.counts.duplicateRows, note: review.duplicateBasis },
    ]} />
    {checking && <p className="muted" role="status">{t('AI 正在审视数据完整性…')}</p>}
    {advice && <div className="report-data-advice"><h4>{t('AI 数据检查建议')}</h4><p>{advice}</p></div>}
    {issue && <p className="notice" role="status">{issue}</p>}
    <div className="actions wrap">
      <button type="button" className="button secondary" disabled={disabled || checking} onClick={openData}>
        <FilePenLine size={16} />{t('去工作表补录已核实的值')}
      </button>
      <label className="checkbox"><input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} />{t('显示全部变量')}</label>
    </div>
    {!affected.length && <p className="muted">{t('当前样本的变量没有缺失或无效值。')}</p>}
    {!!fields.length && <>
      {!!affected.length && <p className="muted">{t('填补仅用于本次分析。均值、中位数和众数来自当前有效样本。填补方法及处理数量会写入报告。')}</p>}
      <Paginated count={fields.length}>{(start, end) => <div className="table-scroll report-review-fields" role="region" aria-label={t('变量完整性检查')} tabIndex={0}>
        <table>
          <thead><tr><th scope="col">{t('变量')}</th><th scope="col">{t('有效')}</th><th scope="col">{t('空白')}</th><th scope="col">{t('缺失代码')}</th>
            <th scope="col">{t('无效值')}</th><th scope="col">{t('本次处理方式')}</th></tr></thead>
          <tbody>{fields.slice(start, end).map(field => <tr key={field.id}>
            <th scope="row">{field.name}</th><td>{numberText(field.valid)}</td><td>{numberText(field.blank)}</td>
            <td>{numberText(field.missingCode)}</td><td>{numberText(field.invalid)}</td>
            <td>{field.options.length > 1
              ? <select aria-label={field.name + '的缺失处理'} disabled={disabled || checking} value={choices[field.id] ?? 'keep'}
                onChange={event => setChoice(field.id, event.target.value as Treatment)}>
                {field.options.map(method => <option key={method} value={method}>{treatmentLabels[method]}</option>)}
              </select>
              : field.blank + field.missingCode + field.invalid > 0 ? t('保留缺失，可核实后补录') : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}</Paginated>
    </>}
    <div className="actions wrap">
      <button type="button" className="button primary" disabled={checking || disabled || !!confirmed} onClick={confirm}>{t('确认数据处理')}</button>
      {confirmed && <span className="success" role="status">{t('数据处理已确认')}</span>}
    </div>
    {!!confirmed?.length && <ul className="analysis-notes">{confirmed.map(effect => <li key={effect.field}>{describeTreatment(effect)}</li>)}</ul>}
  </div>
}
