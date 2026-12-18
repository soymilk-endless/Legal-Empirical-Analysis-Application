import { useMemo, useState } from 'react'
import { ChartNoAxesCombined, Play, Square } from 'lucide-react'
import { useTranslation } from '../interface-language'
import { numberText } from '../research'
import type { AnalysisTable, Variable } from '../research'
import { identifier, textField } from './corpus'
import type { Corpus } from './corpus'
import { sourceInfo } from './notebook'
import type { Study } from './notebook'
import { FieldChecks, FieldSelect, LabMetrics, LabTable, ratio, StudyActions } from './lab-ui'
import { predict } from './prediction'
import type { PredictConfig, PredictionModel, PredictionResult } from './prediction'
import { useLabJob } from './use-lab-job'

const methods = { bayes: '多项式朴素贝叶斯', centroid: 'TF-IDF 类别中心' }
const postDecision = /裁判结果|本院认为|判决如下|主文|刑期|刑罚|赔偿金额|量刑|判决结果|判决书全文|outcome|judgment|label|verdict/iu

function initialConfig(corpus: Corpus): PredictConfig {
  const group = identifier(corpus.dataset)
  const selectable = corpus.dataset.variables.filter(v => v.id !== group?.id)
  const target = selectable.find(v => /^(裁判结果分类|判决结果分类|标签|标注结果|判决标签|是否支持|是否胜诉|outcome|label|verdict)$/iu.test(v.name))
    ?? selectable.find(v => postDecision.test(v.name)) ?? selectable.at(-1) ?? corpus.dataset.variables[0]
  const facts = textField(corpus.dataset)
  const features = [facts, ...selectable.filter(v => /^(证据清单|案由|请求金额|诉讼请求)$/u.test(v.name))]
    .filter((v): v is Variable => !!v && v.id !== target.id && v.id !== group?.id && !postDecision.test(v.name))
  return { group, target, features: [...new Set(features)], fraction: .25, seed: 42, method: 'bayes' }
}

function buildStudy(corpus: Corpus, config: PredictConfig, result: PredictionResult): Study {
  const { scores, confusion, trainingRows, predictions, excluded } = result
  const tables: AnalysisTable[] = [
    { title: '分类指标', columns: ['类别', '测试数', '精确率', '召回率', 'F1'],
      rows: scores.map(item => [item.label, item.n, item.precision, item.recall, item.f1]) },
    { title: '混淆矩阵', columns: ['实际 / 预测', ...scores.map(item => item.label)],
      rows: confusion.map((counts, i) => [scores[i].label, ...counts]) },
    { title: '测试集预测', columns: ['来源行', '实际类别', '预测类别', '命中特征数'],
      rows: predictions.map(item => [item.sourceRow, item.actual, item.predicted, item.matched]) },
    { title: '训练集', columns: ['来源行'], rows: trainingRows.map(n => [n]) },
  ]
  if (excluded.length) tables.push({ title: '排除记录', columns: ['来源行', '排除原因'], rows: excluded.map(item => [item.sourceRow, item.reason]) })
  return {
    kind: 'predict', origin: sourceInfo(corpus), config, title: config.target.name + ' · ' + methods[config.method],
    summary: '测试 ' + predictions.length + ' 条 · 准确率 ' + ratio(result.accuracy) + ' · 宏平均 F1 ' + result.macroF1.toFixed(3),
    tables, notes: [
      '方法 ' + methods[config.method] + '，标签 ' + config.target.name + '，特征 ' + config.features.map(v => v.name).join('、'),
      '分组 ' + (config.group?.name ?? '逐行') + '，测试比例 ' + ratio(config.fraction) + '，' +
        (config.time ? '按时间切分 ' + config.time.name : '分层随机切分，种子 ' + config.seed),
      '训练 ' + trainingRows.length + ' 条，排除 ' + excluded.length + ' 条，多数类 ' + result.majority + ' 的基线准确率 ' + ratio(result.baseline),
      '准确率 ' + result.accuracy + '，宏平均 F1 ' + result.macroF1 + '，跨集合特征重复 ' + result.repeated + ' 条',
    ],
  }
}

