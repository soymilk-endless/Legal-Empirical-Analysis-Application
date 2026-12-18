import { useMemo, useState } from 'react'
import { BookOpen, Search, Square } from 'lucide-react'
import { useTranslation } from '../interface-language'
import { numberText } from '../research'
import { Modal, Paginated } from '../ui'
import { fieldValue, identifier, tokens } from './corpus'
import type { Corpus } from './corpus'
import { sourceInfo } from './notebook'
import type { Study } from './notebook'
import { FieldChecks, LabMetrics, ratio, StudyActions } from './lab-ui'
import { phrases, relevanceAt } from './retrieval'
import type { Hit, SearchConfig, SearchResult } from './retrieval'
import { useLabJob } from './use-lab-job'

const methods = { bm25: 'BM25', tfidf: 'TF-IDF 余弦相似度', exact: '全部关键词精确包含' }
type SearchStudy = Extract<Study, { kind: 'search' }>

function marked(text: string, terms: string[]) {
  if (!terms.length) return text
  const pattern = terms.map(term => term.replace(/[.*+?^$()|[\]\\]/gu, '\\$&')).join('|')
  return text.split(new RegExp('(' + pattern + ')', 'giu')).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part)
}

export function SearchPage({ corpus, initial }: { corpus: Corpus; initial?: SearchStudy }) {
  const t = useTranslation()
  const { dataset, rows } = corpus
  const [config, setConfig] = useState<SearchConfig>(() => ({
    query: initial?.config.query ?? '',
    fields: initial?.config.fields ?? dataset.variables.filter(v => v.type !== 'number'),
    mode: initial?.config.mode ?? 'bm25',
  }))
  const [result, setResult] = useState<SearchResult>()
  const [grades, setGrades] = useState<Record<number, boolean>>(initial?.grades ?? {})
  const [details, setDetails] = useState<Hit>()
  const [limit, setLimit] = useState(5)
  const [onlyRelevant, setOnlyRelevant] = useState(false)
  const job = useLabJob<'search'>()
  const index = useMemo(() => new Map(rows.map(row => [row.row, row])), [rows])
  const id = identifier(dataset)
  const title = dataset.variables.find(v => /^(标题|案名|案件名称|文书标题|title|name)$/iu.test(v.name))
  const keywords = useMemo(() => {
    const parts = phrases(config.query)
    const words = config.mode === 'exact' ? parts : [...parts, ...parts.flatMap(tokens).filter(term => term.length > 1)]
    return [...new Set(words)].sort((a, b) => b.length - a.length)
  }, [config.query, config.mode])
  function heading(hit: Hit) {
    const row = index.get(hit.sourceRow)!
    return (title && fieldValue(row, title)) || (id && fieldValue(row, id)) || dataset.source
  }
  function change(patch: Partial<SearchConfig>) {
    setConfig({ ...config, ...patch })
    if (patch.fields || patch.query !== undefined) setGrades({})
    setResult(undefined); setOnlyRelevant(false); job.clearError()
  }
  function grade(row: number, relevant: boolean) {
    const next = { ...grades }
    if (next[row] === relevant) delete next[row]
    else next[row] = relevant
    setGrades(next)
  }
  const hits = result?.hits ?? []
  const visible = onlyRelevant ? hits.filter(hit => grades[hit.sourceRow]) : hits
  const stats = relevanceAt(hits, grades, limit)
  const ranked = new Map(hits.map((hit, i) => [hit.sourceRow, i + 1]))
  function study(): SearchStudy {
    return { kind: 'search', origin: sourceInfo(corpus), config, grades, title: config.query.trim() + ' · ' + methods[config.mode],
      summary: '命中 ' + result!.total + ' 条 · 已评 ' + hits.filter(hit => grades[hit.sourceRow] !== undefined).length + ' 条',
      notes: ['查询 ' + config.query, '排序 ' + methods[config.mode], '字段 ' + config.fields.map(v => v.name).join('、'),
        '检索记录 ' + result!.indexed + ' 条，保留前 ' + hits.length + ' 条',
        stats.precision === null ? '前列相关性尚未评完' : 'P@' + stats.size + ' = ' + stats.precision + '，RR@' + stats.size + ' = ' + stats.reciprocalRank],
      tables: [{ title: '检索结果', columns: ['排名', '来源行', '标题或编号', '分数', '命中字段', '命中片段', '相关性'],
        rows: hits.map((hit, i) => [i + 1, hit.sourceRow, heading(hit), hit.score, hit.field, hit.snippet,
          grades[hit.sourceRow] === undefined ? '未评' : grades[hit.sourceRow] ? '相关' : '不相关']) }],
    }
  }
  return <div className="lab-grid">
    <section className="panel">
      <div className="panel-header"><h2>{t('检索设置')}</h2></div>
      <form className="panel-body form-stack" onSubmit={event => {
        event.preventDefault()
        if (job.running || !config.query.trim() || !config.fields.length) return
        setResult(undefined); setOnlyRelevant(false)
        job.run({ kind: 'search', config, rows }, setResult)
      }}>
        <fieldset className="lab-controls" disabled={job.running}>
          <label>{t('检索词')}<input type="search" maxLength={160} required value={config.query}
            onChange={event => change({ query: event.target.value })} /></label>
          <label>{t('检索方法')}<select value={config.mode} onChange={event => change({ mode: event.target.value as SearchConfig['mode'] })}>
            {Object.entries(methods).map(([key, name]) => <option key={key} value={key}>{t(name)}</option>)}
          </select></label>
          <FieldChecks label="检索字段" values={dataset.variables} selected={config.fields.map(v => v.id)}
            change={ids => change({ fields: dataset.variables.filter(v => ids.includes(v.id)) })} />
        </fieldset>
        {job.error && <p className="error" role="alert">{t(job.error)}</p>}
        {job.running ? <button type="button" className="button secondary" onClick={job.stop}><Square size={15} />{t('停止计算')}</button> :
          <button className="button primary" disabled={!config.fields.length || !config.query.trim() || !rows.length}>
            <Search size={16} />{t('检索本地语料')}</button>}
        <small className="muted">{t('检索范围仅限所选工作表，结果可追溯到来源行。')}</small>
        <details className="lab-help"><summary>{t('排序和评测口径')}</summary>
          <p>{t('BM25 使用 k₁ = 1.2、b = 0.75。两种排序模型按中文单字、相邻双字和英文词项匹配。精确包含要求每个空格分隔的关键词都出现，按出现次数排序。')}</p>
          <p>{t('相关性由你标记。更换排序方法会保留同一查询的判断，更改检索词或字段会清空判断。评完前 K 条后计算查准率和第一条相关记录的倒数排名。')}</p>
        </details>
      </form>
    </section>
    {!result ? <section className="panel lab-guide">
      <BookOpen size={28} /><h2>{t(job.running ? '正在本机检索…' : '从命中片段回到证据原文')}</h2>
      <p>{t('选择案情、裁判理由或法规条文列，输入争点或短语。用同一组关键词比较不同排序方法，逐条复核相关性。')}</p>
      <div className="lab-steps"><span>{t('选取语料')}</span><span>{t('排序检索')}</span><span>{t('相关性评测')}</span></div>
    </section> : <section className="panel">
      <div className="panel-header wrap"><h2>{t('检索结果')} · {numberText(result.total)}</h2>
        <small className="muted">{t('有效语料')} {numberText(result.indexed)} · {t(methods[config.mode])}</small></div>
      <div className="panel-body form-stack">
        {!hits.length ? <p className="notice" role="status">{t('没有命中记录。请调整关键词或检索字段。')}</p> : <>
          <LabMetrics items={[[t('前 {n} 条已评', { n: stats.size }), stats.reviewed + ' / ' + stats.size],
            ['P@' + stats.size, stats.precision === null ? '—' : ratio(stats.precision)],
            ['RR@' + stats.size, stats.reciprocalRank === null ? '—' : stats.reciprocalRank.toFixed(3)]]} />
          <div className="actions wrap lab-rank-options">
            <label>{t('评测深度')}<select value={limit} onChange={event => setLimit(+event.target.value)}>
              {[3, 5, 10, 20].map(k => <option key={k} value={k}>Top {k}</option>)}</select></label>
            <label className="checkbox"><input type="checkbox" checked={onlyRelevant} onChange={e => setOnlyRelevant(e.target.checked)} />{t('只看相关')}</label>
          </div>
          <StudyActions build={study} />
          {result.total > hits.length && <small>{t('预览、保存和导出均保留排名前 500 条。')}</small>}
          {!visible.length && <p className="muted">{t('尚未标记相关记录。')}</p>}
          <Paginated key={String(onlyRelevant)} count={visible.length}>{(start, end) => visible.slice(start, end).map(hit =>
            <article className="lab-hit" key={hit.sourceRow}>
              <div><button className="text-button" type="button" onClick={() => setDetails(hit)}>
                <span>{ranked.get(hit.sourceRow)}.</span> {heading(hit)}</button>
                <small>{t('分数')} {Number(hit.score.toFixed(4))}</small>
              </div>
              <p>{marked(hit.snippet, keywords)}</p>
              <div><small>{hit.field} · {t('来源行')} {hit.sourceRow}</small>
                <div className="segmented" role="group" aria-label={t('来源行 {n} 相关性', { n: hit.sourceRow })}>
                  {[true, false].map(value => <button type="button" key={Number(value)} aria-pressed={grades[hit.sourceRow] === value}
                    onClick={() => grade(hit.sourceRow, value)}>{t(value ? '相关' : '不相关')}</button>)}
                </div>
              </div>
            </article>)}</Paginated>
        </>}
      </div>
      {details && <Modal title={heading(details)} close={() => setDetails(undefined)} className="lab-library">
        <div className="dialog-body form-stack">
          <p className="muted">{dataset.source} · {t('来源行')} {details.sourceRow}</p>
          {config.fields.map(v => <section key={v.id}><h3>{v.name}</h3>
            <p className="lab-long-text">{marked(fieldValue(index.get(details.sourceRow)!, v) || '—', keywords)}</p>
          </section>)}
        </div>
      </Modal>}
    </section>}
  </div>
}
