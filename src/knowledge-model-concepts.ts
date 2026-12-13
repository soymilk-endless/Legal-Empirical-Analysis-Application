import type { Concept } from './knowledge-concepts'

export const modelConcepts: Concept[] = [
  {
    id: 'covariate', label: '协变量', aliases: 'covariate 调整 控制变量 协方差分析 ANCOVA',
    meaning: '协变量是随主要解释变量一同纳入分析的其他特征。有时用于调整比较，有时用于提高预测精度。关于某个协变量在研究中的作用，需要由研究问题和变量之间的关系决定。举例来说，比较两种案件处理流程时，可把改革前已经确定的案情复杂度一起放进模型。它可能提升估计精度，也可能影响比较的可比性。',
    example: '',
    practice: '先说明为何选入某个协变量，再决定如何记录它。本应用的线性及 Logistic 回归接受数值解释变量。仅有类别标签时，可先按研究问题建立虚拟变量。',
  },
  {
    id: 'confounding', label: '混杂因素', aliases: 'confounding confounder 混淆 第三变量',
    meaning: '混杂因素是与被比较的处理或特征有关、也影响结果的因素，常体现为二者的共同原因。忽略这种差异可能改变观察到的关联。从实际流程判断它是否发生于主要解释变量之前，并是否同时影响入组和结果。相关性本身无法确定该因素的角色。',
    example: '',
    practice: '根据案件流程和时间先后识别候选混杂因素。分层或模型调整可帮助比较已测量的因素。解读因果还需要额外的研究设计。',
  },
  {
    id: 'stratification', label: '分组、分层与合并比较', aliases: 'stratification pooling 汇总 分层分析 辛普森悖论 Simpson',
    meaning: '分组是按字段把记录拆开。分层比较是在同一层内比较研究对象，合并比较则用各组全部记录直接算结果。',
    example: '',
    practice: '报告各层分母及结果，并说明合并或标准化时的权重。层内记录过少时，比较的精度可能较低。',
  },
  {
    id: 'interaction', label: '效应修饰与交互作用', aliases: 'interaction effect modification 交互项 调节变量 异质性',
    meaning: '当主要解释变量和结果之间的关联大小随另一变量而变，可以说这个变量修饰了关联。回归中常用交互项表达这种变化。',
    example: '',
    practice: '明确比较的尺度，例如差多少天、差多少百分点或优势比相差多少。用分层差异或交互项及其区间评估。两个组各自的显著性结论无法直接代表组间差异。',
  },
  {
    id: 'mediator', label: '中介变量', aliases: 'mediator mediation 间接效应 中介效应',
    meaning: '中介变量位于解释变量影响结果的一条可能路径中，描述影响通过哪个后续过程传递。',
    example: '',
    practice: '先分清问题是评估总影响，还是某条路径上的影响。观察数据中的中介推断还要考虑时间顺序及该路径上的混杂。',
  },
  {
    id: 'collider', label: '碰撞变量与选择偏差', aliases: 'collider selection bias 碰撞点 选择机制',
    meaning: '碰撞变量是两个因素的共同结果。按它筛选样本或在模型中调整，可能使原本不相关的两个因素在所选样本里表现出关联。',
    example: '',
    practice: '画出「复杂程度 → 是否入库 ← 争议金额」等可能路径，检查纳入条件和控制变量会怎样影响对象的可比性。',
  },
  {
    id: 'dummy', label: '虚拟变量与参照组', aliases: 'dummy indicator one hot reference group 哑变量 指示变量 参考组',
    meaning: '虚拟变量用 0 和 1 表示某个类别。含截距的模型常把一个类别设为参照，对其余每类建立一个指示变量。',
    example: '',
    practice: '先明确参照组，再创建 0／1 列。分类编码取 1、2、3 时直接作为一列数值会让模型假定相邻类别有相同的增量。',
  },
  {
    id: 'event', label: '二元结果与事件类别', aliases: 'binary outcome event 事件编码 0 1 Logistic',
    meaning: '二元结果只有两种有效状态。在 Logistic 回归中，用 1 表示要估计发生概率的事件，用 0 表示另一状态。',
    example: '',
    practice: '在模型设置和结果说明里写清事件类别及参照含义。缺失或未查明记录仍按缺失规则处理。',
  },
  {
    id: 'coefficient', label: '回归系数与截距', aliases: 'regression coefficient intercept B β 斜率',
    meaning: '回归系数说明在其余解释变量固定时，该变量变化一单位对应的预测变化。在含截距的模型中，截距是解释变量取 0 时的线性预测值。',
    example: '',
    practice: '解读时注明量纲、控制变量和估计精度。在 Logistic 回归中，系数位于对数优势尺度，取指数后得到优势比。',
  },
  {
    id: 'marginal', label: '边际效应与百分点', aliases: 'marginal effect percentage points 平均边际效应 概率变化',
    meaning: '边际效应描述解释变量改变时预测结果变化多少。在概率模型中，可以比较某解释变量取两个值时的预测概率，也可以求连续变量一点上的变化率。',
    example: '',
    practice: '说明比较的起点、单位和固定的其他变量。优势比相同的两组可以有不同的概率差。',
  },
  {
    id: 'residual', label: '残差、同方差与异方差', aliases: 'residual homoscedasticity heteroscedasticity 误差 残差图',
    meaning: '残差等于观测值减预测值。将残差按预测值画图，误差波动幅度大致一致对应同方差，幅度随预测值明显变动则提示异方差。残差图若随拟合值逐渐张开，意味着模型的预测偏离在某些区间更大。需要在相应误差结构下解释标准误。',
    example: '',
    practice: '残差有系统结构时先检查模型设定。经典最小二乘标准误依赖同方差等条件，必要时按设计考虑稳健标准误。',
  },
  {
    id: 'collinearity', label: '多重共线性', aliases: 'multicollinearity VIF 方差膨胀因子 完全共线',
    meaning: '解释变量之间高度相关时，模型难以分清各自贡献，单个系数和标准误可能对样本或变量选择十分敏感。',
    example: '',
    practice: '先核对变量定义、单位和编码，再检查解释变量之间的关系。是否保留高度关联的变量取决于研究目的及模型的可估计性。',
  },
  {
    id: 'fit', label: '拟合优度、R² 与伪 R²', aliases: 'R2 R² pseudo R² McFadden 拟合优度 adjusted r2',
    meaning: '拟合优度描述模型对已观察数据的贴合程度。线性回归的 R² 描述解释的变异比例。Logistic 回归的 McFadden 伪 R² 基于对数似然的改善。读作对眼前这组观测的概括程度。若目标是预测将来的案件，还要在新数据上查看误差。',
    example: '',
    practice: '结合系数、区间和模型诊断解释。比较模型的拟合指标时，先确认使用同一结果、样本及指标口径。',
  },
  {
    id: 'multiple-tests', label: '多重比较', aliases: 'multiple testing Bonferroni Holm FDR 多重检验',
    meaning: '检验的问题越多，至少一次偶然得到较小 p 值的机会通常越大。多重比较处理会按这一组检验的范围控制错误。',
    example: '',
    practice: '事先确定主要假设和需要共同校正的检验组。报告结果时说明 p 值是否作过多重比较调整。',
  },
  {
    id: 'power', label: '显著性水平、错误类型与功效', aliases: 'alpha beta α β power 假阳性 假阴性 第一类错误 第二类错误',
    meaning: '显著性水平用于约束零假设成立时的误报。对指定真实效应，功效表示在给定设计中检出它的概率。漏检概率等于 1 减功效。',
    example: '',
    practice: '规划样本时同时考虑最小有实质意义的差异、波动及检验阈值。报告弱证据时关注置信区间还能容纳哪些差异。',
  },
  {
    id: 'standardize', label: '量纲与标准化', aliases: 'standardization z score z分数 单位 无量纲',
    meaning: '量纲说明数值使用的单位。常见的 z 标准化先减均值，再除以标准差，把观测表示为距均值几个标准差。',
    example: '',
    practice: '比较原始差异时保留天、月、元等单位。若报告标准化后的系数或取值，说明使用哪个样本计算均值和标准差。',
  },
  {
    id: 'cluster', label: '数据层级与聚类', aliases: 'cluster clustered 聚类标准误 多层数据 法官 法院 同案',
    meaning: '同一案件多名被告人、同一法官多件案件等数据具有嵌套关系。相同上层单位的观测可能比来自不同单位的观测更相似。',
    example: '',
    practice: '先确认一行代表什么、哪些记录共享上层单位。要推断差异或关联时，结合研究设计考虑聚类标准误或多层模型。',
  },
  {
    id: 'weight', label: '权重与加权平均', aliases: 'weight weighting weighted average 标准化 分母',
    meaning: '权重表示每项观测或分组对合计的贡献。加权平均把各数值乘以相应权重后求和，再除以权重总和。',
    example: '',
    practice: '根据研究单位选择权重。报告总体结果时明确说明是按案件计，还是每个法院等权。',
  },
]
