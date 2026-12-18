import { useState } from 'react'
import { useTranslation } from './interface-language'
import { classifyAt, rankedResults, retrievalAt, reviewCases, settleAt } from './knowledge-examples'

export function KnowledgeExercise({ cardKey }: { cardKey: string }) {
  const t = useTranslation()
  const body = cardKey === 'concept:relevance' || cardKey === 'formula:top-k' ? <RetrievalExample />
    : cardKey === 'concept:decision-threshold' || cardKey === 'formula:binary-f1' ? <ThresholdExample />
      : cardKey === 'concept:bargaining' || cardKey === 'formula:settlement-range' ? <BargainingExample /> : null
  return body && <section className="knowledge-exercise">
    <h3>{t('动手试算')}<small>{t('虚构算例')}</small></h3>
    {body}
  </section>
}

function Slider({ label, value, show, change, min = 0, max = 100 }: {
  label: string; value: number; show: string; change: (n: number) => void; min?: number; max?: number
}) {
  return <label><span>{label}<b>{show}</b></span><input type="range" min={min} max={max}
    value={value} aria-label={label} aria-valuetext={show} onChange={event => change(event.target.valueAsNumber)} /></label>
}

const percent = (n: number | null) => n === null ? '—' : Number((n * 100).toFixed(1)) + '%'

function RetrievalExample() {
  const t = useTranslation()
  const [k, setK] = useState(5)
  const { hits, relevant, precision, recall } = retrievalAt(k)
  return <>
    <p>{t('库中 8 篇文书均已评阅。改变阅读篇数，观察前 K 篇命中了多少相关文书。')}</p>
    <Slider label={t('阅读篇数 K')} value={k} show={String(k)} min={1} max={rankedResults.length} change={setK} />
    <div className="knowledge-ranked">{rankedResults.map((yes, index) => <span key={index} data-chosen={index < k}>
      {index + 1}<small>{yes ? t('相关') : t('无关')}</small></span>)}</div>
    <output>{t('查准率')} {hits}/{k} = {percent(precision)}　{t('召回率')} {hits}/{relevant} = {percent(recall)}</output>
  </>
}

function ThresholdExample() {
  const t = useTranslation()
  const [threshold, setThreshold] = useState(50)
  const { tp, fp, fn, tn, f1 } = classifyAt(threshold)
  return <>
    <p>{t('把分数达到阈值的合同送交复核。下排是人工标注，框内为送审合同。')}</p>
    <Slider label={t('送审阈值')} value={threshold} show={(threshold / 100).toFixed(2)} change={setThreshold} />
    <div className="knowledge-ranked">{reviewCases.map(({ score, flagged }) => <span key={score} data-chosen={score >= threshold}>
      {(score / 100).toFixed(2)}<small>{flagged ? t('有风险') : t('无风险')}</small></span>)}</div>
    <output>{t('命中')} {tp}　{t('误报')} {fp}　{t('漏报')} {fn}　{t('正确排除')} {tn}　F1 = {f1?.toFixed(2) ?? '—'}</output>
  </>
}

function BargainingExample() {
  const t = useTranslation()
  const [plaintiff, setPlaintiff] = useState(60)
  const [defendant, setDefendant] = useState(60)
  const { lower, upper, spread } = settleAt(plaintiff, defendant)
  return <>
    <p>{t('诉请 10 万元，双方各可节省 1 万元诉讼成本。假定风险中性、全额胜诉或败诉，和解金额非负。')}</p>
    <Slider label={t('原告估计的原告胜诉概率')} value={plaintiff} show={plaintiff + '%'} change={setPlaintiff} />
    <Slider label={t('被告估计的原告胜诉概率')} value={defendant} show={defendant + '%'} change={setDefendant} />
    <output>{t('原告底价 {low} 万元，被告上限 {high} 万元。', { low: lower / 10000, high: upper / 10000 })}
      {spread < 0 ? t('无重叠，差额为 {gap} 万元。', { gap: -spread / 10000 }) : spread === 0 ? t('双方仅在这一金额上达成一致。')
        : t('可谈空间为 {gap} 万元。', { gap: spread / 10000 })}</output>
  </>
}
