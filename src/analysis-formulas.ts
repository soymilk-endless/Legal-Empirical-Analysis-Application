import type { AnalysisMethod } from './analysis-methods'
import type { Result, Variable } from './research'

type Formula<Id extends string = string> = { id: Id; label: string; lines: string[]; note?: string }
const formula = <Id extends string>(id: Id, label: string, lines: string[], note?: string): Formula<Id> => ({ id, label, lines, note })
const sampleSummary = formula('sample-summary', '均值、样本方差和标准误', [
  'x̄ = Σᵢ xᵢ / n', 's² = Σᵢ (xᵢ − x̄)² / (n − 1),   s = √(s²),   SE = s / √n',
  '均值 95% CI = x̄ ± t₀.₉₇₅,ₙ₋₁ × SE',
], 'n 为有效记录数。分组描述在每组内分别代入该组的有效记录。')
const quantiles = formula('quantiles', '分位数', [
  'h = (n − 1)q,   j = ⌊h⌋,   a = h − j', 'Q(q) = (1 − a)x[j] + a x[⌈h⌉]',
], '先按升序排列，位置从 0 开始。Q1、中位数和 Q3 对应 q = 0.25、0.5、0.75。')
const frequencies = formula('frequency', '频数、有效百分比和累计百分比', [
  'fⱼ = 取值 j 的有效记录数', '有效百分比ⱼ = 100 × fⱼ / n',
  '累计有效百分比ⱼ = 100 × Σₖ≤ⱼ fₖ / n',
], 'n 为该变量的有效记录数。累计项按取值的显示顺序计算。')
const pearson = formula('pearson', 'Pearson 相关系数', [
  'r = Σᵢ[(xᵢ − x̄)(yᵢ − ȳ)] / √[Σᵢ(xᵢ − x̄)² × Σᵢ(yᵢ − ȳ)²]',
])
const correlationTest = formula('correlation-test', '相关系数的双侧检验', [
  't = |r| √[df / (1 − r²)]', 'p = 2 Pr(Tdf ≥ t)',
], '普通相关和相关矩阵取 df = n − 2，偏相关取 df = n − k − 2。n 为完整记录数，k 为控制变量数。')
const tTest = formula('t-inference', '双侧 p 值和均值差区间', [
  'p = 2 Pr(Tdf ≥ |t|)', '均值差 95% CI = Δ ± t₀.₉₇₅,df × SE',
], 'Δ 为被检验的均值差，Tdf 为自由度 df 的 t 分布，t₀.₉₇₅,df 为其 97.5% 分位数。')
const histogram = formula('histogram', '直方图分箱', [
  '箱数 b = min(24, max(3, ⌈√n⌉)),   箱宽 = (max x − min x) / b',
], '每箱统计落入对应区间的记录数，最后一箱包含最大值。所有取值相同则使用一箱。')
const ties = '并列值用平均秩。T = Σ(t³ − t)，t 为同值组的记录数。'

