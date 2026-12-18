import { useState } from 'react'
import { FileDown } from 'lucide-react'
import { PublicationButton } from './report-publication-dialog'
import { useReportDownload } from './report-download'
import { useTranslation } from './interface-language'
import { dateTime, methodName, numberText, resultTitle, type Result } from './research'
import { buildResultReport, compactRows, hasLongTables } from './result-report'
import { Modal } from './ui'

export default function ResultExport({ results, current, close }: { results: Result[]; current: Result; close: () => void }) {
  const t = useTranslation()
  const [selected, setSelected] = useState(new Set([current.id]))
  const [title, setTitle] = useState(t('统计分析结果'))
  const [identifySources, setIdentifySources] = useState(false)
  const [compact, setCompact] = useState(true)
  const { format, issue, download, status, stop } = useReportDownload()
  const busy = !!format
  const items = results.filter(item => selected.has(item.id))
  const long = hasLongTables(items)
  const build = () => buildResultReport(items, { title, identifySources, compact: long && compact })
  return <Modal title={t('导出结果报告')} close={close} closeDisabled={busy} className="result-export">
    <fieldset className="dialog-body form-stack" disabled={busy}>
      <label>{t('报告标题')}<input value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
      <div className="actions wrap">
        <h3>{t('已选 {n} 项', { n: selected.size })}</h3>
        {results.length > 1 && <button type="button" className="text-button" onClick={() => setSelected(selected.size === results.length ?
          new Set([current.id]) : new Set(results.map(r => r.id)))}>{t(selected.size === results.length ? '只选当前结果' : '全选结果')}</button>}
      </div>
      <div className="result-options">
        {results.map(item => <label className="checkbox" key={item.id}>
          <input type="checkbox" checked={selected.has(item.id)} onChange={event => {
            const next = new Set(selected)
            if (event.target.checked) next.add(item.id)
            else next.delete(item.id)
            setSelected(next)
          }} />
          <span>{t(methodName(item.settings.method))} · {resultTitle(item)}
            <small>{item.source} · {dateTime(item.createdAt)} · {t('纳入 {n} 条', { n: numberText(item.included.length) })}</small>
          </span>
        </label>)}
      </div>
      <label className="checkbox"><input type="checkbox" checked={identifySources} onChange={event => setIdentifySources(event.target.checked)} />
        {t('写入源文件名与具体筛选条件')}</label>
      {long && <label className="checkbox"><input type="checkbox" checked={compact} onChange={event => setCompact(event.target.checked)} />
        {t('长表仅列前 {n} 行，并标注总行数', { n: compactRows })}</label>}
      <small className="muted">{t('按历史结果生成统计表和样本说明，不附参与记录或离群明细。分享前请核对变量名和类别中的敏感信息。')}</small>
      {status && <p role="status">{status}</p>}
      {issue && <p className="error" role="alert">{t(issue)}</p>}
    </fieldset>
    <footer className="dialog-actions wrap">
      <PublicationButton build={build} disabled={busy || !items.length || !title.trim()}/>
      <button type="button" className="button secondary" onClick={busy ? stop : close}>{t(busy ? '停止导出' : '取消')}</button>
      <button type="button" className="button secondary" disabled={busy || !items.length || !title.trim()} onClick={() => void download('pdf', build, close)}>
        <FileDown size={16} />{t('导出 PDF')}</button>
      <button type="button" className="button primary" disabled={busy || !items.length || !title.trim()} onClick={() => void download('docx', build, close)}>
        <FileDown size={16} />{t('导出 Word')}</button>
    </footer>
  </Modal>
}
