import { useRef, useState } from 'react'
import { Download, Users, Play, Table2, Square, Upload } from 'lucide-react'
import { decodeText, downloadCsv } from '../files'
import { useTranslation } from '../interface-language'
import { errorMessage, Modal } from '../ui'
import { LabMetrics, LabTable } from './lab-ui'
import { inputGuide, pairHeaders } from './pair-data'
import { evidenceReading, signedPoints } from './paired'
import { mechanismDesign, mechanismProblem } from './mechanism'
import { overlapReading, uncertainHoldout } from './holdout-audit'
import { canReport, effectTables, invalidParameter, metricTitle } from './protocol'
import type { Paper } from './protocol'
import { useLabJob } from './use-lab-job'

import type { AuditSource } from './audit-panel'
import type { PairSource } from './pair-sheet'
import { PairSheetDialog } from './pair-sheet-dialog'
import BlindReviewDialog from './blind-review-dialog'
import { reviewNote, type ReviewSummary } from './blind-review'
import { NextRoundPanel } from './next-round-panel'
import type { Suggestion } from './next-round'
import { confirmedDecision } from './development'

export function EvaluationPage({ paper, change, choose, source }: {
  paper: Paper; source: AuditSource; change: (patch: Partial<Paper>) => void; choose: (idea: Suggestion) => void
}) {
  const t = useTranslation()
  const job = useLabJob<'compare'>()
  const { plan, evidence, pairs } = paper
  const { track, k, metric, seed } = plan
  const setup = { track, metric, k }
  const fileInput = useRef<HTMLInputElement>(null)
  const [reviewing, setReviewing] = useState(false)
  const [mapping, setMapping] = useState(false)
  const [replacement, setReplacement] = useState<{ text: string; demo: boolean; origin?: PairSource; ratings?: ReviewSummary }>()
  const [problem, setProblem] = useState('')
  const [reading, setReading] = useState(false)
  const busy = job.running || reading
  const headers = pairHeaders[track]
  const parameterError = invalidParameter(plan) || paper.mechanismTest && mechanismProblem(paper.mechanismTest)
  const reuse = overlapReading(evidence?.overlap)
  const candidate = confirmedDecision(plan, paper.development)?.winner
  function setPairs(value: string, demo = false, pairSource?: PairSource, ratings?: ReviewSummary) {
    job.clearError(); setProblem('')
    change({ pairs: value, evidence: undefined, measured: false, observations: '', dataNote: '', costs: undefined,
      pairSource, ratings, examined: paper.examined || !!pairs.trim() && !paper.demonstration, demonstration: demo && !!value.trim() })
    setReplacement(undefined); setReviewing(false)
  }
  function replace(value: string, demo = false, origin?: PairSource, ratings?: ReviewSummary) {
    if (pairs.trim() || paper.dataNote.trim() || paper.observations.trim()) setReplacement({ text: value, demo, origin, ratings })
    else setPairs(value, demo, origin, ratings)
  }
  async function read(file: File) {
    setProblem(''); setReading(true)
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('配对文件超过 16 MB。')
      const value = decodeText(await file.arrayBuffer())
      if (!value.trim()) throw new Error('文件中没有配对记录。')
      replace(value)
    } catch (error) { setProblem(errorMessage(error)) } finally { setReading(false) }
  }
  return <div className="section-stack">
    <section className="panel">
      <div className="panel-header wrap">
        <h2>{t('验证优化是否有效')}</h2><small>{t(metricTitle(plan))} · {t(paper.lockedAt ? '本机方案已锁定' : '探索性分析')}</small>
      </div>
      <div className="panel-body form-stack">
        {paper.development && <p className="notice">{candidate ? t('保留测试固定使用') + ' ' + candidate.code + ' · ' + candidate.label :
          t('开发集尚未确认可行候选。建议先完成优化与对照，当前结果按探索性分析记录。')}</p>}
        {paper.mechanismTest && <p className="notice">{mechanismDesign(paper.mechanismTest)[0]} {t('请在分层列使用相同标签。')}</p>}
        <p>{t(inputGuide(setup))}</p>
        <p className="muted">{t('前四列必填。消融列可整列留空。分层用于检查表现差异，同源组用于整组重采样。留空时按独立编号计算。')}</p>
        <div className="actions wrap">
          <button type="button" className="button secondary" onClick={() => downloadCsv('配对实验-' + metric + '.csv', [headers])}>
            <Download size={15} />{t('下载配对模板')}</button>
          <button type="button" className="button secondary" disabled={busy || !!parameterError} onClick={() => setMapping(true)}>
            <Table2 size={15} />{t('从工作表载入配对')}</button>
          <button type="button" className="button secondary" disabled={busy || !!parameterError} onClick={() => fileInput.current?.click()}>
            <Upload size={15} />{t('导入 CSV / TSV')}</button>
          <input type="file" hidden accept=".csv,.tsv,.txt" ref={fileInput} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ''
            if (file) void read(file)
          }} />
          <button type="button" className="button secondary" disabled={busy || !!parameterError} onClick={() => setReviewing(true)}>
            <Users size={15} />{t('组织双人盲审')}</button>
        </div>
        <label>{t('配对数据')}<textarea className="lab-pairs" aria-label={t('配对数据')} spellCheck={false} disabled={busy} readOnly={!!parameterError}
          placeholder={headers.join('\t')} rows={pairs ? 7 : 4} value={pairs} onChange={e => {
            const value = e.target.value
            job.clearError(); setProblem('')
            change({ pairs: value, pairSource: undefined, ratings: undefined, evidence: undefined, measured: false,
              demonstration: !!value.trim() && paper.demonstration, examined: paper.examined || !!pairs.trim() && !paper.demonstration })
          }} /></label>
        {paper.ratings && <p className="notice">{reviewNote(paper.ratings)} {t('修改配对表将移除盲审摘要。')}</p>}
        {paper.pairSource && <small className="muted">{t('已复制工作表版本 {version} 的 {count} 条记录，后续编辑工作表不会改变这份配对。', {
          version: paper.pairSource.revision, count: paper.pairSource.count,
        })}</small>}
        {paper.demonstration && <small className="muted">{t('当前表处于演示模式。录入实测数据前请清空配对表或导入新文件。')}</small>}
        <small className="muted">{t('可直接粘贴带标题行的 Excel 选区。编号请使用脱敏代号。保存研究版本时，配对表会一并保存在本机。')}</small>
        {!evidence && (paper.observations || paper.dataNote || paper.costs) && <p className="notice">{t('已保留上次的来源和复核记录。重新计算后请逐项核对，重新确认后才会写入论文。')}</p>}
        {parameterError && <p className="error" role="alert">{t(parameterError)} {t('请在优化与对照中修正。')}</p>}
        {(job.error || problem) && <p className="error" role="alert">{t(job.error || problem)}</p>}
        <div className="actions wrap">
          {job.running ? <button type="button" className="button secondary" onClick={job.stop}><Square size={15} />{t('停止计算')}</button> :
            <button type="button" className="button primary" disabled={reading || !!parameterError || !pairs.trim()} onClick={() => {
              setProblem('')
              job.run({ kind: 'compare', config: { setup, seed, input: pairs, mechanism: paper.mechanismTest, parentId: paper.revision?.parentId } }, output => {
                const example = output.example || !!paper.demonstration
                change({ evidence: { ...output, example }, measured: false, examined: paper.examined || !example })
              })
            }}><Play size={15} />{t('计算配对增益')}</button>}
          {busy && <small role="status">{t(reading ? '正在读取记录…' : '正在按同源组重采样…')}</small>}
          {pairs && !busy && <button type="button" className="text-button" onClick={() => replace('')}>{t('清空配对表')}</button>}
        </div>
      </div>
    </section>
    {evidence && <section className="panel">
      <div className="panel-header wrap"><h2>{t('增益与不确定性')}</h2>
        <small>{t('独立组')} {evidence.clusters} · {t('配对数')} {evidence.comparison.n}</small></div>
      <div className="panel-body form-stack">
        {evidence.example && <p className="notice" role="status">{t('模拟配对，仅演示评估方法。数值不会写入论文方案。')}</p>}
        {reuse && !evidence.example && <p className={uncertainHoldout(evidence.overlap) ? 'notice' : 'muted'} role="status">{reuse}</p>}
        <LabMetrics items={[[t('基线 A'), (evidence.comparison.baseline * 100).toFixed(2)],
          [t('改进 B'), (evidence.comparison.treatment * 100).toFixed(2)],
          [t('净增益（百分点）'), signedPoints(evidence.comparison.gain)]]} />
        <p className="muted">{t('逐项改善 {wins} · 持平 {ties} · 退步 {losses}', { wins: evidence.comparison.wins,
          ties: evidence.comparison.ties, losses: evidence.comparison.losses })}{track === 'predict' && t('（按预测正误统计）')}</p>
        <small className="muted">{t('统一用正增益表示改善。违反率使用基线减改进，其他主指标使用改进减基线。')}</small>
        {effectTables(evidence).map(table => <LabTable table={table} key={table.title} />)}
        <section className="lab-reading">
          <h3>{t('证据能支持什么')}</h3>
          <ul>{evidenceReading(evidence, plan.threshold).map(note => <li key={note}>{t(note)}</li>)}</ul>
        </section>
        <details className="lab-help">
          <summary>{t('抽样单位和计算方法')}</summary>
          <p>{t('保留组内全部记录，按同源组有放回抽样，每次重新计算各组得分和差值。区间取配对差值的第 2.5 和 97.5 百分位数。')}</p>
          <p>{t('实际重采样次数')} {evidence.repetitions} · {t('随机种子')} {seed}</p>
          {metric === 'macroF1' && <p>{t('每次使用整个配对表中的固定类别集合，分母为零的类别记 0。')} {evidence.classes.join('、')}</p>}
          <p>{t('分层比较用于发现异质性。区间反映测试单位的抽样波动，未计入训练种子和人工标注波动。')}</p>
        </details>
        <details className="lab-help">
          <summary>{t('回查退步样本')} · {evidence.errors.length}</summary>
          {track === 'predict' && <p>{t('此处逐案检查从预测正确变为错误的记录。宏平均 F1 按整组计算。')}</p>}
          <LabTable table={{ title: '退步记录', columns: headers.slice(0, 6),
            rows: evidence.errors.map(item => [item.id, item.reference, item.baseline, item.treatment, item.ablation || '—', item.slice]) }} />
        </details>
        {!evidence.example && <>
          <label>{t('实测结果来源')}<input value={paper.dataNote} maxLength={500} placeholder={t('记录测试集版本、系统版本、实验日期和日志位置')}
            onChange={e => change({ dataNote: e.target.value, measured: false })} /></label>
          <label className="checkbox"><input type="checkbox" checked={paper.measured} disabled={!paper.dataNote.trim()}
            onChange={e => change({ measured: e.target.checked })} />{t('我已核对同一测试单位的实测输出，将结果纳入论文方案。')}</label>
          {canReport(paper) && <p role="status" className="success">{t('本次实测结果会随论文方案导出。')}</p>}
          <label>{t('错误分析与代价复核')}<textarea rows={4} value={paper.observations} maxLength={5000}
            placeholder={[plan.errors, plan.guard].filter(Boolean).join('。')} onChange={e => change({ observations: e.target.value })} /></label>
        </>}
      </div>
    </section>}
    {evidence && <NextRoundPanel paper={paper} change={change} choose={choose} />}
    {reviewing && <BlindReviewDialog setup={setup} close={() => setReviewing(false)}
      apply={(input, summary) => replace(input, false, undefined, summary)} />}
    {mapping && <PairSheetDialog source={source} setup={setup} close={() => setMapping(false)} apply={(input, origin) => {
      setMapping(false); replace(input, false, origin)
    }} />}
    {replacement && <Modal title={t('替换配对数据')} close={() => setReplacement(undefined)}>
      <p className="dialog-body">{t('当前配对表、试算和复核记录会被替换。已保存的研究版本保持不变。')}</p>
      <footer className="dialog-actions">
        <button className="button secondary" onClick={() => setReplacement(undefined)}>{t('取消')}</button>
        <button className="button primary" onClick={() => setPairs(replacement.text, replacement.demo, replacement.origin, replacement.ratings)}>{t('确认替换')}</button>
      </footer>
    </Modal>}
  </div>
}