const formulas = {
  describe: [sampleSummary, quantiles, frequencies],
  frequencies: [frequencies],
  crosstab: [formula('crosstab', '交叉表组内比例', ['nᵢⱼ = 同时属于行 i 和列 j 的记录数', '组内比例ᵢⱼ = nᵢⱼ / Σⱼ nᵢⱼ'], '分母为本行两项分析变量均有效的记录。')],
  grouped: [sampleSummary, quantiles],
  missing: [formula('missing', '缺失或无效比例', [
    '缺失或无效数 = 空白数 + 缺失值代码数 + 无效数值数', '缺失或无效百分比 = 100 × 缺失或无效数 / 筛选后记录数',
  ], '逐变量计数，每条记录对同一变量最多归入一项。')],
  distribution: [formula('iqr', '四分位距和离群值界限', ['IQR = Q3 − Q1', '下界 = Q1 − 1.5 × IQR,   上界 = Q3 + 1.5 × IQR'],
    '严格低于下界或高于上界的记录被标记为离群值。'), histogram, sampleSummary, quantiles],
  normality: [formula('jarque-bera', '偏度、超额峰度和 Jarque–Bera', [
    'σₙ² = Σᵢ (xᵢ − x̄)² / n,   zᵢ = (xᵢ − x̄) / σₙ', '偏度 g₁ = Σᵢ zᵢ³ / n,   超额峰度 g₂ = Σᵢ zᵢ⁴ / n − 3',
    'JB = (n / 6)(g₁² + g₂² / 4),   p ≈ Pr(χ²₂ ≥ JB)',
  ], '使用样本中心矩和自由度为 2 的卡方近似。'), sampleSummary, quantiles, histogram],
  reliability: [formula('cronbach', 'Cronbach α 与题项诊断', [
    'Tᵢ = Σⱼ Xᵢⱼ', 'α = [k / (k − 1)] × [1 − Σⱼ sⱼ² / s²(T)]',
    '修正题总相关ⱼ = cor(Xⱼ, T − Xⱼ)',
  ], 'k 为题项数，T 为每条记录的题项总分，s² 为样本方差。删除题项后的 α 用余下题项与重算的总分计算。'), pearson],
  oneSample: [formula('one-sample-t', '单样本 t 统计量', ['dᵢ = xᵢ − μ₀,   Δ = d̄', 'SE = s(d) / √n,   t = Δ / SE,   df = n − 1'],
    'μ₀ 为输入的检验值，n 为有效记录数。'), tTest, sampleSummary, quantiles],
  welch: [formula('welch-t', 'Welch t 统计量和自由度', [
    'Δ = x̄₁ − x̄₂,   a = s₁² / n₁,   b = s₂² / n₂', 'SE = √(a + b),   t = Δ / SE',
    'df = (a + b)² / [a² / (n₁ − 1) + b² / (n₂ − 1)]',
  ], 'n₁、n₂ 为两组有效记录数，s₁²、s₂² 为各组样本方差。'), tTest, sampleSummary, quantiles],
  paired: [formula('paired-t', '配对差和 t 统计量', ['dᵢ = xᵢ₁ − xᵢ₂,   Δ = d̄', 'SE = s(d) / √n,   t = Δ / SE,   df = n − 1'],
    '从同一记录的测量一减测量二。n 为两个测量均有效的配对数。'), tTest, sampleSummary, quantiles],
  anova: [formula('anova', '平方和、F 检验和效应量', [
    'SS组间 = Σⱼ nⱼ(x̄ⱼ − x̄)²', 'SS组内 = Σⱼ Σᵢ (xᵢⱼ − x̄ⱼ)²',
    'df₁ = k − 1,   df₂ = n − k,   F = (SS组间 / df₁) / (SS组内 / df₂)',
    'p = Pr(Fdf₁,df₂ ≥ F),   η² = SS组间 / (SS组间 + SS组内)',
  ], 'k 为组数，nⱼ 为第 j 组有效记录数，n 为总有效记录数。'), sampleSummary, quantiles],
  mannWhitney: [formula('mann-whitney', 'U 统计量、近似检验和效应量', [
    'U₁ = R₁ − n₁(n₁ + 1) / 2,   μᵤ = n₁n₂ / 2',
    'Var(U) = n₁n₂[n + 1 − T / (n(n − 1))] / 12',
    'z = max(0, |U₁ − μᵤ| − 0.5) / √Var(U),   p ≈ 2 Pr(Z ≥ z)',
    '秩二列相关 = 2U₁ / (n₁n₂) − 1',
  ], 'R₁ 为合并后第一组的秩和，n = n₁ + n₂，Z 服从标准正态分布。' + ties), sampleSummary, quantiles],
  wilcoxon: [formula('wilcoxon', '正负秩和与近似检验', [
    'dᵢ = xᵢ₁ − xᵢ₂,   W⁺ = Σ正差 rank(|dᵢ|),   W⁻ = Σ负差 rank(|dᵢ|)',
    'W = min(W⁺, W⁻),   μ = n(n + 1) / 4',
    'Var(W⁺) = n(n + 1)(2n + 1) / 24 − T / 48',
    'z = max(0, |W⁺ − μ| − 0.5) / √Var(W⁺),   p ≈ 2 Pr(Z ≥ z)',
  ], 'n 为非零配对差的记录数，Z 服从标准正态分布。对差的绝对值排名。' + ties)],
  kruskal: [formula('kruskal', '秩和、并列校正和 H 统计量', [
    'C = 1 − T / (n³ − n)', 'H = [12 Σⱼ(Rⱼ² / nⱼ) / (n(n + 1)) − 3(n + 1)] / C',
    'df = k − 1,   p ≈ Pr(χ²df ≥ H)',
  ], 'Rⱼ 为合并后第 j 组秩和，nⱼ 为该组有效记录数，n 为总有效记录数，k 为组数。' + ties), sampleSummary, quantiles],
  mcnemar: [formula('mcnemar', '双侧精确二项检验', ['n = b + c', 'p = min[1, 2 × Σₖ₌₀…min(b,c) C(n,k) × (1/2)ⁿ]'],
    'b、c 为配对表中两个非对角格的频数。C(n,k) 是二项系数。')],
  chiSquare: [formula('chi-square', '期望频数、卡方和关联强度', [
    'Eᵢⱼ = RᵢCⱼ / n', 'χ² = Σᵢ Σⱼ (Oᵢⱼ − Eᵢⱼ)² / Eᵢⱼ',
    'df = (r − 1)(c − 1),   p = Pr(χ²df ≥ χ²)', 'Cramér V = √[χ² / (n × min(r − 1, c − 1))]',
  ], 'Oᵢⱼ 为观察频数，Rᵢ、Cⱼ 为边际合计，r、c 为行列类别数，n 为有效记录数。')],
  fisher: [formula('fisher-exact', '超几何概率和优势比', [
    'P(A = x) = C(m,x) × C(n − m,r − x) / C(n,r)', 'p = Σ P(A = x)，求和范围为 P(A = x) ≤ P(A = a) 的可行表',
    'OR = ad / (bc)',
  ], 'a、b 为第一行，c、d 为第二行。固定第一行合计 r = a + b、第一列合计 m = a + c 和总数 n。C 为二项系数。')],
  pearson: [pearson, correlationTest, formula('fisher-z', 'Fisher z 变换区间', [
    'z = arctanh(r)', '95% CI = tanh[z ± 1.96 / √(n − 3)]',
  ], 'n 大于 3 且 |r| 小于 1 时报告区间。')],
  spearman: [formula('spearman', '平均秩的 Pearson 相关', ['ρ = cor(rank(X), rank(Y))'],
    '并列值用平均秩。双侧 p 值以 ρ 代入 t 近似。'), pearson, correlationTest],
  kendall: [formula('kendall', 'τ-b 与并列校正', [
    'S = 同序对数 − 逆序对数,   N₀ = n(n − 1) / 2', 'τ-b = S / √[(N₀ − Tₓ)(N₀ − Tᵧ)]',
    'V = [n(n − 1)(2n + 5) − Aₓ − Aᵧ] / 18 + 2TₓTᵧ / [n(n − 1)] + BₓBᵧ / [9n(n − 1)(n − 2)]',
    'z = S / √V,   p ≈ 2 Pr(Z ≥ |z|)',
  ], '对 X、Y 各自的并列组大小 t 求和。T = Σ[t(t − 1)/2]，A = Σ[t(t − 1)(2t + 5)]，B = Σ[t(t − 1)(t − 2)]。Z 服从标准正态分布。')],
  matrix: [pearson, correlationTest, formula('matrix', '矩阵元素与样本范围', ['Rᵢⱼ = cor(Xᵢ, Xⱼ)'], '矩阵中所有变量对都使用同一组完整记录。')],
  partial: [formula('partial', '控制变量与残差相关', ['eₓ = X − X̂(Z),   eᵧ = Y − Ŷ(Z)', 'rₓᵧ·Z = cor(eₓ, eᵧ)'],
    '分别把 X 和 Y 对控制变量 Z 作含截距的最小二乘回归，再计算残差的 Pearson 相关。'), pearson, correlationTest],
  linear: [formula('ols-fit', '最小二乘估计', ['ŷᵢ = β̂₀ + Σⱼ β̂ⱼ xᵢⱼ', 'β̂ = argminβ Σᵢ(yᵢ − ŷᵢ)²',
    'SSE = Σᵢ(yᵢ − ŷᵢ)²,   SST = Σᵢ(yᵢ − ȳ)²,   SSR = SST − SSE'],
  'X 为含截距的设计矩阵，n 为有效记录数，k 为解释变量数，df = n − k − 1。'), formula('ols-inference', '线性回归的模型与系数统计量', [
    'R² = SSR / SST,   调整 R² = 1 − (1 − R²)(n − 1) / df',
    '残差标准误 = √(SSE / df),   F = (SSR / k) / (SSE / df),   p模型 = Pr(Fk,df ≥ F)',
    'SE(β̂ⱼ) = √[(SSE / df) × [(XᵀX)⁻¹]ⱼⱼ]', 'tⱼ = β̂ⱼ / SE(β̂ⱼ),   pⱼ = 2 Pr(Tdf ≥ |tⱼ|)',
    '95% CI = β̂ⱼ ± t₀.₉₇₅,df × SE(β̂ⱼ)',
  ]), formula('ols-hc3', 'HC3 稳健标准误与诊断', [
    'G = (XᵀX)⁻¹,   hᵢ = xᵢᵀ G xᵢ,   eᵢ = yᵢ − ŷᵢ',
    'V(HC3) = G Xᵀ diag[(eᵢ / (1 − hᵢ))²] X G',
    'SE(HC3)ⱼ = √[V(HC3)ⱼⱼ],   VIFⱼ = 1 / (1 − Rⱼ²)',
  ], 'xᵢ 为第 i 行转成的列向量。HC3 使用相同的系数和残差自由度进行近似 t 检验。Rⱼ² 来自第 j 个解释变量对其余解释变量的含截距回归。')],
  logistic: [formula('logistic-fit', '事件概率与对数似然', ['ηᵢ = β₀ + Σⱼ βⱼ xᵢⱼ,   pᵢ = 1 / (1 + exp(−ηᵢ))',
    'ℓ(β) = Σᵢ[yᵢ log(pᵢ) + (1 − yᵢ)log(1 − pᵢ)]'],
  '选定事件编码为 1，其余类别编码为 0。系数以最大似然估计。'), formula('logistic-inference', 'Logistic 回归的模型与系数统计量', [
    '−2 对数似然 = −2ℓ模型,   McFadden R² = 1 − ℓ模型 / ℓ₀',
    'LR = 2(ℓ模型 − ℓ₀),   p模型 = Pr(χ²k ≥ LR)',
    'Wᵢᵢ = pᵢ(1 − pᵢ),   SE(β̂ⱼ) = √[[(XᵀWX)⁻¹]ⱼⱼ]',
    'zⱼ = β̂ⱼ / SE(β̂ⱼ),   pⱼ = 2 Pr(Z ≥ |zⱼ|),   ORⱼ = exp(β̂ⱼ)',
    'OR 95% CI = exp[β̂ⱼ ± 1.96 × SE(β̂ⱼ)]',
  ], 'ℓ₀ 为仅含截距的模型对数似然，X 含截距，k 为解释变量数，Z 服从标准正态分布。')],
} satisfies Record<AnalysisMethod, Formula[]>

