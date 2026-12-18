import { useState } from 'react'
import { useTranslation } from '../interface-language'
import { errorMessage, Modal } from '../ui'
import type { AuditSource } from './audit-panel'
import { FieldSelect } from './lab-ui'
import { inputGuide, pairHeaders, type PairSetup } from './pair-data'
import { mapPairSheet, suggestPairColumns, type PairSource } from './pair-sheet'

type Options = { source: AuditSource; setup: PairSetup; close: () => void; apply: (value: string, origin: PairSource) => void }

function MapSheet({ source, setup, close, apply }: Options) {
  const t = useTranslation()
  const { corpus, busy } = source
  const [fields, setFields] = useState(() => suggestPairColumns(corpus, setup.track))
  const [problem, setProblem] = useState('')
  const demo = !corpus.dataset.id || corpus.dataset.synthetic
  return <form onSubmit={event => {
    event.preventDefault()
    if (busy || demo) return
    try {
      const mapped = mapPairSheet(corpus, fields, setup)
      apply(mapped.input, mapped.source)
    } catch (error) { setProblem(errorMessage(error)) }
  }}>
    <div className="dialog-body form-stack">
      {demo ? <p className="notice">{t('请选用本机项目的实测工作表。')}</p> : <>
        <p>{t(inputGuide(setup))}</p>
        <div className="form-grid">
          {pairHeaders[setup.track].map((title, i) => <FieldSelect key={title} label={title} values={corpus.dataset.variables}
            selected={fields[i]} change={value => {
              setProblem('')
              setFields(prev => prev.map((id, j) => i === j ? value : id))
            }} blank={i < 4 ? '请选择字段' : '留空'} />)}
        </div>
        <p className="muted">{t('只复制所选列的原始值。请使用脱敏编号，核对候选输出来自同一批独立测试单位。')}</p>
      </>}
      {problem && <p role="alert" className="error">{t(problem)}</p>}
    </div>
    <footer className="dialog-actions">
      <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
      <button className="button primary" disabled={busy || demo || !fields.slice(0, 4).every(Boolean)}>{t('检查并载入配对')}</button>
    </footer>
  </form>
}

export function PairSheetDialog(props: Options) {
  const t = useTranslation()
  const { corpus, picker } = props.source
  return <Modal title={t('从工作表载入配对')} close={props.close} className="lab-library">
    <div className="dialog-body">{picker}</div>
    <MapSheet key={corpus.dataset.id + '-' + corpus.filtered} {...props} />
  </Modal>
}
