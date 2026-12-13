import { methods, type AnalysisMethod } from './analysis-methods'
import type { RecordRow, Settings, Variable } from './research'

type Condition = { title: string; detail: string; state: 'ok' | 'warning' | 'review' | 'pending' }

const independent = '记录应相互独立。同一案件如有多行，需结合抽样和数据结构判断。'
const paired = '每行的两次测量应来自同一对象，各对象之间应相互独立。'
const reminders = {
  describe: ['数值描述中的均值置信区间依赖适当的抽样设计及均值近似正态。'],
  frequencies: ['累计比例的解释依赖类别具有自然顺序。'],
  crosstab: ['比较前请核对分类编码与统计单位，确保每条记录的统计口径一致。'],
  grouped: ['比较组内统计量前，请核对各组的取值单位和编码。'],
  missing: ['请核对用户缺失值代码的定义，并结合数据来源判断缺失机制。'],
  distribution: ['请结合原始记录判断离群值的含义。'],
  normality: [independent, 'Jarque–Bera 的 p 值是渐近近似，请同时查看分布形状。'],
  reliability: ['题项应衡量同一构念，反向题需按量表定义完成反向计分。'],
  oneSample: [independent, '小样本时应检查数值分布是否近似正态及是否存在强离群值。'],
  welch: [independent, '小样本时请检查各组分布是否近似正态，以及有无强离群值。Welch 允许方差不同。'],
  paired: [paired, '小样本时配对差应近似正态，建议检查配对差的分布与离群值。'],
  anova: [independent, '常规 F 检验要求组内残差近似正态、各组方差相近。'],
  mannWhitney: [independent, '若把结果解释为中位数差异，请先检查两组的分布形状是否相近。'],
  wilcoxon: [paired, '若解释为配对位置差异，请检查配对差的分布是否近似对称。'],
  kruskal: [independent, '若把结果解释为中位数差异，请先检查各组的分布形状是否相近。'],
  mcnemar: [paired],
  chiSquare: [independent],
  fisher: [independent],
  pearson: [independent, '请用散点图检查线性关系和有影响的离群值。小样本推断通常需要近似二元正态。'],
  spearman: [independent, '秩相关用于描述单调关联。样本较少或并列值较多时，近似 p 值需谨慎解释。'],
  kendall: [independent, '样本较少或并列值较多时，渐近 p 值需谨慎解释。'],
  matrix: [independent, '请检查各变量对的线性关系与离群值。矩阵中的 p 值按单个比较报告。'],
  partial: [independent, '请检查变量间的线性关系，以及控制变量间的共线性。'],
  linear: [independent, '请检查线性关系、残差同方差、共线性和有影响的观测。小样本推断还应检查残差正态性。'],
  logistic: [independent, '请检查数值解释变量与对数优势的线性关系，并关注共线性与完全分离。'],
} satisfies Record<AnalysisMethod, string[]>

function counts(rows: RecordRow[], variable: Variable) {
  const totals = new Map<string, number>()
  for (const row of rows) {
    const value = String(row.values[variable.id])
    totals.set(value, (totals.get(value) ?? 0) + 1)
  }
  return totals
}

function varies(values: number[]) { return values.some(value => value !== values[0]) }

