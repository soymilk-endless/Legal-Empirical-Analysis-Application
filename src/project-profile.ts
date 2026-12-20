import { methods, variableFits, type AnalysisMethod, type MethodSpec } from './analysis-methods'
import type { Track } from './lab/topics'
import type { Field } from './manual-worksheet'
import type { ProjectDirection } from './project-direction'
import type { Dataset, Settings, Variable } from './research'

// Only stable leaf IDs are persisted. Each one identifies a unique path, so a
// restore cannot pair a branch of one discipline with another discipline.
export const disciplines = {
  law: '法学', economics: '经济学', sociology: '社会学', administration: '公共管理', computing: '计算机科学',
} as const
export type Discipline = keyof typeof disciplines
export const disciplineKeys = Object.keys(disciplines) as Discipline[]
type Outline = [scope: string, measure: string, interpretation: string]
export type Advice = [method: AnalysisMethod, outcome: string, ...explanatory: string[]]
export type Profile = {
  id: string; discipline: Discipline; category: string; direction: ProjectDirection; title: string; track?: Track
  unit: string; outline: Outline; fields: Field[]; analyses: Advice[]
}

function branch(discipline: Discipline, category: string, direction: ProjectDirection = 'empirical') {
  return (id: string, title: string, unit: string, outline: Outline, identifier: string,
    categories: string[], numbers: string[], analyses: Advice[], track?: Track): Profile => ({
    discipline, category, direction, id, title, unit, outline, track, analyses,
    fields: [
      { name: identifier, type: 'identifier' },
      ...categories.map(name => ({ name, type: 'category' as const })),
      ...numbers.map(name => ({ name, type: 'number' as const })),
    ],
  })
}
const legal = branch('law', '实证分析')
const institutions = branch('law', '法经济学', 'economics')
const ai = branch('law', '人工智能', 'ai')
const micro = branch('economics', '微观经济分析')
const regional = branch('economics', '宏观与区域经济')
const survey = branch('sociology', '社会调查')
const groups = branch('sociology', '社会分层')
const policy = branch('administration', '政策评估')
const service = branch('administration', '公共服务')
const algorithm = branch('computing', '算法评测')
const information = branch('computing', '信息系统')

