import { Calculator } from 'lucide-react'
import { useTranslation } from '../interface-language'
import { blankPrecision, precisionEstimate, precisionProblem, type PrecisionPlan } from './precision'
import type { Paper } from './protocol'
import { LabMetrics, LabTable } from './lab-ui'

export function PrecisionPanel({ paper, update }: { paper: Paper; update: (patch: Partial<Paper>) => void }) {
  const t = useTranslation()
  const { planning: settings, plan } = paper
  const fixed = !!paper.lockedAt || !!paper.examined || !!paper.pairs.trim()
  if (!settings) return fixed ? null : <section className="panel panel-body form-stack">
    <h2>{t('手头的样本够用吗')}</h2>
    <p className="muted">{t('根据独立试点的波动、预期增益与样本上限，估算验证主假设需要多少案件族、查询族或交易组。')}</p>
    <div><button className="button secondary" type="button" onClick={() => update({ planning: blankPrecision() })}>
      <Calculator size={15} />{t('测算样本量')}</button></div>
  </section>
  const result = precisionEstimate(settings, plan.threshold)
  const problem = precisionProblem(settings, plan.threshold)
  function field(id: Exclude<keyof PrecisionPlan, 'basis' | 'target'>, name: string) {
    return <label>{t(name)}<input type="text" inputMode="decimal" maxLength={14} value={settings![id]}
      onChange={e => update({ planning: { ...settings!, [id]: e.target.value } })} /></label>
  }
  return <section className="panel" id="design-precision">
    <div className="panel-header wrap">
      <h2>{t('保留测试的样本量')}</h2>
      {!fixed && <button type="button" className="text-button" onClick={() => update({ planning: undefined })}>{t('移除测算')}</button>}
    </div>
    <fieldset className="panel-body lab-controls" disabled={fixed}>
      <p>{t('检验目标为 95% 区间下限超过最小改进幅度 {n} 个百分点。可在优化与对照中调整该幅度。', { n: plan.threshold })}</p>
      <div className="form-grid">
        {field('groups', '试点独立组数')}{field('se', '试点增益标准误（百分点）')}
        {field('gain', '预期真实增益（百分点）')}
        <label>{t('目标把握度')}<select value={settings.target} onChange={e =>
          update({ planning: { ...settings, target: e.target.value as PrecisionPlan['target'] } })}>
          <option value="80">80%</option><option value="90">90%</option></select></label>
        {field('loss', '预计无法评价比例（%）')}{field('available', '可收集组数上限（可选）')}
      </div>
      <label>{t('试点来源与预期增益依据')}<textarea rows={2} maxLength={1000}
        placeholder={t('记录独立试点、配对差标准误的取得方式和预期增益依据。')} value={settings.basis}
        onChange={e => update({ planning: { ...settings, basis: e.target.value } })} /></label>
    </fieldset>
    <div className="panel-body form-stack">
      {result ? <>
        <LabMetrics items={[[t('所需有效组'), result.complete], [t('计划收集组'), result.recruit],
          [t('预计区间半宽'), result.halfWidth.toFixed(2)]]} />
        {result.lines.map((line, i) => <p className={i === 2 && result.available && result.available < result.recruit ? 'notice' : 'muted'} key={i}>{line}</p>)}
        <LabTable table={result.table} />
        <p className={settings.basis.trim() ? 'success' : 'notice'} role="status">
          {t(settings.basis.trim() ? '测算依据与敏感性表将写入论文方案。' : '填写试点来源与预期增益依据后纳入论文方案。')}</p>
      </> : <p className="muted" role="status">{t(problem || '推算的样本量过大，请核对增益与阈值之差。')}</p>}
      <details className="lab-help">
        <summary>{t('如何测算与核对')}</summary>
        <p>{t('有效组数约为试点组数 × [(1.96 + z) × 试点增益标准误 ÷ (预期真实增益 − 最小改进幅度)]²，向上取整。80% 和 90% 的 z 分别约为 0.842 和 1.282。')}</p>
        <p>{t('可使用独立试点中按同源组重采样得到的增益标准误。不同种子的波动与案件间的波动含义不同。')}</p>
      </details>
    </div>
  </section>
}
