import type { AdditionalPenalty, SourceSpan } from './criminal-judgment'
import { batchDataset, documentNumber, documentRecord } from './document-batch'
import { countKey, currentDetail, type BatchRow, type Counts } from './document-batch-store'
import { makeId, type Cell, type Dataset, type Variable } from './research'

export const documentTables = {
  documents: '裁判文书摘取', offenses: '单罪裁判', sentences: '刑罚明细', audit: '处理清单',
} as const
export type DocumentTable = keyof typeof documentTables
export const statusNames: Record<keyof Counts, string> = {
  pending: '待处理', passed: '刑事明细通过', review: '刑事待复核', outside: '已摘取', failed: '处理失败',
  duplicate: '已关联的重复文书', excluded: '已排除',
}
export function statusLabel(row: BatchRow) {
  return row.status === 'ready' && row.manual && currentDetail(row).state === '通过' ? '人工确认' : statusNames[countKey(row)]
}

export function parseDocumentNumber(input: string) {
  const match = /^W?(\d+)$/iu.exec(input.normalize('NFKC').trim())
  const number = match && Number(match[1])
  return number && Number.isSafeInteger(number) && number > 0 ? number : undefined
}

type Column = [id: string, label: string, type?: Variable['type']]
const common: Column[] = [
  ['id', '记录编号', 'identifier'], ['document', '文书编号'], ['defendant', '被告人编号'], ['kind', '主体类型'],
  ['court', '审理法院'], ['date', '审理时间'], ['year', '年份', 'number'],
  ['method', '核对方式'], ['version', '提取规则版本'], ['lexicon', '罪名表版本'],
]
const definitions: Record<Exclude<DocumentTable, 'documents'>, Column[]> = {
  offenses: [...common, ['offense', '单罪编号'], ['original', '原载罪名'], ['name', '标准罪名'],
    ['outcome', '单罪裁判结论'], ['position', '裁判结论位置'], ['namePosition', '罪名证据位置']],
  sentences: [...common, ['sentence', '刑罚编号'], ['scope', '刑罚归属'], ['offense', '单罪编号'], ['name', '罪名'],
    ['main', '主刑'], ['durationMonths', '主刑月数', 'number'], ['durationDays', '主刑余日', 'number'],
    ['probationMonths', '缓刑考验月数', 'number'], ['probationDays', '缓刑考验余日', 'number'],
    ['reprieveMonths', '死缓月数', 'number'], ['reprieveDays', '死缓余日', 'number'],
    ['fine', '罚金（元）', 'number'], ['additional', '其他附加刑'], ['position', '刑罚证据位置'],
    ['durationPosition', '主刑期限证据位置'], ['probationPosition', '缓刑考验期证据位置'],
    ['reprievePosition', '死缓期限证据位置'], ['finePosition', '罚金证据位置'], ['additionalPositions', '其他附加刑证据位置']],
  audit: [['document', '文书编号', 'identifier'], ['status', '处理状态'], ['extract', '纳入文书表'],
    ['offenses', '纳入单罪裁判数', 'number'], ['sentences', '纳入刑罚明细数', 'number'],
    ['canonical', '关联原记录'], ['issues', '需核对事项'], ['integrity', '已记录原件校验值']],
}

export function observationTable(kind: DocumentTable, batchName: string): Dataset {
  const source = documentTables[kind] + ' · ' + batchName
  if (kind === 'documents') return { ...batchDataset(), source }
  const unit = { offenses: '单罪裁判', sentences: '刑罚记录', audit: '文书' }[kind]
  return { id: makeId(), detached: true, source, unit, records: [], variables: definitions[kind].map(([id, name, type]) =>
    ({ id, name, type: type ?? 'category', sourceName: name, codes: [], missing: [] })) }
}

function position(span?: SourceSpan) {
  if (!span) return null
  const part = span.part
  return (part ? (part.kind === 'page' ? '页' : '段') + part.number + ' · ' : '') + '[' + span.start + ',' + span.end + ')'
}

