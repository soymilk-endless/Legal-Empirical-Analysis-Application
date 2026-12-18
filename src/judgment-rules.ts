// Section and evidence boundaries draw on 无罪哨兵-agent/app/agent/judgment_extractor/extract_judgments.py.
import { redactJudgment } from './judgment-redaction'
import { cleanJudgmentExcerpt, normalizeJudgmentDate, signatureDate } from './judgment-extract'
import type { JudgmentExtract } from './judgment-extract'

export const sections = [
  { id: 'claim', label: '指控或诉称' },
  { id: 'defense', label: '辩护或答辩' },
  { id: 'facts', label: '认定事实' },
  { id: 'evidence', label: '证据清单' },
  { id: 'reasoning', label: '法院说理' },
  { id: 'order', label: '裁判主文' },
] as const
type Section = typeof sections[number]['id']
type Anchor = { type: Section | 'footer'; start: number; end: number }
export type Judgment = {
  court: string
  year: number | null
  documentType: string
  trial: string
  cause: string
  result: string
  words: number
  defendants: number | null
  redactions: number
  sections: Partial<Record<Section, string>>
  text: string
  issues: string[]
  extract?: JudgmentExtract
}

export const caseNumberPattern = /[(〔【\[]\s*(?:19|20)\d{2}\s*[)〕】\]][\p{Script=Han}\d×*-]{1,36}号/gu
const courtPattern = /^[\p{Script=Han}\p{Number}·]{2,48}?(?:人民法院|军事法院|互联网法院|海事法院|知识产权法院|金融法院)(?=$|\s|刑事|民事|行政|执行)/mu
const compactLabels = [
  '本院经开庭审理查明', '本院经重审查明', '本院再审查明', '经审理查明', '本院查明', '经审查查明', '事实认定', '查明事实',
  '本院认为', '法院认为', '经审理认为', '裁判理由', '裁判主文', '判决主文',
  '裁判结果', '判决如下', '裁定如下', '决定如下', '审理法院', '裁判日期', '审理时间', '审理日期',
  '证据清单', '证据目录', '证据如下', '证据列举', '控方证据', '辩方证据', '经庭审质证',
  '刑事附带民事判决书', '刑事判决书', '刑事裁定书', '民事判决书', '行政判决书', '审理程序',
]
const repairedLabels = new RegExp(compactLabels.map(label => [...label].join('\\s*')).join('|'), 'gu')

export type TextSpan = { start: number; end: number }

export function normalizeJudgment(source: string) {
  let text = source
  let starts = new Uint32Array(source.length)
  let ends = new Uint32Array(source.length)
  for (let index = 0; index < source.length; index++) {
    starts[index] = index
    ends[index] = index + 1
  }
  function replace(pattern: RegExp, replacement: (match: string) => string) {
    const edits = [...text.matchAll(pattern)].flatMap(match => {
      const value = replacement(match[0])
      return value === match[0] ? [] : [{ start: match.index, end: match.index + match[0].length, value }]
    })
    if (!edits.length) return
    const length = edits.reduce((size, edit) => size + edit.value.length - (edit.end - edit.start), text.length)
    const nextStarts = new Uint32Array(length)
    const nextEnds = new Uint32Array(length)
    const chunks: string[] = []
    let from = 0
    let to = 0
    for (const edit of edits) {
      nextStarts.set(starts.subarray(from, edit.start), to)
      nextEnds.set(ends.subarray(from, edit.start), to)
      chunks.push(text.slice(from, edit.start), edit.value)
      to += edit.start - from
      nextStarts.fill(starts[edit.start], to, to + edit.value.length)
      nextEnds.fill(ends[edit.end - 1], to, to + edit.value.length)
      to += edit.value.length
      from = edit.end
    }
    nextStarts.set(starts.subarray(from), to)
    nextEnds.set(ends.subarray(from), to)
    chunks.push(text.slice(from))
    text = chunks.join('')
    starts = nextStarts
    ends = nextEnds
  }
  if (source !== source.normalize('NFKC')) {
    replace(/[^\x00-\x7f]\p{M}*|[a-zA-Z]\p{M}+/gu, value => value.normalize('NFKC'))
  }
  replace(/[\u200B-\u200D\uFEFF]/g, () => '')
  replace(/\r\n?|\f/g, () => '\n')
  replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, () => '')
  replace(repairedLabels, value => value.replace(/\s/g, ''))
  replace(/^[ \t]*(?:第\s*\d+\s*页(?:\s*共\s*\d+\s*页)?|[-—]\s*\d+\s*[-—])[ \t]*$/gm, () => '')
  replace(/\n{3,}/g, () => '\n\n')
  replace(/^\s+|\s+$/g, () => '')
  return { text, source, originalSpan: ({ start, end }: TextSpan): TextSpan => ({
    start: starts[start] ?? source.length, end: end > start ? ends[end - 1] : starts[start] ?? source.length,
  }) }
}

