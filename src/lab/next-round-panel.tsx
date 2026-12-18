import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from '../interface-language'
import { confirmedDecision } from './development'
import { holdoutCheck, nextRound, targetClusters, type Suggestion } from './next-round'
import { canReport, type Paper } from './protocol'

export function NextRoundPanel({ paper, change, choose }: {
  paper: Paper; change: (patch: Partial<Paper>) => void; choose: (idea: Suggestion) => void
}) {
  const t = useTranslation()
  const [width, setWidth] = useState('2')
  const evidence = paper.evidence
  if (!evidence) return null
  const dev = paper.development
  const selected = confirmedDecision(paper.plan, dev)?.winner
  const audit = holdoutCheck(paper)
  const costs = paper.costs ?? { risk: '', cost: '' }
  const estimate = targetClusters(paper, Number(width))
  const reportable = canReport(paper)
  return <>
    {!evidence.example && dev && audit && <section className="panel panel-body form-stack">
      <h2>{t('独立测试的采用条件')}</h2>
      {selected && <>
        <p>{t('使用与开发集相同的计量口径，填写改进组在保留测试中的最高风险率和最高成本。')}</p>
        <div className="form-grid">
          <label>{dev.risk}（%）<input value={costs.risk} inputMode="decimal" maxLength={12}
            onChange={e => change({ costs: { ...costs, risk: e.target.value } })} /></label>
          <label>{dev.cost}<input value={costs.cost} inputMode="decimal" maxLength={18}
            onChange={e => change({ costs: { ...costs, cost: e.target.value } })} /></label>
        </div>
      </>}
      <p role="status" className={audit.status === 'fail' ? 'error' : audit.status === 'pass' ? 'success' : 'notice'}>{audit.note}</p>
    </section>}
    <section className="panel">
      <div className="panel-header wrap"><h2>{t('下一轮如何优化')}</h2>
        <small className="muted">{t(evidence.example ? '基于演示数据' : '从结果生成独立复验方案')}</small>
      </div>
      <div className="panel-body form-stack">
        {!reportable && <p className="muted">{t('确认实测结果来源后，可以保存上轮证据并把一项改动带入修订版。')}</p>}
        {nextRound(paper).map(idea => <article className="lab-diagnosis" key={idea.aim}>
          <h3>{idea.aim}</h3>
          <p className="muted">{idea.motive}</p>
          <p>{idea.action}</p>
          {reportable && <button type="button" className="text-button" onClick={() => choose(idea)}>
            {t('据此设计复验')} <ArrowRight size={14} /></button>}
        </article>)}
        <details className="lab-help">
          <summary>{t('以当前波动估算下一轮的样本精度')}</summary>
          {evidence.standardError ? <>
            <p>{t('重采样增益标准误（百分点）')} {(evidence.standardError * 100).toFixed(2)}</p>
            <label>{t('目标 95% 区间半宽（百分点）')}<input value={width} inputMode="decimal" maxLength={12}
              onChange={event => setWidth(event.target.value)} /></label>
            <p role="status">{estimate ? t('按同样的组内结构和波动，下一轮约需 {n} 个独立组。', { n: estimate }) :
              t('请填写大于零且不超过 100 的有效半宽。')}</p>
            <p className="muted">{t('近似公式为当前独立组数 ×（1.96 × 标准误 ÷ 目标半宽）²，向上取整。用于编制预算，不能替代功效分析。组数少、类别稀疏或组大小差异大时，应先用新试点核查。')}</p>
          </> : <p>{t('当前样本不能估出非零组间波动。请补充独立试点。')}</p>}
        </details>
      </div>
    </section>
  </>
}