export const profiles: readonly Profile[] = [
  legal('civil', '民商法', '案件', ['案由与争议焦点', '请求与裁判结果编码', '证据与裁判差异'],
    '案号', ['案由', '证据类型', '裁判结果'], ['请求金额', '支持金额'],
    [['crosstab', '裁判结果', '证据类型'], ['grouped', '支持金额', '案由']]),
  legal('criminal', '刑法', '被告人次', ['罪名与纳入范围', '量刑情节编码', '刑罚差异与解释边界'],
    '被告记录编号', ['罪名', '量刑情节', '是否缓刑'], ['刑期（月）', '罚金（元）'],
    [['grouped', '刑期（月）', '量刑情节'], ['crosstab', '是否缓刑', '罪名']]),
  legal('administrative', '行政法', '行政案件', ['被诉行政行为', '合法性审查标准', '救济方式与审查差异'],
    '案号', ['行政行为类型', '审查事由', '裁判方式'], ['审理天数'],
    [['crosstab', '裁判方式', '审查事由'], ['grouped', '审理天数', '行政行为类型']]),
  legal('procedure', '诉讼法', '审理程序', ['审级与程序范围', '审限与结案口径', '程序效率与权利保障'],
    '程序编号', ['审级', '程序类型', '结案方式'], ['审理天数', '开庭次数'],
    [['grouped', '审理天数', '程序类型'], ['crosstab', '结案方式', '审级']]),
  institutions('regulation', '制度效果', '主体观测', ['制度变化与适用对象', '激励机制与比较基准', '制度效果与替代解释'],
    '观测编号', ['制度组别', '实施阶段', '是否合规'], ['执行成本', '预期收益'],
    [['crosstab', '是否合规', '制度组别'], ['logistic', '是否合规', '执行成本', '预期收益']]),
  institutions('damages', '损害赔偿与成本', '赔偿案件', ['损害类型与责任分配', '损失计价与交易成本', '赔偿与实际损失差距'],
    '案号', ['责任类型', '救济方式'], ['实际损失', '赔偿金额', '维权成本'],
    [['paired', '赔偿金额', '实际损失'], ['linear', '赔偿金额', '实际损失', '维权成本']]),
  ai('judgment', '法律判决预测', '案件', ['预测目标', '标签与数据划分', '预测误差分析'],
    '案号', ['真实标签', '基线预测', '改进预测'], [], [['crosstab', '改进预测', '真实标签']], 'predict'),
  ai('retrieval', '法律信息检索', '查询与文档对', ['检索任务', '相关性标注', '排序质量评估'],
    '记录编号', ['查询编号', '文档编号'], ['相关等级', '基线排名', '改进排名'],
    [['grouped', '相关等级', '查询编号']], 'search'),
  ai('contracts', '合同生成', '合同任务', ['生成目标', '合同约束', '条款合规评估'],
    '任务编号', ['合同类型'], ['适用约束数', '基线违反数', '改进违反数'],
    [['paired', '改进违反数', '基线违反数']], 'contract'),
  micro('consumption', '家庭消费', '家庭', ['家庭样本与调查期', '收支与价格口径', '消费结构与收入差异'],
    '家庭编号', ['地区类型'], ['可支配收入', '消费支出', '家庭人口'],
    [['linear', '消费支出', '可支配收入', '家庭人口'], ['grouped', '消费支出', '地区类型']]),
  micro('enterprise', '企业生产', '企业', ['行业与企业范围', '投入产出计量', '产出差异与规模效应'],
    '企业编号', ['行业'], ['资本投入', '劳动投入', '产出总额'],
    [['linear', '产出总额', '资本投入', '劳动投入'], ['grouped', '产出总额', '行业']]),
  regional('growth', '区域增长', '地区年度', ['区域边界与年份', '不变价与人口口径', '增长差异与地区关联'],
    '地区年度编号', ['区域', '年份'], ['人均产出', '投资率', '增长率'],
    [['grouped', '增长率', '区域'], ['spearman', '增长率', '投资率']]),
  regional('employment', '劳动力市场', '地区季度', ['劳动力覆盖范围', '就业与工资口径', '地区差异与季节性'],
    '地区季度编号', ['区域', '季度'], ['就业率', '平均工资', '劳动参与率'],
    [['grouped', '就业率', '区域'], ['pearson', '就业率', '劳动参与率']]),
  survey('scale', '问卷与量表', '受访者', ['抽样框与回收情况', '题项与反向计分', '内部一致性与测量偏差'],
    '问卷编号', ['样本组别'], ['题项一', '题项二', '题项三'],
    [['reliability', '题项一', '题项二', '题项三'], ['grouped', '题项一', '样本组别']]),
  survey('participation', '社会参与', '受访者', ['调查对象与参与范围', '参与频率和渠道', '群体差异与选择偏差'],
    '受访者编号', ['群体', '参与渠道'], ['参与次数', '参与时长'],
    [['crosstab', '参与渠道', '群体'], ['grouped', '参与次数', '群体']]),
  groups('mobility', '代际流动', '亲子对', ['代际关系与配对规则', '职业阶层划分', '流动方向与样本限制'],
    '配对编号', ['父母职业阶层', '子女职业阶层'], ['父母教育年限', '子女教育年限'],
    [['crosstab', '子女职业阶层', '父母职业阶层'], ['paired', '子女教育年限', '父母教育年限']]),
  groups('inequality', '群体差异', '个体', ['群体划分与样本来源', '资源分配指标', '差异来源与混杂因素'],
    '个体编号', ['群体', '职业类别'], ['教育年限', '劳动收入'],
    [['grouped', '劳动收入', '群体'], ['crosstab', '职业类别', '群体']]),
  policy('evaluation', '政策实施效果', '政策对象', ['政策对象与执行时间', '基准期与追踪指标', '前后变化与同期干扰'],
    '对象编号', ['实施组别'], ['实施前指标', '实施后指标'],
    [['paired', '实施后指标', '实施前指标'], ['grouped', '实施后指标', '实施组别']]),
  policy('coverage', '政策覆盖', '申请人', ['目标群体与资格标准', '申请和受益认定', '覆盖差异与遗漏风险'],
    '申请编号', ['目标群体', '是否符合资格', '是否受益'], ['给付金额'],
    [['crosstab', '是否受益', '是否符合资格'], ['grouped', '给付金额', '目标群体']]),
  service('performance', '服务绩效', '办件', ['服务事项与办理环节', '办理时限和办结标准', '效率差异与积压原因'],
    '办件编号', ['服务事项', '办理渠道', '是否按期办结'], ['办理时长', '办理成本'],
    [['grouped', '办理时长', '办理渠道'], ['crosstab', '是否按期办结', '服务事项']]),
  service('satisfaction', '公众满意度', '评价记录', ['服务对象与评价渠道', '评分口径与未评价处理', '满意度差异与反馈偏差'],
    '评价编号', ['服务机构', '评价渠道'], ['满意度评分', '等候时长'],
    [['grouped', '满意度评分', '服务机构'], ['spearman', '满意度评分', '等候时长']]),
  algorithm('classification', '分类模型', '测试样本', ['分类任务与测试集', '标签定义和预测记录', '误分类与类别差异'],
    '样本编号', ['真实类别', '预测类别'], ['置信度'],
    [['crosstab', '预测类别', '真实类别'], ['grouped', '置信度', '预测类别']]),
  algorithm('benchmark', '算法效率', '运行记录', ['计算环境与输入规模', '运行时间与资源采集', '性能瓶颈与可复现性'],
    '运行编号', ['算法版本'], ['输入规模', '运行耗时', '峰值内存'],
    [['grouped', '运行耗时', '算法版本'], ['spearman', '运行耗时', '输入规模']]),
  information('latency', '系统性能', '请求', ['负载场景与测试窗口', '响应时延与失败标准', '尾部时延与稳定性'],
    '请求编号', ['服务节点', '请求状态'], ['并发量', '响应时延'],
    [['distribution', '响应时延'], ['grouped', '响应时延', '服务节点']]),
  information('usability', '交互可用性', '任务记录', ['用户群体与操作任务', '完成标准与交互成本', '障碍位置与完成差异'],
    '记录编号', ['界面版本', '是否完成'], ['操作次数', '任务耗时'],
    [['crosstab', '是否完成', '界面版本'], ['grouped', '任务耗时', '界面版本']]),
]