const beforeSection = '(?:^|[。;；])\\s*'
const cues: { type: Anchor['type']; pattern: RegExp }[] = [
  { type: 'claim', pattern: new RegExp(beforeSection + '(?:(?:原(?:一)?审)?(?:公诉机关|检察机关|[^。；\\n]{1,48}人民检察院)(?:的)?(?:[^。；\\n]{0,60}?起诉书)?(?:起诉)?指控|(?:自诉人|原告)[^。；\\n]{0,40}?(?:诉称|指控|诉请)|起诉书指控|指控内容|诉讼请求)(?:[：:，,]\\s*)?', 'gmu') },
  { type: 'defense', pattern: new RegExp(beforeSection + '(?:(?:原审)?(?:被告人|上诉人|辩护人|被告|被上诉人)[^。；\\n]{0,48}?(?:辩称|辩解称|答辩称|提出如下辩解)|辩护意见|答辩意见)(?:[：:，,]\\s*)?', 'gmu') },
  { type: 'facts', pattern: new RegExp(beforeSection + '(?:本院(?:经(?:开庭)?审理|经重审|经再审|经|再审)?查明|(?:重审)?经(?:审理|审查|重审)查明|法院(?:经审理)?查明|审理查明|(?:一审|二审|原审)法院(?:查明|认定)|(?:原审|原判(?:决)?)(?:查明|认定)|(?:本院)?事实认定|(?:本院认定|查明)?事实如下|查明事实)(?:[：:，,]\\s*)?', 'gmu') },
  { type: 'evidence', pattern: new RegExp(beforeSection +
    '(?:(?:证据清单|证据目录|证据列举|控方证据|辩方证据|证据如下|(?:认定|证实|证明)(?:上述|前述|以上)事实的证据(?:材料)?(?:如下|有)?)(?=\\s|[：:]|$)|' +
    '(?:上述|前述|以上)事实[，,]?(?:有|由)(?=[^。；;]{0,350}(?:证据|证实|证明|予以认定))|' +
    '(?:公诉机关|检察机关|自诉人|被告人|辩护人|辩方)(?!指控)[^。；;\\n]{0,52}?(?:出示|提交|提供|举示)(?:了|的)?(?:如下|下列|以下)?证据)(?:[：:，,]\\s*)?', 'gmu') },
  { type: 'reasoning', pattern: new RegExp(beforeSection + '(?:本院(?:经审理)?认为|法院认为|经审理认为|本院评析|本院意见|裁判理由|裁判说理)(?:[：:，,]\\s*)?', 'gmu') },
  { type: 'order', pattern: /^(?:裁判结果|判决主文|裁定主文|裁判主文|主文如下)(?=\s|[:：]|$)\s*[:：]?\s*|(?:[判裁]决|裁定|决定)如下\s*[:：]?\s*|作出如下(?:判决|裁定)\s*[:：]?\s*/gmu },
  { type: 'footer', pattern: /^[ \t]*(?:如不服本(?:判决|裁定)|本(?:判决|裁定)为终审|权利告知|审判长(?:\s|[:：]|(?=\p{Script=Han}{2,5}\s*$))|审判员(?:\s|[:：]|(?=\p{Script=Han}{2,5}\s*$))|审判人员\s*$|书记员|附(?:相关)?法律条文|(?:裁判要旨|相关法条|案件来源)(?:[:：]|\s*$))/gmu },
]

