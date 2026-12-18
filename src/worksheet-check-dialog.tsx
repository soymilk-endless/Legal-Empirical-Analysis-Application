import { useMemo, useState } from 'react'
import { ArrowUpRight, Download } from 'lucide-react'
import { useTranslation } from './interface-language'
import { downloadCsv } from './files'
import { datasetIssues, numberText, type Dataset } from './research'
import { Modal, Paginated } from './ui'
import { issueExport, issueNames, issueRows, type CheckFilter } from './worksheet-check'
import { excelColumn } from './xlsx-workbook'
import type { SheetPoint } from './worksheet-view'

export function CheckDialog({ data, close, jump }: { data: Dataset; close: () => void; jump: (point: SheetPoint) => void }) {
  const t = useTranslation()
  const [category, setCategory] = useState<CheckFilter>('all')
  const [field, setField] = useState('')
  const summary = useMemo(() => datasetIssues(data), [data])
  const items = useMemo(() => issueRows(data, summary, category, field), [data, summary, category, field])
  const counts = {
    duplicate: summary.duplicateGroupRows.size, invalid: summary.invalidNumeric,
    blank: summary.fields.reduce((total, f) => total + f.blank, 0), code: summary.fields.reduce((total, f) => total + f.code, 0),
  }
  return <Modal title={t('检查数据')} close={close} className="sheet-check-dialog">
    <div className="dialog-body form-stack">
      <p className="muted">{t('检查整张工作表，共 {n} 行。', { n: numberText(data.records.length) })} {summary.identifier ?
        t('按「{name}」检查重复，忽略缺失编号。', { name: summary.identifier.name }) : t('各列原值完全相同的记录列为重复。')}</p>
      <div className="check-categories">
        {(Object.keys(counts) as (keyof typeof counts)[]).map(kind => <button type="button" key={kind}
          aria-pressed={category === kind} onClick={() => { setCategory(category === kind ? 'all' : kind); setField('') }}>
          <span>{t(kind === 'duplicate' ? '重复行' : issueNames[kind])}</span>
          <strong>{numberText(counts[kind])}</strong>
        </button>)}
      </div>
      <div className="check-tools actions wrap">
        <h3 role="status">{t('{n} 项待核对', { n: numberText(items.length) })}</h3>
        {(category !== 'all' || field) && <button type="button" className="text-button" onClick={() => { setCategory('all'); setField('') }}>{t('查看全部')}</button>}
        {category !== 'duplicate' && <select aria-label={t('检查的变量')} value={field} onChange={e => setField(e.target.value)}>
          <option value="">{t('全部变量')}</option>
          {summary.fields.map(({ variable }, i) => <option key={variable.id} value={variable.id}>{excelColumn(i)} · {variable.name}</option>)}
        </select>}
      </div>
      {items.length > 0 ? <Paginated count={items.length} key={category + ':' + field}>{(start, end) =>
        <div className="table-scroll">
          <table><thead><tr>{['位置', '变量', '问题', '同组首行'].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
            <tbody>{items.slice(start, end).map(({ row, column, kind, first }) => {
              const address = excelColumn(column) + row
              const v = data.variables[column]
              return <tr key={kind + address}><td>
                <button type="button" className="text-button" aria-label={t('定位 {cell}', { cell: address })}
                  onClick={() => jump({ row, column: v.id })}>{address}<ArrowUpRight size={13} /></button></td>
                <td>{kind === 'duplicate' && !summary.identifier ? t('整行') : v.name}</td>
                <td>{t(issueNames[kind])}</td><td>{first ?? '—'}</td>
              </tr>
            })}</tbody></table>
        </div>}
      </Paginated> : <p className="success">{t('在此范围内没有需要核对的记录。')}</p>}
      <small className="muted">{t('点击位置跳转到原表，必要时会显示隐藏列、清除表格筛选。检查清单只导出位置和原因。')}</small>
    </div>
    <footer className="dialog-actions">
      <button type="button" className="button secondary" onClick={close}>{t('关闭')}</button>
      <button type="button" className="button primary" disabled={!items.length}
        onClick={() => downloadCsv('数据检查.csv', issueExport(data, items))}><Download size={15} />{t('导出检查清单')}</button>
    </footer>
  </Modal>
}
