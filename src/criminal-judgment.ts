import { crimeByPrintedName, crimeLexiconVersion } from './crime-lexicon'
import { amountAt, durationAt, type Duration } from './sentencing-numbers'
import type { Judgment, TextSpan, locateJudgmentSections, normalizeJudgment } from './judgment-rules'
import {
  classifyOperativeItem, executionAction, isReferencedDecision, judgmentAction, mayContainCriminalResult,
  operativeNumber, removeRepeatedPageTitles, splitOperativeItems, type FragmentKind,
} from './operative-fragments'

export const criminalRulesVersion = 'criminal-orders-2'
export const mainPenalties = ['有期徒刑', '拘役', '管制', '无期徒刑', '死刑', '死刑缓期执行'] as const
export type MainPenalty = typeof mainPenalties[number]
export const outcomes = ['有罪', '无罪', '免予刑事处罚'] as const
export type Outcome = typeof outcomes[number]
export type SourceSpan = TextSpan & { part?: { kind: 'page' | 'paragraph'; number: number } }
export type SourcePart = { start: number; kind: 'page' | 'paragraph'; number: number }
export type OperativeFragment = { kind: FragmentKind; evidence: SourceSpan; reviewReason?: string }
type Evidence = Record<string, SourceSpan>
export type Defendant = { id: string; kind: '个人' | '单位' | '未确认'; outcome: Outcome | '兼有有罪与无罪' | null; evidence: Evidence }
export type Offense = { id: string; defendantId: string; originalName: string | null; name: string | null; outcome: Outcome; evidence: Evidence }
export type AdditionalPenalty = {
  kind: '剥夺政治权利' | '没收财产' | '驱逐出境'
  duration?: Duration
  lifelong?: boolean
  amount?: number
  extent?: '全部' | '部分'
  evidence: SourceSpan
}
export type Sentence = {
  id: string; defendantId: string; offenseId: string | null; scope: '宣告刑' | '决定执行刑'
  main: MainPenalty | null; duration: Duration | null; probation: Duration | null
  reprieve: Duration | null; fine: number | null; additional: AdditionalPenalty[]
  unresolved: string[]; evidence: Evidence
}
export type CriminalDetail = {
  state: '通过' | '待复核' | '范围外'
  issues: string[]
  rulesVersion: string
  lexiconVersion: string
  defendants: Defendant[]
  offenses: Offense[]
  sentences: Sentence[]
  order?: SourceSpan
  fragments?: OperativeFragment[]
}

const role = '(?:被告人|被告单位|被告)'
const actorInHeading = new RegExp(`(?:^|(?<=[。；;\\n]))[ \\t]*(${role})[ \\t]*([^\\n,，。;；:：()（）]{1,64}?)(?=[,，。;；:：()（）\\n]|$)`, 'gu')
const crimePattern = new RegExp(`^(?:${[...crimeByPrintedName.keys()].sort((a, b) => b.length - a.length)
  .map(name => name.replace(/[.*+?^$${}()|[\]\\]/gu, '\\$&')).join('|')})(?=$|[,，、;；。和与及)])`, 'u')
const missingName = /^(?:犯|判处|单处|并处|决定|被判|有期徒刑|拘役|管制|死刑|宣告|原审)/u
const narrativeName = /(?:的|因犯|因涉嫌|涉嫌|被控|被指控|系本案|到庭|辩称|供述|辩解|辩护|自称|诉称|表示|提出|请求|指控|主张|建议|拟宣告|等人|同案人|两人|二人|上述|原审|上诉人)/u
const partyPrefix = new RegExp(`^${role}`, 'u')
const corporateName = /(?:公司|企业|合作社|中心|事务所|银行|厂)$/u

