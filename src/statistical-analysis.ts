import { methods, variableFits, type MethodSpec, type VariableKind } from './analysis-methods'
import { linearModel, logisticModel, numericCell as cell } from './analysis-models'
import { analyze, compareLevels as compare, completeCases, displayValue, isMissing, makeId, ruleName, sampleRecords, validValue, variableById, worksheetSource } from './research'
import type { AnalysisChart, AnalysisTable, Cell, Dataset, GroupBasis, RecordRow, Result, Rule, Settings, Variable } from './research'
import { chiSquareTail, correlationP, fTail, fisherExact, kendall, leastSquares, logGamma, mean, normalTwoTail,
  pearson, ranks, studentTwoTail, sum, summary, tCritical } from './statistics'

const table = (title: string, columns: string[], rows: Cell[][]): AnalysisTable => ({ title, columns, rows })
const labels = (value: string, variable: Variable) => {
  const text = displayValue(value, variable)
  return text === value ? text : text + '（' + value + '）'
}
const valuesOf = (rows: RecordRow[], variable: Variable) => rows.map(row => Number(row.values[variable.id]))
const levelValues = (rows: RecordRow[], variable: Variable) => [...new Set(rows.map(row => String(row.values[variable.id])))].sort(compare)

function selectedVariables(data: Dataset, settings: Settings, spec: MethodSpec) {
  function required(id: string, [label, kind]: [string, VariableKind]) {
    const variable = variableById(data, id)
    if (!variable || !variableFits(variable, kind)) throw new Error('请选择有效的' + label + '。')
    return variable
  }
  const outcome = required(settings.outcome, spec.outcome)
  const second = spec.second ? required(settings.group, spec.second) : undefined
  const extra = spec.multiple ? (settings.extra ?? []).map(id => required(id, [spec.multiple!.label, spec.multiple!.kind])) : []
  if (spec.multiple && (extra.length < spec.multiple.min || extra.length > spec.multiple.max)) {
    throw new Error(spec.multiple.label + '需选择 ' + spec.multiple.min + '–' + spec.multiple.max + ' 个。')
  }
  const variables = second ? [outcome, second, ...extra] : [outcome, ...extra]
  if (new Set(variables.map(variable => variable.id)).size !== variables.length) throw new Error('每个分析角色请选择不同的变量。')
  return { outcome, second, extra, variables }
}

function numericDescription(values: number[]) {
  const stat = summary(values)
  const se = stat.sd / Math.sqrt(stat.n)
  const offset = tCritical(stat.n - 1) * se
  return table('数值描述', ['N', '均值', '标准差', '标准误', '方差', '最小值', 'Q1', '中位数', 'Q3', '最大值', '均值 95% CI 下限', '均值 95% CI 上限'], [[
    stat.n, stat.average, cell(stat.sd), cell(se), cell(stat.variance), stat.min,
    stat.q1, stat.median, stat.q3, stat.max, cell(stat.average - offset), cell(stat.average + offset),
  ]])
}

function groupRows(rows: RecordRow[], outcome: Variable, group: Variable) {
  const groups = new Map<string, number[]>()
  for (const row of rows) {
    const key = String(row.values[group.id])
    const list = groups.get(key)
    if (list) list.push(Number(row.values[outcome.id]))
    else groups.set(key, [Number(row.values[outcome.id])])
  }
  return [...groups].sort(([a], [b]) => compare(a, b))
}

function groupedDescription(groups: [string, number[]][], group: Variable, eligible: RecordRow[]) {
  const bases = new Map<string,GroupBasis>()
  for (const row of eligible) {
    const raw = row.values[group.id] ?? null
    if (!validValue(raw,group)) continue
    const key = String(raw)
    const basis = bases.get(key)
    if (basis) basis.total++
    else if (bases.size < 200) bases.set(key,{ name:labels(key,group), total:1, row:null })
    else {
      // Keep the legacy numeric result available even if there are too
      // many empty groups to represent the complete set of denominators.
      bases.clear()
      break
    }
  }
  const data = table('分组描述', [group.name, 'N', '均值', '标准差', '中位数', '最小值', '最大值', '均值 95% CI 下限', '均值 95% CI 上限'], groups.map(([key, values], row) => {
    const item = summary(values)
    const basis = bases.get(key)
    if (basis) Object.assign(basis,{row,q1:item.q1,q3:item.q3})
    const offset = tCritical(item.n - 1) * item.sd / Math.sqrt(item.n)
    return [labels(key, group), item.n, item.average, cell(item.sd), item.median, item.min, item.max,
      cell(item.average - offset), cell(item.average + offset)]
  }))
  return { data, groupBasis: bases.size ? [...bases].sort(([a],[b]) => compare(a,b)).map(([,value]) => value) : undefined }
}

