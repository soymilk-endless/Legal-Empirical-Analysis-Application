import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ClipboardList, Copy, Download, ListChecks, ListOrdered, FileText, Play, Search, Square, Table2 } from 'lucide-react'
import { downloadResult } from './files'
import { CrossResultTable, TableViewport } from './result-table'
import { percentagePointGap } from './crosstab-summary'
import { copyResultTable } from './result-clipboard'
import { categories, compatibleRule, completeCases, dateTime, displayValue, methodName, numberText, percentage, resultRows, resultTitle, ruleName, sameRules, sampleRecords, variableById, worksheetSource } from './research'
import { methodGroups, methods, settingsForMethod, variableFits, type AnalysisMethod, type MethodGroup, type MethodSpec, type VariableKind } from './analysis-methods'
import { analysisFormulas } from './analysis-formulas'
import type { FormulaId } from './analysis-formulas'
import { checkAnalysisAssumptions } from './analysis-assumptions'
import { basicAdvice } from './chart-advice'
import { ChartAdvicePanel } from './chart-advice-panel'
import { AnalysisAssumptionsWindow, AnalysisRangeWindow, type AnalysisColumn } from './analysis-preview'
import { analyzeLocally } from './analysis-job'
import type { AnalysisChart, AnalysisTable, Cell, Dataset, Project, Result, Rule, Settings, Variable } from './research'
import { Empty, errorMessage, Metrics, Modal, PageHeading, Paginated } from './ui'

const ResultExport = lazy(() => import('./result-export-dialog'))
const allMethods = Object.entries(methods) as [AnalysisMethod, MethodSpec][]
const methodSections = methodGroups.map(group => ({ group, methods: allMethods.filter(([, method]) => method.group === group) }))

