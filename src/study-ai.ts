import type { Track } from './lab/topics'
import type { ProjectDirection } from './project-direction'

// Tools are optional actions. They never prescribe the structure of a study.
export const toolNames = {
  data: '查看数据', coding: '变量编码', sample: '筛选样本', results: '查看结果',
  statistics: '统计分析', grouped: '分组描述统计', crosstab: '交叉表',
  cost: '成本分组统计', comparison: '两组均值比较', report: '一站式实证分析',
  predict: '判决预测试验', search: '检索试验', contract: '合同试验', annotation: '语料标注',
  predictTest: '判决预测 · 配对验证', searchTest: '法律检索 · 配对验证', contractTest: '合同生成 · 配对验证',
} as const
export type StudyAction = keyof typeof toolNames
export const toolsFor: Record<ProjectDirection, StudyAction[]> = {
  empirical: ['data', 'coding', 'sample', 'statistics', 'crosstab', 'grouped', 'results', 'report'],
  economics: ['data', 'coding', 'sample', 'cost', 'comparison', 'statistics', 'results', 'report'],
  ai: ['data', 'sample', 'annotation', 'predict', 'search', 'contract', 'predictTest', 'searchTest', 'contractTest', 'results'],
}
export type StudyTool = { track: Track; screen: 'evaluate' | 'pilot' } | { screen: 'annotation' }
export function researchTarget(action: StudyAction): StudyTool | undefined {
  switch (action) {
    case 'predict': case 'search': case 'contract': return { track: action, screen: 'pilot' }
    case 'predictTest': return { track: 'predict', screen: 'evaluate' }
    case 'searchTest': return { track: 'search', screen: 'evaluate' }
    case 'contractTest': return { track: 'contract', screen: 'evaluate' }
    case 'annotation': return { screen: 'annotation' }
  }
}

// Optional glossary. Selecting an entry supplies a name only. A mechanism,
// hypothesis or observed outcome must always come from the researcher.
const shared = [
  ['人工标注', '按统一口径给材料加标签，供后续比较和核查。'],
  ['规则校验', '按照明确条件逐项检查输入或输出。'],
  ['敏感信息处理', '识别并遮盖与研究无关的个人信息。'],
] as const
export const technologyGuide = {
  ai: [
    ['提示工程', '通过组织指令和上下文，引导模型完成指定任务。'],
    ['结构化输出', '把回答组织成可单独核对、统计的字段。'],
    ['向量检索', '用向量表示计算内容相似程度，找出候选材料。'],
    ['检索增强生成', '先检索外部材料，再把检索结果交给生成模型。'],
    ['知识图谱', '以节点和关系组织知识，按关系查找和关联材料。'],
    ['监督学习', '使用有标注的样本学习输入和目标之间的关系。'],
    ['模型微调', '用任务数据继续训练已有模型，调整参数。'],
    ...shared,
  ],
  empirical: [
    ['双人独立编码', '分别编码同一批材料，再核对分歧。'],
    ['分层抽样', '先按研究所需的特征分组，再从各组抽取样本。'],
    ['稳健性检验', '改变合理的分析设定后，核查结论是否保持。'],
    ...shared,
  ],
  economics: [
    ['成本收益核算', '统一计量单位和时间范围，分别记录成本与收益。'],
    ['敏感性分析', '调整关键假设，检查结论对设定的依赖程度。'],
    ['对照组构建', '明确可以比较的对象，核对影响结果的其他条件。'],
    ...shared,
  ],
} as const
