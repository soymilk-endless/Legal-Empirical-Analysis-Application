import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { useMemo, useState } from 'react'
import { AlertTriangle, CircleCheck, CircleHelp, Clock3 } from 'lucide-react'
import type { checkAnalysisAssumptions } from './analysis-assumptions'
import { displayValue, numberText, validValue } from './research'
import type { Dataset, RecordRow, Variable } from './research'
import { Modal, Paginated } from './ui'
import { excelColumn } from './xlsx-workbook'

export type AnalysisColumn = { variable: Variable; role: string; position: number }

export function AnalysisRangeWindow({ data, sample, included, columns, close }: {
  data: Dataset; sample: RecordRow[]; included: RecordRow[] | undefined; columns: AnalysisColumn[]; close: () => void
}) {
  const t = useTranslation()
  const [scope, setScope] = useState<'sample' | 'included' | 'all'>('sample')
  const sampled = useMemo(() => new Set(sample), [sample])
  const participating = useMemo(() => new Set(included), [included])
  const rows = scope === 'all' ? data.records : scope === 'included' ? included ?? [] : sample
  const identifier = data.variables.find(variable => variable.type === 'identifier')

  function rowStatus(row: RecordRow) {
    if (!sampled.has(row)) return '样本筛选排除'
    if (!included) return '待选齐变量'
    return participating.has(row) ? '预计纳入' : '缺失或无效'
  }

  return <Modal title={t('分析范围')} close={close} className="analysis-range-dialog">
    <div className="dialog-body form-stack">
      <div className="analysis-preview-toolbar">
        <dl className="procedure-sample">
          <div><dt>{t('原始记录')}</dt><dd>{numberText(data.records.length)}</dd></div>
          <div><dt>{t('筛选后')}</dt><dd>{numberText(sample.length)}</dd></div>
          <div><dt>{t('预计纳入')}</dt><dd>{included ? numberText(included.length) : t('待确认')}</dd></div>
        </dl>
        <label>{t('查看记录')}<select value={scope} onChange={event => setScope(event.target.value as typeof scope)}>
          <option value="sample">{t('筛选后记录')}</option>
          <option value="included" disabled={!included}>{t('预计纳入记录')}</option>
          <option value="all">{t('全部来源记录')}</option>
        </select></label>
      </div>
      {columns.length === 0 ? <p className="notice"><TechnicalText text={t('选择分析变量后，这里会显示对应列和来源行。')} /></p> : <>
        <p className="muted"><TechnicalText text={t('金色标出所选列和预计纳入的单元格。橙色标出缺失或无效值。')} /></p>
        <Paginated key={scope} count={rows.length}>{(start, end) => <div className="table-scroll analysis-preview-table" tabIndex={0} role="region" aria-label={t('分析范围预览')}>
          <table>
            <thead><tr>
              <th scope="col"><TechnicalText text={t('来源行')} /></th>{identifier && <th scope="col">{identifier.name}</th>}
              <th scope="col">{t('记录状态')}</th>
              {columns.map(({ role, variable, position }) => <th scope="col" key={variable.id} className="analysis-selected-column">
                <small>{t('列 {column} · {role}', { column: excelColumn(position), role: t(role) })}</small>{variable.name}
              </th>)}
            </tr></thead>
            <tbody>{rows.slice(start, end).map(row => <tr key={row.row} className={participating.has(row) ? 'analysis-included-row' : undefined}>
              <th scope="row">{row.row}</th>
              {identifier && <td>{displayValue(row.values[identifier.id] ?? null, identifier)}</td>}
              <td className="analysis-row-status"><TechnicalText text={t(rowStatus(row))} passive /></td>
              {columns.map(({ variable }) => {
                const value = row.values[variable.id] ?? null
                const invalid = sampled.has(row) && !validValue(value, variable)
                return <td key={variable.id} className={invalid ? 'analysis-invalid-cell' : 'analysis-preview-cell'}
                  title={invalid ? t('缺失或无效') : undefined}>{displayValue(value, variable)}
                  {invalid && <AlertTriangle aria-label={t('缺失或无效')} size={13} />}
                </td>
              })}
            </tr>)}</tbody>
          </table>
          {!rows.length && <p className="table-empty">{t('没有该范围内的记录。')}</p>}
        </div>}</Paginated>
      </>}
    </div>
  </Modal>
}

const conditionStatus = {
  ok: { icon: CircleCheck, label: '通过' }, warning: { icon: AlertTriangle, label: '警告' },
  review: { icon: CircleHelp, label: '需判断' }, pending: { icon: Clock3, label: '待检查' },
}

export function AnalysisAssumptionsWindow({ method, conditions, close }: {
  method: string; conditions: ReturnType<typeof checkAnalysisAssumptions>; close: () => void
}) {
  const t = useTranslation()
  return <Modal title={t('分析前提条件')} close={close} className="analysis-conditions-dialog">
    <div className="dialog-body form-stack">
      <p><strong>{method}</strong></p>
      <p className="muted">{t('出现警告时仍可运行。需判断的条件要结合研究设计或诊断图核对。')}</p>
      <ul className="analysis-condition-list">
        {conditions.map(({ title, state, detail }, index) => {
          const { icon: Icon, label } = conditionStatus[state]
          return <li className={`analysis-condition ${state}`} key={`${title}:${index}`}>
            <Icon size={17} aria-hidden="true" />
            <div><strong><TechnicalText text={title} /></strong><small>{t(label)}</small><p><TechnicalText text={detail} /></p></div>
          </li>
        })}
      </ul>
    </div>
  </Modal>
}