function tResult(label: string, difference: number, standard: number, df: number) {
  if (!(standard > 0 && df > 0)) throw new Error('有效样本太少或差值没有变异，无法计算 t 检验。')
  const t = difference / standard
  const extent = tCritical(df) * standard
  return table(label, ['均值差', '标准误', 't', 'df', '双侧 p', '95% CI 下限', '95% CI 上限'],
    [[difference, standard, t, df, studentTwoTail(t, df), difference - extent, difference + extent]])
}

function contingency(rows: RecordRow[], row: Variable, column: Variable) {
  const x = levelValues(rows, row), y = levelValues(rows, column)
  if (x.length < 2 || y.length < 2) throw new Error('行变量和列变量都需要至少两个有效类别。')
  if (x.length * y.length > 1200) throw new Error('组合类别过多，请筛选样本或合并类别。')
  const xIndex = new Map(x.map((value, i) => [value, i]))
  const yIndex = new Map(y.map((value, i) => [value, i]))
  const observed = x.map(() => y.map(() => 0))
  rows.forEach(record => { observed[xIndex.get(String(record.values[row.id]))!][yIndex.get(String(record.values[column.id]))!]++ })
  const rowTotals = observed.map(sum), colTotals = y.map((_, i) => sum(observed.map(line => line[i])))
  const expected = rowTotals.map(count => colTotals.map(total => count * total / rows.length))
  const rowLabels = x.map(value => labels(value, row)), columnLabels = y.map(value => labels(value, column))
  return { observed, expected, rowLabels, columnLabels,
    counts: table('观察频数', [row.name, ...columnLabels, '合计'],
      [...observed.map((line, i) => [rowLabels[i], ...line, rowTotals[i]]), ['合计', ...colTotals, rows.length]]) }
}

function itemAlpha(items: number[][]) {
  if (items.length < 2) return NaN
  const total = items[0].map((_, i) => sum(items.map(item => item[i])))
  const totalVariance = summary(total).variance
  return totalVariance > 0 ?
    items.length / (items.length - 1) * (1 - sum(items.map(item => summary(item).variance)) / totalVariance) : NaN
}