export function AnalysisPage({ project, settings, setSettings, save, openData, openKnowledge }: {
  project: Project; settings: Settings; setSettings: (settings: Settings) => void
  save: (result: Result) => void; openData: () => void; openKnowledge: (card: FormulaId) => void
}) {
  const t = useTranslation()
  const data = project.dataset
  const spec: MethodSpec = methods[settings.method]
  const sample = useMemo(() => data && sampleRecords(data, project.rules).included, [data, project.rules])
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [running, setRunning] = useState(false)
  const [stopped, setStopped] = useState(false)
  const active = useRef<AbortController>(undefined)
  useEffect(() => () => active.current?.abort(), [])
  function cancel() {
    active.current?.abort()
    active.current = undefined
    setRunning(false)
    setStopped(true)
  }
  useEffect(() => { if (active.current) cancel() }, [project.id, data?.id, data?.revision, settings])
  async function run() {
    if (active.current || !data) return
    const controller = new AbortController()
    active.current = controller
    setRunning(true); setError(''); setStopped(false)
    try {
      const result = await analyzeLocally(data, project.rules, settings, controller.signal)
      if (!controller.signal.aborted) save(result)
    } catch (problem) {
      if (!controller.signal.aborted) setError(errorMessage(problem))
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = undefined
        setRunning(false)
      }
    }
  }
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
    setQuery('')
    setSettings(settingsForMethod(data, id, settings))
  }
  const keywords = query.normalize('NFKC').toLowerCase().trim().split(/\s+/u)
  const matches = query.trim() ? allMethods.filter(([key, info]) => {
    const terms = [key, info.label, info.group, info.purpose, t(info.label), t(info.group), t(info.purpose)].join(' ').normalize('NFKC').toLowerCase()
    return keywords.every(token => terms.includes(token))
  }) : undefined
  const menu = <nav className="panel procedure-menu" aria-label={t('统计方法')}>
    <div className="catalog-search"><Search size={15} />
      <input type="search" value={query} aria-label={t('查找分析方法')} placeholder={t('查找分析方法')}
        onChange={e => setQuery(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches?.length === 1) method(matches[0][0])
        }} />
    </div>
    {matches ? matches.length ? matches.map(([key, info]) =>
      <button type="button" key={key} onClick={() => method(key)} aria-current={settings.method === key ? 'true' : undefined}>
        {t(info.label)}</button>) : <p className="muted">{t('没有匹配的方法。')}</p> :
    methodSections.map(({ group: section, methods: procedures }, index) => <section key={section}>
      <h2><button type="button" className="procedure-group-toggle" aria-expanded={expanded === section}
        aria-controls={`procedure-group-${index}`} data-active={spec.group === section}
        onClick={() => setExpanded(expanded === section ? undefined : section)}>
        <TechnicalText text={t(section)} passive /><ChevronDown aria-hidden="true" size={16} />
      </button></h2>
      <div id={`procedure-group-${index}`} className="procedure-methods" hidden={expanded !== section}>
        {procedures.map(([id, procedure]) => <button type="button" key={id} aria-current={settings.method === id ? 'true' : undefined}
          onClick={() => method(id)}><TechnicalText text={t(procedure.label)} passive /></button>)}
      </div>
    </section>)}
  </nav>
  const methodSelect = <label className="procedure-select">{t('分析方法')}<select data-tip-options aria-label={t('分析方法')} value={settings.method}
    onChange={event => method(event.target.value as AnalysisMethod)}>
    {methodSections.map(({ group, methods: procedures }) => <optgroup label={t(group)} key={group}>
      {procedures.map(([id, procedure]) => <option key={id} value={id}>{t(procedure.label)}</option>)}
    </optgroup>)}
  </select></label>

  if (!data || !sample || !configuration) return <>
    <PageHeading title={t('统计分析')} />
    <div className="procedure-workspace">
      {menu}
      <section className="panel procedure-settings">
        <div className="panel-header"><h2><TechnicalText text={t(spec.label)} /></h2></div>
        <div className="panel-body form-stack">
          {methodSelect}
          <p className="muted"><TechnicalText text={t(spec.purpose)} /></p>
          <AnalysisFormulas method={settings.method} openKnowledge={openKnowledge} />
          <div><button type="button" className="button primary" onClick={openData}><Table2 size={16} />{t('转到数据页导入数据')}</button></div>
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
    return <label><TechnicalText text={t(label)} passive /><select required value={items.some(v => v.id === value) ? value : ''}
      onChange={event => onChange(event.target.value)}>
      <option value="">{t('请选择{label}', { label: t(label) })}</option>
      {items.map(variable => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
    </select></label>
  }

  return <>
    <header className="work-title">
      <div><h1>{t('统计分析')}</h1>
        <p>{worksheetSource(data)} · {t('{count} 个变量', { count: data.variables.length })} · {project.rules.length ?
          t('{n} 条样本规则', { n: project.rules.length }) : t('全部记录')}</p>
      </div>
      <button type="button" className="button secondary" onClick={openData}><Table2 size={16} />{t('查看数据')}</button>
    </header>
    <div className="procedure-workspace">
      {menu}
      <section className="panel procedure-settings">
        <div className="panel-header"><h2><TechnicalText text={t(spec.label)} /></h2></div>
        <form className="panel-body form-stack" noValidate onSubmit={event => {
          event.preventDefault()
          void run()
        }}>
          {methodSelect}
          <p className="muted"><TechnicalText text={t(spec.purpose)} /></p>
          <AnalysisFormulas method={settings.method} outcomeType={outcome?.type} openKnowledge={openKnowledge} />
          <div className="form-grid">
            {variableSelect(spec.outcome, settings.outcome, [group?.id ?? '', ...extra], value => change({ outcome: value, event: undefined }))}
            {spec.second && variableSelect(spec.second, settings.group, [settings.outcome, ...extra], value => change({ group: value }))}
            {spec.parameter && <label><TechnicalText text={t(spec.parameter)} passive /><input type="number" step="any" required value={Number.isNaN(settings.testValue) ? '' : settings.testValue ?? 0}
              onChange={event => change({ testValue: event.target.valueAsNumber })} /></label>}
            {spec.event && <label><TechnicalText text={t('事件类别')} passive /><select required value={settings.event ?? ''} onChange={event => change({ event: event.target.value })}>
              <option value="">{t('请选择事件类别')}</option>
              {outcome && categories(data, outcome).map(value => <option key={value} value={value}>{displayValue(value, outcome)}</option>)}
            </select></label>}
          </div>
          {spec.multiple && <fieldset className="procedure-predictors">
            <legend><TechnicalText text={t(spec.multiple.label)} />（{spec.multiple.min}–{spec.multiple.max} 个）</legend>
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
            <div><dt><TechnicalText text={t('筛选后样本')} /></dt><dd>{numberText(sample.length)}</dd></div>
            {estimated !== undefined && <><div><dt>{t('预计有效')}</dt><dd>{numberText(estimated)}</dd></div>
              <div><dt><TechnicalText text={t('缺失或无效')} /></dt><dd>{numberText(sample.length - estimated)}</dd></div></>}
          </dl>
          {error && <p className="error" role="alert">{error}</p>}
          {stopped && <p className="muted" role="status">{t('分析已停止，未写入结果。')}</p>}
          <div className="actions wrap analysis-actions">
            {running ? <>
              <button type="button" className="button secondary" onClick={cancel}><Square size={14} />{t('停止分析')}</button>
              <span role="status">{t('正在计算…')}</span>
            </> : <button type="submit" className="button primary"><Play size={16} />{t('运行分析')}</button>}
            <button type="button" className="button secondary" aria-haspopup="dialog" onClick={() => setPreview('range')}>
              <Table2 size={16} /><TechnicalText text={t('分析范围')} passive />
            </button>
            <button type="button" className="button secondary" aria-haspopup="dialog" onClick={() => setPreview('conditions')}>
              <ListChecks size={16} /><TechnicalText text={t('前提条件')} passive />{warnings > 0 && <span className="analysis-warning-count">{warnings} 项警告</span>}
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
  const t = useTranslation()
  return <details className="analysis-formulas">
    <summary>{t('计算公式')}</summary>
    <dl className="analysis-formula-list">
      {analysisFormulas(method, outcomeType, result).map(({ id, label, lines, note }) => <div key={id}>
        <dt><span><TechnicalText text={t(label)} /></span><button type="button" className="text-button" aria-label={t('查看知识卡片：{label}', { label: t(label) })}
          onClick={() => openKnowledge(id)}>{t('查看知识卡片')}</button></dt>
        <dd>{lines.map(line => <p className="analysis-equation" key={line}><TechnicalText text={line} /></p>)}
          {note && <p className="muted"><TechnicalText text={note} /></p>}
        </dd>
      </div>)}
    </dl>
  </details>
}

export function ResultsPage({ results, selected, select, data, rules, jump, openAnalysis, reuse, openKnowledge, openAgent }: {
  results: Result[]; selected: string; select: (id: string) => void; data: Dataset | null
  rules: Rule[]; jump: (row: number) => void
  openAnalysis: () => void; reuse: (settings: Settings, rules?: Rule[]) => void; openKnowledge: (card: FormulaId) => void
  openAgent?: () => void
}) {
  const t = useTranslation()
  const result = results.find(item => item.id === selected) ?? results[0]
  const [reviewing, setReviewing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    if (!query.trim()) return results
    const tokens = query.trim().normalize('NFKC').toLowerCase().split(/\s+/u)
    return results.filter(row => {
      const method = methodName(row.settings.method)
      const words = [method, t(method), row.source, ...row.variableNames, ...row.rules].join(' ').normalize('NFKC').toLowerCase()
      return tokens.every(token => words.includes(token))
    })
  }, [query, results, t])
  const changed = !!result && (result.ruleSnapshot ? !sameRules(result.ruleSnapshot, rules) :
    !!data && JSON.stringify(result.rules) !== JSON.stringify(rules.map(rule => ruleName(data, rule))))
  const edited = !!result && data?.id === result.dataId && (data?.revision ?? 0) !== (result.dataRevision ?? 0)
  return <>
    <header className="work-title">
      <div><h1>{t('分析结果')}</h1><p>{t('查看历史分析及其参与记录。')}</p></div>
      <div className="actions wrap">
        {openAgent && <button className="button secondary" onClick={openAgent}>{t('查看 Agent 任务记录')}</button>}
        {result && <>
          <button className="button secondary" onClick={() => downloadResult(result)}>
            <Download size={16} />{t('导出 CSV')}</button>
          <button className="button primary" onClick={() => setExporting(true)}><FileText size={16} />{t('导出结果报告')}</button>
        </>}
      </div>
    </header>
    {exporting && result && <Suspense fallback={<p role="status">{t('正在加载…')}</p>}>
      <ResultExport results={results} current={result} close={() => setExporting(false)} />
    </Suspense>}
    {result ? <div className="results-grid">
      <aside className="panel history" aria-label={t('分析历史')}>
        <div className="history-toolbar">
          <div className="panel-header"><h2>{t('历史结果')}</h2><span className="muted" role="status">{filtered.length}{query.trim() && ' / ' + results.length}</span></div>
          {results.length > 1 && <div className="catalog-search"><Search size={15} />
            <input type="search" placeholder={t('方法、变量或工作表')} aria-label={t('搜索历史结果')} maxLength={120} value={query}
              onChange={e => setQuery(e.target.value)} onKeyDown={e => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && filtered.length === 1) select(filtered[0].id)
              }} />
          </div>}
        </div>
        {filtered.map(item => <button key={item.id} aria-pressed={item.id === result.id} onClick={() => select(item.id)}>
          <strong>{resultTitle(item)}</strong><small>{t(methodName(item.settings.method))} · {dateTime(item.createdAt)}</small>
        </button>)}
        {!filtered.length && <p className="panel-body muted">{t('没有匹配的结果。')}</p>}
      </aside>
      <ResultDetail key={result.id} result={result} openKnowledge={openKnowledge}
        jump={data?.id === result.dataId ? jump : undefined}
        reuse={data?.id === result.dataId ? next => {
          if (edited || changed || result.preparation?.length) setReviewing(true)
          else reuse(next)
        } : undefined} changed={changed} edited={edited} />
      {reviewing && data && <ReuseSettings result={result} data={data} rules={rules} changed={changed} edited={edited}
        close={() => setReviewing(false)} reuse={reuse} />}
    </div> : <Empty title={t('尚无分析结果')} icon={<ClipboardList size={29} />} action={
      <button className="button primary" onClick={openAnalysis}>{t('转到分析')}</button>
    }>{t('分析完成后，可以在这里查看结果和参与记录。')}</Empty>}
  </>
}

