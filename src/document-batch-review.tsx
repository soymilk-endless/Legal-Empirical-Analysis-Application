import { TechnicalText } from './technical-text'
import { useMemo, useRef, useState } from 'react'
import { mainPenalties, outcomes, fieldState, type AdditionalPenalty, type CriminalDetail, type Defendant, type Offense,
  type Sentence, type SourceSpan } from './criminal-judgment'
import { documentAnalyzer, documentNumber, type SourceDocument } from './document-batch'
import { documentAccept } from './document-formats'
import { loadBatchSource } from './document-batch-run'
import { currentDetail, rowSourceKey, saveReview, type Batch, type BatchRow, type ReadyRow } from './document-batch-store'
import { sections, type Judgment } from './judgment-rules'
import { errorMessage, Modal } from './ui'
import type { Duration } from './sentencing-numbers'

function nextId(values: { id: string }[], letter: string) {
  const max = values.reduce((value, item) => Math.max(value, Number(item.id.slice(1)) || 0), 0)
  return `${letter}${max + 1}`
}

function sourceView(text: string) {
  const crlf = [...text.matchAll(/\r\n/gu)].map(match => match.index)
  return {
    text: text.replace(/\r\n?/gu, '\n'),
    toDisplay: (offset: number) => offset - crlf.filter(index => index < offset).length,
    toSource: (offset: number) => offset + crlf.filter((index, removed) => index - removed < offset).length,
  }
}

function getOutcomes(detail: CriminalDetail) {
  return detail.defendants.map(actor => {
    const offenses = detail.offenses.filter(item => item.defendantId === actor.id)
    const notGuilty = offenses.some(item => item.outcome === '无罪')
    const guilty = offenses.some(item => item.outcome === '有罪')
    const exempt = offenses.some(item => item.outcome === '免予刑事处罚')
    const outcome: Defendant['outcome'] = notGuilty ? guilty || exempt ? '兼有有罪与无罪' : '无罪' :
      guilty ? '有罪' : exempt ? '免予刑事处罚' : null
    const evidence = offenses.find(item => item.evidence.outcome)?.evidence.outcome
    return { ...actor, outcome, evidence: evidence ? { ...actor.evidence, outcome: evidence } : actor.evidence }
  })
}

function attachReviewEvidence(detail: CriminalDetail) {
  const offenses = detail.offenses.map(offense => {
    const evidence = { ...offense.evidence }
    if ((offense.name || offense.originalName) && evidence.outcome) evidence.name ??= evidence.outcome
    return { ...offense, evidence }
  })
  const defendants = getOutcomes({ ...detail, offenses }).map(actor => ({
    ...actor, evidence: { ...actor.evidence, ...(actor.evidence.identity || !actor.evidence.outcome ? {} : { identity: actor.evidence.outcome }) },
  }))
  const sentences = detail.sentences.map(sentence => {
    const evidence = { ...sentence.evidence }
    const source = offenses.find(offense => offense.id === sentence.offenseId)?.evidence.outcome
    if (source) {
      for (const field of ['main', 'duration', 'probation', 'reprieve', 'fine'] as const) {
        if (sentence[field] !== null) evidence[field] ??= source
      }
    }
    return { ...sentence, evidence }
  })
  return { ...detail, defendants, offenses, sentences }
}

function validateConfirmation(detail: CriminalDetail) {
  if (!detail.defendants.length || detail.defendants.some(actor => !actor.outcome || actor.kind === '未确认')) {
    throw new Error('请为每名被告人核对主体类型及至少一条裁判结论。')
  }
  for (const offense of detail.offenses) {
    if (!detail.defendants.some(actor => actor.id === offense.defendantId)) throw new Error(`${offense.id} 缺少对应被告人。`)
    if (offense.outcome !== '无罪' && !offense.name && !offense.originalName) throw new Error(`${offense.id} 缺少可核实的罪名。`)
    if (!offense.evidence.outcome) throw new Error(`请在原文中选择并绑定 ${offense.id} 的裁判结论证据。`)
    const sentences = detail.sentences.filter(sentence => sentence.offenseId === offense.id)
    if (offense.outcome === '有罪' && sentences.length !== 1) throw new Error(`${offense.id} 需要一条宣告刑。`)
    if (offense.outcome !== '有罪' && sentences.length) throw new Error(`${offense.id} 的无罪或免罚结论与宣告刑冲突。`)
  }
  for (const sentence of detail.sentences) {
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
    if ((['main', 'duration', 'probation', 'reprieve', 'fine'] as const)
      .some(field => sentence[field] !== null && !sentence.evidence[field])) {
      throw new Error(`请在原文中选择并绑定 ${sentence.id} 的刑罚字段证据。`)
    }
  }
  for (const actor of detail.defendants) {
    const count = detail.offenses.filter(offense => offense.defendantId === actor.id && offense.outcome === '有罪').length
    const executables = detail.sentences.filter(sentence => sentence.defendantId === actor.id && sentence.scope === '决定执行刑')
    if (executables.length > 1 || (count > 1 && !executables.length)) {
      throw new Error(`${actor.id} 的决定执行刑需要核对。`)
    }
  }
}