export function locateJudgmentSections(text: string) {
  const anchors = cues.flatMap(({ type, pattern }) => [...text.matchAll(pattern)].map(match => {
    const prefix = /^[。;；]?\s*/u.exec(match[0])?.[0].length ?? 0
    return { type, start: match.index + prefix, end: match.index + match[0].length }
  })).sort((a, b) => a.start - b.start || b.end - a.end)
  const firstOrder = anchors.find(anchor => anchor.type === 'order')
  const lastReasoning = anchors.findLast(anchor => anchor.type === 'reasoning')
  const footer = anchors.find(anchor => anchor.type === 'footer' &&
    anchor.start > Math.max(firstOrder?.start ?? 0, lastReasoning?.start ?? 0))?.start ?? text.length
  const beforeFooter = anchors.filter(anchor => anchor.start < footer)
  // Use the final operative anchor rather than quoting an earlier judgment in an appeal.
  const order = beforeFooter.findLast(anchor => anchor.type === 'order')
  const reasoning = beforeFooter.findLast(anchor => anchor.type === 'reasoning' && anchor.start < (order?.start ?? footer))
  const beforeReasoning = beforeFooter.filter(anchor => anchor.start < (reasoning?.start ?? order?.start ?? footer))
  const facts = beforeReasoning.findLast(anchor => anchor.type === 'facts' && !/^(?:原审|一审法院|二审法院)/u.test(text.slice(anchor.start, anchor.end))) ??
    beforeReasoning.find(anchor => anchor.type === 'facts')
  const evidence = beforeReasoning.filter(anchor => anchor.type === 'evidence')
  const selected = {
    claim: beforeFooter.find(anchor => anchor.type === 'claim'),
    defense: beforeFooter.find(anchor => anchor.type === 'defense'),
    facts,
    evidence: evidence[0],
    reasoning,
    order,
  }
  const spans: Partial<Record<Section, TextSpan>> = {}
  for (const { id } of sections) {
    const anchor = selected[id]
    if (!anchor) continue
    const boundary = nextBoundary(id, anchor, beforeFooter, selected, footer, text)
    const value = text.slice(anchor.end, boundary)
    const start = anchor.end + value.length - value.trimStart().length
    const end = anchor.end + value.trimEnd().length
    if (end > start) spans[id] = { start, end }
  }
  const evidenceBlocks = evidence.flatMap(anchor => {
    const end = nextBoundary('evidence', anchor, beforeFooter, selected, footer, text)
    return end > anchor.end ? [{ start: anchor.start, content: anchor.end, end }] : []
  })
  const candidates = beforeFooter.filter(anchor => anchor.type === 'order' && anchor.start >= (reasoning?.end ?? 0))
  // A compiled judgment may put a section heading immediately after “判决如下”.
  const substantive = candidates.filter((candidate, index) => index === 0 ||
    /[^\s:：,，、.;。；]/u.test(text.slice(candidates[index - 1].end, candidate.start)))
  return { spans, evidenceBlocks, ambiguousOrder: substantive.length > 1 }
}

function nextBoundary(
  id: Section, anchor: Anchor, anchors: Anchor[], selected: Partial<Record<Section, Anchor>>, footer: number, text: string,
) {
  if (id === 'order') {
    const signingDate = [...text.slice(anchor.end, footer).matchAll(signatureDate)].at(-1)
    return signingDate ? anchor.end + signingDate.index : footer
  }
  const next = anchors.find(candidate => candidate.start >= anchor.end && candidate.start < (selected.order?.start ?? footer) &&
    (id === 'evidence' || candidate.type !== id) && (id !== 'facts' || candidate.type !== 'evidence') && candidate.type !== 'order')
  if (id === 'evidence') {
    const end = next?.start ?? selected.order?.start ?? footer
    const evidence = text.slice(anchor.end, end)
    const closing = /(?:^|[。；;])\s*(?:(?:上述证据|以上证据|前述证据|经庭审质证|经庭审举证[、,，]?质证)(?=[，,：:]|均|相互|形式|已经|能够|足以)|本院(?:对|就)(?:上述|以上|前述)?证据(?:认定|认证|分析|审查|评判)|本案的争议焦点|第[一二三四五六七八九十百\d]+起(?:犯罪)?事实)/mu.exec(evidence)
    return closing ? anchor.end + closing.index + (/^[。；;]/u.test(closing[0]) ? 1 : 0) : end
  }
  return id !== 'reasoning' && next ? next.start : selected.order?.start ?? footer
}

function labeled(text: string, label: string) {
  return text.match(new RegExp(`^[ \\t]*${label}[ \\t]*[:：][ \\t]*([^\\n，,；;]{1,75})`, 'mu'))?.[1]?.trim() ?? ''
}

