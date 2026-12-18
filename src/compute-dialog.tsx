import { useMemo, useState } from 'react'
import { Download, Plus } from 'lucide-react'
import { checkFieldName, computedWorksheet, eligibleInputs, initialCalculation, isIndicator, isUnary,
  operations, previewCalculation, type Calculation, type Operation } from './compute-variable'
import { downloadCsv } from './files'
import { useTranslation } from './interface-language'
import { numberText, type Dataset } from './research'
import { errorMessage, Modal } from './ui'

export default function ComputeDialog({ data, close, apply }: {
  data: Dataset; close: () => void; apply: (sheet: Dataset) => void
}) {
  const t = useTranslation()
  const [spec, setSpec] = useState(() => initialCalculation(data))
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const { op } = spec
  const indicator = isIndicator(op), unary = isUnary(op), dates = op === 'days'
  const columns = eligibleInputs(data, op)
  const options = columns.map(column => <option value={column.id} key={column.id}>{column.name}</option>)
  const preview = useMemo(() => {
    try { return { output: previewCalculation(data, spec) } } catch (problem) { return { error: errorMessage(problem) } }
  }, [data, spec])
  const outcome = preview.output
  const nameIssue = checkFieldName(data, name)
  function change(patch: Partial<Calculation>) {
    setSpec({ ...spec, ...patch })
    setError('')
  }
  return <Modal title={t('计算变量')} close={close} className="compute-dialog">
    <form onSubmit={event => {
      event.preventDefault()
      try { apply(computedWorksheet(data, name, spec)) } catch (issue) { setError(errorMessage(issue)) }
    }}>
      <div className="dialog-body form-stack">
        <p className="muted">{t('对全部来源行生成一张独立工作表，沿用当前筛选规则。原表和 Excel 保持不变，后续编辑不会自动重算。')}</p>
        <div className="form-grid">
          <label>{t('新变量名称')}<input required autoFocus value={name} maxLength={80}
            placeholder={t('例如 支持金额占比')} onChange={e => { setName(e.target.value); setError('') }} /></label>
          <label>{t('计算方式')}<select value={op} onChange={e => { setSpec(initialCalculation(data, e.target.value as Operation)); setError('') }}>
            {(Object.keys(operations) as Operation[]).map(id => <option value={id} key={id}
              disabled={!eligibleInputs(data, id).length}>{t(operations[id])}</option>)}
          </select></label>
          <label>{t(dates ? '起始日' : indicator ? '比较变量' : '变量 A')}<select value={spec.left}
            onChange={e => change({ left: e.target.value })}>{options}</select></label>
          {!indicator && !unary && <label>{t(dates ? '结束日' : '变量 B 或常数')}<select value={spec.right} onChange={e => change({ right: e.target.value })}>
            {!dates && <option value="">{t('使用常数')}</option>}{options}</select></label>}
          {!unary && !dates && (!spec.right || indicator) && <label>{t(indicator ? '原始取值' : '计算常数')}
            <input value={spec.constant} required maxLength={200} inputMode={indicator ? 'text' : 'decimal'}
              onChange={e => change({ constant: e.target.value })} /></label>}
        </div>
        {dates && <small className="muted">{t('日期应含年月日，例如 2024-02-29 或 2024年2月29日。结束日较早时返回负数。')}</small>}
        {indicator && <small className="muted">{t('按原始值比较，符合记为 1，不符合记为 0。自定义缺失值仍记为缺失。')}</small>}
        {preview.error && <p className="muted" role="status">{t(preview.error)}</p>}
        {outcome && <>
          <div className="notice compute-summary" role="status">
            <strong>{name.trim() || t('新变量')} = {outcome.formula}</strong>
            <p>{t('可计算 {valid} 行 · 记为缺失 {omitted} 行', { valid: numberText(outcome.valid), omitted: numberText(outcome.exceptions.length) })}</p>
            {!!outcome.exceptions.length && <p>{[...outcome.reasons].map(([key, n]) => t(key) + ' ' + numberText(n)).join(' · ')}</p>}
          </div>
          {!!outcome.exceptions.length && <div>
            <button type="button" className="text-button" onClick={() => downloadCsv('计算变量-未计算行.csv',
              [['来源行', '原因'], ...outcome.exceptions.map(row => [row.row, row.reason])])}>
              <Download size={15} />{t('下载未计算行和原因')}</button>
          </div>}
          <div className="table-scroll" role="region" tabIndex={0} aria-label={t('计算预览')}>
            <table><thead><tr><th>{t('来源行')}</th><th>{outcome.a.name}</th>
              {outcome.b && <th>{outcome.b.name}</th>}<th>{name.trim() || t('新变量')}</th></tr></thead>
              <tbody>{data.records.slice(0, 6).map((row, i) => <tr key={row.row}>
                <td>{row.row}</td><td>{row.values[outcome.a.id] ?? '—'}</td>
                {outcome.b && <td>{row.values[outcome.b.id] ?? '—'}</td>}<td>{outcome.values[i] ?? '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
        {(error || name && nameIssue || outcome && !outcome.valid) && <p role="alert" className="error">
          {t(error || nameIssue || '没有可计算的记录，请检查原始变量和缺失值设置。')}</p>}
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button className="button primary" disabled={!!nameIssue || !outcome?.valid}><Plus size={15} />{t('生成计算工作表')}</button>
      </footer>
    </form>
  </Modal>
}
