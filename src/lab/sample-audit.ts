import { calendarDay } from '../date-only'
import type { AnalysisTable, Variable } from '../research'
import { fieldValue, identifier, textField, type Corpus } from './corpus'
import type { Track } from './topics'

export type AuditFields = { id: string; cluster: string; partition: string; date: string; text: string; gold: string }
export type SampleAudit = {
  sourceId: string; revision: number; filtered: boolean; filters: string[]
  fields: AuditFields; alias: string; total: number; groups: number; flagged: number
  table: AnalysisTable; warnings: string[]; method: string
}
type Fold = '训练集' | '开发集' | '测试集' | '未识别' | '全部'
const phases: Fold[] = ['训练集', '开发集', '测试集']
const validFold = (f: Fold) => phases.includes(f)
function partition(name: string): Fold {
  const text = name.normalize('NFKC').trim().toLowerCase()
  if (/^(train(?:ing)?|训练(?:数据|样本)?集?)$/u.test(text)) return '训练集'
  if (/^(dev(?:elopment)?|val(?:id(?:ation)?)?|开发集?|验证集?|调参集?)$/u.test(text)) return '开发集'
  if (/^(test(?:ing)?|hold[-_ ]?out|测试集?|保留测试集?|留出集?)$/u.test(text)) return '测试集'
  return '未识别'
}

const signals: Record<Track, RegExp> = {
  predict: /判决如下|裁定如下|本院认为|综上所述[，,]?依照|驳回.{0,20}诉讼请求|案件受理费.{0,20}负担/u,
  search: /参考答案|目标案号|相关文档编号|标准答案|金标准|应检索到|正确法条版本/u,
  contract: /标准合同全文|盲审结论|标准答案|评测清单|审阅者评分|评分结果|参考成稿/u,
}
const signalNames: Record<Track, string> = {
  predict: '输入含裁判后措辞线索', search: '查询含答案或目标线索', contract: '需求含评测材料线索',
}

export function guessAuditFields({ dataset }: Corpus): AuditFields {
  const find = (re: RegExp) => dataset.variables.find(v => re.test(v.name))?.id ?? ''
  const suggested = {
    id: identifier(dataset)?.id ?? '', text: textField(dataset)?.id ?? '',
    cluster: find(/案件族|模板族|同源组|分组编号|cluster|family/iu),
    date: find(/年份|日期|时间|^(year|date)$/iu),
    partition: find(/数据划分|子集|切分|数据集|^(split|partition|fold)$/iu),
    gold: find(/真实类别|人工标签|裁判结果分类|标签|相关等级|^label$/iu),
  }
  if (Object.values(suggested).filter(id => id && id === suggested.text).length > 1) suggested.text = ''
  return suggested
}

