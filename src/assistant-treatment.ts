import { matches } from './agent-local'
import { positiveInstructions } from './agent-analysis-intent'
import type { AgentWorkspace } from './agent-workspace'
import type { AgentReview } from './agent-types'
import { inspectReportData, prepareReportData, type MissingTreatment } from './report-data-review'
import { reportCell } from './empirical-report'
import { validValue } from './research'

export function treatmentMethod(prompt: string) {
  const text = positiveInstructions(prompt)
  if (!/(?:填入|填为|填成|填补|填充|补齐|插补|补全|替换|补为|补成|填上)/u.test(text) ||
      !/缺失|空白|空值|缺漏|空单元格|空格|插补|填补/u.test(text)) return
  if (/分组填|按组|组内|各组|分别按|插值|多重插补|预测填|逐行/u.test(text)) return 'clarify'
  const mean = /平均(?:值|数)?|均值/u.test(text), median = /中位数|中位值/u.test(text)
  if (mean && median || /众数|随机|常数/u.test(text)) return 'clarify'
  if (mean || median) return mean ? 'mean' : 'median'
  return 'clarify'
}

export function prepareCopy(source: AgentWorkspace, treatments: MissingTreatment[]) {
  const { data, rules } = source.scope
  const { counts } = inspectReportData(data, rules)
  const prepared = prepareReportData(data, rules, treatments)
  const preparation = { review: counts, changes: prepared.changes, treatments }
  return { ...source, saved: [], scope: { ...source.scope, data: prepared.data, preparedRows: prepared.sample, preparation } }
}

// The task author chooses the fields and treatment. No provider can initiate it.
// The actual data are only rebuilt on this device for the chosen sample.
export function treatmentPlan(source: AgentWorkspace, prompt: string, method: 'mean' | 'median') {
  const { data, rules } = source.scope
  const { fields, counts } = inspectReportData(data, rules)
  const text = positiveInstructions(prompt)
  const clauses = text.split('，')
  const at = clauses.findIndex(s => /填入|填为|填成|填补|填充|补齐|插补|补全|替换|补为|补成|填上/u.test(s))
  const named = matches(clauses.slice(0,at + 1).join('，'), data.variables)
  const all = /所有|全部|全表|每一?个|各(?:个|列|字段)|整(?:张|个)表|全体/u.test(text)
  if (!all && !named.length) return { question: '请指定需要填补的字段，或说明处理所有数值字段。' }
  const selected = all && !named.length ? fields : fields.filter(f => named.some(v => v.id === f.id))
  const blanksOnly = !/缺失(?:值)?代[码号]|缺失编码/u.test(text)
  const number = method === 'mean' ? '均值' : '中位数'
  const count = (f: typeof fields[number]) => f.blank + (blanksOnly ? 0 : f.missingCode)
  const eligible = selected.filter(f => count(f) && f.type === 'number' && f.valid)
  const treatments = eligible.map(f => ({ field: f.id, method, blanksOnly, keepInvalid: true }))
  const copy = prepareCopy(source, treatments)
  const changes = copy.scope.preparation.changes
  const rows: AgentReview['table']['rows'] = []
  let filled = 0, held = 0
  for (const field of selected) {
    if (!count(field) && !named.some(v => v.id === field.id)) continue
    const effect = changes.find(c => c.field === field.name)
    const reason = !count(field) ? '无需填补' : field.type !== 'number' ? '保留原值' : '无有效数值'
    const variable = data.variables.find(v => v.id === field.id)!
    const after = copy.scope.preparedRows.filter(r => validValue(r.values[field.id] ?? null, variable)).length
    if (after !== field.valid + (effect?.count ?? 0)) throw new Error('填补后记录数与原样本不一致。')
    filled += effect?.count ?? 0
    held += count(field) - (effect?.count ?? 0)
    rows.push([field.name, field.type === 'number' ? '数值' : field.type === 'identifier' ? '编号' : '分类',
      field.valid, count(field), effect?.value ?? reason, after])
  }
  const summary = '所选样本共 ' + counts.rows + ' 条。' + (filled ? '在分析副本中按各列' + number + '填补了 ' + changes.length +
    ' 个数值字段的 ' + filled + ' 个单元格。' : '本次没有适合用' + number + '填补的单元格。') +
    (held ? '另有 ' + held + ' 个单元格不适用，保留原值。' : '')
  const detail = summary + (changes.length && changes.length <= 3 ?
    changes.map(c => '「' + c.field + '」填补值为 ' + reportCell(c.value) + '。').join('') : '')
  if (!rows.length) rows.push(['所选字段', '—', null, 0, '无需填补', null])
  const review: AgentReview = { title: '缺失值处理', detail, table: { title: number + '填补前后对照',
    columns: ['字段', '类型', '原有效数', blanksOnly ? '空白数' : '空白及缺失代码', '填补值或处理', '现有效数'], rows },
    note: '各列按所选样本中的有效数值单独计算' + number + '。' + (blanksOnly ? '仅处理空白，缺失编码与无效数值保持原样。' : '处理空白与已定义的缺失代码，保留无效数值。') +
      (filled ? '单次填补会改变数据的离散程度。推断时应与未填补样本的结果对照。' : '') }
  return { workspace: copy, review, treatments }
}
