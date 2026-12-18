import { makeId, type Dataset, type Project, type Variable } from './research'
import { runAnalysis } from './statistical-analysis'

function column(id: string, name: string, type: Variable['type']): Variable {
  return { id, name, sourceName: name, type, codes: [], missing: [] }
}

// Stable, invented observations. Every copy receives independent worksheet and project IDs.
export function starterProject(name: string): Project {
  const variables = [
    column('case', '案件编号', 'identifier'), column('year', '裁判年份', 'number'),
    column('court', '审理法院', 'category'), column('proof', '书面凭证', 'category'),
    column('claim', '请求金额（元）', 'number'), column('award', '支持金额（元）', 'number'),
    column('disposition', '裁判结果分类', 'category'), column('duration', '审理天数', 'number'),
  ]
  const records = Array.from({ length: 72 }, (_, i) => {
    const proof = (i * 7 + Math.floor(i / 9)) % 11 < 6
    const claim = (i * 71 % 193 + 10) * 1000
    const share = Math.min(100, Math.max(0, (i * 17 + 9) % 137 - 30 + (proof ? 27 : 0)))
    return { row: i + 2, values: {
      case: 'DEMO-' + String(i + 1).padStart(3, '0'), year: 2022 + Math.floor(i / 18),
      court: ['甲法院', '乙法院', '丙法院'][i % 3], proof: proof ? '有' : '无',
      claim, award: claim * share / 100, disposition: share === 100 ? '全部支持' : share ? '部分支持' : '驳回',
      duration: i % 17 ? 21 + i * 47 % 160 : null,
    } }
  })
  const dataset: Dataset = { id: makeId(), source: '模拟数据 · 买卖合同纠纷', synthetic: true, detached: true, unit: '案件', variables, records }
  const results = [
    runAnalysis(dataset, [], { method: 'crosstab', group: 'proof', outcome: 'disposition' }),
    runAnalysis(dataset, [], { method: 'distribution', group: '', outcome: 'duration' }),
  ]
  return { id: makeId(), name, dataset, rules: [], results,
    question: '有无书面凭证的买卖合同纠纷，裁判结果分布有何差异？',
    description: '72 条模拟记录，供练习使用。先查看交叉表，再筛选年份并复用设定。审理天数留有 5 处空值，便于核对分析分母。' }
}
