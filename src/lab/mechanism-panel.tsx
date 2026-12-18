import { Plus } from 'lucide-react'
import { useTranslation } from '../interface-language'
import { mechanismDesign, mechanismFor, mechanismProblem, type MechanismPlan } from './mechanism'
import type { Paper } from './protocol'

export function MechanismPanel({ paper, update }: { paper: Paper; update: (patch: Partial<Paper>) => void }) {
  const t = useTranslation()
  const active = paper.mechanismTest
  const test = active ?? mechanismFor(paper.plan)
  const frozen = !!paper.lockedAt || !!paper.pairs.trim() || !!paper.examined
  const problem = mechanismProblem(test)
  function edit(patch: Partial<MechanismPlan>) {
    update({ mechanismTest: { ...test, ...patch }, measured: false, evidence: undefined })
  }
  if (!active && frozen) return null
  return <section className="panel" id="design-mechanism-test">
    <div className="panel-header wrap">
      <h2>{t('哪类样本应当受益更多')}</h2>
      {active && !frozen && <button type="button" className="text-button" onClick={() => update({ mechanismTest: undefined })}>
        {t('移除分层假设')}</button>}
    </div>
    {!active ? <div className="panel-body form-stack">
      <p>{test.prediction}</p>
      <p className="muted">{t('指定一个事先预期的分层差异，用同一批保留测试记录检验。先写明两种解释分别预测什么。')}</p>
      <div><button type="button" className="button secondary" onClick={() => edit({})}>
        <Plus size={15} />{t('设计机制检验')}</button></div>
    </div> : <fieldset disabled={frozen} className="panel-body lab-controls">
      {test.target.trim() && test.reference.trim() && <p className="notice">{mechanismDesign(test)[0]}</p>}
      <div className="form-grid">
        <label>{t('目标层标签')}<input maxLength={150} value={test.target} onChange={e => edit({ target: e.target.value })} /></label>
        <label>{t('参照层标签')}<input maxLength={150} value={test.reference} onChange={e => edit({ reference: e.target.value })} /></label>
      </div>
      <small className="muted">{t('标签须与配对表的“分层”列一致。将其他标签保留在总体分析中。')}</small>
      <label>{t('如何在看结果前分层')}<textarea rows={3} maxLength={1500} value={test.rule} onChange={e => edit({ rule: e.target.value })} /></label>
      <label>{t('主机制预期的差异')}<textarea rows={3} maxLength={4500} value={test.prediction} onChange={e => edit({ prediction: e.target.value })} /></label>
      <label>{t('替代解释预期的差异')}<textarea rows={3} maxLength={4500} value={test.rival} onChange={e => edit({ rival: e.target.value })} /></label>
      {problem && Object.values(test).some(Boolean) && <p className="error" role="alert">{t(problem)}</p>}
      <p className="muted">{t('直接计算两层增益之差，按同源组联合重采样。核对两层构成差异，并独立检查消融结果。')}</p>
    </fieldset>}
  </section>
}