function plausibleName(value: string, organizational = false) {
  return !missingName.test(value) && !narrativeName.test(value) && !/(?:等|及|和)$/u.test(value) && (
    organizational ? /^[\p{L}\d×*·.()&-]{1,60}$/u.test(value) :
      /^[\p{Script=Han}×*]{1,8}\d{0,2}$/u.test(value) ||
      /^[\p{L}×*]{1,12}(?:[·.][\p{L}×*]{1,12}){1,3}$/u.test(value) ||
      /^[A-Za-z][A-Za-z.-]{1,23}$/u.test(value)
  )
}

function compact(value: string, offset: number, sourceSpan: (span: TextSpan) => SourceSpan) {
  const positions: number[] = []
  const chunks: string[] = []
  for (const match of value.matchAll(/\S+/gu)) {
    chunks.push(match[0])
    for (let index = 0; index < match[0].length; index++) positions.push(offset + match.index + index)
  }
  const text = chunks.join('')
  return { text, span: (start: number, end: number) => sourceSpan({
    start: positions[start], end: positions[end - 1] + 1,
  }) }
}

function readCrimes(value: string, start: number, judgmentYear: number | null) {
  const crimes: { originalName: string; name: string | null; historical: boolean; start: number; end: number }[] = []
  let remaining = value.slice(start)
  let index = start
  for (;;) {
    const standard = crimePattern.exec(remaining)?.[0]
    const literal = standard ?? /^[\p{Script=Han}、]{1,50}?罪(?=$|[,，、;；。和与及)])/u.exec(remaining)?.[0]
    if (!literal) break
    const known = standard ? crimeByPrintedName.get(standard) : undefined
    const historical = known?.changedIn !== undefined && (judgmentYear === null || judgmentYear >= known.changedIn)
    crimes.push({ originalName: literal, name: historical ? null : known?.canonical ?? null, historical,
      start: index, end: index + literal.length })
    remaining = remaining.slice(literal.length)
    index += literal.length
    const next = /^(?:、|和|与|及|[,，])(?:并?犯)?(?=[\p{Script=Han}])/u.exec(remaining)?.[0]
    if (!next || /^(?:判处|单处|并处|免予|免于|决定|罚金|有期徒刑|拘役|无期徒刑|死刑|管制|剥夺|没收|驱逐|缓刑|刑期|追缴|退赔)/u.test(remaining.slice(next.length))) break
    remaining = remaining.slice(next.length)
    index += next.length
  }
  return { crimes, next: index }
}