export function PredictPage({ corpus, initial }: { corpus: Corpus; initial?: PredictConfig }) {
  const t = useTranslation()
  const [config, setConfig] = useState(() => initial ?? initialConfig(corpus))
  const [result, setResult] = useState<PredictionResult>()
  const [misses, setMisses] = useState(false)
  const job = useLabJob<'predict'>()
  const vars = corpus.dataset.variables
  const find = (id: string) => vars.find(v => v.id === id)
  const { target, group, features, time, method, fraction, seed } = config
  const others = vars.filter(v => v.id !== target.id)
  const available = others.filter(v => v.id !== group?.id && v.id !== time?.id && v.type !== 'identifier')
  const dates = others.filter(v => v.id !== group?.id)
  const selected = features.map(v => v.id)
  const suspect = features.filter(v => postDecision.test(v.name))
  function change(patch: Partial<PredictConfig>) {
    const next = { ...config, ...patch }
    const reserved = [next.target.id, next.group?.id, next.time?.id]
    next.features = next.features.filter(v => !reserved.includes(v.id))
    setConfig(next); setResult(undefined); job.clearError(); setMisses(false)
  }
  const predictions = useMemo(() => result?.predictions.filter(item => !misses || item.predicted !== item.actual) ?? [], [misses, result])
  return <div className="lab-grid">
    <section className="panel">
      <div className="panel-header"><h2>{t('预测实验设置')}</h2></div>
      <form className="panel-body form-stack" onSubmit={event => {
        event.preventDefault()
        if (job.running) return
        setResult(undefined); setMisses(false)
        job.run({ kind: 'predict', rows: corpus.rows, config }, setResult)
      }}>
        <fieldset className="lab-controls" disabled={job.running}>
          <FieldSelect label="结果标签" values={vars} selected={target.id} change={id => {
            change({ target: find(id)!, group: group?.id === id ? undefined : group, time: time?.id === id ? undefined : time })
          }} />
          <FieldChecks label="判决前特征" values={available} selected={selected} change={ids => change({ features: available.filter(v => ids.includes(v.id)) })} />
          {suspect.length > 0 && <p className="notice" role="alert">{t('这些字段可能泄漏裁判结论，请核对')} · {suspect.map(v => v.name).join('、')}</p>}
          <label>{t('分类方法')}<select value={method} onChange={event => change({ method: event.target.value as PredictConfig['method'] })}>
            {Object.entries(methods).map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
          </select></label>
          <FieldSelect label="同案分组" values={others.filter(v => v.id !== time?.id)} selected={group?.id ?? ''} blank="每行独立"
            change={id => change({ group: find(id) })} />
          <FieldSelect label="切分方式" values={dates} selected={time?.id ?? ''} blank="按类别分层随机"
            change={id => change({ time: find(id) })} />
          {time && <small className="muted">{t('按各组最晚日期排序，最近的案件用于测试。同一天不拆分。日期支持年、年月或年月日。')}</small>}
          <div className="form-grid">
            <label>{t('测试集比例')}<select value={fraction} onChange={event => change({ fraction: Number(event.target.value) })}>
              {[.1, .2, .25, .3, .4, .5].map(n => <option key={n} value={n}>{Math.round(100 * n)}%</option>)}</select></label>
            {!time && <label>{t('随机种子')}<input type="number" required min={0} max={4294967295} step={1} value={Number.isNaN(seed) ? '' : seed}
              onChange={event => change({ seed: event.target.valueAsNumber })} /></label>}
          </div>
        </fieldset>
        {job.error && <p role="alert" className="error">{t(job.error)}</p>}
        {job.running ? <button type="button" className="button secondary" onClick={job.stop}><Square size={15} />{t('停止计算')}</button> :
          <button className="button primary" disabled={!features.length || !corpus.rows.length}><Play size={16} />{t('训练并评估')}</button>}
        <details className="lab-help">
          <summary>{t('建模口径与限制')}</summary>
          <p>{t('文本采用中文字和相邻双字、英文词项，数值按训练集四分位点分箱。保留训练集中最多 20,000 个高文档频率特征。朴素贝叶斯使用加一平滑，类别中心使用余弦相似度。')}</p>
          <p>{t('缺少标签、分组编号、有效日期或全部特征的记录会排除。未命中词表时按训练集多数类计入评估。宏平均 F1 等权计入所有类别，分母为零时该项记 0。')}</p>
        </details>
      </form>
    </section>
    <div className="section-stack" aria-live="polite">
      {!result ? <section className="panel lab-guide">
        <ChartNoAxesCombined size={28} />
        <h2>{t(job.running ? '正在本机训练与评估…' : '检验事实特征能否区分裁判结果')}</h2>
        <p>{t('选择已编码的结果标签和判决前可获得的事实字段。用独立留出的测试集与多数类基线比较，再逐案检查误判。')}</p>
        <div className="lab-steps"><span>{t('选择事实字段')}</span><span>{t('留出测试集')}</span><span>{t('复核误判')}</span></div>
        <p className="muted">{t('适用于历史样本的分类实验。')}</p>
      </section> : <>
        <section className="panel">
          <div className="panel-header wrap"><h2>{t('测试集表现')}</h2><small>{t(methods[method])}</small></div>
          <div className="panel-body form-stack">
            <LabMetrics items={[[t('准确率'), ratio(result.accuracy)], ['宏平均 F1', result.macroF1.toFixed(3)],
              ['多数类基线', ratio(result.baseline)], ['测试记录', result.predictions.length]]} />
            <div>
              <div className="lab-balance" aria-hidden="true"><span style={{ flex: result.trainingRows.length }} />
                <span style={{ flex: result.predictions.length }} /><span style={{ flex: result.excluded.length }} /></div>
              <p className="lab-balance-key"><span>{t('训练集')} {result.trainingRows.length}</span><span>{t('测试集')} {result.predictions.length}</span>
                <span>{t('排除')} {result.excluded.length}</span></p>
            </div>
            <small className="muted">{t('多数类')} · {result.majority}　{t('训练词表')} · {numberText(result.model.vocab.size)}</small>
            {result.predictions.length < 30 && <p className="notice">{t('测试记录少于 30 条，少数误判就会明显改变指标。')}</p>}
            {!!result.repeated && <p className="notice">{t('测试集中有 {n} 条记录与训练记录的全部输入相同，请检查重复与数据泄漏。', { n: result.repeated })}</p>}
            {result.predictions.some(item => !item.matched) && <p className="notice">{t('部分测试记录未命中训练词表，已按多数类计入。')}</p>}
            <StudyActions build={() => buildStudy(corpus, config, result)} />
            <LabTable table={{ title: '分类指标', columns: ['类别', '测试数', '精确率', '召回率', 'F1'],
              rows: result.scores.map(s => [s.label, s.n, ratio(s.precision), ratio(s.recall), s.f1.toFixed(3)]) }} />
            <LabTable table={{ title: '混淆矩阵', columns: ['实际 / 预测', ...result.scores.map(s => s.label)],
              rows: result.confusion.map((counts, i) => [result.scores[i].label, ...counts]) }} />
          </div>
        </section>
        <section className="panel">
          <div className="panel-header wrap"><h2>{t('逐案复核')}</h2>
            <label className="checkbox"><input type="checkbox" checked={misses} onChange={e => setMisses(e.target.checked)} />{t('只看误判')}</label></div>
          <div className="panel-body form-stack">
            <LabTable key={String(misses)} table={{ title: '测试集预测', columns: ['来源行', '实际类别', '预测类别', '命中特征数'],
              rows: predictions.map(p => [p.sourceRow, p.actual, p.predicted, p.matched]) }} />
            {result.excluded.length > 0 && <details className="lab-help"><summary>{t('排除记录')} · {result.excluded.length}</summary>
              <LabTable table={{ title: '排除记录', columns: ['来源行', '排除原因'], rows: result.excluded.map(p => [p.sourceRow, t(p.reason)]) }} /></details>}
          </div>
        </section>
        <TryPrediction model={result.model} />
      </>}
    </div>
  </div>
}

function TryPrediction({ model }: { model: PredictionModel }) {
  const t = useTranslation()
  const [values, setValues] = useState<Record<string, string>>({})
  const [result, setResult] = useState<ReturnType<typeof predict>>()
  return <section className="panel">
    <div className="panel-header"><h2>{t('用训练好的模型试算')}</h2></div>
    <form className="panel-body form-stack" onSubmit={event => { event.preventDefault(); setResult(predict(model, { row: 0, values })) }}>
      {model.features.map(v => <label key={v.id}>{v.name}
        <input type={v.type === 'number' ? 'number' : 'text'} step="any" maxLength={12000} value={values[v.id] ?? ''}
          onChange={event => { setValues({ ...values, [v.id]: event.target.value }); setResult(undefined) }} /></label>)}
      <button className="button secondary" disabled={!Object.values(values).some(v => v.trim())}>{t('单案试算')}</button>
      {result && (result.matched ? <div role="status">
        <p><strong>{t('预测类别')} · {result.predicted}</strong>　{t('命中特征数')} {result.matched}</p>
        <small className="muted">{t('仅用于模型试验，分类结果不构成个案裁判意见。')}</small>
        <LabTable table={{ title: '类别得分', columns: ['类别', model.method === 'bayes' ? '对数联合得分' : '余弦相似度'],
          rows: result.ranking.map(item => [item.label, item.score.toFixed(5)]) }} />
      </div> : <p className="notice" role="status">{t('没有命中训练特征，请补充可比的事实信息。')}</p>)}
    </form>
  </section>
}
