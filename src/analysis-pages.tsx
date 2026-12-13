import { TechnicalText } from './technical-text'
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ClipboardList, Copy, Download, ListChecks, ListOrdered, Play, Table2 } from 'lucide-react'
import { downloadResult } from './files'
import { copyResultTable } from './result-clipboard'
import { categories, completeCases, dateTime, displayValue, methodName, numberText, percentage, resultRows, sampleRecords } from './research'
import { methodGroups, methods, settingsForMethod, variableFits, type AnalysisMethod, type MethodGroup, type MethodSpec, type VariableKind } from './analysis-methods'
import { analysisFormulas } from './analysis-formulas'
import type { FormulaId } from './analysis-formulas'
import { checkAnalysisAssumptions } from './analysis-assumptions'
import { basicAdvice } from './chart-advice'
import { ChartAdvicePanel } from './chart-advice-panel'
import { AnalysisAssumptionsWindow, AnalysisRangeWindow, type AnalysisColumn } from './analysis-preview'
import { runAnalysis } from './statistical-analysis'
import type { AnalysisChart, AnalysisTable, Cell, Dataset, Project, Result, Settings, Variable } from './research'
import { Empty, errorMessage, Metrics, PageHeading, Paginated } from './ui'

const allMethods = Object.entries(methods) as [AnalysisMethod, MethodSpec][]
const methodSections = methodGroups.map(group => ({ group, methods: allMethods.filter(([, method]) => method.group === group) }))

