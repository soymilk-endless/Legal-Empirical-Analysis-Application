import { modelConcepts } from './knowledge-model-concepts'

export type Concept = { id: string; label: string; aliases?: string; meaning: string; example: string; practice: string }

export const concepts: Concept[] = [
  {
    id: 'rank', label: '秩（排名）', aliases: 'rank 秩次 等级 平均秩 并列秩',
    meaning: '秩就是一个数排在第几位。按从小到大排序，通常从第 1 位开始。相同的值并列时，取它们本应占据的名次的平均值。秩保留大小次序，原数值之间的差距会被名次压缩，因而适合比较顺序关系。',
    example: '',
    practice: '秩保留谁大谁小。把 40 天改成 400 天，秩仍是 4。Spearman、Mann–Whitney 等方法用到的是这种相对顺序。',
  },
  {
    id: 'category', label: '分类变量', aliases: '分类 类别 定类 名义 categorical nominal',
    meaning: '分类变量回答「属于哪一类」，如法院、案由、是否缓刑。类别可用文字，也可用数字代码保存。即使用 1、2、3 保存，若这些数只是不同的名称，仍按类别计数或比较组内比例。',
    example: '',
    practice: '在变量视图将该字段设为「分类」。比较两列分类结果时，可从交叉表入手。',
  },
  {
    id: 'number', label: '数值变量', aliases: '数值 连续 离散 定量 numeric quantitative',
    meaning: '数值变量表示可计量的大小，能按其量纲进行加减等计算。它可以是计数，也可以是连续测量。统一计量单位后，数值之间的差有可解释的意义，例如两份判决的审期相差 15 天。',
    example: '',
    practice: '先统一单位，例如把刑期换成月，再在变量视图设为「数值」。纯代码或带前导零的案号适合保留为分类或编号。',
  },
  {
    id: 'ordinal', label: '有序分类', aliases: '顺序变量 级别 等级 定序 ordinal Likert 李克特',
    meaning: '有序分类的类别有明确高低或先后，相邻类别之间的距离未必相等。看「一般」到「满意」的变化时，可以说评价变高。用平均值比较前，还需为各档距离相同的假设提供依据。',
    example: '',
    practice: '查看构成时用分类。需要在秩检验中使用时，可按实际顺序编码为数字并选用数值字段。',
  },
  {
    id: 'identifier', label: '编号与取值标签', aliases: '案号 ID 标识符 编码 identifier label',
    meaning: '编号用于认出或回查记录。取值标签给原始编码附上可读的名称，原编码仍可用于匹配。',
    example: '',
    practice: '先确定一行的单位。一案多个被告人的表中，案号允许重复，可以结合其他字段区分记录。',
  },
  {
    id: 'unit', label: '变量、记录与分析单位', aliases: '数据单位 观测单位 列 行 字段 case variable',
    meaning: '变量通常对应一列，记录通常对应一行。分析单位回答这一行是谁或是什么。研究问题决定是一份裁判、一名被告人还是一起案件。把单位写清，读者才能知道分母如何形成。',
    example: '',
    practice: '先写清每行的单位并保持一致。同一案件贡献多行时，还需考虑这些行之间是否独立。',
  },
  {
    id: 'sample', label: '总体、样本和完整记录', aliases: '总体 样本量 有效样本 完整案例 complete cases 抽样',
    meaning: '总体是研究希望回答的全部对象，样本是实际观察到的那部分。运行分析时，系统还会检查所需变量是否齐全有效。',
    example: '',
    practice: '区分目标总体、取样来源和每次分析的有效样本。公开文书的覆盖范围会影响结论可推广到哪些案件。',
  },
  {
    id: 'missing', label: '缺失值、无效值与零', aliases: '空白 缺失值代码 NA missing 0 未披露',
    meaning: '缺失表示无法获得所需信息，无效表示取值不符合字段要求。零是可以用于计算的实际数值，除非研究明确用它作缺失代码。',
    example: '',
    practice: '先看缺失值概况，再设定代码。比较不同方法的结果时，注意它们使用的有效分母可能不同。',
  },
  {
    id: 'frequency', label: '频数、比例和分母', aliases: '计数 百分比 样本量 有效百分比 frequency denominator',
    meaning: '频数是件数，比例是件数占相应总数的份额。分母决定这个份额回答的是哪个范围的问题。',
    example: '',
    practice: '报告百分比时同时写清件数和分母。累计比例适合按低到高等自然顺序排列的类别。',
  },
  {
    id: 'center', label: '均值与中位数', aliases: '平均数 中心趋势 mean median',
    meaning: '均值是平均分摊后的值。中位数是把数排好后位于中间的值。',
    example: '',
    practice: '分布有长尾时，中位数通常更接近典型记录。若研究关心每案平均资源占用，均值仍有明确含义。',
  },
  {
    id: 'spread', label: '方差、标准差与标准误', aliases: '波动 离散 SD SE variance standard deviation',
    meaning: '方差和标准差描述观测之间有多分散。标准误描述用样本估计某个量时，估计随抽样有多不稳定。例如两次换一批案件后，平均审期的差别反映均值的抽样波动。单个案件在其法院内部有多分散，应另外看标准差。',
    example: '',
    practice: '描述案件之间的差异时报告标准差。教材计算描述性标准差时除以 n，应用报告样本方差及标准差时使用 n−1。均值、比例和系数的标准误还要结合实际抽样或模型。',
  },
  {
    id: 'quartiles', label: '分位数、四分位距与离群值', aliases: 'Q1 Q3 IQR 百分位 四分位数 异常值 quantile outlier',
    meaning: '分位数是排序后对应某一比例的位置。Q1 和 Q3 分别对应 25% 与 75%，它们的差是中间一半数值的跨度。离群值是远离这部分数据的观测。',
    example: '',
    practice: '用箱线图或分布诊断找到需要复查的记录，再判断是录入问题，还是真实的极端案件。',
  },
  {
    id: 'distribution', label: '分布、偏态和正态分布', aliases: '直方图 长尾 偏度 钟形 normal distribution skewness',
    meaning: '分布表示各种数值在样本中出现得有多频繁。正态分布是对称的钟形分布。偏态表示一侧有较长的尾巴。',
    example: '',
    practice: '同时看直方图和数值诊断。推断方法的正态条件可能针对组内误差或配对差，需检查相应的量。',
  },
  {
    id: 'pairing', label: '独立记录与配对记录', aliases: '独立样本 配对样本 重复测量 independent paired',
    meaning: '独立记录在统计上没有由设计造成的对应或依赖。配对记录则为同一对象或预先匹配的两个对象提供两次观测。',
    example: '',
    practice: '按研究设计选方法。案件集中于同一法院、同一法官或同一被告人时，需要考虑组内依赖。',
  },
  {
    id: 'hypothesis', label: '零假设与 p 值', aliases: '假设检验 p-value 显著性 原假设 备择假设',
    meaning: '零假设是检验所用的基准命题。p 值是在该命题和模型条件成立时，得到同样或更极端检验统计量的概率。读成「若两组真实均值相同，抽到目前这么极端的差别有多罕见」。该概率也取决于独立性等模型条件。',
    example: '',
    practice: '检验前确定比较、方向和判断规则，报告 p 值、差异大小与区间。把概率的条件写完整：这里假定零假设和机会模型成立。较大的 p 值表明现有数据提供的反对证据有限。',
  },
  {
    id: 'interval', label: '置信区间与估计精度', aliases: 'CI 95% confidence interval 区间估计',
    meaning: '置信区间用来估计固定的总体参数。95% 的置信水平描述区间构造程序的长期覆盖率。抽样设计与推断条件成立时，重复作出的区间约有 95% 会覆盖该参数。把同一调查想成重复抽取很多批案卷：每批估计不同，算出的上下界也不同，覆盖率针对这一整套做法。',
    example: '',
    practice: '同时看宽度和是否跨过基准值。均值差和线性系数常以 0 为基准，优势比常以 1 为基准。推广到总体前，还要核对抽样框、缺失和潜在系统偏差。',
  },
  {
    id: 'effect', label: '效应量与实际意义', aliases: 'effect size η² Cramér V 秩二列相关 效应大小',
    meaning: '效应量量化差异或关联有多大，可用原单位，也可用规范化指标表达。例如均值差用「天」表示，标准化均值差用组内标准差作尺。使用哪一种取决于要比较的研究问题。',
    example: '',
    practice: '把效应量与区间一起报告，并用业务或法律上的阈值判断实际意义。样本量很大时，较小的差异也可能获得较小的 p 值。',
  },
  {
    id: 'correlation', label: '线性相关、单调关联与因果', aliases: 'Pearson Spearman Kendall 相关系数 因果关系 linear monotonic',
    meaning: '线性关系大致沿一条直线变化。单调关系只要求随着一个量升高，另一个量倾向于持续升高或降低。因果问题还要回答改变前者是否会改变后者。共同的背景因素可能同时拉高两项数值。散点图所示的关联与「改变其中一项会带来什么后果」是两个研究问题。',
    example: '',
    practice: '先看散点图。Pearson 描述线性关联，Spearman 或 Kendall 描述顺序关联。讨论因果要回到研究设计。',
  },
  {
    id: 'predictors', label: '因变量、解释变量和控制变量', aliases: '结果变量 自变量 因子 outcome predictor',
    meaning: '因变量是想解释或预测的结果。解释变量是输入的特征。控制变量是分析某项关联时希望加以调整的其他特征。',
    example: '',
    practice: '根据研究问题先确定这些角色。实际能否调整某个变量，还取决于它在案件过程中的位置及数据结构。',
  },
  {
    id: 'odds', label: '概率、优势和优势比', aliases: '赔率 OR odds ratio Logistic 二元回归',
    meaning: '概率表示发生占全部结果的份额。优势是发生概率除以不发生概率。把两种条件下的优势相除，得到优势比。',
    example: '',
    practice: '阅读 Logistic 回归时先核对哪个结果是事件，哪个变量增加了一单位。优势比的倍数用于优势，概率变化还与初始概率有关。',
  },
  {
    id: 'df', label: '自由度', aliases: 'df degrees of freedom 样本量',
    meaning: '自由度表示在满足既定约束后，有多少份信息还可以自由变化。许多检验会根据它选择参照分布。',
    example: '',
    practice: '它的计算随方法而变。独立样本 Welch 检验的自由度还考虑两组方差和样本量，可出现小数。',
  },
  {
    id: 'scale', label: '量表、题项与内部一致性', aliases: '量表 信度 Cronbach α 问卷 反向题',
    meaning: '量表通过多道题测量同一个概念。题项是其中一道题，内部一致性描述各题评分是否大体同方向变化。',
    example: '',
    practice: '用 Cronbach α 和题项诊断检查题目是否共同变化，并结合题目内容判断它们是否测量同一概念。',
  },
  ...modelConcepts,
]
