import type { CriminalDetail, Defendant, Offense, Sentence, SourceSpan } from './criminal-judgment'

function hasSpan(span?: SourceSpan) {
  return !!span && Number.isSafeInteger(span.start) && Number.isSafeInteger(span.end) && span.start >= 0 && span.end > span.start
}

export function sourceView(text: string) {
  const crlf = [...text.matchAll(/\r\n/gu)].map(match => match.index)
  function countBreaks(offset: number, displayed: boolean) {
    let lo = 0, hi = crlf.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (crlf[mid] - (displayed ? mid : 0) < offset) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return {
    text: text.replace(/\r\n?/gu, '\n'),
    toDisplay: (offset: number) => offset - countBreaks(offset, false),
    toSource: (offset: number) => offset + countBreaks(offset, true),
  }
}

export function getOutcomes(detail: CriminalDetail) {
  return detail.defendants.map(actor => {
    const offenses = detail.offenses.filter(item => item.defendantId === actor.id)
    const notGuilty = offenses.some(item => item.outcome === '无罪')
    const guilty = offenses.some(item => item.outcome === '有罪')
    const exempt = offenses.some(item => item.outcome === '免予刑事处罚')
    const outcome: Defendant['outcome'] = notGuilty ? guilty || exempt ? '兼有有罪与无罪' : '无罪' :
      guilty ? '有罪' : exempt ? '免予刑事处罚' : null
    const evidence = { ...actor.evidence }
    // A single offense can support the aggregate. Mixed judgments require their own evidence.
    if (offenses.length === 1 && offenses[0].evidence.outcome) evidence.outcome ??= offenses[0].evidence.outcome
    if (!outcome || new Set(offenses.map(item => item.outcome)).size > 1 && offenses.some(item =>
      item.evidence.outcome?.start === evidence.outcome?.start && item.evidence.outcome?.end === evidence.outcome?.end)) {
      delete evidence.outcome
    }
    return { ...actor, outcome, evidence }
  })
}

export function validateConfirmation(detail: CriminalDetail, original?: CriminalDetail) {
  if (!detail.defendants.length || detail.defendants.some(actor => !actor.outcome || actor.kind === '未确认')) {
    throw new Error('请为每名被告人核对主体类型及至少一条裁判结论。')
  }
  for (const offense of detail.offenses) {
    if (!detail.defendants.some(actor => actor.id === offense.defendantId)) throw new Error(`${offense.id} 缺少对应被告人。`)
    const ref = original?.offenses.find(item => item.id === offense.id)
    if (ref && ref.defendantId !== offense.defendantId && !hasSpan(offense.evidence.defendant)) {
      throw new Error(offense.id + ' 已变更被告人，请绑定新的归属证据。')
    }
    if (offense.outcome !== '无罪' && !offense.name?.trim() && !offense.originalName?.trim()) throw new Error(`${offense.id} 缺少可核实的罪名。`)
    if ((offense.name || offense.originalName) && !hasSpan(offense.evidence.name)) throw new Error(offense.id + ' 的罪名缺少证据，请选中原文并绑定罪名。')
    if (!hasSpan(offense.evidence.outcome)) throw new Error(`请在原文中选择并绑定 ${offense.id} 的裁判结论证据。`)
    const sentences = detail.sentences.filter(sentence => sentence.offenseId === offense.id)
    if (offense.outcome === '有罪' && sentences.length !== 1) throw new Error(`${offense.id} 需要一条宣告刑。`)
    if (offense.outcome !== '有罪' && sentences.length) throw new Error(`${offense.id} 的无罪或免罚结论与宣告刑冲突。`)
  }
  for (const sentence of detail.sentences) {
    if (!detail.defendants.some(actor => actor.id === sentence.defendantId)) throw new Error(sentence.id + ' 缺少对应被告人。')
    const ref = original?.sentences.find(item => item.id === sentence.id)
    if (ref && (ref.defendantId !== sentence.defendantId || ref.offenseId !== sentence.offenseId ||
      ref.scope !== sentence.scope) && !hasSpan(sentence.evidence.defendant)) {
      throw new Error(sentence.id + ' 已变更刑罚归属，请绑定新的归属证据。')
    }
    if (sentence.scope === '决定执行刑' && !detail.offenses.some(offense => offense.defendantId === sentence.defendantId && offense.outcome === '有罪')) {
      throw new Error(sentence.id + ' 未关联有罪裁判，请核对被告人。')
    }
    if (!sentence.main && sentence.fine === null && !sentence.additional.length) throw new Error(`${sentence.id} 的刑罚为空。`)
    if (sentence.scope === '宣告刑' && !detail.offenses.some(offense =>
      offense.id === sentence.offenseId && offense.defendantId === sentence.defendantId)) {
      throw new Error(`${sentence.id} 的单罪裁判与被告人对应不一致。`)
    }
    const timed = sentence.main && ['有期徒刑', '拘役', '管制'].includes(sentence.main)
    if (timed && !sentence.duration) throw new Error(`${sentence.id} 缺少主刑期限。`)
    if (!timed && sentence.duration) throw new Error(`${sentence.id} 的主刑期限与主刑种类不一致。`)
    if (sentence.probation && sentence.main !== '有期徒刑' && sentence.main !== '拘役') {
      throw new Error(`${sentence.id} 的缓刑考验期与主刑种类不一致。`)
    }
    if (sentence.main === '死刑缓期执行' && !sentence.reprieve || sentence.main !== '死刑缓期执行' && sentence.reprieve) {
      throw new Error(`${sentence.id} 的死刑缓期执行期限与主刑种类不一致。`)
    }
    const fields = { main: '主刑', duration: '主刑期限', probation: '缓刑考验期', reprieve: '死刑缓期执行期限', fine: '罚金' }
    for (const field of Object.keys(fields) as (keyof typeof fields)[]) {
      if (sentence[field] !== null && !hasSpan(sentence.evidence[field])) {
        throw new Error(sentence.id + ' 的' + fields[field] + '缺少证据，请选中原文并绑定' + fields[field] + '。')
      }
    }
    if (sentence.additional.some(penalty => !hasSpan(penalty.evidence))) throw new Error(sentence.id + ' 的附加刑缺少证据。')
  }
  for (const actor of detail.defendants) {
    const count = detail.offenses.filter(offense => offense.defendantId === actor.id && offense.outcome === '有罪').length
    const executables = detail.sentences.filter(sentence => sentence.defendantId === actor.id && sentence.scope === '决定执行刑')
    if (executables.length > 1 || (count > 1 && !executables.length)) {
      throw new Error(`${actor.id} 的决定执行刑需要核对。`)
    }
  }
}

// Retain unaffected links and explicit bindings. When an edit is undone, the
// matching original value may recover its original link, even after a draft save.
export function reconcileEvidence(previous: CriminalDetail, draft: CriminalDetail, original: CriminalDetail) {
  const previousOffenses = new Map(previous.offenses.map(item => [item.id, item]))
  const originalOffenses = new Map(original.offenses.map(item => [item.id, item]))
  const previousSentences = new Map(previous.sentences.map(item => [item.id, item]))
  const originalSentences = new Map(original.sentences.map(item => [item.id, item]))
  const affected = new Set<string>()
  function replace(item: Sentence | Offense | Defendant, key: string, source?: SourceSpan) {
    if (source) item.evidence[key] = structuredClone(source)
    else delete item.evidence[key]
  }
  for (const item of draft.offenses) {
    const before = previousOffenses.get(item.id)
    if (!before) { affected.add(item.defendantId); continue }
    previousOffenses.delete(item.id)
    const ref = originalOffenses.get(item.id)
    if (item.defendantId !== before.defendantId) {
      affected.add(before.defendantId)
      affected.add(item.defendantId)
      for (const field of ['defendant', 'defendantAlias']) {
        replace(item, field, ref?.defendantId === item.defendantId ? ref.evidence[field] : undefined)
      }
    }
    if (before.outcome !== item.outcome) {
      affected.add(item.defendantId)
      replace(item, 'outcome', ref?.outcome === item.outcome ? ref.evidence.outcome : undefined)
    }
    if (before.name !== item.name || before.originalName !== item.originalName) {
      replace(item, 'name', ref?.name === item.name && ref.originalName === item.originalName ? ref.evidence.name : undefined)
    }
  }
  for (const removed of previousOffenses.values()) affected.add(removed.defendantId)
  for (const actor of draft.defendants) {
    if (affected.has(actor.id)) delete actor.evidence.outcome
    const before = previous.defendants.find(a => a.id === actor.id)
    if (before && actor.kind !== before.kind) {
      const ref = original.defendants.find(a => a.id === actor.id)
      replace(actor, 'identity', ref?.kind === actor.kind ? ref.evidence.identity : undefined)
    }
  }
  for (const item of draft.sentences) {
    const before = previousSentences.get(item.id)
    if (!before) continue
    const ref = originalSentences.get(item.id)
    const sameOwner = (other: Sentence) => item.defendantId === other.defendantId &&
      item.offenseId === other.offenseId && item.scope === other.scope
    if (!sameOwner(before)) replace(item, 'defendant', ref && sameOwner(ref) ? ref.evidence.defendant : undefined)
    for (const key of ['main', 'duration', 'probation', 'reprieve', 'fine'] as const) {
      const same = (other: Sentence) => {
        const a = item[key], b = other[key]
        return a === b || a && b && typeof a === 'object' && typeof b === 'object' && a.months === b.months && a.days === b.days
      }
      if (!same(before)) replace(item, key, ref && sameOwner(ref) && same(ref) ? ref.evidence[key] : undefined)
    }
  }
}