export function AnalysisPage({ project, settings, setSettings, save, openData, openKnowledge }: {
  project: Project; settings: Settings; setSettings: (settings: Settings) => void
  save: (result: Result) => void; openData: () => void; openKnowledge: (card: FormulaId) => void
}) {
  const data = project.dataset
  const spec: MethodSpec = methods[settings.method]
  const sample = useMemo(() => data && sampleRecords(data, project.rules).included, [data, project.rules])
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState<MethodGroup | undefined>(spec.group)
  const [preview, setPreview] = useState<'range' | 'conditions'>()
  useEffect(() => setExpanded(methods[settings.method].group), [settings.method])

  const configuration = useMemo(() => {
    if (!data || !sample) return undefined
    const { variables } = data
    const multiple = spec.multiple
    const columns: AnalysisColumn[] = []
    const issues: string[] = []
    function select(id: string, label: string, kind: VariableKind) {
      const position = variables.findIndex(item => item.id === id)
      const variable = variables[position]
      if (!variable || !variableFits(variable, kind)) {
        issues.push('请选择有效的' + label)
        return undefined
      }
      if (columns.some(column => column.variable.id === variable.id)) issues.push('各分析角色需要不同的变量')
      else columns.push({ variable, role: label, position })
      return variable
    }
    const outcome = select(settings.outcome, ...spec.outcome)
    const group = spec.second ? select(settings.group, ...spec.second) : undefined
    const extra = multiple ? settings.extra ?? [] : []
    const extraVariables = multiple ? extra.map(id => select(id, multiple.label, multiple.kind)).filter(v => v !== undefined) : []
    if (multiple && (extraVariables.length < multiple.min || extraVariables.length > multiple.max)) {
      issues.push(`${multiple.label}需选择 ${multiple.min}–${multiple.max} 个`)
    }
    const included = issues.length ? undefined : settings.method === 'missing' ? sample : completeCases(sample, columns.map(column => column.variable))
    const conditions = checkAnalysisAssumptions(settings, included, outcome, group, extraVariables, [...new Set(issues)])
    return { outcome, group, extra, columns: columns.sort((a, b) => a.position - b.position), included, conditions }
  }, [data, sample, settings, spec])

  function method(id: AnalysisMethod) {
    setError('')
    setSettings(settingsForMethod(data, id, settings))
  }
  const menu = <nav className="panel procedure-menu" aria-label="统计方法">
    {methodSections.map(({ group: section, methods: procedures }, index) => <section key={section}>
      <h2><button type="button" className="procedure-group-toggle" aria-expanded={expanded === section}
        aria-controls={`procedure-group-${index}`} data-active={spec.group === section}
        onClick={() => setExpanded(expanded === section ? undefined : section)}>
        <TechnicalText text={section} passive /><ChevronDown aria-hidden="true" size={16} />
      </button></h2>
      <div id={`procedure-group-${index}`} className="procedure-methods" hidden={expanded !== section}>
        {procedures.map(([id, procedure]) => <button type="button" key={id} aria-current={settings.method === id ? 'true' : undefined}
          onClick={() => method(id)}><TechnicalText text={procedure.label} passive /></button>)}
      </div>
    </section>)}
  </nav>
  const methodSelect = <label className="procedure-select">分析方法<select data-tip-options aria-label="分析方法" value={settings.method}
    onChange={event => method(event.target.value as AnalysisMethod)}>
    {methodSections.map(({ group, methods: procedures }) => <optgroup label={group} key={group}>
      {procedures.map(([id, procedure]) => <option key={id} value={id}>{procedure.label}</option>)}
    </optgroup>)}
  </select></label>

  if (!data || !sample || !configuration) return <>
    <PageHeading title="分析" />
    <div className="procedure-workspace">
      {menu}
      <section className="panel procedure-settings">
        <div className="panel-header"><h2><TechnicalText text={spec.label} /></h2></div>
        <div className="panel-body form-stack">
          {methodSelect}
          <p className="muted"><TechnicalText text={spec.purpose} /></p>
          <AnalysisFormulas method={settings.method} openKnowledge={openKnowledge} />
          <div><button type="button" className="button primary" onClick={openData}><Table2 size={16} />转到数据页导入数据</button></div>
        </div>
      </section>
    </div>
  </>
  const { outcome, group, extra, columns, included, conditions } = configuration
  const warnings = conditions.filter(condition => condition.state === 'warning').length
  const estimated = included?.length
  const change = (patch: Partial<Settings>) => { setError(''); setSettings({ ...settings, ...patch }) }
  const choices = (kind: VariableKind, omit: string[]) => data.variables.filter(v => variableFits(v, kind) && !omit.includes(v.id))
  function variableSelect(role: [string, VariableKind], value: string, other: string[], onChange: (next: string) => void) {
    const [label, kind] = role
    const items = choices(kind, other)
    return <label><TechnicalText text={label} passive /><select required value={items.some(v => v.id === value) ? value : ''}
      onChange={event => onChange(event.target.value)}>
      <option value="">请选择{label}</option>
      {items.map(variable => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
    </select></label>
  }

  return <>
    <PageHeading title="分析" />
    <div className="procedure-workspace">
      {menu}
      <section className="panel procedure-settings">
        <div className="panel-header"><h2><TechnicalText text={spec.label} /></h2></div>
        <form className="panel-body form-stack" noValidate onSubmit={event => {
          event.preventDefault()
          try { save(runAnalysis(data, project.rules, settings)) } catch (failure) { setError(errorMessage(failure)) }
        }}>
          {methodSelect}
          <p className="muted"><TechnicalText text={spec.purpose} /></p>
          <AnalysisFormulas method={settings.method} outcomeType={outcome?.type} openKnowledge={openKnowledge} />
          <div className="form-grid">
            {variableSelect(spec.outcome, settings.outcome, [group?.id ?? '', ...extra], value => change({ outcome: value, event: undefined }))}
            {spec.second && variableSelect(spec.second, settings.group, [settings.outcome, ...extra], value => change({ group: value }))}
            {spec.parameter && <label><TechnicalText text={spec.parameter} passive /><input type="number" step="any" required value={Number.isNaN(settings.testValue) ? '' : settings.testValue ?? 0}
              onChange={event => change({ testValue: event.target.valueAsNumber })} /></label>}
            {spec.event && <label><TechnicalText text="事件类别" passive /><select required value={settings.event ?? ''} onChange={event => change({ event: event.target.value })}>
              <option value="">请选择事件类别</option>
              {outcome && categories(data, outcome).map(value => <option key={value} value={value}>{displayValue(value, outcome)}</option>)}
            </select></label>}
          </div>
          {spec.multiple && <fieldset className="procedure-predictors">
            <legend><TechnicalText text={spec.multiple.label} />（{spec.multiple.min}–{spec.multiple.max} 个）</legend>
            {choices(spec.multiple.kind, [settings.outcome, group?.id ?? '']).map(variable => {
              const checked = extra.includes(variable.id)
              return <label key={variable.id} className="checkbox">
                <input type="checkbox" checked={checked} disabled={!checked && extra.length >= spec.multiple!.max}
                  onChange={event => change({ extra: event.target.checked ? [...extra, variable.id] : extra.filter(id => id !== variable.id) })} />
                {variable.name}
              </label>
            })}
          </fieldset>}
          <dl className="procedure-sample">
            <div><dt><TechnicalText text="筛选后样本" /></dt><dd>{numberText(sample.length)}</dd></div>
            {estimated !== undefined && <><div><dt>预计有效</dt><dd>{numberText(estimated)}</dd></div>
              <div><dt><TechnicalText text="缺失或无效" /></dt><dd>{numberText(sample.length - estimated)}</dd></div></>}
          </dl>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions wrap analysis-actions">
            <button type="submit" className="button primary"><Play size={16} />运行分析</button>
            <button type="button" className="button secondary" aria-haspopup="dialog" onClick={() => setPreview('range')}>
              <Table2 size={16} /><TechnicalText text="分析范围" passive />
            </button>
            <button type="button" className="button secondary" aria-haspopup="dialog" onClick={() => setPreview('conditions')}>
              <ListChecks size={16} /><TechnicalText text="前提条件" passive />{warnings > 0 && <span className="analysis-warning-count">{warnings} 项警告</span>}
            </button>
          </div>
        </form>
      </section>
    </div>
    {preview === 'range' && <AnalysisRangeWindow data={data} sample={sample} included={included} columns={columns} close={() => setPreview(undefined)} />}
    {preview === 'conditions' && <AnalysisAssumptionsWindow method={spec.label} conditions={conditions} close={() => setPreview(undefined)} />}
  </>
}

function AnalysisFormulas({ method, outcomeType, result, openKnowledge }: {
  method: AnalysisMethod; outcomeType?: Variable['type']; result?: Result['detail']; openKnowledge: (card: FormulaId) => void
}) {
  return <details className="analysis-formulas">
    <summary>计算公式</summary>
    <dl className="analysis-formula-list">
      {analysisFormulas(method, outcomeType, result).map(({ id, label, lines, note }) => <div key={id}>
        <dt><span><TechnicalText text={label} /></span><button type="button" className="text-button" aria-label={`查看知识卡片：${label}`}
          onClick={() => openKnowledge(id)}>查看知识卡片</button></dt>
        <dd>{lines.map(line => <p className="analysis-equation" key={line}><TechnicalText text={line} /></p>)}
          {note && <p className="muted"><TechnicalText text={note} /></p>}
        </dd>
      </div>)}
    </dl>
  </details>
}

export const resultTitle = (result: Result) => result.variableNames.join(' × ')

export function ResultsPage({ results, selected, select, data, openAnalysis, reuse, openKnowledge, openAgent }: {
  results: Result[]; selected: string; select: (id: string) => void; data: Dataset | null
  openAnalysis: () => void; reuse: (settings: Settings) => void; openKnowledge: (card: FormulaId) => void
  openAgent?: () => void
}) {
  const result = results.find(item => item.id === selected) ?? results[0]
  return <>
    <PageHeading title="结果" actions={(result || openAgent) && <>
      {result && <button className="button primary" onClick={() => downloadResult(result)}>
        <Download size={17} /><TechnicalText text="导出 CSV" passive /></button>}
      {openAgent && <button className="button secondary" onClick={openAgent}>查看 Agent 任务记录</button>}
    </>}>查看历史分析及其参与记录。</PageHeading>
    {result ? <div className="results-grid">
      <aside className="panel history" aria-label="分析历史">
        <div className="panel-header"><h2>历史结果</h2><span className="muted">{results.length} 项</span></div>
        {results.map(item => <button key={item.id} aria-pressed={item.id === result.id} onClick={() => select(item.id)}>
          <strong>{resultTitle(item)}</strong><small><TechnicalText text={methodName(item.settings.method)} passive /> · {dateTime(item.createdAt)}</small>
        </button>)}
      </aside>
      <ResultDetail key={result.id} result={result} openKnowledge={openKnowledge} reuse={data?.id === result.dataId ? reuse : undefined}
        edited={data?.id === result.dataId && (data?.revision ?? 0) !== (result.dataRevision ?? 0)} />
    </div> : <Empty title="尚无分析结果" icon={<ClipboardList size={29} />} action={
      <button className="button primary" onClick={openAnalysis}>转到分析</button>
    }>分析完成后，可以在这里查看结果和参与记录。</Empty>}
  </>
}

function ResultDetail({ result, reuse, edited, openKnowledge }: {
  result: Result; reuse?: (settings: Settings) => void; edited: boolean; openKnowledge: (card: FormulaId) => void
}) {
  const [trace, setTrace] = useState(false)
  const [chart, setChart] = useState('')
  const detail = result.detail
  const [header, ...rows] = detail.kind === 'statistical' ? [[]] : resultRows(result)
  const chartIndex = detail.kind === 'crosstab' && chart ? detail.levels.indexOf(chart) : -1
  const chartRows = detail.kind === 'crosstab' && chartIndex >= 0 ? detail.series : []
  return <div className="section-stack">
    <section className="panel">
      <div className="panel-header wrap">
        <h2>{resultTitle(result)}</h2>
        {reuse && <button className="button secondary" onClick={() => reuse(result.settings)}>复用设定</button>}
      </div>
      <div className="panel-body section-stack">
        {edited && <p className="notice">数据已编辑。本页保留运行分析时的结果。</p>}
        <dl className="result-meta">
          <div><dt>分析方法</dt><dd><TechnicalText text={methodName(result.settings.method)} /></dd></div>
          <div><dt>来源</dt><dd>{result.source}</dd></div>
          <div><dt><TechnicalText text="筛选规则" /></dt><dd>{result.rules.length ? result.rules.join('；') : '全部记录'}</dd></div>
          <div><dt>运行时间</dt><dd>{dateTime(result.createdAt)}</dd></div>
        </dl>
        <Metrics items={[
          { label: '筛选后样本', value: result.eligible },
          { label: '参与分析', value: result.included.length },
          { label: '缺失或无效', value: result.missing },
        ]} />
        <AnalysisFormulas method={result.settings.method} result={detail} openKnowledge={openKnowledge} />
      </div>
    </section>
    {detail.kind === 'statistical' ? <>
      {detail.tables.map(output => <OutputTable key={output.title} output={output} />)}
      {detail.chart && <StatChart chart={detail.chart} />}
      {detail.notes.length > 0 && <section className="panel panel-body">
        <ul className="analysis-notes">{detail.notes.map(note => <li key={note}><TechnicalText text={note} /></li>)}</ul>
      </section>}
    </> : <section className="panel">
      <ResultTableHeader table={{ title: methodName(result.settings.method), columns: header.map(String), rows }} />
      <div className="table-scroll" tabIndex={0} role="region" aria-label="分析结果表">
        <table className="result-table">
          <thead><tr>{header.map((value, i) => <th key={i} scope="col" className={i ? 'numeric' : ''}><TechnicalText text={String(value)} /></th>)}</tr></thead>
          <tbody>{rows.slice(0, 200).map((row, index) => <tr key={index}>
            <th scope="row">{row[0]}</th>{row.slice(1).map((value, i) =>
              <td key={i} className="numeric">{typeof value === 'number' ? numberText(value) : value}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      {rows.length > 200 && <p className="table-note">页面显示前 200 行，复制和导出包含全部结果。</p>}
      {detail.kind !== 'numeric' && <p className="table-note"><TechnicalText text={detail.kind === 'crosstab' ?
        '比例以本行分母为准。分母包含该组中两项分析变量均有效的记录。' :
        '比例以分析变量取值有效的全部记录为分母。'} /></p>}
    </section>}
    {detail.kind === 'crosstab' && <section className="panel">
      <div className="panel-header wrap">
        <h2><TechnicalText text="组内比例图" /></h2>
        <select aria-label="图表取值" value={chart} onChange={event => setChart(event.target.value)}>
          <option value="">选择要绘制的取值</option>
          {detail.levels.map(level => <option key={level}>{level}</option>)}
        </select>
      </div>
      {chartRows.length > 0 && <div className="panel-body chart">{chartRows.slice(0, 30).map(row =>
        <div className="chart-row" key={row.name}>
          <span>{row.name}</span><progress value={row.counts[chartIndex]} max={row.total} aria-label={row.name} />
          <strong>{percentage(row.counts[chartIndex], row.total)} <small>({row.counts[chartIndex]}/{row.total})</small></strong>
        </div>)}
        {chartRows.length > 30 && <p className="muted">图表显示前 30 组，结果表包含全部组。</p>}
      </div>}
      <ChartAdvicePanel conditions={['适合比较不同组内同一个裁判结果或类别的比例。', '各组分别用自己的有效记录作分母，同时查看比例和件数。']}
        notices={chartRows.some(row => row.total < 10) ? ['有组的有效记录少于 10 条，个别记录就可能明显改变组内比例。'] : []} />
    </section>}
    <section className="panel">
      <div className="panel-header wrap"><h2>参与分析的记录</h2>
        <button className="button secondary" onClick={() => setTrace(!trace)} aria-expanded={trace}>
          <ListOrdered size={17} />{trace ? '收起记录' : '查看记录'}
        </button></div>
      {trace && <Paginated count={result.included.length}>{(start, end) => <div className="table-scroll" role="region" tabIndex={0} aria-label="参与分析的记录">
        <table><thead><tr><th scope="col"><TechnicalText text="来源行号" /></th><th scope="col">已有编号</th></tr></thead>
          <tbody>{result.included.slice(start, end).map(row => <tr key={row.sourceRow}><td>{row.sourceRow}</td><td>{row.identifier || '—'}</td></tr>)}</tbody>
        </table>
      </div>}</Paginated>}
    </section>
  </div>
}

function formattedCell(value: Cell) {
  if (value === null) return '—'
  if (typeof value !== 'number') return value
  if (!Number.isFinite(value)) return '—'
  if (value && Math.abs(value) < .0001) return value.toExponential(3)
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 5 }).format(value)
}

function OutputTable({ output }: { output: AnalysisTable }) {
  return <section className="panel analysis-output">
    <ResultTableHeader table={output} />
    <div className="table-scroll" role="region" tabIndex={0} aria-label={output.title}>
      <table><thead><tr>{output.columns.map((header, i) => <th scope="col" key={i}><TechnicalText text={header} /></th>)}</tr></thead>
        <tbody>{output.rows.slice(0, 200).map((row, index) => <tr key={index}>
          {row.map((value, i) => <td key={i} className={typeof value === 'number' ? 'numeric' : ''}>{formattedCell(value)}</td>)}
        </tr>)}</tbody></table>
    </div>
    {output.rows.length > 200 && <p className="table-note">页面显示前 200 行，复制和导出包含全部结果。</p>}
  </section>
}

function ResultTableHeader({ table }: { table: AnalysisTable }) {
  const [copying, setCopying] = useState(false)
  const [copied, setCopied] = useState('')
  const [copyFailed, setCopyFailed] = useState(false)

  async function copy(format: 'excel' | 'markdown') {
    setCopying(true)
    setCopied('')
    setCopyFailed(false)
    try {
      await copyResultTable(table, format)
      setCopied(format === 'excel' ? '已复制三线表' : '已复制 Markdown 表格')
    } catch {
      setCopyFailed(true)
    } finally {
      setCopying(false)
    }
  }

  return <div className="panel-header wrap">
    <h2><TechnicalText text={table.title} /></h2>
    <div className="actions wrap result-copy-actions">
      {copied && <span className="success" role="status">{copied}</span>}
      {copyFailed && <span className="save-failed" role="alert">复制失败，请重试</span>}
      <button className="button secondary" type="button" disabled={copying} onClick={() => void copy('excel')}>
        <Copy size={14} aria-hidden="true" /><TechnicalText text="复制为 Excel" passive />
      </button>
      <button className="button secondary" type="button" disabled={copying} onClick={() => void copy('markdown')}>
        <Copy size={14} aria-hidden="true" /><TechnicalText text="复制为 Markdown" passive />
      </button>
    </div>
  </div>
}

function StatChart({ chart }: { chart: AnalysisChart }) {
  if (chart.kind === 'histogram') {
    const maximum = Math.max(1, ...chart.bins.map(item => item.count))
    const count = chart.bins.reduce((total, item) => total + item.count, 0)
    return <section className="panel"><div className="panel-header"><h2><TechnicalText text={chart.title} /></h2></div>
      <div className="panel-body">
        <p className="muted"><TechnicalText text="频数 · 最大组" /> {numberText(maximum)}</p>
        <div className="histogram-plot" style={{ gridTemplateColumns: 'repeat(' + chart.bins.length + ', minmax(0, 1fr))' }}
          role="img" aria-label={chart.title}>
          {chart.bins.map((bin, index) => <span key={index} title={bin.label + ' · ' + bin.count}
            aria-label={bin.label + '，频数 ' + bin.count} style={{ height: 100 * bin.count / maximum + '%' }} />)}
        </div>
        <div className="histogram-axis muted"><span>{chart.bins[0]?.label}</span><span>{chart.bins.at(-1)?.label}</span></div>
      </div>
      <ChartAdvicePanel conditions={basicAdvice.histogram} notices={chart.bins.length === 1 ? ['当前图中只有一个箱，可结合原始取值查看变化。']
        : count < 20 ? [`图中只有 ${numberText(count)} 个有效值，样本形状可能对分箱敏感。`] : []} />
    </section>
  }
  const xs = chart.points.map(point => point[0]), ys = chart.points.map(point => point[1])
  const xMin = Math.min(...xs), xMax = Math.max(...xs), yMin = Math.min(...ys), yMax = Math.max(...ys)
  return <section className="panel">
    <div className="panel-header"><h2><TechnicalText text="散点图" /></h2></div>
    <div className="panel-body">
      <p className="muted">{chart.y}<TechnicalText text="（纵轴） ·" /> {numberText(yMin)}–{numberText(yMax)}</p>
      <div className="scatter-plot" role="img" aria-label={chart.x + ' 与 ' + chart.y + ' 的散点图'}>
        {chart.points.map(([x, y], i) => <span key={i} title={x + ' / ' + y}
          style={{ left: 4 + 92 * (x - xMin) / (xMax - xMin || 1) + '%', bottom: 4 + 92 * (y - yMin) / (yMax - yMin || 1) + '%' }} />)}
      </div>
      <p className="muted">{chart.x}<TechnicalText text="（横轴） ·" /> {numberText(xMin)}–{numberText(xMax)} · {chart.points.length} 点</p>
    </div>
    <ChartAdvicePanel conditions={basicAdvice.scatter} notices={xMin === xMax || yMin === yMax ? ['图中至少一个坐标没有变化。']
      : chart.points.length < 5 ? [`图中只有 ${numberText(chart.points.length)} 对观测，个别点可能明显影响趋势。`] : []} />
  </section>
}