function decisionDate(text: string, heading: string, end: number | undefined) {
  const explicit = normalizeJudgmentDate(labeled(heading, '(?:裁判日期|判决日期|裁定日期|决定日期|落款日期)'))
  if (explicit) return explicit
  let tail = end === undefined ? text.slice(-1800) : text.slice(end, end + 1700)
  // Accept an unlabelled date without an operative section only next to the court's signature.
  if (end === undefined) {
    const signer = /^[ \t]*(?:审[判理][长员]|审判人员|法官助理)[^\n]{0,50}$/mu.exec(tail)
    if (!signer) return ''
    tail = tail.slice(signer.index + signer[0].length)
  }
  return normalizeJudgmentDate([...tail.matchAll(signatureDate)][0]?.[1] ?? '')
}

function trialLevel(caseNumber: string, heading: string) {
  const tests = [
    [/[刑民行](?:[一二三四五六七八九十]+)?申/u, /申诉审查/u, '申诉审查'],
    [/[刑民行](?:[一二三四五六七八九十]+)?(?:再|提|重)/u, /再审|重审|审判监督/u, '再审'],
    [/[刑民行](?:[一二三四五六七八九十]+)?(?:终|抗)/u, /二审/u, '二审'],
    [/(?:[刑民行](?:[一二三四五六七八九十]+)?初|刑自(?:初|字))/u, /一审/u, '一审'],
    [/执(?:恢|异|复)?[\d第]/u, /执行(?:裁定|决定)/u, '执行'],
  ] as const
  return tests.find(([pattern]) => pattern.test(caseNumber))?.[2] ?? tests.find(([, pattern]) => pattern.test(heading))?.[2] ?? ''
}

function determineResult(order: string, documentType: string) {
  if (!order) return ''
  if (/驳回(?:上诉|抗诉)[，,。；;\s]*维持原(?:判|裁定)|^维持原判/u.test(order)) return '维持原裁判'
  if (/发回.{0,70}重审/u.test(order)) return '发回重审'
  if (/准许.{0,40}撤回.{0,12}(?:上诉|起诉|自诉)|准许.{0,40}撤诉/u.test(order)) return '准许撤回'
  if (/终止(?:审理|执行)/u.test(order)) return '终止审理或执行'
  const decisions = order.split(/[\n。;；]/u).filter(clause => !/^[\s一二三四五六七八九十0-9、.]*撤销/u.test(clause)).join('\n')
  if (documentType.startsWith('刑事')) {
    const acquittal = /(?:宣告[^。；\n]{0,42}(?<!不)无罪|(?:被告人|上诉人)[^。；\n]{1,28}(?<!不)无罪)(?=[\s。；,，、.!！]|$)/u.test(decisions)
    const conviction = /(?:犯[^。；\n]{2,38}?罪(?:[,，。;；\n、]|$)|判处(?:死刑|无期徒刑|有期徒刑|拘役|管制|罚金)|免予刑事处罚)/u.test(decisions)
    if (acquittal && conviction) return '兼有有罪与无罪'
    if (acquittal) return '宣告无罪'
    if (conviction) return '判定有罪'
  }
  if (/驳回.{0,35}全部诉讼请求/u.test(decisions)) return '驳回全部诉讼请求'
  if (/驳回.{0,24}(?:其他|其余)诉讼请求/u.test(decisions)) return '部分支持诉讼请求'
  if (/驳回.{0,30}起诉/u.test(decisions)) return '驳回起诉'
  return ''
}

function extractCause(heading: string, original: Partial<Record<Section, string>>) {
  const explicit = labeled(heading, '案由')
  if (explicit) return explicit
  for (const section of [original.order, original.claim, original.reasoning]) {
    if (!section) continue
    const governing = section.matchAll(/(?:构成|犯|涉嫌)([\p{Script=Han}]{2,18}?罪)(?=[,，、。;；\s]|和|及|$)/gu)
    const names = [...new Set([...governing].map(match => match[1]).filter(name => !/^罪|刑事责任|犯罪$/.test(name)))]
    if (names.length) return names.join('、')
  }
  const civil = /(?:因|系|涉及|就)([\p{Script=Han}]{2,25}?(?:纠纷|争议))(?=一案|案件|[。；;，,])/u.exec(heading)
  return civil?.[1] ?? ''
}