function parseSentence(text: string, start: number, span: (start: number, end: number) => SourceSpan) {
  const sentence: Pick<Sentence, 'main' | 'duration' | 'probation' | 'reprieve' | 'fine' | 'additional' | 'unresolved' | 'evidence'> = {
    main: null, duration: null, probation: null, reprieve: null, fine: null, additional: [], unresolved: [], evidence: {},
  }
  const addEvidence = (field: string, index: number, length: number) => {
    if (length) sentence.evidence[field] = span(start + index, start + index + length)
  }
  const main = /(?:^\s*|[,，、]\s*|判处|执行|改判)(有期徒刑|拘役|管制|无期徒刑|死刑)(?!期间)/u.exec(text)
  if (main) {
    const kind = main[1] as MainPenalty
    const index = main.index + main[0].length - kind.length
    sentence.main = kind
    addEvidence('main', index, kind.length)
    const tail = text.slice(index + kind.length)
    if (kind === '死刑') {
      const prefix = /^[,，]?缓期/u.exec(tail)
      if (prefix) {
        sentence.main = '死刑缓期执行'
        const reprieve = durationAt(tail.slice(prefix[0].length))
        if (reprieve && tail.slice(prefix[0].length + reprieve.length).startsWith('执行')) {
          sentence.reprieve = reprieve.value
          addEvidence('reprieve', index + kind.length, prefix[0].length + reprieve.length + 2)
        }
        if (!sentence.reprieve || sentence.reprieve.months !== 24 || sentence.reprieve.days) sentence.unresolved.push('死刑缓期执行期限')
      }
    } else if (kind !== '无期徒刑') {
      const duration = durationAt(tail)
      if (duration) {
        sentence.duration = duration.value
        addEvidence('duration', index + kind.length, duration.length)
        if (duration.value.months > 300) sentence.unresolved.push('主刑期限异常')
      } else sentence.unresolved.push('主刑期限')
    }
  }
  const probation = /(?:宣告)?缓刑(?!考验期(?:从|自))/u.exec(text)
  if (probation) {
    const prefix = /^(?:考验期限?为?)?/u.exec(text.slice(probation.index + probation[0].length))?.[0] ?? ''
    const from = probation.index + probation[0].length + prefix.length
    const duration = durationAt(text.slice(from))
    if (duration) {
      sentence.probation = duration.value
      addEvidence('probation', probation.index, from - probation.index + duration.length)
    } else sentence.unresolved.push('缓刑考验期')
    if (sentence.main !== '有期徒刑' && sentence.main !== '拘役') sentence.unresolved.push('缓刑对应主刑')
    if (sentence.duration && sentence.probation &&
      (sentence.probation.months < sentence.duration.months ||
        (sentence.probation.months === sentence.duration.months && sentence.probation.days < sentence.duration.days))) {
      sentence.unresolved.push('缓刑考验期短于主刑')
    }
  }
  const fines = [...text.matchAll(/罚金(?!于|限|已|在|自|应|缴纳)/gu)]
  if (fines.length) {
    const fine = fines[0]
    const amount = amountAt(text.slice(fine.index + fine[0].length))
    if (fines.length === 1 && amount) {
      sentence.fine = amount.value
      addEvidence('fine', fine.index, fine[0].length + amount.length)
    } else sentence.unresolved.push('罚金金额')
  }
  for (const match of text.matchAll(/剥夺政治权利|没收(?:(?:个人)?(?:全部|部分)?财产|(?:全部|部分)个人财产)|驱逐出境/gu)) {
    const label = match[0]
    const tail = text.slice(match.index + label.length)
    if (label === '剥夺政治权利') {
      const duration = durationAt(tail)
      const lifelong = tail.startsWith('终身')
      if (!duration && !lifelong) sentence.unresolved.push('剥夺政治权利期限')
      sentence.additional.push({ kind: label, duration: duration?.value, lifelong,
        evidence: span(start + match.index, start + match.index + label.length + (duration?.length ?? (lifelong ? 2 : 0))) })
    } else if (label === '驱逐出境') {
      sentence.additional.push({ kind: label, evidence: span(start + match.index, start + match.index + label.length) })
    } else {
      const amount = amountAt(tail.replace(/^计/u, ''))
      const extent = label.includes('全部') || tail.startsWith('全部') ? '全部' :
        label.includes('部分') || tail.startsWith('部分') ? '部分' : undefined
      if (!extent && !amount) sentence.unresolved.push('没收财产范围')
      sentence.additional.push({ kind: '没收财产', extent, amount: amount?.value,
        evidence: span(start + match.index, start + match.index + label.length + (amount?.length ?? (tail.startsWith(extent ?? ' ') ? 2 : 0))) })
    }
  }
  const directives = [...text.matchAll(/判处|改判/gu)]
  const mainMentions = [...text.matchAll(/有期徒刑|拘役|管制|无期徒刑|死刑/gu)].filter(match =>
    match[0] === '死刑' || match[0] === '无期徒刑' || durationAt(text.slice(match.index + match[0].length)),
  )
  if (directives.length > 1 || mainMentions.length > 1) sentence.unresolved.push('同一判项出现多项主刑')
  return sentence
}

