import { methods, variableFits, type AnalysisMethod, type MethodSpec } from './analysis-methods'
import type { Track } from './lab/topics'
import type { Field } from './manual-worksheet'
import { directionName, type ProjectDirection } from './project-direction'
import { legacyProfile } from './legacy-profiles'
import type { Dataset, Settings, Variable } from './research'

export const studySteps = ['研究问题', '研究设计', '分析与验证', '结论整理'] as const
export type Advice = [method: AnalysisMethod, outcome: string, ...explanatory: string[]]
export type Profile = {
  id: string; direction: ProjectDirection; unit: string; fields: Field[]; analyses: Advice[]
  track?: Track; historical?: { title: string; headings: string[] }
}

function fields(identifier: string, categories: string[], numbers: string[]): Field[] {
  return [
    { name: identifier, type: 'identifier' },
    ...categories.map(name => ({ name, type: 'category' as const })),
    ...numbers.map(name => ({ name, type: 'number' as const })),
  ]
}

// A category is the only choice when creating a project. These optional
// presets are editable starting points, never requirements for importing data.
export const profiles: readonly Profile[] = [
  { id: 'empirical', direction: 'empirical', unit: '案件',
    fields: fields('案号', ['案由', '裁判结果'], ['审理天数']),
    analyses: [['crosstab', '裁判结果', '案由'], ['grouped', '审理天数', '案由']] },
  { id: 'economics', direction: 'economics', unit: '观测对象',
    fields: fields('观测编号', ['制度组别'], ['成本', '收益']),
    analyses: [['grouped', '成本', '制度组别'], ['pearson', '收益', '成本']] },
  { id: 'ai', direction: 'ai', unit: '样本',
    fields: fields('样本编号', ['参考结果', '模型输出'], ['评价得分']), analyses: [] },
]

export function creationProfile(id?: string) {
  return profiles.find(p => p.id === id)
}

// Older law projects keep their original columns and saved mappings. These
// presets do not appear in any selector and cannot be used to create projects.
function historical(direction: ProjectDirection, id: string, title: string, unit: string, headings: string[],
  identifier: string, categories: string[], numbers: string[], analyses: Advice[], track?: Track): Profile {
  return { id, direction, unit, fields: fields(identifier, categories, numbers), analyses,
    track, historical: { title, headings } }
}
const previous: Profile[] = [
  historical('empirical', 'civil', '民商法', '案件', ['案由与争议焦点', '请求与裁判结果编码', '证据与裁判差异'],
    '案号', ['案由', '证据类型', '裁判结果'], ['请求金额', '支持金额'],
    [['crosstab', '裁判结果', '证据类型'], ['grouped', '支持金额', '案由']]),
  historical('empirical', 'criminal', '刑法', '被告人次', ['罪名与纳入范围', '量刑情节编码', '刑罚差异与解释边界'],
    '被告记录编号', ['罪名', '量刑情节', '是否缓刑'], ['刑期（月）', '罚金（元）'],
    [['grouped', '刑期（月）', '量刑情节'], ['crosstab', '是否缓刑', '罪名']]),
  historical('empirical', 'administrative', '行政法', '行政案件', ['被诉行政行为', '合法性审查标准', '救济方式与审查差异'],
    '案号', ['行政行为类型', '审查事由', '裁判方式'], ['审理天数'],
    [['crosstab', '裁判方式', '审查事由'], ['grouped', '审理天数', '行政行为类型']]),
  historical('empirical', 'procedure', '诉讼法', '审理程序', ['审级与程序范围', '审限与结案口径', '程序效率与权利保障'],
    '程序编号', ['审级', '程序类型', '结案方式'], ['审理天数', '开庭次数'],
    [['grouped', '审理天数', '程序类型'], ['crosstab', '结案方式', '审级']]),
  historical('economics', 'regulation', '制度效果', '主体观测', ['制度变化与适用对象', '激励机制与比较基准', '制度效果与替代解释'],
    '观测编号', ['制度组别', '实施阶段', '是否合规'], ['执行成本', '预期收益'],
    [['crosstab', '是否合规', '制度组别'], ['logistic', '是否合规', '执行成本', '预期收益']]),
  historical('economics', 'damages', '损害赔偿与成本', '赔偿案件', ['损害类型与责任分配', '损失计价与交易成本', '赔偿与实际损失差距'],
    '案号', ['责任类型', '救济方式'], ['实际损失', '赔偿金额', '维权成本'],
    [['paired', '赔偿金额', '实际损失'], ['linear', '赔偿金额', '实际损失', '维权成本']]),
  historical('ai', 'judgment', '法律判决预测', '案件', ['预测目标', '标签与数据划分', '预测误差分析'],
    '案号', ['真实标签', '基线预测', '改进预测'], [], [['crosstab', '改进预测', '真实标签']], 'predict'),
  historical('ai', 'retrieval', '法律信息检索', '查询与文档对', ['检索任务', '相关性标注', '排序质量评估'],
    '记录编号', ['查询编号', '文档编号'], ['相关等级', '基线排名', '改进排名'],
    [['grouped', '相关等级', '查询编号']], 'search'),
  historical('ai', 'contracts', '合同生成', '合同任务', ['生成目标', '合同约束', '条款合规评估'],
    '任务编号', ['合同类型'], ['适用约束数', '基线违反数', '改进违反数'],
    [['paired', '改进违反数', '基线违反数']], 'contract'),
]

const registry = new Map([...profiles, ...previous].map(p => [p.id, p]))
export function profileOf(id?: string) { return id ? registry.get(id) : undefined }
export function projectGroup(item: { profile?: string; direction?: ProjectDirection }) {
  return legacyProfile(item.profile) ? 'legacy' : item.direction ?? 'empirical'
}
export function profilePath(id?: string, t: (key: string) => string = s => s) {
  const topic = profileOf(id)
  if (topic) return t(directionName(topic.direction))
  return legacyProfile(id) ? t('旧版项目') : ''
}
export function previousStudy(id: string) {
  const old = legacyProfile(id)
  return old ? { title: old.title, headings: old.outline } : profileOf(id)?.historical
}
export type DesignNotes = Record<string, string[]>
export function validClassification(p: { profile?: string; direction?: ProjectDirection; designNotes?: DesignNotes }) {
  if (p.profile !== undefined) {
    const direction = profileOf(p.profile)?.direction ?? (legacyProfile(p.profile) ? 'empirical' : undefined)
    if (!direction || direction !== p.direction) return false
  }
  const notes = p.designNotes
  if (notes === undefined) return true
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) return false
  // Projects predating categories can write general notes without being
  // reclassified. They have no historical templates of their own.
  const entries = Object.entries(notes)
  if (!p.profile && (entries.length !== 1 || entries[0][0] !== (p.direction ?? 'empirical'))) return false
  return entries.every(([key, values]) => (registry.has(key) || legacyProfile(key)) && Array.isArray(values) &&
    values.length === studySteps.length - 1 && values.every(note => typeof note === 'string' && note.length <= 3000))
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
    const fields = profileOf(profile)?.fields.map(f => f.name) ?? legacyProfile(profile)?.fields
    if (!fields || !choices || typeof choices !== 'object' || Array.isArray(choices)) return false
    const assigned = new Set<string>()
    for (const [name, id] of Object.entries(choices)) {
      if (!fields.includes(name)) return false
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