export function runAnalysis(data: Dataset, rules: Rule[], settings: Settings, now = new Date()): Result {
  if (settings.method === 'crosstab') return analyze(data, rules, settings, now)
  const spec: MethodSpec = methods[settings.method]
  const { outcome, second, extra, variables } = selectedVariables(data, settings, spec)
  const { included: eligible } = sampleRecords(data, rules)
  const rows = settings.method === 'missing' ? eligible : completeCases(eligible, variables)
  if (!rows.length) throw new Error('筛选后没有满足所选变量要求的有效记录。')

  const tables: AnalysisTable[] = []
  const notes: string[] = []
  let chart: AnalysisChart | undefined
  let groupBasis: GroupBasis[] | undefined
  const method = settings.method
  const numeric = outcome.type === 'number' && method !== 'missing' ? valuesOf(rows, outcome) : []
  const identifier = data.variables.find(variable => variable.type === 'identifier')
  const idFor = (row: RecordRow) => identifier ? displayValue(row.values[identifier.id], identifier) : ''

  switch (method) {
    case 'describe':
    case 'frequencies': {
      if (method === 'describe' && numeric.length) {
        tables.push(numericDescription(numeric))
        break
      }
      const frequencies = new Map<string, number>()
      for (const row of rows) {
        const value = String(row.values[outcome.id])
        frequencies.set(value, (frequencies.get(value) ?? 0) + 1)
      }
      let cumulative = 0
      tables.push(table('频数', ['取值', '频数', '有效百分比 (%)', '累计有效百分比 (%)'],
        [...frequencies].sort(([a], [b]) => compare(a, b)).map(([key, count]) => {
          cumulative += count
          return [labels(key, outcome), count, 100 * count / rows.length, 100 * cumulative / rows.length]
        })))
      if (outcome.type === 'category') notes.push('累计比例按取值的显示顺序给出。无自然顺序的类别主要看单类比例。')
      break
    }
    case 'missing': {
      tables.push(table('缺失值概况', ['变量', '有效', '空白', '缺失值代码', '无效数值', '缺失或无效 (%)'],
        variables.map(variable => {
          let empty = 0, coded = 0, invalid = 0
          for (const row of rows) {
            const value = row.values[variable.id] ?? null
            if (value === null || String(value).trim() === '') empty++
            else if (isMissing(value, variable)) coded++
            else if (!validValue(value, variable)) invalid++
          }
          const absent = empty + coded + invalid
          return [variable.name, rows.length - absent, empty, coded, invalid, 100 * absent / rows.length]
        })))
      notes.push('每个变量的百分比分母为筛选后的全部记录。')
      break
    }
    case 'distribution':
    case 'normality': {
      const stat = summary(numeric)
      tables.push(numericDescription(numeric))
      if (method === 'normality') {
        if (numeric.length < 8 || !(stat.ss > 0)) throw new Error('Jarque–Bera 诊断需要至少 8 条有效记录和非零方差。')
        const scale = Math.sqrt(stat.ss / stat.n)
        const skew = mean(numeric.map(value => ((value - stat.average) / scale) ** 3))
        const excess = mean(numeric.map(value => ((value - stat.average) / scale) ** 4)) - 3
        const jb = stat.n / 6 * (skew ** 2 + excess ** 2 / 4)
        tables.push(table('正态性诊断', ['N', '偏度', '超额峰度', 'Jarque–Bera', 'df', '近似 p'],
          [[stat.n, skew, excess, jb, 2, chiSquareTail(jb, 2)]]))
        notes.push('Jarque–Bera 的卡方 p 值为渐近近似。小样本应结合分布图理解。')
      } else {
        const iqr = stat.q3 - stat.q1
        const lower = stat.q1 - 1.5 * iqr, upper = stat.q3 + 1.5 * iqr
        const flagged = rows.flatMap((row, i) => numeric[i] < lower || numeric[i] > upper ?
          [[row.row, idFor(row), numeric[i], numeric[i] < lower ? '低侧' : '高侧']] : [])
        tables.push(table('四分位距诊断', ['IQR', '低阈值', '高阈值', '离群记录数'], [[iqr, lower, upper, flagged.length]]))
        if (flagged.length) tables.push(table('离群记录', ['来源行', '编号', outcome.name, '位置'], flagged))
        notes.push('离群值标记用于复查，分析时仍纳入这些记录。')
      }
      const count = stat.min === stat.max ? 1 : Math.min(24, Math.max(3, Math.ceil(Math.sqrt(stat.n))))
      const width = (stat.max - stat.min) / count
      const bins = Array.from({ length: count }, (_, index) => ({
        label: width ? [stat.min + width * index, stat.min + width * (index + 1)].map(value => Number(value.toPrecision(6))).join(' – ') : String(stat.min),
        count: 0,
      }))
      numeric.forEach(value => bins[width ? Math.min(count - 1, Math.floor((value - stat.min) / width)) : 0].count++)
      chart = { kind: 'histogram', title: outcome.name + ' 直方图', bins }
      break
    }
    case 'grouped':
    case 'welch':
    case 'anova':
    case 'mannWhitney':
    case 'kruskal': {
      const grouped = groupRows(rows, outcome, second!)
      if (!grouped.length || (method !== 'grouped' && grouped.length < 2)) throw new Error('该方法需要至少两个有有效数值的分组。')
      if (grouped.length > 200) throw new Error('分组超过 200 类，请筛选样本或合并类别。')
      const description = groupedDescription(grouped,second!,eligible)
      tables.push(description.data)
      groupBasis = description.groupBasis
      if (method === 'grouped') break
      const lists = grouped.map(([, items]) => items)
      const n = numeric.length, k = grouped.length
      if (method === 'welch' || method === 'mannWhitney') {
        if (k !== 2) throw new Error('该方法需要恰好两个有效分组，可在样本页先筛选。')
      }
      if (method === 'welch') {
        const [a, b] = lists.map(summary)
        if (a.n < 2 || b.n < 2) throw new Error('Welch t 检验每组至少需要两条有效记录。')
        const first = a.variance / a.n, last = b.variance / b.n
        const df = (first + last) ** 2 / (first ** 2 / (a.n - 1) + last ** 2 / (b.n - 1))
        tables.push(tResult('Welch 独立样本 t 检验', a.average - b.average, Math.sqrt(first + last), df))
      } else if (method === 'anova') {
        const grand = mean(numeric)
        const between = sum(lists.map(values => values.length * (mean(values) - grand) ** 2))
        const within = sum(lists.map(values => summary(values).ss))
        const df1 = k - 1, df2 = n - k
        if (!(within > 0 && df2 > 0)) throw new Error('组内无变异或残差自由度不足，无法计算方差分析。')
        const f = (between / df1) / (within / df2)
        tables.push(table('单因素方差分析', ['组间平方和', '组内平方和', '分子 df', '分母 df', 'F', 'p', 'η²'],
          [[between, within, df1, df2, f, fTail(f, df1, df2), between / (within + between)]]))
        notes.push('常规 F 检验假定记录独立且组内残差方差相同。')
      } else {
        const all = lists.flat()
        const { ranked, ties } = ranks(all)
        let from = 0
        const sums = lists.map(list => { const total = sum(ranked.slice(from, from + list.length)); from += list.length; return total })
        const tie = sum(ties.map(value => value ** 3 - value))
        if (method === 'mannWhitney') {
          const [a, b] = lists.map(list => list.length)
          const u = sums[0] - a * (a + 1) / 2
          const variance = a * b * (n + 1 - tie / (n * (n - 1))) / 12
          if (!(variance > 0)) throw new Error('所有有效取值并列，无法计算秩检验。')
          const z = Math.max(0, Math.abs(u - a * b / 2) - .5) / Math.sqrt(variance)
          tables.push(table('Mann–Whitney U 检验', ['第一组秩和', '第二组秩和', '第一组 U', '双侧近似 p', '秩二列相关'],
            [[sums[0], sums[1], u, normalTwoTail(z), 2 * u / (a * b) - 1]]))
          notes.push('双侧 p 使用含并列秩和连续性校正的正态近似。')
        } else {
          const correction = 1 - tie / (n ** 3 - n)
          if (!(correction > 0)) throw new Error('所有有效取值并列，无法计算秩检验。')
          const h = Math.max(0, (12 * sum(sums.map((value, i) => value ** 2 / lists[i].length)) / (n * (n + 1)) - 3 * (n + 1)) / correction)
          tables.push(table('Kruskal–Wallis 检验', ['H', 'df', '渐近 p'], [[h, k - 1, chiSquareTail(h, k - 1)]]))
          notes.push('H 已作并列秩校正，小组样本较少时渐近 p 值需谨慎解释。')
        }
      }
      break
    }
    case 'oneSample':
    case 'paired':
    case 'wilcoxon': {
      const value = method === 'oneSample' ? settings.testValue ?? 0 : 0
      if (!Number.isFinite(value)) throw new Error('请输入有限的检验值。')
      const other = second ? valuesOf(rows, second) : undefined
      const differences = numeric.map((item, index) => item - (other ? other[index] : value))
      if (method === 'wilcoxon') {
        const nonzero = differences.filter(difference => difference !== 0)
        const n = nonzero.length
        if (!n) throw new Error('所有配对差均为零。')
        const { ranked, ties } = ranks(nonzero.map(Math.abs))
        const positive = sum(ranked.filter((_, index) => nonzero[index] > 0))
        const negative = sum(ranked) - positive
        const variance = n * (n + 1) * (2 * n + 1) / 24 - sum(ties.map(tie => tie ** 3 - tie)) / 48
        const z = Math.max(0, Math.abs(positive - n * (n + 1) / 4) - .5) / Math.sqrt(variance)
        tables.push(table('Wilcoxon 符号秩检验', ['非零差 N', '零差 N', '正秩和', '负秩和', 'W', '双侧近似 p'],
          [[n, differences.length - n, positive, negative, Math.min(positive, negative), normalTwoTail(z)]]))
        notes.push('排除零差，双侧 p 使用并列秩和连续性校正的正态近似。')
      } else {
        tables.push(numericDescription(differences))
        const stat = summary(differences)
        const label = method === 'oneSample' ? '均值与检验值 ' + value + ' 的差' : '配对差（测量一减测量二）'
        tables.push(tResult(label, stat.average, stat.sd / Math.sqrt(stat.n), stat.n - 1))
      }
      break
    }
    case 'chiSquare':
    case 'fisher':
    case 'mcnemar': {
      const { observed, expected, counts, columnLabels, rowLabels } = contingency(rows, second!, outcome)
      tables.push(counts)
      if (method === 'chiSquare') {
        const statistic = sum(observed.flatMap((line, i) => line.map((count, j) => (count - expected[i][j]) ** 2 / expected[i][j])))
        const df = (rowLabels.length - 1) * (columnLabels.length - 1)
        const small = expected.flat().filter(value => value < 5).length
        tables.push(table('期望频数', [second!.name, ...columnLabels], expected.map((line, index) => [rowLabels[index], ...line])))
        tables.push(table('Pearson 卡方独立性', ['χ²', 'df', 'p', 'Cramér V', '期望频数小于 5 的格数'],
          [[statistic, df, chiSquareTail(statistic, df), Math.sqrt(statistic / (rows.length * Math.min(rowLabels.length - 1, columnLabels.length - 1))), small]]))
        if (small > expected.flat().length / 5 || expected.flat().some(value => value < 1)) {
          notes.push('存在期望频数过小的格子，渐近 p 值需谨慎解释。2×2 表可使用 Fisher 精确检验。')
        }
      } else {
        if (observed.length !== 2 || observed[0].length !== 2) throw new Error('该方法需要两个变量各有两个有效类别。')
        const [[a, b], [c, d]] = observed
        if (method === 'fisher') tables.push(table('Fisher 精确检验', ['双侧 p', '优势比'], [[fisherExact(a, b, c, d), cell(a * d / (b * c))]]))
        else {
          const x = levelValues(rows, second!), y = levelValues(rows, outcome)
          if (x.some((value, index) => value !== y[index])) throw new Error('配对分类需要使用相同的两个原始取值。')
          const n = b + c
          let p = 0
          for (let k = 0; k <= Math.min(b, c); k++) p += Math.exp(logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) - n * Math.LN2)
          tables.push(table('McNemar 精确检验', ['非对角线方向一', '非对角线方向二', '双侧精确 p'], [[b, c, Math.min(1, 2 * p)]]))
          notes.push('行与列分别对应测量二、测量一。')
        }
      }
      break
    }
    case 'pearson':
    case 'spearman':
    case 'kendall':
    case 'partial': {
      const y = numeric, x = valuesOf(rows, second!)
      const df = rows.length - extra.length - 2
      if (df < 1) throw new Error('没有足够的完整记录估计相关。')
      let r: number, p: number
      if (method === 'kendall') ({ tau: r, p } = kendall(x, y))
      else if (method === 'partial') {
        const columns = [x.map(() => 1), ...extra.map(variable => {
          const v = valuesOf(rows, variable)
          const avg = mean(v)
          const magnitude = Math.sqrt(sum(v.map(item => (item - avg) ** 2)))
          if (!(magnitude > 0)) throw new Error('控制变量存在零方差。')
          return v.map(item => (item - avg) / magnitude)
        })]
        const residual = (values: number[]) => {
          const { beta } = leastSquares(columns, values)
          return values.map((value, i) => value - sum(columns.map((column, j) => column[i] * beta[j])))
        }
        const rx = residual(x), ry = residual(y)
        if (summary(rx).ss <= summary(x).ss * 1e-20 || summary(ry).ss <= summary(y).ss * 1e-20) {
          throw new Error('至少一个分析变量被控制变量完全解释。')
        }
        r = pearson(rx, ry)
        p = correlationP(r, df)
      } else {
        r = method === 'spearman' ? pearson(ranks(x).ranked, ranks(y).ranked) : pearson(x, y)
        p = correlationP(r, df)
      }
      if (!Number.isFinite(r)) throw new Error('至少一个变量没有变异，无法计算相关。')
      const coefficient = method === 'kendall' ? 'τ-b' : method === 'spearman' ? 'ρ' : 'r'
      const headers = ['变量 X', '变量 Y', 'N', coefficient, '双侧 p']
      const result: Cell[] = [second!.name, outcome.name, rows.length, r, cell(p)]
      if (method === 'pearson' && rows.length > 3 && Math.abs(r) < 1) {
        const z = Math.atanh(r), extent = 1.95996398454 / Math.sqrt(rows.length - 3)
        headers.push('95% CI 下限', '95% CI 上限')
        result.push(Math.tanh(z - extent), Math.tanh(z + extent))
      }
      tables.push(table(methods[method].label, headers, [result]))
      if (method === 'spearman' || method === 'kendall') notes.push('并列取值已处理，双侧 p 为大样本近似。')
      if (method === 'partial') notes.push('控制变量：' + extra.map(variable => variable.name).join('、'))
      if (method !== 'partial') {
        const step = Math.max(1, Math.ceil(x.length / 400))
        chart = { kind: 'scatter', x: second!.name, y: outcome.name, points: x.flatMap((value, index) => index % step ? [] : [[value, y[index]] as [number, number]]) }
        if (step > 1) notes.push('散点图等间隔抽样显示，统计量使用全部有效记录。')
      }
      break
    }
    case 'matrix': {
      if (rows.length < 3) throw new Error('相关矩阵至少需要 3 条完整记录。')
      const columns = variables.map(variable => valuesOf(rows, variable))
      const coefficients = columns.map((x, i) => columns.map((y, j) => j < i ? pearson(y, x) : pearson(x, y)))
      const headers = ['变量', ...variables.map(v => v.name)]
      tables.push(table('Pearson r 矩阵', headers, coefficients.map((row, i) => [variables[i].name, ...row.map(cell)])))
      tables.push(table('双侧 p 矩阵', headers, coefficients.map((row, i) => [variables[i].name,
        ...row.map((value, j) => i === j ? null : cell(correlationP(value, rows.length - 2)))])))
      notes.push('全部系数使用所选变量均有效的同一组记录。')
      break
    }
    case 'reliability': {
      if (rows.length < 3) throw new Error('信度分析至少需要 3 条完整记录。')
      const items = variables.map(variable => valuesOf(rows, variable))
      tables.push(table('量表内部一致性', ['N', '题项数', 'Cronbach α'], [[rows.length, items.length, cell(itemAlpha(items))]]))
      tables.push(table('题项诊断', ['题项', '修正的题总相关', '删除题项后的 α'], items.map((values, index) => {
        const others = items.filter((_, j) => j !== index)
        const total = values.map((_, i) => sum(others.map(item => item[i])))
        return [variables[index].name, cell(pearson(values, total)), cell(itemAlpha(others))]
      })))
      notes.push('含反向题时，先在数据视图按量表定义完成反向编码。')
      break
    }
    case 'linear':
    case 'logistic': {
      const predictors = extra.map(variable => valuesOf(rows, variable))
      const names = extra.map(variable => variable.name)
      if (method === 'linear') {
        const model = linearModel(numeric, predictors, names)
        tables.push(...model.tables)
        notes.push(...model.notes)
      } else {
        const levels = levelValues(rows, outcome)
        if (levels.length !== 2) throw new Error('Logistic 回归要求因变量恰有两个有效类别。')
        if (!settings.event || !levels.includes(settings.event)) throw new Error('请选择样本中实际出现的事件类别。')
        tables.push(...logisticModel(rows.map(row => Number(String(row.values[outcome.id]) === settings.event)),
          predictors, names, labels(settings.event, outcome)))
      }
      break
    }
  }

  return {
    id: makeId(), createdAt: now.toISOString(), settings: { ...settings }, dataId: data.id, synthetic: data.synthetic, dataRevision: data.revision,
    source: worksheetSource(data), unit: data.unit, population: data.records.length, eligible: eligible.length,
    missing: eligible.length - rows.length, rules: rules.map(rule => ruleName(data, rule)), ruleSnapshot: rules.map(rule => ({ ...rule })),
    variableNames: variables.map(variable => variable.name), included: rows.map(row => ({ sourceRow: row.row, identifier: idFor(row) })),
    detail: { kind: 'statistical', tables, notes, chart, ...groupBasis && { groupBasis } },
  }
}
