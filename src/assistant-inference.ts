import { methodName, type AnalysisTable, type Cell, type Result } from './research'
import { decimal as d, extrema, interval, number, percent, quote, unit, type EvidenceSection, type EvidenceTable } from './assistant-tables'
import { reportCell } from './report-layout'

const fixed = (v: Cell, n = 3) => number(v) ? d(v,n) : reportCell(v)
const p = (v: Cell) => number(v) ? v < .001 ? '<0.001' : Number(v.toPrecision(6)).toString() : '—'
const pValue = (v: Cell) => !number(v) ? '无法估计 p 值' : 'p ' + (v < .001 ? '< 0.001' : '= ' + p(v))
const range = (a: Cell,b: Cell) => interval(a,b,3)
const direction = (value: Cell) => number(value) ? value > 0 ? '正' : value < 0 ? '负' : '零' : '无法估计'
function evidence(lo: Cell, hi: Cell, ref = 0) {
  if (!number(lo) || !number(hi)) return '区间无法估计，不能从点估计判断精度。'
  return lo <= ref && hi >= ref ? '区间包含 ' + ref + '，目前不能确定方向。' :
    '区间整体' + (lo > ref ? '高于 ' : '低于 ') + ref + '。'
}

export function regressionSection(result: Result, tables: AnalysisTable[], goal: string): EvidenceSection {
  const logit = result.settings.method === 'logistic'
  const fit = tables.find(t => t.title === '模型摘要')!.rows[0]
  const outcome = result.variableNames[0]
  const ordinary = tables.find(t => t.title === '回归系数')!
  const hc3 = tables.find(t => t.title === 'HC3 稳健推断')
  const robust = !logit && /hc3|稳健|异方差/iu.test(goal)
  const vif = /共线|方差膨胀|vif|回归诊断|模型诊断/iu.test(goal)
  const leverage = /杠杆|影响点|回归诊断|模型诊断/iu.test(goal)
  const diagnosticsOnly = (vif || leverage) && /(?:只|仅)(?:看|需|报告|分析|检验|检查|核对|给出|要|保留)/u.test(goal) && !/系数|标准误/u.test(goal)
  const entries: EvidenceTable[] = []
  const title = outcome + '的' + (logit ? '二元 Logistic 回归' : '线性回归')
  const fitText = logit ? '以' + quote(fit[1]) + '为事件，' + fit[0] + ' 条记录中有 ' + fit[2] + ' 条事件。似然比检验 ' +
    pValue(fit[7]) + '。' : '模型纳入 ' + fit[0] + ' 条记录，R² = ' + fixed(fit[1]) + '，调整 R² = ' + fixed(fit[2]) + '。'
  let lead = ''
  if (!diagnosticsOnly || logit) {
    const useRobust = robust && hc3
    const variants = useRobust ? (/对比|比较|常规|普通标准误|两种/u.test(goal) ? [ordinary,hc3] : [hc3]) : [ordinary]
    for (const data of variants) {
      const hc = data === hc3
      const rows = data.rows
      const row = rows[1]
      const money = !logit && /[（(]元[）)]$/u.test(String(row[0])) && number(row[1]) && Math.abs(row[1]) < .001
      const scale = money ? 10000 : 1
      const effect = number(row[1]) ? row[1] * scale : null
      const characteristic = money ? String(row[0]).slice(0,-3) + '每增加 1 万元' : quote(row[0]) + '每增加一个单位'
      const held = rows.length > 2 ? '其他解释变量不变时，' : ''
      const ci = logit ? range(row[6],row[7]) : number(row[5]) && number(row[6]) ? range(row[5]*scale,row[6]*scale) : '—'
      const association = logit ? '，' + quote(fit[1]) + '的优势比为 ' + fixed(row[5]) :
        '，' + outcome + '的估计均值' + (number(effect) && effect !== 0 ? (effect > 0 ? '增加 ' : '减少 ') +
          fixed(Math.abs(effect)) + (/天数$/u.test(outcome) ? ' 天' : '') : '的估计变化为 ' + fixed(effect))
      if (!lead || hc) lead = held + characteristic + association + '（' + (hc ? 'HC3 ' : '') + '95% 区间 ' + ci + '）。'
      const important = rows.slice(1,4).map(r => quote(r[0]) + (logit ? '的 OR = ' + fixed(r[5]) : '的 B = ' + fixed(r[1])) +
        '，' + pValue(r[4])).join('。')
      const detail = logit ? evidence(row[6],row[7],1) + 'OR 衡量事件优势的倍数变化，不能直接换算成概率差。' :
        evidence(row[5],row[6]) + (hc ? 'HC3 调整标准误，点估计与常规回归相同。' :
          robust && !hc3 ? '该模型无法估计 HC3 标准误，仅列常规估计。' : '标准误采用常规估计。')
      entries.push({ table: { title: outcome + '的' + (hc ? data.title : logit ? '事件优势比与回归系数' : '回归系数'),
        columns: logit ? ['变量','B','标准误','OR','p','OR 95% 区间'] : ['变量','B',hc ? 'HC3 标准误' : '标准误','t','p','B 95% 区间'],
        rows: rows.map(r => [r[0],fixed(r[1]),fixed(r[2]),fixed(r[logit ? 5 : 3]),p(r[4]),logit ? range(r[6],r[7]) : range(r[5],r[6])]) },
        reading: important + '。' + quote(row[0]) + '的' + detail,
        note: data === variants[0] ? (money ? '表内系数按元计，正文换算为每万元的变化。' : '') +
          '这些系数描述模型中的条件关联，不能据此确定因果效应。' : undefined })
    }
  }
  for (const table of tables) {
    if (vif && table.title === '共线性诊断') {
      const high = extrema(table.rows,1).high
      const reading = high ? quote(high[0]) + '的 VIF 为 ' + fixed(high[1]) +
        (table.rows.length === 1 ? '。模型只有一个解释变量，不存在解释变量之间的共线性。' :
          '，在所列变量中最高。这个比值衡量解释变量之间的线性关联对系数估计方差的放大。') : '无法根据当前样本估计 VIF。'
      entries.push({ table, reading })
    }
    if (leverage && table.title === '杠杆值诊断') {
      const [max,line,n] = table.rows[0]
      entries.push({ table, reading: '最大杠杆值为 ' + fixed(max) + '，' + n + ' 条记录高于参考线 ' +
        fixed(line) + '。' + (n ? '这些记录仍计入估计，杠杆值本身不能证明记录有误。' : '') })
    }
  }
  return { title, lead: (lead || entries[0]?.reading || '') + fitText, entries }
}