const legacySummary = formula('legacy-summary', '均值、中位数及极值', [sampleSummary.lines[0], ...quantiles.lines, '最小值 = x[0],   最大值 = x[n − 1]'],
  '中位数为 Q(0.5)。最小值与最大值分别为排序后的首尾取值。')
const legacyFrequency = formula('legacy-frequency', '频数与比例', [frequencies.lines[0], '比例ⱼ = fⱼ / n'],
  'n 为该变量的有效记录数。')
const legacyFormulas = [legacySummary, legacyFrequency]
export type FormulaId = typeof formulas[AnalysisMethod][number]['id'] | typeof legacyFormulas[number]['id']

export function analysisFormulas(method: AnalysisMethod, outcomeType?: Variable['type'], result?: Result['detail']) {
  if (method === 'describe') {
    if (result?.kind === 'numeric') return [legacySummary]
    if (result?.kind === 'frequencies') return [legacyFrequency]
    if (outcomeType === 'number' || result?.kind === 'statistical' && result.tables[0]?.title === '数值描述') return [sampleSummary, quantiles]
    if (outcomeType === 'category' || result?.kind === 'statistical') return [frequencies]
  }
  return formulas[method]
}

export function formulaCatalog() {
  const catalog = new Map<FormulaId, Formula<FormulaId> & { methods: AnalysisMethod[] }>()
  for (const method of Object.keys(formulas) as AnalysisMethod[]) {
    const items = method === 'describe' ? [...formulas.describe, ...legacyFormulas] : formulas[method]
    for (const item of items) {
      const entry = catalog.get(item.id)
      if (entry) entry.methods.push(method)
      else catalog.set(item.id, { ...item, methods: [method] })
    }
  }
  return [...catalog.values()]
}