function ReuseSettings({ result, data, changed, edited, rules, close, reuse }: {
  result: Result; data: Dataset; changed: boolean; edited: boolean; rules: Rule[]; close: () => void
  reuse: (settings: Settings, rules?: Rule[]) => void
}) {
  const t = useTranslation()
  const snapshot = result.ruleSnapshot
  const canRestore = !!snapshot && snapshot.every(rule => compatibleRule(variableById(data, rule.variable), rule))
  const settings = edited ? settingsForMethod(data, result.settings.method, result.settings) : result.settings
  return <Modal title={t('复用分析设定')} close={close}>
    <div className="dialog-body form-stack">
      {edited && <p className="notice">{t('工作表已编辑。复用会在当前数据上重新分析，请核对变量类型、编码与缺失值。')}</p>}
      {!!result.preparation?.length && <p>{t('原分析包含任务内的数据处理。以下步骤需单独复核。')} {result.preparation.join(' · ')}</p>}
      {changed && <>
        <div><h3>{t('运行时的筛选')}</h3><p>{result.rules.join(' · ') || t('全部记录')}</p></div>
        <div><h3>{t('当前筛选')}</h3><p>{rules.map(rule => ruleName(data, rule)).join(' · ') || t('全部记录')}</p></div>
        <p className="muted">{t(canRestore ? '恢复会替换该工作表当前的样本规则，历史结果保持不变。' :
          '旧结果缺少可还原的规则，或当前变量类型已不兼容。可使用当前筛选继续。')}</p>
      </>}
    </div>
    <footer className="dialog-actions wrap">
      <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
      <button type="button" className="button primary" onClick={() => reuse(settings)}>{t('使用当前筛选')}</button>
      {changed && canRestore && <button type="button" className="button secondary"
        onClick={() => reuse(settings, snapshot.map(rule => ({ ...rule })))}>{t('恢复原筛选并复用')}</button>}
    </footer>
  </Modal>
}