export function checkAnalysisAssumptions(settings: Settings, rows: RecordRow[] | undefined,
  outcome: Variable | undefined, second: Variable | undefined, extra: Variable[], selectionIssues: string[]): Condition[] {
  const method = settings.method
  const spec = methods[method]
  const advisory: Condition[] = reminders[method].map((detail, index) => ({
    title: index === 0 && (detail === independent || detail === paired) ? '记录结构' : '解释前核对', state: 'review', detail,
  }))
  const checks: Condition[] = []
  const check = (title: string, passes: boolean, detail: string) => checks.push({ title, state: passes ? 'ok' : 'warning', detail })
  check('变量选择', selectionIssues.length === 0, selectionIssues.length ? selectionIssues.join('，') + '。' : '已选择各分析角色所需的变量。')
  if (!outcome || !rows) {
    return [...checks, { title: '样本诊断', state: 'pending', detail: '选齐变量后，检查筛选后的记录。' }, ...advisory]
  }

  const requiredRows: Partial<Record<AnalysisMethod, number>> = {
    normality: 8, reliability: 3, oneSample: 2, paired: 2, pearson: 3, spearman: 3, kendall: 3, matrix: 3,
    partial: extra.length + 3, linear: extra.length + 2, logistic: extra.length + 2,
  }
  const minimum = requiredRows[method] ?? 1
  check('有效记录数', rows.length >= minimum, `当前 ${rows.length} 条，${spec.label}至少需要 ${minimum} 条。`)
  if (!rows.length) return [...checks, ...advisory]

  const numbers = (variable: Variable) => rows.map(row => Number(row.values[variable.id]))
  function checkVariation(variables: Variable[]) {
    const constant = variables.filter(variable => !varies(numbers(variable)))
    check('数值变异', !constant.length, constant.length ? `零方差变量包括${constant.map(variable => `「${variable.name}」`).join('、')}。` : '所选数值变量的有效取值均有变化。')
  }

  switch (method) {
    case 'describe':
      if (outcome.type === 'number') check('标准差和置信区间', rows.length >= 2, '计算样本标准差及均值区间至少需要 2 条有效记录。')
      break
    case 'normality':
      checkVariation([outcome])
      break
    case 'reliability': {
      const totals = rows.map(row => [outcome, ...extra].reduce((sum, variable) => sum + Number(row.values[variable.id]), 0))
      check('量表总分变异', varies(totals), 'Cronbach α 要求题项总分具有非零方差。')
      break
    }
    case 'oneSample':
      check('检验值', Number.isFinite(settings.testValue ?? 0), '单样本 t 检验使用有限的数值作为检验值。')
      checkVariation([outcome])
      break
    case 'paired':
    case 'wilcoxon': {
      if (!second) break
      const differences = rows.map(row => Number(row.values[outcome.id]) - Number(row.values[second.id]))
      if (method === 'paired') check('配对差变异', varies(differences), '配对差须具有非零方差。')
      else {
        const nonzero = differences.filter(value => value !== 0).length
        check('非零配对差', nonzero > 0, `当前有 ${nonzero} 个非零配对差，计算至少需要 1 个。`)
        if (nonzero > 0) check('近似 p 值', nonzero >= 10, `非零配对差共 ${nonzero} 个，少于 10 个时需谨慎解释正态近似。`)
      }
      break
    }
    case 'grouped': case 'welch': case 'anova': case 'mannWhitney': case 'kruskal': {
      if (!second) break
      const groups = counts(rows, second)
      const groupSizes = [...groups.values()]
      const smallest = Math.min(...groupSizes)
      const twoGroups = method === 'welch' || method === 'mannWhitney'
      const groupMinimum = method === 'grouped' ? 1 : 2
      check('有效分组', twoGroups ? groups.size === 2 : groups.size >= groupMinimum && groups.size <= 200,
        `当前有 ${groups.size} 个分组。${twoGroups ? '需要恰好 2 组。' : `需要 ${groupMinimum} 至 200 组。`}`)
      if (method === 'welch' || method === 'grouped') check('最小组样本量', smallest >= 2, `最小组有 ${smallest} 条记录，计算组内标准差或标准误至少需要 2 条。`)
      if (method === 'anova' || method === 'welch') {
        const firstByGroup = new Map<string, number>()
        const withinVaries = rows.some(row => {
          const key = String(row.values[second.id])
          const value = Number(row.values[outcome.id])
          if (!firstByGroup.has(key)) { firstByGroup.set(key, value); return false }
          return value !== firstByGroup.get(key)
        })
        check('组内变异', withinVaries, '至少一组须有组内变异。')
        if (method === 'anova') check('残差自由度', rows.length > groups.size, '有效记录数应大于分组数。')
      }
      if (method === 'kruskal' || method === 'mannWhitney') {
        checkVariation([outcome])
        const guideline = method === 'kruskal' ? 5 : 10
        check('近似 p 值', smallest >= guideline, `最小组有 ${smallest} 条记录，少于 ${guideline} 条时需谨慎解释近似 p 值。`)
      }
      break
    }
    case 'crosstab': case 'chiSquare': case 'fisher': case 'mcnemar': {
      if (!second) break
      const columnCounts = counts(rows, outcome)
      const rowCounts = counts(rows, second)
      const columns = columnCounts.size, rowLevels = rowCounts.size
      const twoByTwo = method === 'fisher' || method === 'mcnemar'
      check('有效类别', twoByTwo ? columns === 2 && rowLevels === 2 : columns >= 2 && rowLevels >= 2,
        `行变量 ${rowLevels} 类，列变量 ${columns} 类。${twoByTwo ? '两个变量各需恰好 2 类。' : '比较类别需要两个变量各有至少 2 类。'}`)
      if (method === 'crosstab') check('交叉表规模', columns <= 40 && rowLevels <= 200, '行变量最多 200 类，列变量最多 40 类。')
      else if (method === 'mcnemar') {
        check('配对编码一致', columns === 2 && rowLevels === 2 && [...rowCounts.keys()].every(value => columnCounts.has(value)),
          '两次分类测量需要使用相同的两个原始取值。')
      } else if (method === 'chiSquare') {
        const cells = columns * rowLevels
        check('交叉表规模', cells <= 1200, `当前有 ${cells} 个组合，上限 1200 个。`)
        if (columns >= 2 && rowLevels >= 2 && cells <= 1200) {
          const expected = [...rowCounts.values()].flatMap(rowTotal => [...columnCounts.values()].map(columnTotal => rowTotal * columnTotal / rows.length))
          const small = expected.filter(value => value < 5).length
          const belowOne = expected.filter(value => value < 1).length
          check('期望频数', belowOne === 0 && small <= cells / 5,
            `${small}／${cells} 格低于 5，${belowOne} 格低于 1。常用判据为低于 5 的格子至多 20%，所有格子至少为 1。`)
        }
      }
      break
    }
    case 'pearson': case 'spearman': case 'kendall': case 'partial': case 'matrix':
      checkVariation([outcome, ...(second ? [second] : []), ...extra])
      break
    case 'linear':
      checkVariation([outcome, ...extra])
      break
    case 'logistic': {
      checkVariation(extra)
      const levels = counts(rows, outcome)
      const event = settings.event ? levels.get(settings.event) ?? 0 : 0
      check('二分类因变量', levels.size === 2, `当前出现 ${levels.size} 个有效类别，需要恰好 2 类。`)
      check('事件类别', event > 0, settings.event ? `筛选后的有效样本中有 ${event} 条事件记录。` : '请选择有效样本中实际出现的事件类别。')
      if (levels.size === 2 && event > 0) {
        const smaller = Math.min(event, rows.length - event)
        check('较少类别的样本量', smaller >= extra.length * 10,
          `较少类别 ${smaller} 条，解释变量 ${extra.length} 个。每个解释变量约 10 条是粗略参考，样本偏少时估计可能不稳。`)
      }
      break
    }
  }
  return [...checks, ...advisory]
}