function additionalText(item: AdditionalPenalty) {
  return [item.kind, item.extent, item.lifelong && '终身', item.duration && item.duration.months + '月' + item.duration.days + '日',
    item.amount != null && item.amount + '元'].filter(Boolean).join(' ')
}

// File readers (including older native adapters) can include local paths in diagnostics.
function failureSummary(message: string) {
  if (/内容为空|空文件/u.test(message)) return '文件内容为空'
  if (/扫描|文字层|OCR/u.test(message)) return '需检查文字层'
  if (/超过|过大/u.test(message)) return '文件或正文超出处理范围'
  if (/校验|原件|原文件/u.test(message)) return '需核对原文件'
  if (/密码|加密/u.test(message)) return '需检查文件格式或密码'
  return '处理失败，请在本机查看原因'
}

export function observations(kind: DocumentTable, row: BatchRow): Record<string, Cell>[] {
  const document = documentNumber(row.number)
  const ready = row.status === 'ready' ? row : undefined
  const detail = ready && currentDetail(ready)
  const eligible = detail?.state === '通过'
  if (kind === 'audit') {
    return [{ document, status: statusLabel(row), extract: ready ? '是' : '否',
      offenses: eligible ? detail.offenses.length : 0, sentences: eligible ? detail.sentences.length : 0,
      canonical: row.status === 'duplicate' ? documentNumber(row.canonical) : null,
      issues: row.status === 'failed' ? failureSummary(row.message) : ready ?
        [...new Set([...ready.analysis.judgment.issues, ...detail?.issues ?? []])].join('、') || null : null,
      integrity: ready ? ready.sourceDigest ? '是' : '否' : null }]
  }
  if (!ready) return []
  const judgment = ready.analysis.judgment
  if (kind === 'documents') return [documentRecord({ number: row.number, judgment }, row.number + 1).values]
  if (!eligible) return []
  const base = (id: string, actor: string) => ({
    id: document + '-' + id, document, defendant: document + '-' + actor,
    kind: detail.defendants.find(person => person.id === actor)?.kind ?? null,
    court: judgment.court || null, date: judgment.extract?.date || null, year: judgment.year,
    method: ready.manual ? '人工确认' : '规则通过', version: detail.rulesVersion, lexicon: detail.lexiconVersion,
  })
  if (kind === 'offenses') return detail.offenses.map(item => ({
    ...base(item.id, item.defendantId), offense: document + '-' + item.id, original: item.originalName,
    name: item.name, outcome: item.outcome, position: position(item.evidence.outcome), namePosition: position(item.evidence.name),
  }))
  return detail.sentences.map(item => {
    const offense = detail.offenses.find(value => value.id === item.offenseId)
    const evidence = item.evidence
    return { ...base(item.id, item.defendantId), sentence: document + '-' + item.id,
      scope: item.scope, offense: item.offenseId ? document + '-' + item.offenseId : null,
      name: offense?.name ?? offense?.originalName ?? null, main: item.main,
      durationMonths: item.duration?.months ?? null, durationDays: item.duration?.days ?? null,
      probationMonths: item.probation?.months ?? null, probationDays: item.probation?.days ?? null,
      reprieveMonths: item.reprieve?.months ?? null, reprieveDays: item.reprieve?.days ?? null,
      fine: item.fine, additional: item.additional.map(additionalText).join('、') || null,
      position: position(evidence.main ?? evidence.duration ?? evidence.fine ?? item.additional[0]?.evidence),
      durationPosition: position(evidence.duration), probationPosition: position(evidence.probation),
      reprievePosition: position(evidence.reprieve), finePosition: position(evidence.fine),
      additionalPositions: item.additional.map(penalty => position(penalty.evidence)).filter(Boolean).join('、') || null }
  })
}
