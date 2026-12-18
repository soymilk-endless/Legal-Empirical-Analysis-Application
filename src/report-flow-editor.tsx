import { useTranslation } from './interface-language'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { agentChartTypes } from './agent-chart'
import type { AgentChartType } from './agent-chart'
import { methodGroups, methods } from './analysis-methods'
import type { AnalysisMethod } from './analysis-methods'
import { makeId } from './research'
import { agentPlanLimits, tableMethods } from './report-workflow'
import type { ReportNode } from './report-workflow'

function definition(node: ReportNode) {
  if (node.kind === 'automatic') return '由 AI 根据研究问题建议适用的统计、表格或图。'
  if (node.kind === 'chart') return agentChartTypes.find(chart => chart.id === node.chart)?.purpose
  return methods[node.method].purpose
}

export function ReportFlowEditor({ nodes, change, disabled, local }: { local: boolean; nodes: ReportNode[]; change: (nodes: ReportNode[]) => void; disabled: boolean }) {
  const t = useTranslation()
  const charts = nodes.filter(node => node.kind === 'chart').length
  const statistics = nodes.filter(node => node.kind === 'analysis' || node.kind === 'table').length
  function update(node: ReportNode) {
    change(nodes.map(item => item.id === node.id ? node : item))
  }
  function move(index: number, delta: number) {
    const reordered = [...nodes]
    const [node] = reordered.splice(index, 1)
    reordered.splice(index + delta, 0, node)
    change(reordered)
  }
  function add(kind: ReportNode['kind']) {
    const id = makeId()
    if (kind === 'automatic') change([...nodes, { id, kind }])
    if (kind === 'chart') change([...nodes, { id, kind, chart: 'bar' }])
    if (kind === 'table') change([...nodes, { id, kind, method: 'describe' }])
    if (kind === 'analysis') change([...nodes, { id, kind, method: 'welch' }])
  }

  return <div className="report-flow-editor form-stack" aria-label={t('分析流程节点')}>
    {!!nodes.length && <ol className="report-nodes">
      {nodes.map((node, index) => <li key={node.id} className="report-node">
        <div className="report-node-header">
          <div className="report-node-content">
            {node.kind === 'automatic' && <strong>{t(local ? '本机概览' : 'AI 自动推荐')}</strong>}
            {node.kind === 'chart' && <label>{t('必选图表')}<select aria-label={t('必选图表')} value={node.chart} disabled={disabled}
              onChange={event => update({ ...node, chart: event.target.value as AgentChartType })}>
              {agentChartTypes.map(chart => <option key={chart.id} value={chart.id}>{t(chart.label)}</option>)}
            </select></label>}
            {node.kind === 'table' && <label>{t('必选表格')}<select aria-label={t('必选表格')} value={node.method} disabled={disabled}
              onChange={event => update({ ...node, method: event.target.value as keyof typeof tableMethods })}>
              {Object.entries(tableMethods).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
            </select></label>}
            {node.kind === 'analysis' && <label>{t('必选统计方法')}<select aria-label={t('必选统计方法')} value={node.method} disabled={disabled}
              onChange={event => update({ ...node, method: event.target.value as AnalysisMethod })}>
              {methodGroups.map(group => <optgroup label={t(group)} key={group}>
                {Object.entries(methods).filter(([, method]) => method.group === group)
                  .map(([id, method]) => <option value={id} key={id}>{t(method.label)}</option>)}
              </optgroup>)}
            </select></label>}
          </div>
          <div className="actions wrap">
            <button type="button" className="icon-button" title={t('上移')} aria-label={t('上移第 {number} 个节点', { number: index + 1 })}
              disabled={disabled || index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
            <button type="button" className="icon-button" title={t('下移')} aria-label={t('下移第 {number} 个节点', { number: index + 1 })}
              disabled={disabled || index === nodes.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
            <button type="button" className="icon-button" title={t('移除节点')} aria-label={t('移除第 {number} 个节点', { number: index + 1 })}
              disabled={disabled} onClick={() => change(nodes.filter(item => item.id !== node.id))}><Trash2 size={16} /></button>
          </div>
        </div>
        <p className="muted">{local && node.kind === 'automatic'
          ? t('按问题中的列名和字段类型生成描述性图表。未匹配时按列顺序预选，执行前可调整变量。')
          : t(definition(node) ?? '')}</p>
      </li>)}
    </ol>}
    <div className="actions wrap">
      <select aria-label={t('添加节点')} disabled={disabled} value="" onChange={event => {
        if (event.target.value) add(event.target.value as ReportNode['kind'])
      }}>
        <option value="">{t('＋ 添加节点')}</option>
        <option value="automatic" disabled={nodes.some(node => node.kind === 'automatic')}>{t(local ? '本机概览' : 'AI 自动推荐')}</option>
        <option value="chart" disabled={charts >= agentPlanLimits.chart}>{t('必选图表')}</option>
        <option value="table" disabled={statistics >= agentPlanLimits.analysis}>{t('必选表格')}</option>
        <option value="analysis" disabled={statistics >= agentPlanLimits.analysis}>{t('必选统计方法')}</option>
      </select>
      {!nodes.length && <p className="notice">{t('至少添加一个分析节点。')}</p>}
    </div>
  </div>
}