export function extractJudgment(source: string, normalized = normalizeJudgment(source), located = locateJudgmentSections(normalized.text)): Judgment {
  const { text } = normalized
  const heading = text.split('\n').slice(0, 30).join('\n').slice(0, 2400)
  const caseNumber = [...(labeled(heading, '案号') || heading).matchAll(caseNumberPattern)][0]?.[0] ?? ''
  const court = courtPattern.exec(labeled(heading, '(?:审理法院|裁判法院|法院)'))?.[0] ?? courtPattern.exec(heading)?.[0] ?? ''
  const trial = trialLevel(caseNumber, labeled(heading, '(?:审理程序|审级)') || heading.split('\n').slice(0, 12).join('\n'))
  const title = /刑事附带民事判决书|(?:刑事|民事|行政|执行|国家赔偿)(?:判决书|裁定书|决定书|调解书)/u.exec(heading)?.[0] ?? ''
  const documentTitle = labeled(heading, '(?:文书标题|标题|案件名称)') ||
    heading.split('\n').slice(0, 14).map(line => line.trim()).find(line => line.length <= 160 &&
      /(?:判决书|裁定书|决定书|调解书|支付令)$/u.test(line) &&
      !/^(?:案号|文书类型|文书种类|审理程序|审级|案件类型|来源)\s*[:：]|(?:依法|作出|收到|送达)的?[^，,]{0,26}(?:判决书|裁定书)$/u.test(line)) || title
  const dateOfDecision = decisionDate(text, heading, located.spans.order?.end)
  const year = dateOfDecision ? Number(dateOfDecision.slice(0, 4)) : null
  const hasJudgmentCue = located.spans.order && /(?:判决如下|作出如下判决)/u.test(
    text.slice(Math.max(0, located.spans.order.start - 140), located.spans.order.start))
  const firstTitle = heading.split('\n').slice(0, 3).some(line =>
    /(?:一审[^\p{Script=Han}]{0,4}刑事|刑事[^\p{Script=Han}]{0,4}一审)/u.test(line.replace(/\s+/gu, '')))
  const criminalFirst = /刑(?:[一二三四五六七八九十]+)?初/u.test(caseNumber) || firstTitle
  const inferred = criminalFirst && hasJudgmentCue ? '刑事判决书' : ''
  const documentType = title === '刑事附带民事判决书' ? '刑事判决书' : title || inferred
  const original = Object.fromEntries(Object.entries(located.spans).map(([key, span]) =>
    [key, text.slice(span.start, span.end)])) as Partial<Record<Section, string>>
  const evidence = located.evidenceBlocks.map(block => text.slice(block.content, block.end).trim()).filter(Boolean).join('\n')
  const factSpan = located.spans.facts
  let facts = ''
  if (factSpan) {
    let start = factSpan.start
    for (const block of located.evidenceBlocks) {
      if (block.start < start || block.start >= factSpan.end) continue
      facts += text.slice(start, block.start) + '\n'
      start = Math.min(block.end, factSpan.end)
    }
    facts += text.slice(start, factSpan.end)
  }
  const cause = extractCause(heading, original)
  const result = determineResult(original.order ?? '', documentType)
  const redaction = redactJudgment(text, caseNumberPattern)
  // Derive source sections separately from the masked text, preserving labels and offsets.
  const maskedSections = Object.fromEntries(Object.entries(original).map(([key, value]) => [key, redaction.mask(value)]))
  const issues = [
    !court && '法院待核对',
    year === null && '裁判年份待核对',
    !trial && '审级待核对',
    !cause && '案由待核对',
    !original.order && '未定位裁判主文',
    !!original.order && !result && '结果归类待核对',
  ].filter((issue): issue is string => Boolean(issue))
  return {
    court, year, documentType, trial, cause: redaction.mask(cause),
    result, words: (text.match(/[\p{Script=Han}A-Za-z0-9]/gu) ?? []).length,
    defendants: redaction.defendants, redactions: redaction.count,
    sections: maskedSections, text: redaction.text, issues,
    extract: {
      title: redaction.mask(documentTitle),
      date: normalizeJudgmentDate(labeled(heading, '(?:审理时间|审理日期)')) || dateOfDecision,
      evidence: redaction.mask(cleanJudgmentExcerpt(evidence, documentTitle, 'evidence')),
      facts: redaction.mask(cleanJudgmentExcerpt(facts, documentTitle, 'facts')),
      reasoning: redaction.mask(cleanJudgmentExcerpt(original.reasoning ?? '', documentTitle, 'reasoning')),
      order: redaction.mask(cleanJudgmentExcerpt(original.order ?? '', documentTitle, 'order')),
    },
  }
}
