import type { ChartPlot } from './chart-data'
import { pearson } from './statistics'

type Bar = { label: string; value: number; detail?: string }
type BarView = { label: string; bars: Bar[]; reading: string }
type PlotTable = { columns: string[]; rows: (string | number)[][] }
export type KnowledgeFigure =
  | { kind: 'bars'; title: string; limit: number; unit: string; views: [BarView, ...BarView[]] }
  | { kind: 'plot'; title: string; xLabel: string; yLabel: string; plot: ChartPlot; reading: string; table: PlotTable }
  | { kind: 'intervals'; title: string; unit: string; intervals: { label: string; estimate: number; low: number; high: number }[]; reading: string }

const center = {
  kind: 'bars', title: '少数长审期怎样影响均值', limit: 100, unit: '天',
  views: [{ label: '三件案件', bars: [{ label: '甲案', value: 10 }, { label: '乙案', value: 20 }, { label: '丙案', value: 90 }],
    reading: '均值是 40 天，中位数是 20 天。90 天的案件拉高了均值，但排在中间的仍是乙案。' }],
} satisfies KnowledgeFigure

const strata = [
  { name: '简单案件', mediation: { n: 20, mean: 20 }, other: { n: 80, mean: 25 } },
  { name: '复杂案件', mediation: { n: 80, mean: 60 }, other: { n: 20, mean: 65 } },
]
const strataFields = ['mediation', 'other'] as const
const groupBar = (estimate: { n: number; mean: number }, index: number): Bar => ({
  label: index === 0 ? '调解组' : '未调解组', value: estimate.mean, detail: `${estimate.n} 件`,
})
const pooled = strataFields.map((key, index) => {
  const n = strata.reduce((sum, group) => sum + group[key].n, 0)
  const days = strata.reduce((sum, group) => sum + group[key].mean * group[key].n, 0)
  return groupBar({ n, mean: days / n }, index)
})
const confounding = {
  kind: 'bars', title: '同一批案件，合并看或分层看', limit: 70, unit: '天',
  views: [
    { label: '合并比较', bars: pooled,
      reading: '合并时，调解组平均 52 天，未调解组平均 33 天。调解组中复杂案件占 80%，未调解组中复杂案件占 20%。' },
    ...strata.map(group => ({ label: group.name, bars: strataFields.map((key, index) => groupBar(group[key], index)),
      reading: `${group.name}中，调解组和未调解组平均分别为 ${group.mediation.mean} 天和 ${group.other.mean} 天。两种复杂度层内的观察差异都是调解组短 5 天，分层结果用于描述关联。` })),
  ],
} satisfies KnowledgeFigure

const interaction = {
  kind: 'bars', title: '组间差异会随金额档位改变', limit: 60, unit: '天',
  views: [
    { label: '小额案件', bars: [{ label: '调解组', value: 16 }, { label: '未调解组', value: 20 }],
      reading: '按「调解组减未调解组」计算，小额案件的平均审期差为 −4 天。' },
    { label: '大额案件', bars: [{ label: '调解组', value: 35 }, { label: '未调解组', value: 55 }],
      reading: '大额案件的平均审期差为 −20 天，比小额案件的 −4 天多出 16 天的差距。这体现的是以天为尺度的关联大小不同。' },
  ],
} satisfies KnowledgeFigure

const differenceInterval = {
  kind: 'intervals', title: '看均值差是否跨过 0', unit: '天',
  intervals: [{ label: '研究甲', estimate: 4, low: 1, high: 7 }, { label: '研究乙', estimate: 2, low: -3, high: 7 }],
  reading: '甲的估计为 4 天，区间 1–7 天。乙的区间为 −3–7 天，包含 0，也容纳两个方向的差异。乙的区间更宽，估计精度较低。',
} satisfies KnowledgeFigure

const requestAwards: [number, number][] = [[1, 2], [2, 4], [3, 3], [4, 5], [5, 5.5], [6, 7]]
const sampleR = pearson(requestAwards.map(([x]) => x), requestAwards.map(([, y]) => y))
const correlation = {
  kind: 'plot', title: '请求额和判赔额的散点图', xLabel: '请求额（万元）', yLabel: '判赔额（千元）',
  plot: { type: 'scatter', points: requestAwards },
  reading: `点总体向右上方排列。图中 Pearson r ≈ ${sampleR.toFixed(2)}，说明这组观测有较强的正线性关联。每个点是一件虚构案件。`,
  table: { columns: ['请求额（万元）', '判赔额（千元）'], rows: requestAwards },
} satisfies KnowledgeFigure

