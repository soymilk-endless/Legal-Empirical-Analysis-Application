import type { Dataset, Settings, Variable } from './research'

export type VariableKind = 'any' | 'numeric' | 'categorical'
export const methodGroups = ['描述性分析', '探索诊断', '差异检验', '关联分析', '多变量模型'] as const
export type MethodGroup = typeof methodGroups[number]
export type MethodSpec = {
  label: string
  group: MethodGroup
  purpose: string
  outcome: [label: string, kind: VariableKind]
  second?: [label: string, kind: VariableKind]
  multiple?: { label: string; kind: VariableKind; min: number; max: number }
  parameter?: string
  event?: boolean
}
const numeric = (label: string): [string, VariableKind] => [label, 'numeric']
const category = (label: string): [string, VariableKind] => [label, 'categorical']
const any = (label: string): [string, VariableKind] => [label, 'any']
export const methods = {
  describe: { label: '描述统计', group: '描述性分析', purpose: '计算中心、离散程度和分位数，分类变量显示频数。', outcome: any('描述变量') },
  frequencies: { label: '频数与累计比例', group: '描述性分析', purpose: '按已观察取值显示频数、有效比例和累计比例。', outcome: any('频数变量') },
  crosstab: { label: '交叉表', group: '描述性分析', purpose: '比较组内计数、比例和分母。', outcome: category('列变量'), second: category('行变量') },
  grouped: { label: '分组描述统计', group: '描述性分析', purpose: '查看每组样本量、均值、中位数、标准差和区间。', outcome: numeric('数值变量'), second: category('分组变量') },
  missing: { label: '缺失值概况', group: '探索诊断', purpose: '按变量区分空白、用户缺失代码和无效数值。', outcome: any('首个变量'),
    multiple: {label:'其他变量', kind:'any', min:0, max:39} },
  distribution: { label: '分布、直方图与离群值', group: '探索诊断', purpose: '查看直方图、四分位数和按 1.5 倍四分位距识别的样本。', outcome: numeric('数值变量') },
  normality: { label: '正态性诊断', group: '探索诊断', purpose: '计算偏度、超额峰度和 Jarque–Bera 近似检验。', outcome: numeric('数值变量') },
  reliability: { label: '量表信度', group: '探索诊断', purpose: '计算 Cronbach α、各题修正题总相关及删除各题后的 α。', outcome: numeric('首个题项'),
    multiple: {label:'其他题项', kind:'numeric', min:1, max:29} },
  oneSample: { label: '单样本 t 检验', group: '差异检验', purpose: '比较一个数值变量均值与指定检验值。', outcome: numeric('数值变量'), parameter: '检验值' },
  welch: { label: '独立样本 t 检验', group: '差异检验', purpose: '使用 Welch 方法比较两组均值，允许组间方差不同。', outcome: numeric('数值变量'), second: category('两组分组变量') },
  paired: { label: '配对样本 t 检验', group: '差异检验', purpose: '检验同一记录两项数值的平均差。', outcome: numeric('测量一'), second: numeric('测量二') },
  anova: { label: '单因素方差分析', group: '差异检验', purpose: '比较多个独立组的均值，报告 F 与 η²。', outcome: numeric('数值变量'), second: category('分组变量') },
  mannWhitney: { label: 'Mann–Whitney U 检验', group: '差异检验', purpose: '用秩比较两个独立组，连续性和并列秩校正。', outcome: numeric('数值变量'), second: category('两组分组变量') },
  wilcoxon: { label: 'Wilcoxon 符号秩检验', group: '差异检验', purpose: '用非零配对差的符号秩比较两次测量。', outcome: numeric('测量一'), second: numeric('测量二') },
  kruskal: { label: 'Kruskal–Wallis 检验', group: '差异检验', purpose: '比较多个独立组的秩分布，校正并列秩。', outcome: numeric('数值变量'), second: category('分组变量') },
  mcnemar: { label: 'McNemar 配对检验', group: '差异检验', purpose: '对具有相同两个分类取值的配对数据做精确二项检验。', outcome: category('分类测量一'), second: category('分类测量二') },
  chiSquare: { label: '卡方独立性与 Cramér V', group: '关联分析', purpose: '检验两个分类变量的独立性，列出期望频数并报告关联强度。', outcome: category('列变量'), second: category('行变量') },
  fisher: { label: 'Fisher 精确检验', group: '关联分析', purpose: '计算 2×2 表的双侧精确 p 值和优势比。', outcome: category('列变量'), second: category('行变量') },
  pearson: { label: 'Pearson 相关', group: '关联分析', purpose: '评估两个数值变量的线性关系，提供散点图。', outcome: numeric('变量 Y'), second: numeric('变量 X') },
  spearman: { label: 'Spearman 秩相关', group: '关联分析', purpose: '以平均秩评估单调关联。', outcome: numeric('变量 Y'), second: numeric('变量 X') },
  kendall: { label: 'Kendall τ-b 秩相关', group: '关联分析', purpose: '基于同序与逆序对，校正并列值。', outcome: numeric('变量 Y'), second: numeric('变量 X') },
  matrix: { label: 'Pearson 相关矩阵', group: '关联分析', purpose: '在同一组完整样本上计算多个变量的相关矩阵和 p 值矩阵。', outcome: numeric('首个变量'),
    multiple: {label:'其他变量', kind:'numeric', min:1, max:14} },
  partial: { label: '偏相关', group: '关联分析', purpose: '控制指定数值变量后，计算两个变量的残差相关。', outcome: numeric('变量 Y'), second: numeric('变量 X'),
    multiple: {label:'控制变量', kind:'numeric', min:1, max:12} },
  linear: { label: '多元线性回归', group: '多变量模型', purpose: '拟合最小二乘模型，报告系数、R²、总体 F、常规与 HC3 稳健推断、VIF 和杠杆值。', outcome: numeric('因变量'),
    multiple: {label:'解释变量', kind:'numeric', min:1, max:15} },
  logistic: { label: '二元 Logistic 回归', group: '多变量模型', purpose: '拟合二元结果并报告优势比、置信区间及似然比检验。', outcome: category('二分类因变量'),
    multiple: {label:'解释变量', kind:'numeric', min:1, max:15}, event: true },
} satisfies Record<string, MethodSpec>