function ResultDetail({ result, reuse, jump, changed, edited, openKnowledge }: {
  jump?: (row: number) => void; changed: boolean
  result: Result; reuse?: (settings: Settings) => void; edited: boolean; openKnowledge: (card: FormulaId) => void
}) {
  const t = useTranslation()
  const [trace, setTrace] = useState(false)
  const [keyword, setKeyword] = useState('')
  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return q ? result.included.filter(item => item.identifier.toLowerCase().includes(q) || String(item.sourceRow) === q) : result.included
  }, [keyword, result])
  const detail = result.detail
  const [chart, setChart] = useState(() => detail.kind === 'crosstab' ? detail.levels[0] ?? '' : '')
  const { header, rows } = useMemo(() => {
    const [header, ...rows] = result.detail.kind === 'statistical' ? [[]] : resultRows(result)
    return { header, rows }
  }, [result])
  const chartIndex = detail.kind === 'crosstab' && chart ? detail.levels.indexOf(chart) : -1
  const chartRows = detail.kind === 'crosstab' && chartIndex >= 0 ? detail.series : []
  const gap = percentagePointGap(chartRows, chartIndex)
  return <div className="section-stack">
    <section className="panel result-summary">
      <div className="panel-header wrap">
        <h2>{resultTitle(result)}{result.synthetic && <span className="pill">{t('模拟数据')}</span>}</h2>
        {reuse && <button className="button secondary" onClick={() => reuse(result.settings)}>{t('复用设定')}</button>}
      </div>
      <div className="panel-body section-stack">
        {!reuse && <p className="notice">{t('原工作表已移除。可查看当时的分析结果和参与记录。')}</p>}
        {changed && reuse && <p className="notice">{t('当前工作表的样本筛选与运行时不同。复用时可核对规则。')}</p>}
        {edited && <p className="notice">{t('数据已编辑。本页保留运行分析时的结果。')}</p>}
        <dl className="result-meta">
          <div><dt>{t('分析方法')}</dt><dd><TechnicalText text={t(methodName(result.settings.method))} /></dd></div>
          <div><dt>{t('来源')}</dt><dd>{result.source}</dd></div>
          <div><dt><TechnicalText text={t('筛选规则')} /></dt><dd>{result.rules.length ? result.rules.join('；') : t('全部记录')}</dd></div>
          <div><dt>{t('运行时间')}</dt><dd>{dateTime(result.createdAt)}</dd></div>
        </dl>
        <Metrics items={[
          { label: '筛选后样本', value: result.eligible },
          { label: '参与分析', value: result.included.length },
          { label: '缺失或无效', value: result.missing },
        ]} />
        {!!result.preparation?.length && <ul className="analysis-notes">
          {result.preparation.map(text => <li key={text}>{text}</li>)}
        </ul>}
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
      <ResultPages count={rows.length}>{(start, end) =>
      <TableViewport label={t('分析结果表')} columns={header.length}>
        {detail.kind === 'crosstab' ? <CrossResultTable first={String(header[0])} levels={detail.levels}
          rows={rows.slice(start, end)} active={chartIndex} /> : <table className="result-table">
          <thead><tr>{header.map((value, i) => <th key={i} scope="col" className={i ? 'numeric' : ''}><TechnicalText text={String(value)} /></th>)}</tr></thead>
          <tbody>{rows.slice(start, end).map((row, index) => <tr key={index}>
            <th scope="row">{row[0]}</th>{row.slice(1).map((value, i) =>
              <td key={i} className="numeric">{typeof value === 'number' ? numberText(value) : value}</td>)}
          </tr>)}</tbody>
        </table>}
      </TableViewport>}</ResultPages>
      {detail.kind !== 'numeric' && <p className="table-note"><TechnicalText text={detail.kind === 'crosstab' ?
        t('比例以本行分母为准。分母包含该组中两项分析变量均有效的记录。') :
        t('比例以分析变量取值有效的全部记录为分母。')} /></p>}
    </section>}
    {detail.kind === 'crosstab' && <section className="panel">
      <div className="panel-header wrap">
        <h2><TechnicalText text={t('组内比例图')} /></h2>
        <select aria-label={t('图表取值')} value={chart} onChange={event => setChart(event.target.value)}>
          <option value="">{t('选择要绘制的取值')}</option>
          {detail.levels.map(level => <option key={level}>{level}</option>)}
        </select>
      </div>
      {chartRows.length > 0 && <div className="panel-body chart">{chartRows.slice(0, 30).map(row =>
        <div className="chart-row" key={row.name}>
          <span>{row.name}</span><progress value={row.counts[chartIndex]} max={row.total} aria-label={row.name} />
          <strong>{percentage(row.counts[chartIndex], row.total)} <small>({row.counts[chartIndex]}/{row.total})</small></strong>
        </div>)}
        {gap !== undefined && <p role="status" className="chart-gap">
          {t('「{level}」组内比例差（「{second}」组减「{first}」组）', { level: chart, second: chartRows[1].name, first: chartRows[0].name })}
          <strong>{t('{n} 个百分点', { n: gap })}</strong></p>}
        {chartRows.length > 30 && <p className="muted">{t('图表显示前 30 组，结果表包含全部组。')}</p>}
      </div>}
      <ChartAdvicePanel conditions={['适合比较不同组内同一个裁判结果或类别的比例。', '各组分别用自己的有效记录作分母，同时查看比例和件数。']}
        notices={chartRows.some(row => row.total < 10) ? ['有组的有效记录少于 10 条，个别记录就可能明显改变组内比例。'] : []} />
    </section>}
    <section className="panel">
      <div className="panel-header wrap"><h2>{t('参与分析的记录')}</h2>
        <button className="button secondary" onClick={() => setTrace(!trace)} aria-expanded={trace}>
          <ListOrdered size={17} />{trace ? t('收起记录') : t('查看记录')}
        </button></div>
      {trace && <div className="trace-tools"><div className="catalog-search"><Search size={15} /><input type="search" value={keyword}
        placeholder={t('来源行号或编号')} aria-label={t('搜索参与记录')} onChange={e => setKeyword(e.target.value)} /></div></div>}
      {trace && <Paginated key={keyword} count={filtered.length}>{(start, end) => <div className="table-scroll" role="region" tabIndex={0} aria-label={t('参与分析的记录')}>
        <table><thead><tr><th scope="col"><TechnicalText text={t('来源行号')} /></th><th scope="col">{t('已有编号')}</th></tr></thead>
          <tbody>{filtered.slice(start, end).map(row => <tr key={row.sourceRow}><td>
            {jump ? <button type="button" className="text-button" aria-label={t('定位来源行 {row}', { row: row.sourceRow })}
              onClick={() => jump(row.sourceRow)}>{row.sourceRow}</button> : row.sourceRow}
          </td><td>{row.identifier || '—'}</td></tr>)}</tbody>
        </table>
      </div>}</Paginated>}
    </section>
  </div>
}

