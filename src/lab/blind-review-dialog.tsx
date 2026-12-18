import { useMemo, useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { decodeText, downloadCsv, downloadFile } from '../files'
import { useTranslation } from '../interface-language'
import { errorMessage, Modal } from '../ui'
import { acceptRatings, adjudicate, blindGuide, createBlindStudy, reconcile, restoreBlindStudy, reviewedPairs,
  reviewForm, sourceHeadings, type BlindStudy, type Ratings, type ReviewSummary } from './blind-review'
import { LabMetrics, ratio } from './lab-ui'
import type { PairSetup } from './pair-data'
import { tracks } from './topics'

type Slot = 'host' | 'source' | 'a' | 'b' | 'resolve'

export default function BlindReviewDialog({ setup, close, apply }: {
  setup: PairSetup; close: () => void; apply: (pairs: string, summary: ReviewSummary) => void
}) {
  const t = useTranslation()
  const { track } = setup
  const [study, setStudy] = useState<BlindStudy>()
  const [raw, setRaw] = useState('')
  const [downloaded, setDownloaded] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [a, setA] = useState<Ratings>()
  const [b, setB] = useState<Ratings>()
  const [decisions, setDecisions] = useState<Ratings>()
  const check = useMemo(() => study && a && b && reconcile(study, a, b), [study, a, b])
  const conflicts = check?.summary.conflicts ?? 0
  const input = useRef<HTMLInputElement>(null)
  const choice = useRef<Slot>('source')
  const requestClose = () => { if (study || raw.trim()) setLeaving(true); else close() }
  function load(which: Slot) {
    choice.current = which
    if (input.current) {
      input.current.accept = which === 'host' ? '.json' : '.csv,.tsv,.txt'
      input.current.click()
    }
  }
  async function read(file: File, which: Slot) {
    setBusy(true); setIssue(''); setConfirmed(false)
    if (which === 'a') setA(undefined)
    if (which === 'b') setB(undefined)
    setDecisions(undefined)
    try {
      if (file.size > 48 * 1024 * 1024) throw new Error('文件超过 48 MB，请先拆分审阅批次。')
      const text = decodeText(await file.arrayBuffer())
      if (which === 'host') {
        setStudy(restoreBlindStudy(text, track))
        setDownloaded(true)
      } else if (which === 'source') setRaw(text)
      else if (study && which === 'resolve' && check) {
        setDecisions(adjudicate(study, check, text))
      } else if (study && (which === 'a' || which === 'b')) {
        const result = acceptRatings(study, which === 'a' ? 0 : 1, text)
        if (which === 'a') setA(result)
        else setB(result)
        setDecisions(undefined)
      }
    } catch (problem) { setIssue(errorMessage(problem)) }
    finally { setBusy(false) }
  }
  function create() {
    try { setIssue(''); setStudy(createBlindStudy(track, raw)) }
    catch (problem) { setIssue(errorMessage(problem)) }
  }
  function transfer() {
    if (!study || !check || !confirmed) return
    try { apply(reviewedPairs(study, setup, check, decisions), check.summary) }
    catch (problem) { setIssue(errorMessage(problem)) }
  }
  const instructions = track === 'predict' ? '两人按同一代码本填写单一类别。' :
    track === 'search' ? '两人按同一标准填写 0、1、2 或 3。' : '逐行填写“满足”或“违反”。'
  return <Modal title={t('组织双人盲审')} close={requestClose} closeDisabled={busy} className="lab-library">
    <div className="dialog-body form-stack">
      <input type="file" hidden ref={input} onChange={event => {
        const file = event.target.files?.[0]; event.target.value = ''
        if (file) void read(file, choice.current)
      }} />
      {!study ? <>
        <div className="actions wrap">
          <h3>{t(tracks[track])}</h3>
          <button type="button" className="text-button" disabled={busy} onClick={() => load('host')}>
            <Upload size={15} />{t('载入主持文件继续')}</button>
        </div>
        <p>{t(blindGuide[track])}</p>
        <p className="muted">{t('仅使用获准分享且已去标识的材料。删除正文中暴露系统身份的标记。消融列可整列留空。')}</p>
        <div className="actions wrap">
          <button type="button" className="button secondary" onClick={() => downloadCsv('盲审准备-' + tracks[track] + '.csv', [sourceHeadings[track]])}>
            <Download size={15} />{t('下载备审模板')}</button>
          <button type="button" className="button secondary" disabled={busy} onClick={() => load('source')}>
            <Upload size={15} />{t('导入备审数据')}</button>
        </div>
        <label>{t('待分发材料')}<textarea rows={7} spellCheck={false} className="lab-pairs" value={raw} disabled={busy}
          placeholder={sourceHeadings[track].join('\t')} onChange={e => { setIssue(''); setRaw(e.target.value) }} /></label>
      </> : <>
        <h3>{t('一、保留对应关系')}</h3>
        <LabMetrics items={[[t('配对数'), study.units.length], [t('每人评审项'), study.questions.length]]} />
        <p className="notice">{t('主持文件包含原始材料和随机编号对照，请单独保管。关闭窗口后需用该文件恢复对应关系。')}</p>
        <div><button type="button" className="button secondary" onClick={() => {
          downloadFile('仅主持人-' + tracks[track] + '.json', [JSON.stringify(study.packet)], 'application/json')
          setDownloaded(true)
        }}><Download size={15} />{t('保存主持文件')}</button></div>
        <h3>{t('二、分发与回收')}</h3>
        <p className="muted">{t('甲乙各拿一份独立打乱的评审表，只填“判定”和“证据位置或说明”两列。保留所有行，按 UTF-8 CSV 交回。')} {t(instructions)}</p>
        {(['a','b'] as const).map((side, index) => <div className="actions wrap" key={side}>
          <button type="button" className="button secondary" disabled={!downloaded || busy} onClick={() =>
            downloadCsv('评审-' + (index ? '乙' : '甲') + '.csv', reviewForm(study, side === 'a' ? 0 : 1))}>
            <Download size={15} />{t(index ? '下载乙表' : '下载甲表')}</button>
          <button type="button" className="button secondary" disabled={!downloaded || busy} onClick={() => load(side)}>
            <Upload size={15} />{t(index ? '回收乙表' : '回收甲表')}</button>
          {(index ? b : a) && <small className="success" role="status">{t('已核对全部盲审码')}</small>}
        </div>)}
        {check && <>
          <h3>{t('三、复核与配对')}</h3>
          <LabMetrics items={[[t('双人一致率'), ratio(check.summary.agreement)],
            ['Cohen κ', check.summary.kappa?.toFixed(3) ?? t('未定义')], [t('分歧项'), conflicts]]} />
          <p className="muted">{t('一致率和未加权 κ 仅按复核前的两份判断计算。生成配对会使用独立复核后的结论。')}</p>
          {conflicts > 0 && <>
            <p>{t('请复核分歧，逐项填写复核结论与依据。重新回收初评后，需要再核对分歧。')}</p>
            <div className="actions wrap">
              <button type="button" className="button secondary" onClick={() => downloadCsv('分歧复核.csv', check.form)}>
                {t('下载分歧表')}</button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => load('resolve')}>
                {t('回收复核表')}</button>
              {decisions && <span className="success" role="status">{t('分歧已处理')}</span>}
            </div>
          </>}
          {(!conflicts || decisions) && <label className="checkbox">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            {t('我已核对盲审流程和编码规则。将配对与一致性摘要带入验证，原文和复核表另行保管。')}</label>}
        </>}
      </>}
      {issue && <p role="alert" className="error">{t(issue)}</p>}
      {busy && <p role="status">{t('正在处理…')}</p>}
    </div>
    <footer className="dialog-actions">
      <button type="button" className="button secondary" disabled={busy} onClick={requestClose}>{t('关闭')}</button>
      {!study ? <button type="button" className="button primary" disabled={busy || !raw.trim()} onClick={create}>{t('生成匿名评审表')}</button> :
        <button type="button" className="button primary" disabled={busy || !confirmed || !check || !!conflicts && !decisions} onClick={transfer}>{t('生成验证配对')}</button>}
    </footer>
    {leaving && <Modal title={t('离开盲审')} close={() => setLeaving(false)}>
      <p className="dialog-body">{t('本次材料与已回收的评分只在当前窗口中。请保留主持文件和各份评分表以便继续。')}</p>
      <footer className="dialog-actions">
        <button className="button secondary" onClick={() => setLeaving(false)}>{t('继续审阅')}</button>
        <button className="button primary" onClick={close}>{t('确认离开')}</button>
      </footer>
    </Modal>}
  </Modal>
}