export type AnalysisMethod = keyof typeof methods

export function variableFits(variable: Variable, kind: VariableKind) {
  return kind === 'numeric' ? variable.type === 'number' :
    kind === 'categorical' ? variable.type === 'category' : variable.type !== 'identifier'
}

export function settingsForMethod(data: Dataset | null, kind: AnalysisMethod, current: Settings): Settings {
  const method: MethodSpec = methods[kind]
  const all = data?.variables ?? []
  const suitable = (type: VariableKind, except?: string) =>
    all.filter(variable => variable.id !== except && variableFits(variable, type))
  const outcomes = suitable(method.outcome[1])
  const outcome = (outcomes.find(variable => variable.id === current.outcome) ?? outcomes[0])?.id ?? ''
  const groups = method.second ? suitable(method.second[1], outcome) : []
  const group = (groups.find(variable => variable.id === current.group) ?? groups[0])?.id ?? ''
  if (!method.multiple) return { method: kind, group, outcome, testValue: current.testValue }
  const choices = suitable(method.multiple.kind, outcome).filter(variable => variable.id !== group).map(variable => variable.id)
  const retained = (current.extra ?? []).filter(id => choices.includes(id)).slice(0, method.multiple.max)
  const extra = retained.length >= method.multiple.min ? retained : choices.slice(0, method.multiple.min)
  return { method: kind, outcome, group, extra, testValue: current.testValue,
    event: current.outcome === outcome && current.method === kind ? current.event : undefined }
}