export function DocumentBatchReview({ row, sourceRow, files, onSaved, close }: {
  row: ReadyRow; sourceRow: BatchRow; files: Map<string, File>; onSaved: (batch: Batch, row: ReadyRow) => void; close: () => void
}) {
  const [detail, setDetail] = useState(() => structuredClone(currentDetail(row)))
  const [source, setSource] = useState<SourceDocument>()
  const [masked, setMasked] = useState<Judgment>()
  const [raw, setRaw] = useState(false)
  const [selection, setSelection] = useState<SourceSpan>()
  const [focused, setFocused] = useState<SourceSpan>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const sourceArea = useRef<HTMLTextAreaElement>(null)
  const view = useMemo(() => sourceView(source?.text ?? ''), [source])

  async function withSource(file?: File, show?: 'masked' | 'raw', location?: SourceSpan) {
    setBusy(true)
    setError('')
    try {
      const document = (file ? undefined : source) ?? await loadBatchSource(sourceRow, files,
        file ?? files.get(rowSourceKey(sourceRow)) ?? files.get(rowSourceKey(row)))
      if (file) files.set(rowSourceKey(sourceRow), file)
      setSource(document)
      if (show === 'masked') {
        const analyzer = documentAnalyzer()
        try { setMasked((await analyzer.analyze(document, true)).judgment) } finally { analyzer.close() }
      }
      if (show === 'raw') {
        setRaw(true)
        if (location) {
          setFocused(location)
          requestAnimationFrame(() => {
            const box = sourceArea.current
            if (!box) return
            box.scrollIntoView({ block: 'nearest' })
            box.focus()
            const display = sourceView(document.text)
            box.setSelectionRange(display.toDisplay(location.start), display.toDisplay(location.end))
          })
        }
      }
    } catch (problem) { setError(errorMessage(problem)) }
    finally { setBusy(false) }
  }

  function edit(update: (draft: CriminalDetail) => void) {
    setDetail(previous => {
      const draft = structuredClone(previous)
      update(draft)
      return draft
    })
    setNotice('')
  }

  function captureSelection() {
    const box = sourceArea.current
    if (!box || box.selectionStart === box.selectionEnd) return
    const start = view.toSource(box.selectionStart)
    const end = view.toSource(box.selectionEnd)
    const part = source?.parts.findLast(part => part.start <= start)
    setSelection({ start, end,
      part: part ? { kind: part.kind, number: part.number } : undefined })
  }

  function evidenceButtons(evidence: Record<string, SourceSpan>, entity: string, entries: [string, string][]) {
    return <div className="actions wrap batch-evidence-buttons">
      {entries.map(([field, label]) => <span key={field}>
        {evidence[field] && <button type="button" className="text-button" disabled={busy}
          onClick={() => void withSource(undefined, 'raw', evidence[field])}><TechnicalText text={label} passive />证据</button>}
        {editing && selection && <button type="button" className="text-button"
          onClick={() => edit(draft => {
            const record = [...draft.defendants, ...draft.offenses, ...draft.sentences].find(item => item.id === entity)
            if (record) record.evidence[field] = selection
          })}>绑定<TechnicalText text={label} passive /></button>}
      </span>)}
    </div>
  }

  async function persist(confirm: boolean) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next: CriminalDetail = { ...attachReviewEvidence(detail), state: confirm ? '通过' : '待复核' }
      if (confirm) {
        validateConfirmation(next)
        next.issues = []
        next.sentences = next.sentences.map(sentence => ({ ...sentence, unresolved: [] }))
      }
      const saved = await saveReview(row, next)
      onSaved(saved.batch, saved.row)
      setDetail(next)
      setEditing(false)
      setNotice(confirm ? '已确认，可导出刑罚明细。' : '已保存为待复核。')
    } catch (problem) { setError(errorMessage(problem)) }
    finally { setBusy(false) }
  }

  const draft = detail
  const outcomeOf = (actor: Defendant) => getOutcomes(draft).find(item => item.id === actor.id)?.outcome ?? actor.outcome
  const addDefendant = () => edit(value => value.defendants.push({
    id: nextId(value.defendants, 'D'), kind: '未确认', outcome: null, evidence: {},
  }))
  const addOffense = () => edit(value => value.offenses.push({
    id: nextId(value.offenses, 'O'), defendantId: value.defendants[0]?.id ?? '', originalName: null,
    name: null, outcome: '有罪', evidence: {},
  }))
  const addSentence = () => edit(value => {
    const offense = value.offenses.find(item => item.outcome === '有罪' && !value.sentences.some(sentence => sentence.offenseId === item.id))
    value.sentences.push({ id: nextId(value.sentences, 'S'), defendantId: offense?.defendantId ?? value.defendants[0]?.id ?? '',
      offenseId: offense?.id ?? null, scope: offense ? '宣告刑' : '决定执行刑', main: null, duration: null,
      probation: null, reprieve: null, fine: null, additional: [], unresolved: [], evidence: {} })
  })
  const editOffense = (id: string, values: Partial<Offense>) => edit(value => Object.assign(value.offenses.find(item => item.id === id)!, values))
  const editSentence = (id: string, values: Partial<Sentence>) => edit(value => Object.assign(value.sentences.find(item => item.id === id)!, values))

  return <Modal title={`${documentNumber(row.number)} · 文书复核`} className="batch-review-dialog" close={close}>
    <div className="dialog-body section-stack">
      <div className="actions wrap">
        <input ref={input} type="file" hidden accept={documentAccept()} onChange={event => {
          const file = event.currentTarget.files?.[0]
          if (file) void withSource(file, 'masked')
          event.currentTarget.value = ''
        }} />
        <button type="button" className="button secondary" disabled={busy} onClick={() => input.current?.click()}>重新选择原文件</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void withSource(undefined, 'masked')}>
          <TechnicalText text="查看脱敏段落" passive />
        </button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => raw ? setRaw(false) : void withSource(undefined, 'raw')}>
          {raw ? '收起原文' : '在本机查看原文'}
        </button>
        {draft.order && <button type="button" className="text-button" disabled={busy}
          onClick={() => void withSource(undefined, 'raw', draft.order)}><TechnicalText text="定位裁判主文" passive /></button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {draft.issues.length > 0 && <p className="notice" role="status">{draft.issues.join('、')}</p>}
      {raw && source && <section className="batch-excerpt">
        <h3>原始提取正文</h3>
        {focused && <p>{focused.part?.kind === 'page' ? `PDF 第 ${focused.part.number} 页 · ` :
          focused.part?.kind === 'paragraph' ? `DOCX 第 ${focused.part.number} 段 · ` : ''}
          字符位置 {focused.start}–{focused.end}</p>}
        {focused && <pre className="batch-source-excerpt">{source.text.slice(Math.max(0, focused.start - 50), focused.start)}
          <mark>{source.text.slice(focused.start, Math.min(focused.end, focused.start + 2800))}</mark>
          {source.text.slice(focused.end, focused.end + 50)}</pre>}
        <textarea ref={sourceArea} className="batch-source" aria-label="原始提取正文" rows={8} readOnly
          value={view.text} onSelect={captureSelection} />
        {editing && <p>{selection ? `已选字符 ${selection.start}–${selection.end}` : '选中文本后，可为字段绑定证据。'}</p>}
      </section>}
      {!!draft.fragments?.length && <details className="batch-excerpt">
        <summary><TechnicalText text="主文片段（" passive />{draft.fragments.length}）</summary>
        <ul className="operative-fragment-list">
          {draft.fragments.map((fragment, index) => <li key={index}>
            <button type="button" className="text-button" disabled={busy}
              onClick={() => void withSource(undefined, 'raw', fragment.evidence)}><TechnicalText text={fragment.kind} passive /></button>
            {fragment.reviewReason && <span className="muted"><TechnicalText text={fragment.reviewReason} /></span>}
          </li>)}
        </ul>
      </details>}
      {draft.state !== '范围外' && <>
        <div className="actions wrap">
          <strong>{row.manual && draft.state === '通过' ? '人工确认' : draft.state}</strong>
          {row.manual && <span className="muted">自动提取保留在复核记录中</span>}
          {!editing && <button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(true)}>校订明细</button>}
        </div>
        <section className="batch-excerpt">
          <h3><TechnicalText text="被告人" /></h3>
          {draft.defendants.map(actor => <div className="batch-review-entry" key={actor.id}>
            <strong>{actor.id} · {outcomeOf(actor) ?? '裁判结论待核对'}</strong>
            {editing ? <label className="batch-select">主体类型<select value={actor.kind} onChange={event => {
              const kind = event.target.value as Defendant['kind']
              edit(value => { value.defendants.find(item => item.id === actor.id)!.kind = kind })
            }}><option>未确认</option><option>个人</option><option>单位</option></select></label> : <p>{actor.kind}</p>}
            {editing && <button type="button" className="text-button" disabled={draft.offenses.some(offense => offense.defendantId === actor.id) ||
              draft.sentences.some(sentence => sentence.defendantId === actor.id)}
              onClick={() => edit(value => { value.defendants = value.defendants.filter(item => item.id !== actor.id) })}><TechnicalText text="移除此被告人" passive /></button>}
            {evidenceButtons(actor.evidence, actor.id, [['identity', '主体'], ['alias', '别名'], ['outcome', '裁判结论']])}
          </div>)}
          {editing && <button type="button" className="text-button" onClick={addDefendant}><TechnicalText text="添加被告人" passive /></button>}
        </section>
        <section className="batch-excerpt">
          <h3><TechnicalText text="单罪裁判" /></h3>
          {draft.offenses.map(offense => <div className="batch-review-entry" key={offense.id}>
            <strong>{offense.id} · {offense.defendantId || '被告人待核对'}</strong>
            {editing ? <div className="batch-edit-grid">
              <label><TechnicalText text="被告人" passive /><select value={offense.defendantId} onChange={event => editOffense(offense.id, { defendantId: event.target.value })}>
                <option value="">请选择</option>{draft.defendants.map(actor => <option key={actor.id}>{actor.id}</option>)}
              </select></label>
              <label><TechnicalText text="裁判结论" passive /><select data-tip-options value={offense.outcome} onChange={event => editOffense(offense.id, { outcome: event.target.value as Offense['outcome'] })}>
                {outcomes.map(outcome => <option key={outcome}>{outcome}</option>)}
              </select></label>
              <label><TechnicalText text="原载罪名" passive /><input value={offense.originalName ?? ''} maxLength={70}
                onChange={event => editOffense(offense.id, { originalName: event.target.value || null })} /></label>
              <label><TechnicalText text="标准罪名" passive /><input value={offense.name ?? ''} maxLength={70}
                onChange={event => editOffense(offense.id, { name: event.target.value || null })} /></label>
              <button type="button" className="text-button" disabled={draft.sentences.some(sentence => sentence.offenseId === offense.id)}
                onClick={() => edit(value => { value.offenses = value.offenses.filter(item => item.id !== offense.id) })}>移除此裁判</button>
            </div> : <p>{offense.name ?? offense.originalName ?? '未列罪名'} · {offense.outcome}</p>}
            {evidenceButtons(offense.evidence, offense.id, [['defendant', '被告人归属'], ['defendantAlias', '归属别名'], ['name', '罪名'], ['outcome', '裁判结论']])}
          </div>)}
          {editing && <button type="button" className="text-button" onClick={addOffense}><TechnicalText text="添加单罪裁判" passive /></button>}
        </section>
        <section className="batch-excerpt">
          <h3>刑罚</h3>
          {draft.sentences.map(sentence => <div className="batch-review-entry" key={sentence.id}>
            <strong>{sentence.id} · {sentence.defendantId || '被告人待核对'} · <TechnicalText text={sentence.scope} />{sentence.offenseId ? ` · ${sentence.offenseId}` : ''}</strong>
            {editing ? <>
              <div className="batch-edit-grid">
                <label><TechnicalText text="刑罚归属" passive /><select data-tip-options value={sentence.scope} onChange={event => editSentence(sentence.id, {
                  scope: event.target.value as Sentence['scope'], offenseId: null,
                })}><option>宣告刑</option><option>决定执行刑</option></select></label>
                {sentence.scope === '宣告刑' ? <label><TechnicalText text="单罪裁判" passive /><select value={sentence.offenseId ?? ''} onChange={event => {
                  const offense = draft.offenses.find(item => item.id === event.target.value)
                  editSentence(sentence.id, { offenseId: offense?.id ?? null, defendantId: offense?.defendantId ?? '' })
                }}><option value="">请选择</option>{draft.offenses.map(item => <option key={item.id} value={item.id}>
                  {item.id} · {item.defendantId} · {item.name ?? item.originalName ?? item.outcome}</option>)}</select></label> :
                  <label><TechnicalText text="被告人" passive /><select value={sentence.defendantId} onChange={event => editSentence(sentence.id, { defendantId: event.target.value })}>
                    <option value="">请选择</option>{draft.defendants.map(actor => <option key={actor.id}>{actor.id}</option>)}</select></label>}
                <label><TechnicalText text="主刑" passive /><select data-tip-options value={sentence.main ?? ''} onChange={event => editSentence(sentence.id, {
                  main: event.target.value ? event.target.value as Sentence['main'] : null,
                })}><option value="">无主刑或待核对</option>{mainPenalties.map(item => <option key={item}>{item}</option>)}</select></label>
                <label><TechnicalText text="罚金（元）" passive /><input type="number" min="0" step="0.01" value={sentence.fine ?? ''}
                  onChange={event => editSentence(sentence.id, { fine: nonnegative(event.target.valueAsNumber) })} /></label>
                <DurationInput label="主刑期限" value={sentence.duration} change={duration => editSentence(sentence.id, { duration })} />
                <DurationInput label="缓刑考验期" value={sentence.probation} change={probation => editSentence(sentence.id, { probation })} />
                <DurationInput label="死刑缓期执行期限" value={sentence.reprieve} change={reprieve => editSentence(sentence.id, { reprieve })} />
              </div>
              <button type="button" className="text-button" onClick={() => edit(value => {
                value.sentences = value.sentences.filter(item => item.id !== sentence.id)
              })}>移除此刑罚</button>
            </> : <p><TechnicalText text={sentence.main ?? '无主刑或待核对'} />{formatDuration(sentence.duration)}
              {sentence.probation && <TechnicalText text={` · 缓刑 ${formatDuration(sentence.probation)}`} />}
              {sentence.reprieve && <TechnicalText text={` · 缓期执行 ${formatDuration(sentence.reprieve)}`} />}
              <TechnicalText text={sentence.fine === null ? ` · 罚金${fieldState(draft, sentence, 'fine')}` : ` · 罚金 ${sentence.fine} 元`} /></p>}
            {sentence.additional.map((penalty, index) => <div className="batch-edit-grid" key={index}>
              <span>{penalty.kind}{penalty.lifelong ? ' · 终身' : formatDuration(penalty.duration)}{penalty.extent ? ` · ${penalty.extent}` : ''}
                {penalty.amount === undefined ? '' : ` · ${penalty.amount} 元`}</span>
              <button type="button" className="text-button" disabled={busy} onClick={() => void withSource(undefined, 'raw', penalty.evidence)}><TechnicalText text="附加刑证据" passive /></button>
              {editing && <button type="button" className="text-button" onClick={() => editSentence(sentence.id, {
                additional: sentence.additional.filter((_, other) => index !== other),
              })}><TechnicalText text="移除附加刑" passive /></button>}
            </div>)}
            {editing && selection && <AdditionalInput selection={selection} add={penalty =>
              editSentence(sentence.id, { additional: [...sentence.additional, penalty] })} />}
            {evidenceButtons(sentence.evidence, sentence.id, [['defendant', '刑罚归属'], ['main', '主刑'], ['duration', '主刑期限'], ['probation', '缓刑考验期'],
              ['reprieve', '死刑缓期执行期限'], ['fine', '罚金']])}
          </div>)}
          {editing && <button type="button" className="text-button" onClick={addSentence}>添加刑罚</button>}
        </section>
      </>}
      {row.manual && <details className="batch-excerpt"><summary>查看自动提取记录</summary>
        <p>{row.analysis.criminal.issues.join('、') || '自动提取通过'}</p>
        <pre className="batch-source-excerpt">{JSON.stringify(row.analysis.criminal, null, 2)}</pre>
      </details>}
      {masked && <details className="batch-excerpt" open><summary><TechnicalText text="规则脱敏段落" passive /></summary>
        <p>已替换 {masked.redactions} 处内容。请核对同名当事人、未标注的姓名和住址。</p>
        {sections.map(section => <section className="batch-review-entry" key={section.id}>
          <h3>{section.label}</h3><p>{masked.sections[section.id] || '未提取'}</p>
        </section>)}
        <details><summary><TechnicalText text="查看规则脱敏全文" passive /></summary><p>{masked.text}</p></details>
      </details>}
    </div>
    <footer className="dialog-actions wrap">
      {editing && <button type="button" className="button secondary" disabled={busy} onClick={() => void persist(false)}>保存待复核</button>}
      {editing && <button type="button" className="button primary" disabled={busy} onClick={() => void persist(true)}>确认明细</button>}
      <button type="button" className="button secondary" disabled={busy} onClick={close}>关闭</button>
    </footer>
  </Modal>
}