export function correlationSection(results: Result[]): EvidenceSection {
  const first = results[0]
  const [a,b] = first.variableNames
  const isPartial = first.settings.method === 'partial'
  const records = results.map(result => {
    if (result.detail.kind !== 'statistical') throw new Error('无法读取相关系数表。')
    const table = result.detail.tables[0], row = table.rows[0]
    return { name: methodName(result.settings.method), row, metric: table.columns[3] }
  })
  const title = a + '与' + b + '的相关性'
  const prefix = isPartial ? '控制' + first.variableNames.slice(2).join('、') + '后，' : ''
  const lead = prefix + a + '与' + b + '的' + records.map(r => r.name + ' ' + r.metric + ' = ' + fixed(r.row[3],4)).join('，') + '。'
  const ci = records.some(r => r.row.length > 5)
  const table = { title, columns: ['方法','有效数','系数','双侧 p', ...ci ? ['95% 置信区间'] : []],
    rows: records.map(r => [r.name,r.row[2],fixed(r.row[3],4),p(r.row[4]), ...ci ? [range(r.row[5],r.row[6])] : []]) }
  const row = records[0].row
  const reading = records.length > 1 ?
    '各项估计使用同一批 ' + row[2] + ' 条完整记录。' +
      (new Set(records.map(r => direction(r.row[3]))).size === 1 ? '不同方法得到的关联方向一致。' :
        '不同方法得到的方向不一致，需区分线性与单调关联。') :
    '纳入 ' + row[2] + ' 条共同有效记录，系数为' + direction(row[3]) + '，双侧 ' + pValue(row[4]) + '。' +
      (ci ? evidence(row[5],row[6]) : /spearman|kendall/u.test(first.settings.method) ? '秩相关衡量单调关联，p 值为近似值。' : '')
  return { title, lead, entries: [{ table, reading, note: (ci && records.length > 1 ? '「—」表示该方法未估计区间。' : '') +
    '相关系数衡量关联，不能确定因果方向。' }] }
}