function ResultPages({ count, children }: { count: number; children: (start: number, end: number) => React.ReactNode }) {
  return count > 30 ? <Paginated count={count}>{children}</Paginated> : children(0, count)
}

const preciseNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 5 })
function formattedCell(value: Cell) {
  if (value === null) return '—'
  if (typeof value !== 'number') return value
  if (!Number.isFinite(value)) return '—'
  if (value && Math.abs(value) < .0001) return value.toExponential(3)
  return preciseNumber.format(value)
}

function OutputTable({ output }: { output: AnalysisTable }) {
  return <section className="panel analysis-output">
    <ResultTableHeader table={output} />
    <ResultPages count={output.rows.length}>{(start, end) =>
    <TableViewport label={output.title} columns={output.columns.length}>
      <table><thead><tr>{output.columns.map((header, i) => <th scope="col" key={i}><TechnicalText text={header} /></th>)}</tr></thead>
        <tbody>{output.rows.slice(start, end).map((row, index) => <tr key={index}>
          {row.map((value, i) => <td key={i} className={typeof value === 'number' ? 'numeric' : ''}>{formattedCell(value)}</td>)}
        </tr>)}</tbody></table>
    </TableViewport>}</ResultPages>
  </section>
}

function ResultTableHeader({ table }: { table: AnalysisTable }) {
  const t = useTranslation()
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
      {copyFailed && <span className="save-failed" role="alert">{t('复制失败，请重试')}</span>}
      <button className="button secondary" type="button" disabled={copying} onClick={() => void copy('excel')}>
        <Copy size={14} aria-hidden="true" /><TechnicalText text={t('复制为 Excel')} passive />
      </button>
      <button className="button secondary" type="button" disabled={copying} onClick={() => void copy('markdown')}>
        <Copy size={14} aria-hidden="true" /><TechnicalText text={t('复制为 Markdown')} passive />
      </button>
    </div>
  </div>
}

function StatChart({ chart }: { chart: AnalysisChart }) {
  const t = useTranslation()
  if (chart.kind === 'histogram') {
    const maximum = Math.max(1, ...chart.bins.map(item => item.count))
    const count = chart.bins.reduce((total, item) => total + item.count, 0)
    return <section className="panel"><div className="panel-header"><h2><TechnicalText text={chart.title} /></h2></div>
      <div className="panel-body">
        <p className="muted"><TechnicalText text={t('频数 · 最大组')} /> {numberText(maximum)}</p>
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
    <div className="panel-header"><h2><TechnicalText text={t('散点图')} /></h2></div>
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