const registry = new Map(profiles.map(profile => [profile.id, profile]))
export function profileOf(id?: string) { return id ? registry.get(id) : undefined }
export function categoriesFor(subject: string) {
  return [...new Set(profiles.filter(p => p.discipline === subject).map(p => p.category))]
}
export function topicsFor(subject: string, category: string) {
  return profiles.filter(p => p.discipline === subject && p.category === category)
}
export function profilePath(id?: string, t: (key: string) => string = s => s) {
  const item = profileOf(id)
  return item ? [disciplines[item.discipline], item.category, item.title].map(part => t(part)).join(' / ') : ''
}
export type DesignNotes = Record<string, string[]>
export function validClassification(p: { profile?: string; direction?: ProjectDirection; designNotes?: DesignNotes }) {
  if (p.profile !== undefined && (!registry.has(p.profile) || registry.get(p.profile)?.direction !== p.direction)) return false
  const notes = p.designNotes
  return notes === undefined || Boolean(p.profile && notes && typeof notes === 'object' && !Array.isArray(notes) &&
    Object.entries(notes).every(([key, values]) => registry.has(key) && Array.isArray(values) &&
      values.length === 3 && values.every(note => typeof note === 'string' && note.length <= 3000)))
}

// Map stable field keys (the original template headings) to variable IDs.
// A null selection intentionally opts out of a namesake on this worksheet.
export type ColumnChoices = Record<string, string | null>
export type ProfileColumns = Record<string, ColumnChoices>
type Translator = (key: string) => string

export function validColumnChoices(data: Dataset) {
  const mappings = data.profileColumns
  if (mappings === undefined) return true
  if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings)) return false
  const ids = new Set(data.variables.map(v => v.id))
  return Object.entries(mappings).every(([profile, choices]) => {
    const topic = profileOf(profile)
    if (!topic || !choices || typeof choices !== 'object' || Array.isArray(choices)) return false
    const assigned = new Set<string>()
    for (const [name, id] of Object.entries(choices)) {
      if (!topic.fields.some(field => field.name === name)) return false
      if (id === null) continue
      if (!ids.has(id) || assigned.has(id)) return false
      assigned.add(id)
    }
    return true
  })
}

export function saveColumnChoices(data: Dataset, topic: Profile, selection?: ColumnChoices): Dataset {
  const profileColumns = { ...data.profileColumns }
  if (selection) profileColumns[topic.id] = { ...selection }
  else delete profileColumns[topic.id]
  const next = { ...data, profileColumns: Object.keys(profileColumns).length ? profileColumns : undefined }
  if (!validColumnChoices(next)) throw new Error('工作表已变化，请重新核对字段。')
  return next
}

function byLabel(data: Dataset, name: string, t: Translator) {
  const label = t(name)
  const matches = data.variables.filter(v => v.name === name || v.name === label)
  return matches.length === 1 ? matches[0] : undefined
}

export function resolveColumns(data: Dataset, topic: Profile, t: Translator, selection = data.profileColumns?.[topic.id]) {
  const assigned = new Set(Object.values(selection ?? {}))
  return topic.fields.map(field => {
    const explicit = selection && Object.hasOwn(selection, field.name)
    const variable = explicit ? data.variables.find(v => v.id === selection[field.name]) : byLabel(data, field.name, t)
    const available = variable && (explicit || !assigned.has(variable.id)) ? variable : undefined
    const wrongType = !!available && available.type !== field.type
    return { field, variable: wrongType ? undefined : available, wrongType }
  })
}

// Never substitute a similarly named column or the first variable of a
// compatible type. Incomplete choices are left to the method editor.
export function suggestedSettings(data: Dataset, advice: Advice, t: Translator, profile?: string): Settings | undefined {
  const [method, ...names] = advice
  const spec: MethodSpec = methods[method]
  const topic = profileOf(profile)
  const mapping = topic ? resolveColumns(data, topic, t) : undefined
  const columns = names.map((name, i) => {
    const v: Variable | undefined = mapping ? mapping.find(row => row.field.name === name)?.variable : byLabel(data, name, t)
    const kind = i === 0 ? spec.outcome[1] : spec.second?.[1] ?? spec.multiple?.kind
    return v && kind && variableFits(v, kind) ? v.id : undefined
  })
  if (columns.some(id => !id) || new Set(columns).size !== names.length) return
  const [outcome, ...other] = columns as string[]
  return { method, outcome, group: other[0] ?? '', extra: other }
}
