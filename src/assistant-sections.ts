import { methodName, type Result, type AnalysisTable } from './research'
import type { AgentReview } from './agent-types'
import { decimal as d, percent, quote, number, extrema, groupedSection, descriptiveSection, frequencySection,
  crossSection, type EvidenceSection, type EvidenceTable } from './assistant-tables'
import { regressionSection, correlationSection, testEntry } from './assistant-inference'

function diagnostic(result: Result, tables: AnalysisTable[], goal: string): EvidenceSection | undefined {
  const method = result.settings.method
  const [first,second] = tables, [a,b] = result.variableNames
  const row = first.rows[0]
  if (method === 'distribution') {
    const check = tables.find(t => t.title === '四分位距诊断')
    if (!check) return
    const [,lower,upper,count] = check.rows[0]
    const lead = a + '中有 ' + count + ' 条观测落在四分位距阈值之外，占有效记录的 ' + percent(Number(count), result.included.length) + '。'
    const reading = '小于 ' + d(lower) + ' 或大于 ' + d(upper) + ' 的记录被标记。标记用于复核，统计时保留这些记录。'
    return { title: a + '的离群值检查', lead, entries: [{ table: check, reading }] }
  }
  if (method === 'missing') {
    const high = extrema(first.rows,5).high!
    const lead = quote(high[0]) + '有 ' + high[1] + ' 条有效记录，缺失或无效占 ' + d(high[5]) + '%。'
    const reading = '在 ' + result.eligible + ' 条记录中，' + quote(high[0]) + '有 ' + high[2] + ' 条空白、' +
      high[3] + ' 条缺失代码和 ' + high[4] + ' 条无效数值。' + (first.rows.length > 1 ? '同一记录可能有多个字段缺失，不能直接相加。' : '')
    return { title: (first.rows.length === 1 ? a : '各字段') + '的缺失情况', lead, entries: [{ table: first, reading }] }
  }
  if (method === 'normality') {
    const table = tables.find(t => t.title === '正态性诊断')!
    return { title: a + '的正态性检验', lead: '基于 ' + table.rows[0][0] + ' 条有效记录，Jarque–Bera 统计量为 ' + d(table.rows[0][3],3) + '。',
      entries: [testEntry(result,table)] }
  }
  if (method === 'reliability') {
    const high = second && extrema(second.rows,2).high
    const lead = '基于 ' + row[0] + ' 条完整记录、' + row[1] + ' 个题项，Cronbach α = ' + d(row[2],3) + '。'
    const entries: EvidenceTable[] = [{ table: first, reading: number(row[2]) ? 'α 反映这些题项在当前样本的内部一致性，无法单独证明量表的单维性或效度。' :
      '题项总分变异不足，无法估计一致性。' }]
    if (high && /诊断|删除|题项|剔除/u.test(goal)) entries.push({ table: second, reading: '逐题删除后，去掉' +
      quote(high[0]) + '对应的 α 最高，为 ' + d(high[2],3) + '。需结合题意评估，不能单凭此值删除题项。' })
    return { title: '量表内部一致性', lead, entries }
  }
  if (method === 'matrix') {
    const pairs = first.rows.flatMap((cells,i) => cells.slice(1,i+1).flatMap((v,j) =>
      number(v) ? [{ x: cells[0], y: first.rows[j][0], r: v, p: second?.rows[i]?.[j+1] }] : []))
    const top = pairs.sort((a,b) => Math.abs(b.r) - Math.abs(a.r))[0]
    const lead = top ? '非对角线中，' + quote(top.x) + '与' + quote(top.y) + '的相关系数绝对值最大，r = ' + d(top.r,4) + '。' :
      '所选变量之间没有可估计的相关系数。'
    const reading = '全部系数使用同一批 ' + result.included.length + ' 条完整记录。对角线表示变量与自身的相关，比较时只看一侧非对角线。'
    const entries: EvidenceTable[] = [{ table: first, reading }]
    if (second && /显著|双侧|[pP]值|检验/u.test(goal)) entries.push({ table: second, reading:
      '共比较 ' + pairs.length + ' 对可估计的变量，双侧 p 值未作多重比较校正。' })
    return { title: '变量间的相关矩阵', lead, entries }
  }
  if (['oneSample','paired','wilcoxon'].includes(method)) {
    const table = tables.at(-1)!
    return { title: (method === 'oneSample' ? a : a + '与' + b) + '的' + methodName(method),
      lead: method === 'oneSample' ? '本次将 ' + result.included.length + ' 条记录的' + a + '均值与 ' +
        (result.settings.testValue ?? 0) + ' 比较。' : '本次使用 ' + result.included.length + ' 对完整记录，按' + a + '减' + b + '比较。',
      entries: [testEntry(result,table)] }
  }
  if (['chiSquare','fisher','mcnemar'].includes(method)) {
    const total = result.included.length
    const counts = first.rows.map(r => r.at(-1)).slice(0,-1)
    const reading = '行表示' + b + '，列表示' + a + '。各行分别有 ' + counts.join('、') + ' 条记录，合计 ' + total + ' 条。'
    const entries: EvidenceTable[] = [{ table: first, reading }]
    if (method === 'chiSquare' && /期望频数|期望值/u.test(goal)) entries.push({ table: second, reading:
      '期望频数由相应行合计乘列合计再除以 ' + total + ' 得到，用于核对独立性假设下的频数。' })
    entries.push(testEntry(result,tables.at(-1)!))
    return { title: a + '与' + b + '的' + methodName(method), lead: '纳入 ' + total + ' 条共同有效记录。' + entries.at(-1)!.reading, entries }
  }
}