export function testEntry(result: Result, data: AnalysisTable): EvidenceTable {
  const [a,b] = result.variableNames
  const method = result.settings.method
  const row = data.rows[0]
  const pIndex = data.columns.findIndex(c => /(?:^| )p$/u.test(c))
  const test = pValue(row[pIndex])
  if (['welch','oneSample','paired'].includes(method)) {
    const difference = method === 'oneSample' ? a + '均值减检验值 ' + (result.settings.testValue ?? 0) :
      method === 'paired' ? a + '减' + b : result.detail.kind === 'statistical' && result.detail.tables[0].rows.length === 2 ?
        quote(result.detail.tables[0].rows[0][0]) + '组减' + quote(result.detail.tables[0].rows[1][0]) + '组' : '按分组表第一组减第二组'
    const scale = method !== 'paired' || unit(a) === unit(b) ? unit(a) : ''
    return { table: { title: data.title, columns: ['均值差','标准误','t','df','双侧 p','差值 95% 区间'],
      rows: [[d(row[0]),fixed(row[1]),fixed(row[2]),fixed(row[3]),p(row[4]),range(row[5],row[6])]] },
      note: scale ? '均值差、标准误和置信区间以' + scale + '计。' : undefined,
      reading: difference + '，差值为 ' + d(row[0]) + scale + '，双侧 ' + test + '。' +
        (number(row[5]) && number(row[6]) ? '均值差的 95% 置信区间为 ' + range(row[5],row[6]) + scale + '，' : '') +
        evidence(row[5],row[6]) }
  }
  const table = { ...data, rows: data.rows.map(values => values.map((v,i) =>
    i === pIndex ? p(v) : number(v) && !Number.isInteger(v) ? fixed(v) : v)) }
  let text = ''
  switch (method) {
    case 'anova': text = '组间差异占总变异的 ' + percent(Number(row[6]),1) + '。总体 F 检验不能定位具体的两组差异。'; break
    case 'chiSquare': text = 'Cramér V = ' + fixed(row[3]) + '，有 ' + row[4] + ' 个格子的期望频数小于 5。' +
      (Number(row[4]) ? '需留意小期望频数对近似检验的影响。' : ''); break
    case 'mcnemar': text = '两个方向分别有 ' + row[0] + ' 和 ' + row[1] + ' 对不一致记录。检验仅使用这些配对。'; break
    case 'fisher': text = '按表内行列顺序计算的优势比为 ' + fixed(row[1]) + '。交换一维类别顺序会改变比值方向。'; break
    case 'kruskal': text = 'H = ' + fixed(row[0]) + '。这是各组秩分布的总体比较，不指定哪两组不同。'; break
    case 'mannWhitney': text = '第一组 U = ' + fixed(row[2]) + '。该检验比较两组的秩分布。'; break
    case 'wilcoxon': text = '有 ' + row[0] + ' 对非零差值，另有 ' + row[1] + ' 对零差值不纳入秩和。'; break
    case 'normality': text = '偏度为 ' + fixed(row[1]) + '，超额峰度为 ' + fixed(row[2]) + '。检验考察分布与正态假设的相容程度。'; break
  }
  return { table, reading: data.title + '的' + (pIndex >= 0 ? data.columns[pIndex].replace(/p$/u,'') + test : '样本量为 ' + result.included.length) + '。' + text }
}