export function extractCriminalDetail(
  judgment: Judgment, normalized: ReturnType<typeof normalizeJudgment>,
  sections: ReturnType<typeof locateJudgmentSections>, parts: SourcePart[] = [], incomplete = false,
): CriminalDetail {
  const detail: CriminalDetail = { state: '范围外', issues: [], rulesVersion: criminalRulesVersion,
    lexiconVersion: crimeLexiconVersion, defendants: [], offenses: [], sentences: [] }
  if (judgment.documentType && judgment.documentType !== '刑事判决书') return detail
  if (judgment.trial && judgment.trial !== '一审') return detail
  if (!judgment.documentType && !judgment.trial) return detail
  const issues = new Set<string>()
  function sourceSpan(span: TextSpan): SourceSpan {
    const original = normalized.originalSpan(span)
    const part = parts.findLast(part => part.start <= original.start)
    return part ? { ...original, part: { kind: part.kind, number: part.number } } : original
  }
  const order = sections.spans.order
  if (judgment.trial !== '一审' || judgment.documentType !== '刑事判决书') issues.add('刑事判决文书类型或审级待确认')
  if (incomplete) issues.add('文书有缺页或扫描页')
  if (sections.ambiguousOrder) issues.add('存在多个可能的裁判主文')
  if (!order) return { ...detail, state: '待复核', issues: [...issues, '未定位裁判主文'] }
  detail.order = sourceSpan(order)
  const fragments: OperativeFragment[] = []
  detail.fragments = fragments
  const names = new Map<string, Defendant[]>()
  function registerName(name: string, actor: Defendant) {
    const matches = names.get(name) ?? []
    if (!matches.includes(actor)) names.set(name, [...matches, actor])
  }
  function addDefendant(name: string, kind: Defendant['kind'], evidence: SourceSpan) {
    const actor: Defendant = { id: `D${detail.defendants.length + 1}`, kind, outcome: null, evidence: { identity: evidence } }
    detail.defendants.push(actor)
    registerName(name, actor)
    return actor
  }
  const headingEnd = Math.min(15_000, order.start,
    sections.spans.claim?.start ?? order.start, sections.spans.defense?.start ?? order.start,
    sections.spans.facts?.start ?? order.start, sections.spans.reasoning?.start ?? order.start)
  for (const found of normalized.text.slice(0, headingEnd).matchAll(actorInHeading)) {
    const candidate = found[2].replace(/\s+/gu, '')
    const labels = candidate.split(/、(?=(?:被告人)?[\p{Script=Han}×*])/u)
    const afterName = found.index + found[0].length
    for (const label of labels) {
      const name = label.replace(partyPrefix, '')
      const unit = found[1] === '被告单位' || corporateName.test(name)
      if (!plausibleName(name, unit)) continue
      const actor = addDefendant(name, unit ? '单位' : '个人', sourceSpan({ start: found.index, end: afterName }))
      if (labels.length !== 1) continue
      const match = /^\s*\((?:又名|别名|曾用名|绰号)[:：]?([^\n,，()]{1,25})\)/u.exec(normalized.text.slice(afterName, headingEnd))
      const alias = match?.[1].replace(/\s+/gu, '')
      if (alias && plausibleName(alias, unit)) {
        registerName(alias, actor)
        actor.evidence.alias = sourceSpan({ start: afterName, end: afterName + match![0].length })
      }
    }
  }

  type Binding = { actor: Defendant; evidence: SourceSpan; alias?: SourceSpan }
  let current: Binding[] = []
  // Separate penalty continuations of a decision can only modify that decision.
  const openOffense = new Map<string, Offense>()
  const lastSentence = new Map<string, Sentence>()
  let sawCriminalItem = false
  function endItem() {
    current = []
    openOffense.clear()
    lastSentence.clear()
  }

  const orderText = removeRepeatedPageTitles(normalized.text.slice(order.start, order.end), normalized.text.slice(0, headingEnd))
  for (const page of orderText.pages) fragments.push({
    kind: '程序或文书信息', evidence: sourceSpan({ start: order.start + page.start, end: order.start + page.end }),
  })
  for (const item of splitOperativeItems(orderText.text, order.start, names.keys())) {
    const { text: compactText, span } = compact(item.value, item.offset, sourceSpan)
    const begin = operativeNumber.exec(compactText)?.[0].length ?? 0
    if (begin) endItem()
    const body = compactText.slice(begin)
    if (!body) continue
    const classified = classifyOperativeItem(body)
    for (const part of classified.supplements) {
      fragments.push({ kind: part.kind, evidence: span(begin + part.start, begin + part.end) })
    }
    for (const part of classified.unparsed) {
      const reason = '未归类片段可能包含刑事裁判结果'
      issues.add(reason)
      fragments.push({ kind: '未归类', evidence: span(begin + part.start, begin + part.end), reviewReason: reason })
    }
    const itemText = classified.text
    if (!itemText.replace(/[\s,，:：]/gu, '')) {
      if (classified.unparsed.length || classified.supplements.some(part => part.kind !== '刑期或缴纳说明')) endItem()
      continue
    }

    const first = judgmentAction.exec(itemText)
    const reference = isReferencedDecision(itemText.trim())
    if (!first || reference) {
      const reason = reference ? '主文含原裁判引述或撤销事项，效力待核对' :
        mayContainCriminalResult(itemText) ? '未归类片段可能包含刑事裁判结果' : '存在未能识别的主文判项'
      fragments.push({ kind: '未归类', evidence: span(begin, compactText.length), reviewReason: reason })
      issues.add(reason)
      sawCriminalItem ||= reference || mayContainCriminalResult(itemText)
      endItem()
      continue
    }

    const prefix = itemText.slice(0, first.index).trim().replace(/^(?:宣告|并对|对|依法)+/u, '')
      .replace(/(?:各|均|分别|犯有|所犯)$/u, '')
    const evidence = first.index ? span(begin, begin + first.index) : undefined
    const bindings: Binding[] = []
    let unresolved: string | undefined
    if (prefix && evidence) {
      const named = names.get(prefix.replace(partyPrefix, ''))
      const candidates = named ? [prefix] : prefix.split(/[、,，]|(?:以及|与|和|及)(?=被告)/u)
      const prepared = candidates.map(candidate => {
        const label = candidate.replace(partyPrefix, '')
        const registered = names.get(label)
        const unit = candidate.startsWith('被告单位') || corporateName.test(label)
        const allowed = partyPrefix.test(candidate) || partyPrefix.test(prefix)
        return { label, registered, unit, allowed }
      })
      if (prepared.some(candidate => (candidate.registered?.length ?? 0) > 1)) unresolved = '同名被告人归属待核对'
      else if (prepared.some(({ label, registered, unit, allowed }) => !registered && (!allowed || !plausibleName(label, unit)))) {
        unresolved = '被告人与判项对应待核对'
      } else {
        for (const { label, registered, unit } of prepared) {
          const actor = registered?.[0] ?? addDefendant(label, unit ? '单位' : '个人', evidence)
          if (bindings.some(binding => binding.actor === actor)) {
            unresolved = '多人判项重复引用同一被告人'
            break
          }
          bindings.push({ actor, evidence, alias: actor.evidence.alias })
        }
      }
    } else if (current.length) bindings.push(...current)
    else if (!sawCriminalItem && detail.defendants.length === 1) {
      const [actor] = detail.defendants
      bindings.push({ actor, evidence: actor.evidence.identity })
    }
    sawCriminalItem = true

    const from = begin + first.index
    const clause = itemText.slice(first.index)
    const execution = executionAction.exec(clause)
    const executionIndex = execution ? from + execution.index : compactText.length
    const entries: OperativeFragment[] = []
    if (!execution || execution.index > 0) {
      entries.push({ kind: '刑事判项', evidence: span(begin, executionIndex) })
    }
    if (execution) entries.push({ kind: '决定执行刑', evidence: span(execution.index > 0 ? executionIndex : begin, compactText.length) })
    const sameAcquittal = /^无罪(?:[,，\s]|$)/u.test(clause)
    const targetedContinuation = [...clause.matchAll(/[,，]\s*([\p{Script=Han}·×*]{1,12}?)(?=判处|并处|单处|决定执行)/gu)]
      .some(match => !/^(?:各|均|并|另|另行|同时|另予|另行予以|各应|均应|分别|数罪并罚|依法|同时决定)$/u.test(match[1]))
    if (!unresolved && !bindings.length) unresolved = '被告人与判项对应待核对'
    if (!unresolved && bindings.length > 1 && (!sameAcquittal &&
      !/(?:各|均)(?:判处|单处|并处|处以|无罪|免予刑事处罚)/u.test(itemText) ||
      (/分别|其中|另行/u.test(itemText) || targetedContinuation))) {
      unresolved = '共同判项的刑罚分配待核对'
    }
    if (unresolved) {
      issues.add(unresolved)
      for (const entry of entries) entry.reviewReason = unresolved
      fragments.push(...entries)
      endItem()
      continue
    }
    fragments.push(...entries)
    current = bindings
    const declared = execution ? clause.slice(0, execution.index).replace(/[\s,，]+$/u, '') : clause
    const criminal = /^犯/u.test(declared)
    const exempt = /免(?:予|于)刑事处罚/u.test(declared)
    const acquittal = /^(?:(?:被宣告|宣告|系|为))?无罪(?:[,，\s]|$)/u.test(declared)
    const foundCrimes = criminal ? readCrimes(declared, 1, judgment.year) : { crimes: [], next: 0 }
    const parsed = parseSentence(declared.slice(foundCrimes.next), from + foundCrimes.next, span)
    const hasPenalty = parsed.main !== null || parsed.fine !== null || parsed.additional.length > 0 || parsed.unresolved.length > 0
    if (criminal && !foundCrimes.crimes.length) issues.add('罪名未识别')
    if (exempt && !foundCrimes.crimes.length) issues.add('免予刑事处罚的罪名待核对')
    if (foundCrimes.crimes.some(crime => !crime.name && !crime.historical)) issues.add('有罪名未与词典匹配')
    if (foundCrimes.crimes.some(crime => crime.historical)) issues.add('历史罪名适用版本待核对')
    if (foundCrimes.crimes.length > 1 && hasPenalty) issues.add('同一判项的多个罪名与刑罚归属待核对')
    for (const binding of bindings) {
      const { actor } = binding
      const attribution = { defendant: binding.evidence, ...(binding.alias ? { defendantAlias: binding.alias } : {}) }
      let offense: Offense | undefined
      if (criminal || acquittal || exempt || /^有罪/u.test(declared)) {
        lastSentence.delete(actor.id)
        const outcome = acquittal ? '无罪' : exempt ? '免予刑事处罚' : '有罪'
        const results = foundCrimes.crimes.length ? foundCrimes.crimes : [null]
        for (const crime of results) {
          const location = crime ? span(from + crime.start, from + crime.end) : undefined
          offense = { id: `O${detail.offenses.length + 1}`, defendantId: actor.id,
            originalName: location ? normalized.source.slice(location.start, location.end) : null,
            name: crime?.name ?? null, outcome,
            evidence: { ...attribution, outcome: span(from, from + declared.length) } }
          if (location) offense.evidence.name = location
          detail.offenses.push(offense)
          openOffense.set(actor.id, offense)
          if (!actor.outcome) actor.outcome = outcome
          else if (actor.outcome !== outcome) actor.outcome = actor.outcome === '无罪' || outcome === '无罪' ?
            '兼有有罪与无罪' : actor.outcome === '兼有有罪与无罪' ? actor.outcome : '有罪'
          actor.evidence.outcome = offense.evidence.outcome
        }
        if (!hasPenalty && !exempt && !acquittal && !execution && !criminal) issues.add('有罪结论缺少可识别罪名')
      }

      if (hasPenalty) {
        const prior = lastSentence.get(actor.id)
        const owner = offense ?? openOffense.get(actor.id)
        if (prior && !offense && !parsed.main && !parsed.reprieve &&
          (parsed.fine === null || prior.fine === null) && (parsed.probation === null || prior.probation === null) &&
          !parsed.additional.some(penalty => prior.additional.some(earlier => earlier.kind === penalty.kind))) {
          prior.fine ??= parsed.fine
          prior.probation ??= parsed.probation
          prior.additional.push(...parsed.additional)
          prior.unresolved.push(...parsed.unresolved.filter(issue => issue !== '缓刑对应主刑' || (prior.main !== '有期徒刑' && prior.main !== '拘役')))
          Object.assign(prior.evidence, parsed.evidence)
        } else if (prior) issues.add('同一判项存在无法合并的多条刑罚')
        else if (!owner || owner.outcome !== '有罪' || foundCrimes.crimes.length > 1) {
          issues.add('宣告刑与单罪裁判对应待核对')
        } else {
          const sentence: Sentence = { id: `S${detail.sentences.length + 1}`, defendantId: actor.id,
            offenseId: owner.id, scope: '宣告刑', ...parsed, additional: [...parsed.additional], unresolved: [...parsed.unresolved],
            evidence: { ...attribution, ...parsed.evidence } }
          detail.sentences.push(sentence)
          lastSentence.set(actor.id, sentence)
        }
      }
      if (execution) {
        const offset = execution.index + execution[0].length
        const result = parseSentence(clause.slice(offset), from + offset, span)
        if (detail.sentences.some(sentence => sentence.defendantId === actor.id && sentence.scope === '决定执行刑')) {
          issues.add('同一被告人有多项决定执行刑')
        }
        if (!result.main && result.fine === null && !result.additional.length) result.unresolved.push('决定执行刑')
        const sentence: Sentence = { id: `S${detail.sentences.length + 1}`, defendantId: actor.id,
          offenseId: null, scope: '决定执行刑', ...result, evidence: { ...attribution, ...result.evidence } }
        detail.sentences.push(sentence)
        lastSentence.set(actor.id, sentence)
        openOffense.delete(actor.id)
      }
      if (!criminal && !acquittal && !exempt && !execution && !hasPenalty && !/^有罪/u.test(declared)) {
        const reason = '存在未能识别的主文判项'
        issues.add(reason)
        for (const entry of entries) {
          entry.kind = '未归类'
          entry.reviewReason = reason
        }
        endItem()
      }
    }
  }
  fragments.sort((a, b) => a.evidence.start - b.evidence.start)
  if (!detail.offenses.length) issues.add('未提取到单罪裁判')
  if (detail.defendants.some(actor => !actor.outcome)) issues.add('有被告人未找到裁判结论')
  for (const offense of detail.offenses) {
    if (offense.outcome === '有罪' && !detail.sentences.some(sentence => sentence.offenseId === offense.id)) issues.add('有罪判项缺少宣告刑')
  }
  for (const actor of detail.defendants) {
    const convictions = detail.offenses.filter(offense => offense.defendantId === actor.id && offense.outcome === '有罪')
    if (convictions.length > 1 && !detail.sentences.some(sentence => sentence.defendantId === actor.id && sentence.scope === '决定执行刑')) {
      issues.add('多项有罪判项未识别决定执行刑')
    }
  }
  for (const sentence of detail.sentences) {
    const { probation, duration } = sentence
    if (probation && duration && (probation.months < duration.months ||
      (probation.months === duration.months && probation.days < duration.days))) issues.add('缓刑考验期短于主刑待核对')
    for (const issue of sentence.unresolved) issues.add(issue + '待核对')
  }
  return { ...detail, issues: [...issues], state: issues.size ? '待复核' : '通过' }
}

export function fieldState(detail: CriminalDetail, sentence: Sentence, field: 'duration' | 'probation' | 'reprieve' | 'fine') {
  if (sentence[field] !== null) return '已提取'
  if (field === 'duration' && sentence.main && !['有期徒刑', '拘役', '管制'].includes(sentence.main)) return '不适用'
  if (field === 'reprieve' && sentence.main && sentence.main !== '死刑缓期执行') return '不适用'
  return detail.state === '待复核' ? '未能确认' : '无该项'
}