const hearingBins = [6, 9, 5, 2, 1, 1].map((count, index) => ({ start: index * 10, end: (index + 1) * 10, count }))
const distribution = {
  kind: 'plot', title: '审期分布及右侧长尾', xLabel: '审期（天）', yLabel: '件数',
  plot: { type: 'histogram', bins: hearingBins },
  reading: '24 件中有 20 件在 30 天以内（不含 30 天）。少数案件延伸到 50–60 天，形成右侧长尾。均值容易受到这些长审期的影响。',
  table: { columns: ['审期区间（天）', '件数'], rows: hearingBins.map(({ start, end, count }, i) =>
    [`[${start}, ${end}${i === hearingBins.length - 1 ? ']' : ')'}`, count]) },
} satisfies KnowledgeFigure

const residualPoints: [number, number][] = [1, 2, 4, 8, 12].flatMap((spread, index) =>
  [[15 + index * 10, -spread], [15 + index * 10, spread]] as [number, number][])
const residuals = {
  kind: 'plot', title: '残差图里的漏斗形', xLabel: '预测审期（天）', yLabel: '残差（天）',
  plot: { type: 'scatter', points: residualPoints },
  reading: '预测审期 15 天附近，残差约在 ±1 天。预测审期 55 天附近，残差约在 ±12 天。波动随预测值变大，提示这组虚构结果可能存在异方差。',
  table: { columns: ['预测审期（天）', '残差（天）'], rows: residualPoints },
} satisfies KnowledgeFigure

const oddsViews = [10, 50].map((initial): BarView => {
  const after = 100 * (2 * initial / (100 + initial))
  return {
    label: `基线 ${initial}%`, bars: [{ label: '基线概率', value: initial }, { label: '优势翻倍后', value: Number(after.toFixed(1)) }],
    reading: `基线为 ${initial}%，优势比同样取 2，换算后的概率约为 ${after.toFixed(1)}%，增加约 ${(after - initial).toFixed(1)} 个百分点。`,
  }
})
const odds = {
  kind: 'bars', title: '同样的优势比，不同的概率变化', limit: 100, unit: '%',
  views: [oddsViews[0], oddsViews[1]],
} satisfies KnowledgeFigure

const courts = [{ label: '甲法院', n: 20, events: 8 }, { label: '乙法院', n: 50, events: 15 }]
const crosstab = {
  kind: 'bars', title: '用同一个分母口径比较调解比例', limit: 100, unit: '%',
  views: [{ label: '组内调解比例', bars: courts.map(court => ({
    label: court.label, value: 100 * court.events / court.n, detail: `${court.events} / ${court.n} 件`,
  })), reading: '乙法院调解了 15 件，高于甲的 8 件。各自除以有效案件总数后，甲是 40%，乙是 30%。读交叉表时同时报告比例、件数和分母。' }],
} satisfies KnowledgeFigure

const flaggedDocuments = {
  kind: 'bars', title: '误报率相同，标记结果的构成如何变化', limit: 450, unit: '件',
  views: [
    { label: '基础率 5%', bars: [{ label: '正确标记', value: 400 }, { label: '误报', value: 190 }],
      reading: '每 10,000 份文件里有 500 份重复，按 80% 检出率和 2% 误报率，标记中的重复份额约为 67.8%。' },
    { label: '基础率 1%', bars: [{ label: '正确标记', value: 80 }, { label: '误报', value: 198 }],
      reading: '同样的 10,000 份文件里只有 100 份重复时，标记中的重复份额约为 28.8%。两种情形的检出率和误报率相同。' },
  ],
} satisfies KnowledgeFigure

const samplePrecision = {
  kind: 'bars', title: '样本量增加时，比例的标准误怎样变化', limit: 6, unit: '百分点',
  views: [{ label: '独立抽样，模型比例 50%', bars: [
    { label: '100 件', value: 5 }, { label: '400 件', value: 2.5 }, { label: '1,600 件', value: 1.25 },
  ], reading: '样本量每扩大为原来的 4 倍，标准误减为原来的一半。图中计算使用同一独立抽样模型。' }],
} satisfies KnowledgeFigure

const figures = new Map<string, KnowledgeFigure>([
  ['concept:center', center],
  ['concept:covariate', confounding], ['concept:confounding', confounding], ['concept:stratification', confounding],
  ['concept:interaction', interaction],
  ['concept:interval', differenceInterval], ['method:welch', differenceInterval],
  ['concept:correlation', correlation], ['method:pearson', correlation],
  ['concept:distribution', distribution], ['method:distribution', distribution], ['method:normality', distribution],
  ['concept:residual', residuals], ['method:linear', residuals],
  ['concept:odds', odds], ['concept:marginal', odds], ['method:logistic', odds], ['formula:logistic-inference', odds],
  ['concept:frequency', crosstab], ['method:crosstab', crosstab], ['formula:crosstab', crosstab],
  ['concept:base-rate', flaggedDocuments], ['formula:bayes-evidence', flaggedDocuments],
  ['formula:expected-value-se', samplePrecision], ['formula:proportion-interval', samplePrecision],
  ['method:regression-diagnostics', residuals], ['formula:regression-rmse', residuals],
])

export const figureForCard = (key: string) => figures.get(key)