export function auditSample(corpus: Corpus, fields: AuditFields, track: Track) {
  if (!corpus.rows.length) throw new Error('当前样本没有记录。')
  const selected = Object.values(fields).filter(Boolean)
  if (!selected.length) throw new Error('请至少指定一个检查字段。')
  if (selected.length !== new Set(selected).size) throw new Error('同一列不能承担两种检查角色。若一案一组，可将同源组留空。')
  const vars = new Map(corpus.dataset.variables.map(v => [v.id, v]))
  if (selected.some(id => !vars.has(id))) throw new Error('工作表字段已变化，请重新选择。')
  const byId = new Map<string, number[]>(), byText = new Map<string, number[]>(), byGroup = new Map<string, number[]>()
  function index(table: Map<string, number[]>, key: string, position: number) {
    if (!key) return
    const seen = table.get(key)
    if (seen) seen.push(position)
    else table.set(key, [position])
  }
  const flags = new Map<number, Set<string>>()
  function flag(i: number, issue: string) {
    const reasons = flags.get(i) ?? new Set<string>()
    reasons.add(issue)
    flags.set(i, reasons)
  }
  const all = corpus.rows.map((row, i) => {
    const read = (id: string) => id ? fieldValue(row, vars.get(id) as Variable) : ''
    const id = read(fields.id).normalize('NFKC')
    const cluster = fields.cluster ? read(fields.cluster).normalize('NFKC') : id
    const fold = fields.partition ? partition(read(fields.partition)) : '全部'
    const input = read(fields.text).normalize('NFKC').replace(/\s+/gu, '').toLowerCase()
    const label = read(fields.gold)
    const day = fields.date ? calendarDay(read(fields.date), true) : NaN
    if (fields.id && !id) flag(i, '编号缺失')
    if (fields.cluster && !cluster) flag(i, '同源组缺失')
    if (fold === '未识别') flag(i, '切分取值缺失或无法识别')
    if (fields.text && !input) flag(i, '输入缺失')
    if (fields.gold && !label) flag(i, '参照值缺失')
    if (fields.date && !Number.isFinite(day)) flag(i, '日期缺失或无效')
    if (input && signals[track].test(input)) flag(i, signalNames[track])
    index(byId, id, i); index(byGroup, cluster, i); index(byText, input, i)
    return { fold: fold as Fold, cluster, day, label, row: row.row }
  })
  const across = (items: number[]) => new Set(items.map(i => all[i].fold).filter(validFold)).size > 1
  function detect(table: Map<string, number[]>, acrossNote: string, same?: string) {
    for (const items of table.values()) {
      if (items.length < 2) continue
      const note = across(items) ? acrossNote : same
      if (note) for (const i of items) flag(i, note)
    }
  }
  detect(byId, '编号跨集重复', '编号重复')
  detect(byGroup, '同源组跨集')
  detect(byText, '输入文本跨集重复', '输入文本重复')
  const warnings: string[] = []
  if (!fields.id) warnings.push('未指定编号，无法检查重复单位。')
  if (!fields.cluster) warnings.push('未指定同源组，无法排除同一纠纷、查询改写或同一模板跨集。')
  if (!fields.text) warnings.push('未检查输入内容。')
  if (!fields.gold) warnings.push('未检查参照值缺失。')
  if (!fields.partition) warnings.push('未指定切分，未检查训练、开发和保留测试是否隔离。')
  else {
    if (!all.some(r => r.fold === '测试集')) warnings.push('没有识别到保留测试集。')
    if (!all.some(r => r.fold === '开发集' || r.fold === '训练集')) warnings.push('没有识别到开发集或训练集，无法跨集比较。')
    if (fields.date) {
      let last = -Infinity
      for (const fold of phases) {
        let first = Infinity, end = -Infinity
        all.forEach(r => {
          if (r.fold !== fold || !Number.isFinite(r.day)) return
          first = Math.min(first, r.day); end = Math.max(end, r.day)
        })
        if (first <= last) {
          warnings.push(fold + '与之前阶段的时间重叠。若采用跨期验证，请核对时间截点。')
          all.forEach((r, i) => { if (r.fold === fold && r.day <= last) flag(i, '日期未晚于上阶段') })
        }
        last = Math.max(last, end)
      }
    }
  }
  const rows: AnalysisTable['rows'] = []
  for (const fold of [...phases, '未识别', '全部']) {
    const entries = all.filter(r => r.fold === fold)
    if (!entries.length) continue
    rows.push([fold, entries.length, fields.id || fields.cluster ? new Set(entries.map(r => r.cluster).filter(Boolean)).size : '—',
      fields.gold ? entries.filter(r => !r.label).length : '—', all.reduce((n, r, i) => n + Number(r.fold === fold && flags.has(i)), 0)])
  }
  const details: AnalysisTable = { title: '待复核来源行', columns: ['来源行', '切分', '复核原因'], rows: [] }
  const counts = new Map<string, number>()
  all.forEach((row, i) => {
    const reasons = flags.get(i)
    if (!reasons) return
    for (const reason of reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1)
    details.rows.push([row.row, row.fold, [...reasons].join('、')])
  })
  if (counts.size) warnings.unshift(...[...counts].map(([issue, n]) => issue + '，涉及 ' + n + ' 行。'))
  const method = '按' + (fields.cluster ? '同源组' : fields.id ? '编号' : '来源行') + '汇总。' +
    (fields.text ? '输入经字符规范化、去空白与统一大小写后检查完全重复，并按预设词句提示疑似泄漏。仍需人工复查语义近重复和字段取得时点。' : '') +
    (fields.date ? '仅有年份或年月的日期按该期首日比较。' : '')
  const summary: SampleAudit = {
    sourceId: corpus.dataset.id, revision: corpus.dataset.revision ?? 0, filtered: corpus.filtered,
    filters: corpus.filters, fields, alias: '', total: all.length, groups: byGroup.size, flagged: flags.size,
    table: { title: '切分与样本审计', columns: ['切分', '记录数', fields.cluster ? '同源组数' : '编号数', '缺少参照', '待复核行'], rows },
    warnings, method,
  }
  return { summary, details }
}