const nonnegative = (value: number) => Number.isFinite(value) && value >= 0 ? value : null
const formatDuration = (value?: Duration | null) => value ? ` ${value.months} 个月${value.days ? ` ${value.days} 天` : ''}` : ''

function DurationInput({ label, value, change }: { label: string; value?: Duration | null; change: (value: Duration | null) => void }) {
  const update = (field: keyof Duration, number: number) => {
    const next = { months: value?.months ?? 0, days: value?.days ?? 0, [field]: Number.isSafeInteger(number) && number > 0 ? number : 0 }
    change(next.months || next.days ? next : null)
  }
  return <fieldset className="batch-duration">
    <legend><TechnicalText text={label} /></legend>
    <label>月<input type="number" min="0" step="1" value={value?.months ?? ''} onChange={event => update('months', event.target.valueAsNumber)} /></label>
    <label>天<input type="number" min="0" step="1" value={value?.days ?? ''} onChange={event => update('days', event.target.valueAsNumber)} /></label>
  </fieldset>
}

function AdditionalInput({ selection, add }: { selection: SourceSpan; add: (penalty: AdditionalPenalty) => void }) {
  const [kind, setKind] = useState<AdditionalPenalty['kind']>('剥夺政治权利')
  const [duration, setDuration] = useState<Duration | null>(null)
  const [lifelong, setLifelong] = useState(false)
  const [extent, setExtent] = useState<AdditionalPenalty['extent']>()
  const [amount, setAmount] = useState<number | null>(null)
  return <div className="batch-edit-grid">
    <label><TechnicalText text="附加刑" passive /><select value={kind} onChange={event => setKind(event.target.value as AdditionalPenalty['kind'])}>
      <option>剥夺政治权利</option><option>没收财产</option><option>驱逐出境</option>
    </select></label>
    {kind === '剥夺政治权利' && <>
      <label><input type="checkbox" checked={lifelong} onChange={event => setLifelong(event.target.checked)} />终身</label>
      {!lifelong && <DurationInput label="剥夺期限" value={duration} change={setDuration} />}
    </>}
    {kind === '没收财产' && <>
      <label>范围<select value={extent ?? ''} onChange={event => setExtent((event.target.value || undefined) as AdditionalPenalty['extent'])}>
        <option value="">选择范围</option><option>部分</option><option>全部</option>
      </select></label>
      <label>没收金额（元）<input type="number" min="0" step="0.01" value={amount ?? ''} onChange={event => setAmount(nonnegative(event.target.valueAsNumber))} /></label>
    </>}
    <button type="button" className="text-button" disabled={kind === '剥夺政治权利' && !lifelong && !duration ||
      kind === '没收财产' && !extent && amount === null} onClick={() => add({
      kind, evidence: selection, ...(kind === '剥夺政治权利' ? { lifelong, duration: lifelong ? undefined : duration ?? undefined } :
        kind === '没收财产' ? { extent, amount: amount ?? undefined } : {}),
    })}><TechnicalText text="按所选证据添加附加刑" passive /></button>
  </div>
}
