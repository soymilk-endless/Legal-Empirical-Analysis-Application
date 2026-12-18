import { useMemo, useState } from 'react'
import { Download, Plus, Trash2 } from 'lucide-react'
import { downloadCsv } from '../files'
import { useTranslation } from '../interface-language'
import { errorMessage, Modal } from '../ui'
import { decisionRule, decisionTable, developmentDecision, runColumns, runTemplate, developmentFor } from './development'
import type { Development } from './development'
import { LabTable } from './lab-ui'
import { metricTitle } from './protocol'
import type { Paper } from './protocol'

export function DevelopmentPanel({ paper, change }: { paper: Paper; change: (patch: Partial<Paper>) => void }) {
  const t = useTranslation()
  const { development: dev, plan } = paper
  const [removing, setRemoving] = useState(false)
  const frozen = !!paper.lockedAt || !!paper.pairs.trim()
  const result = useMemo(() => {
    if (!dev?.input.trim()) return {}
    try { return { decision: developmentDecision(plan, dev) } } catch (issue) { return { error: errorMessage(issue) } }
  }, [dev, plan])
  if (!dev) {
    return <section className="panel panel-body form-stack lab-experiment">
      <h2>{t('在开发集上优化一个因素')}</h2>
      {!frozen ? <div><button type="button" className="button secondary" onClick={() => change({ development: developmentFor(plan) })}>
        <Plus size={15} />{t('设计多轮优化实验')}</button></div> :
        <small className="muted">{t('如需调参，请另起修订版并保留新的独立测试集。')}</small>}
    </section>
  }
  function edit(patch: Partial<Development>) {
    if (!dev || frozen) return
    change({ development: { ...dev, confirmed: false, ...patch }, measured: false })
  }
  const { decision, error } = result
  const selected = decision?.winner
  return <section className="panel lab-experiment" id="development-design">
    <div className="panel-header wrap">
      <h2>{t('开发集优化实验')}</h2>
      {!frozen && <button className="text-button" type="button" onClick={() => setRemoving(true)}>{t('移除优化实验')}</button>}
    </div>
    <fieldset disabled={frozen} className="panel-body lab-controls">
      <p>{t('每轮使用相同的开发折、随机种子与预算。先写下允许调整的因素和淘汰规则，再观察表现。测试集留到下一步。')}</p>
      <label>{t('唯一调整的因素')}<textarea maxLength={600} rows={2} value={dev.factor} onChange={e => edit({ factor: e.target.value })} /></label>
      <small className="muted">{t('A 沿用下方固定基线。B1、B2 等代表同一改进机制的候选条件。')}</small>
      {dev.levels.map((level, i) => <div key={i} className="lab-candidate">
        <label>B{i + 1}<input value={level} maxLength={300}
          onChange={e => edit({ levels: dev.levels.map((v, j) => i === j ? e.target.value : v) })} /></label>
        <button type="button" className="icon-button" disabled={dev.levels.length <= 2 || !!dev.input.trim()}
          aria-label={t('移除候选 {n}', { n: i + 1 })} onClick={() => edit({ levels: dev.levels.filter((_, j) => i !== j) })}><Trash2 size={15} /></button>
      </div>)}
      <div><button className="text-button" type="button" disabled={dev.levels.length >= 8 || !!dev.input.trim()}
        onClick={() => edit({ levels: [...dev.levels, ''] })}><Plus size={15} />{t('添加候选条件')}</button></div>
      <label>{t('关键竞争性解释')}<textarea rows={2} maxLength={1500} value={dev.rival} onChange={e => edit({ rival: e.target.value })} /></label>
      <label>{t('如何区分两种解释')}<textarea rows={3} maxLength={1500} value={dev.probe} onChange={e => edit({ probe: e.target.value })} /></label>
      <div className="form-grid">
        <label>{t('风险率定义')}<input value={dev.risk} maxLength={120} onChange={e => edit({ risk: e.target.value })} /></label>
        <label>{t('每轮风险上限（%）')}<input inputMode="decimal" value={dev.ceiling} onChange={e => edit({ ceiling: e.target.value })} maxLength={12} /></label>
        <label>{t('成本口径和单位')}<input value={dev.cost} maxLength={120} onChange={e => edit({ cost: e.target.value })} /></label>
        <label>{t('每轮预算上限')}<input inputMode="decimal" value={dev.budget} onChange={e => edit({ budget: e.target.value })} maxLength={18} /></label>
        <label>{t('近似持平范围（百分点）')}<input inputMode="decimal" value={dev.tolerance} onChange={e => edit({ tolerance: e.target.value })} maxLength={12} /></label>
      </div>
      <p className="notice">{decisionRule(dev, plan.threshold)}</p>
    </fieldset>
    <div className="panel-body form-stack">
      <div className="actions wrap">
        <h3>{t('开发集运行记录')}</h3>
        <button className="text-button" type="button" onClick={() => downloadCsv('开发集优化实验.csv', runTemplate(dev))}>
          <Download size={15}/>{t('下载多轮模板')}</button>
      </div>
      <p className="muted">{metricTitle(plan)} · {t('主指标与风险率按 0–100 填写。每行汇总一组在一轮的表现，轮次可用种子或折号。支持粘贴 CSV 和 Excel 选区。')}</p>
      <label>{t('多轮汇总数据')}<textarea className="lab-pairs" maxLength={500000} rows={5} spellCheck={false}
        readOnly={frozen} placeholder={runColumns.join('\t')} value={dev.input} onChange={e => edit({ input: e.target.value })} /></label>
      {error && <p className="error" role="alert">{t(error)}</p>}
      {decision && <>
        <LabTable table={decisionTable(decision)} />
        <p className="muted">{t('配对轮次')} {decision.count} · {t('增益范围是不同轮次中的最小值和最大值。不能据此推断总体置信区间。')}</p>
        {decision.count < 2 && <p className="notice">{t('只有一轮记录。请增加配对轮次，检查结果是否依赖某个随机种子或开发折。')}</p>}
        <p className={selected ? 'success' : 'notice'} role="status">{selected ?
          t('按当前规则入选') + ' ' + selected.code + ' · ' + selected.label :
          t('本轮没有候选满足全部要求。保留淘汰记录，先复查失败原因。')}</p>
        <label>{t('开发集版本与日志位置')}<input maxLength={400} disabled={frozen} value={dev.source} onChange={e => edit({ source: e.target.value })} /></label>
        <label className="checkbox"><input type="checkbox" disabled={!!paper.lockedAt || !dev.source.trim()} checked={dev.confirmed}
          onChange={e => change({ development: { ...dev, confirmed: e.target.checked }, measured: false })} />{t('已核对开发记录，开发集与保留测试集相互独立。将择优过程写入方案。')}</label>
      </>}
      {frozen && <small className="muted">{t('已有测试配对或方案已锁定。调整开发实验请另起修订版。')}</small>}
    </div>
    {removing && <Modal title={t('移除优化实验')} close={() => setRemoving(false)}>
      <p className="dialog-body">{t('将从当前草稿移除开发集设置与运行记录。已保存的版本仍可打开。')}</p>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => setRemoving(false)}>{t('取消')}</button>
        <button type="button" className="button danger" onClick={() => { change({ development: undefined }); setRemoving(false) }}>{t('确认移除')}</button>
      </footer>
    </Modal>}
  </section>
}