// Only combine estimates that share every source row, variable and role.
function samePair(a: Result,b: Result) {
  return a.dataId === b.dataId && a.dataRevision === b.dataRevision && a.included.length === b.included.length &&
    a.included.every((r,i) => r.sourceRow === b.included[i].sourceRow) &&
    [a.settings.outcome,a.settings.group].every(id => id === b.settings.outcome || id === b.settings.group)
}

export function analysisSections(results: Result[], goal: string): EvidenceSection[] {
  const used = new Set<Result>()
  const sections: EvidenceSection[] = []
  const correlation = (v: Result) => ['pearson','spearman','kendall'].includes(v.settings.method)
  for (const result of results) {
    if (used.has(result)) continue
    const { method } = result.settings
    used.add(result)
    let section: EvidenceSection | undefined
    if (result.detail.kind === 'crosstab') section = crossSection(result,goal)
    if (result.detail.kind === 'statistical') {
      const { tables } = result.detail
      if (!tables[0]?.rows.length) throw new Error('统计结果没有可核对的表格。')
      if (method === 'linear' || method === 'logistic') section = regressionSection(result,tables,goal)
      else if (method === 'partial') section = correlationSection([result])
      else if (correlation(result)) {
        const others = results.filter(item => !used.has(item) && correlation(item) && samePair(result,item))
        others.forEach(v => used.add(v))
        section = correlationSection([result,...others])
      } else if (tables[0].title === '频数') section = frequencySection(result,tables[0],goal)
      else if (method === 'describe') {
        const others = results.filter(item => !used.has(item) && item.settings.method === 'describe' &&
          item.detail.kind === 'statistical' && item.detail.tables[0]?.title === '数值描述')
        others.forEach(v => used.add(v))
        section = descriptiveSection([result,...others],goal)
      } else if (tables[0].title === '分组描述') {
        section = groupedSection(result,goal)
        if (section && tables[1]) {
          const test = testEntry(result,tables[1])
          section.entries.push(test)
          if (method === 'welch') {
            const [, , , , p, lo, hi] = tables[1].rows[0]
            if (number(p) && number(lo) && number(hi)) {
              const significant = lo > 0 || hi < 0
              section.lead += 'Welch 检验的均值差 95% 置信区间' + (significant ?
                '不含 0，支持两组均值存在差异。' : '包含 0，尚无充分证据认定两组均值有差异。')
            }
          }
        }
      } else section = diagnostic(result,tables,goal)
    }
    if (!section) throw new Error('缺少与' + methodName(method) + '对应的可核对结果。')
    sections.push(section)
  }
  return sections
}

export function reviewSection(review: AgentReview): EvidenceSection {
  const { table, note, detail, title } = review
  let reading = detail
  if (title === '缺失值处理') {
    const changed = table.rows.filter(r => number(r[2]) && number(r[5]) && r[5] > r[2])
    if (changed.length) reading = changed.slice(0,3).map(r => quote(r[0]) + '的有效数从 ' + r[2] + ' 增至 ' +
      r[5] + '，增加 ' + (Number(r[5]) - Number(r[2])) + ' 条。').join('') + '原始记录保持不变。'
  } else if (title === '数据质量') {
    reading = '缺失或无效记录占样本的 ' + table.rows[0][3] + '，可能重复的记录占 ' + table.rows[1][3] + '。'
  } else if (title === '样本变化') {
    const step = extrema(table.rows.slice(1),1).high
    reading = step && Number(step[1]) ? '排除记录最多的步骤是' + quote(step[0]) + '，该步排除 ' + step[1] +
      ' 条，剩余 ' + step[2] + ' 条。' : '核对范围内没有新增排除记录。'
  } else if (title === '字段质量') {
    const low = extrema(table.rows,1).low!
    reading = quote(low[0]) + '的空白、缺失代码和无效记录分别有 ' + low[2] + '、' + low[3] + ' 和 ' + low[4] + ' 条。'
  }
  return { title, lead: detail, entries: [{ table,reading,note }] }
}
