import { useState } from 'react'
import { BookOpen, Clipboard, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from '../interface-language'
import { makeId } from '../research'
import { LabTable } from './lab-ui'
import { PrecisionPanel } from './precision-panel'
import { MechanismPanel } from './mechanism-panel'
import { DevelopmentPanel } from './development-panel'
import { contrastTable, hypothesis, sources, steps } from './protocol'
import type { Citation, DesignStep, Paper, Protocol } from './protocol'
import { metricChoices, metrics } from './topics'
import type { Metric } from './topics'

type Edit = (patch: Partial<Protocol>) => void
type TextField = Exclude<keyof Protocol, 'track' | 'topicId' | 'citations' | 'metric' | 'threshold' | 'k' | 'seed'>

function Literature({ plan, change, locked }: { plan: Protocol; change: Edit; locked: boolean }) {
  const t = useTranslation()
  const [copied, setCopied] = useState('')
  function edit(id: string, patch: Partial<Citation>) {
    change({ citations: plan.citations.map(item => item.id === id ? { ...item, ...patch, checked: patch.checked ?? false } : item) })
  }
  function add(title = '', link = '') {
    const entry: Citation = { id: makeId(), title, locator: link, finding: '', gap: '', checked: false }
    change({ citations: [...plan.citations, entry] })
  }
  return <section className="panel" id="design-citations" tabIndex={-1}>
    <div className="panel-header wrap"><h2>{t('文献与研究缺口')}</h2>
      <button className="text-button" type="button" disabled={locked} onClick={() => add()}><Plus size={16} />{t('添加文献')}</button>
    </div>
    <div className="panel-body form-stack">
      <p className="muted">{t('线索供检索原文。核对页码、表号和研究边界后，勾选已核读才能写入方案。')}</p>
      <details className="lab-help">
        <summary>{t('查看文献线索')} · {sources[plan.track].length}</summary>
        {sources[plan.track].map(source => <article className="lab-citation" key={source.link}>
          <h3><BookOpen size={14} /> {source.title}</h3>
          <p>{source.takeaway}</p>
          <div className="actions wrap">
            <a href={source.link} target="_blank" rel="noreferrer">{source.link}</a>
            <button type="button" className="text-button" onClick={async () => {
              try { await navigator.clipboard.writeText(source.link); setCopied(source.link) } catch { setCopied('failed') }
            }}><Clipboard size={14} />{t(copied === source.link ? '已复制' : '复制链接')}</button>
            <button type="button" className="text-button" disabled={locked || plan.citations.some(c => c.title === source.title)}
              onClick={() => add(source.title, source.link)}>{t('加入核读清单')}</button>
          </div>
        </article>)}
        {copied === 'failed' && <p role="alert" className="error">{t('复制失败，请重试')}</p>}
      </details>
      {plan.citations.map((entry, index) => <fieldset key={entry.id} className="lab-controls lab-citation" disabled={locked}>
        <div className="lab-row-nav"><strong>{t('文献')} {index + 1}</strong>
          <button type="button" className="icon-button" aria-label={t('移除文献 {n}', { n: index + 1 })}
            onClick={() => change({ citations: plan.citations.filter(c => c.id !== entry.id) })}>
            <Trash2 size={15} /></button>
        </div>
        <label>{t('完整题录')}<input type="text" maxLength={600} value={entry.title} onChange={e => edit(entry.id, { title: e.target.value })} /></label>
        <label>{t('原文链接、页码或表号')}<input type="text" maxLength={500} value={entry.locator} onChange={e => edit(entry.id, { locator: e.target.value })} /></label>
        <div className="form-grid">
          <label>{t('已有研究的证据')}<textarea rows={3} maxLength={1200} value={entry.finding} onChange={e => edit(entry.id, { finding: e.target.value })} /></label>
          <label>{t('尚未回答的问题')}<textarea rows={3} maxLength={1200} value={entry.gap} onChange={e => edit(entry.id, { gap: e.target.value })} /></label>
        </div>
        <label className="checkbox"><input type="checkbox" checked={entry.checked}
          disabled={![entry.title, entry.locator, entry.finding, entry.gap].every(s => s.trim())}
          onChange={e => edit(entry.id, { checked: e.target.checked })} />{t('已核读原文并核对上述内容')}</label>
      </fieldset>)}
    </div>
  </section>
}

export function DesignFields({ step, paper, change, update, locked }: {
  step: DesignStep; paper: Paper; change: Edit; update: (patch: Partial<Paper>) => void; locked: boolean
}) {
  const t = useTranslation()
  const plan = paper.plan
  const hasData = !!paper.pairs.trim() || !!paper.development?.input.trim()
  const track = plan.track
  function field(id: TextField, label: string, rows = 3, hint = '') {
    const props = { id: 'design-' + id, value: plan[id], maxLength: id === 'title' ? 160 : 4000, placeholder: hint,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change({ [id]: e.target.value }) }
    return <label>{t(label)}{rows === 1 ? <input {...props} /> : <textarea rows={rows} {...props} />}</label>
  }
  function numeric(id: 'threshold' | 'k' | 'seed', title: string, min: number, max: number) {
    return <label>{t(title)}<input id={'design-' + id} type="number" step={id === 'threshold' ? 'any' : 1}
      disabled={hasData && id === 'k' || id === 'threshold' && !!paper.pairs.trim() && !!paper.development}
      min={min} max={max} required value={plan[id]} onChange={e => change({ [id]: Number(e.target.value) })} /></label>
  }
  if (step === steps[0]) return <>
    <section className="panel">
      <div className="panel-header"><h2>{t('把研究瓶颈写成可检验的问题')}</h2></div>
      <fieldset disabled={locked} className="panel-body lab-controls">
        {field('title', '论文题目', 1)}
        {field('question', '研究问题', 2)}
        {field('puzzle', '现有方案的瓶颈与竞争性解释')}
        {field('mechanism', '改动为什么可能有效')}
        {field('contribution', '预期贡献与适用条件', 2)}
      </fieldset>
    </section>
    <Literature plan={plan} locked={locked} change={change} />
  </>
  if (step === steps[1]) return <>
    <section className="panel">
      <div className="panel-header"><h2>{t('界定样本与参照答案')}</h2></div>
      <fieldset className="panel-body lab-controls" disabled={locked}>
        {field('corpus', '语料来源与纳排标准', 3)}
        {field('unit', '独立评价单位与同源组')}
        {field('sample', '样本量与精度依据', 3, '写明独立组数、分层分布、试点差值的波动及目标区间宽度。')}
        {field('gold', '参照答案与标注一致性', 4)}
      </fieldset>
    </section>
    <PrecisionPanel paper={paper} update={update} />
    <section className="panel">
      <div className="panel-header"><h2>{t('控制泄漏与选择偏差')}</h2></div>
      <fieldset className="panel-body lab-controls" disabled={locked}>
        {field('boundary', '输入信息边界', 4)}
        {field('split', '训练、开发与保留测试集', 4)}
        {field('privacy', '授权、去标识与留存', 3, '记录数据取得方式、可用范围、敏感字段处理和销毁时间。')}
      </fieldset>
    </section>
  </>
  return <>
    <DevelopmentPanel paper={paper} change={update} />
    <section className="panel">
      <div className="panel-header"><h2>{t('找出改进来自哪里')}</h2></div>
      <fieldset className="panel-body lab-controls" disabled={locked}>
        {field('baseline', 'A · 可复现的基线')}
        {field('treatment', 'B · 只改变要检验的机制')}
        {field('ablation', 'C · 移除关键组件的消融对照')}
        {field('controls', '各组共同控制的条件')}
        {field('budget', '等预算条件与停止标准', 3, '写明硬件、每组调用或训练次数、总令牌或人工时间上限，确定停止调参条件。')}
      </fieldset>
    </section>
    <MechanismPanel paper={paper} update={update} />
    <section className="panel">
      <div className="panel-header"><h2>{t('设定改进的判定标准')}</h2></div>
      <fieldset className="panel-body lab-controls" disabled={locked}>
        <div className="form-grid">
          <label>{t('主指标')}<select id="design-metric" value={plan.metric} disabled={hasData}
            onChange={e => change({ metric: e.target.value as Metric })}>
            {metricChoices[track].map(id => <option key={id} value={id}>{t(metrics[id].name)}</option>)}
          </select></label>
          {track === 'search' && numeric('k', '检索深度 K', 1, 100)}
          {numeric('threshold', '最小改进（百分点）', 0, 100)}
          {numeric('seed', '重采样种子', 0, 4294967295)}
        </div>
        <p className="muted">{metrics[plan.metric].definition}</p>
        {hasData && <p className="muted">{t('已有实验数据。更换主指标或检索深度前，请另起修订版，避免旧数据被重新解释。')}</p>}
        <p className="notice">{hypothesis(plan)}</p>
        {field('rationale', '阈值的实际意义', 2)}
        {field('guard', '代价指标与不可接受的退步')}
        {field('falsifier', '何种结果会推翻解释')}
      </fieldset>
    </section>
    <section className="panel">
      <div className="panel-header"><h2>{t('稳健性与负结果')}</h2></div>
      <fieldset className="panel-body lab-controls" disabled={locked}>
        {field('check', '异质性与复验')}
        {field('errors', '错误分析维度', 2)}
        {field('risks', '偏差、限制与可推广边界')}
      </fieldset>
      <div className="panel-body"><LabTable table={contrastTable(plan, paper.development)} /></div>
    </section>
  </>
}
