import { getOutcomes, reconcileEvidence, sourceView, validateConfirmation } from './document-review'
import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { useEffect, useMemo, useRef, useState } from 'react'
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

export function DocumentBatchReview({ row, sourceRow, files, onSaved, close }: {
  row: ReadyRow; sourceRow: BatchRow; files: Map<string, File>; onSaved: (batch: Batch, row: ReadyRow) => void; close: () => void
}) {
  const t = useTranslation()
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
  const [dirty, setDirty] = useState(false)
  const [leaving, setLeaving] = useState(false)
  function requestClose() {
    if (busy) return
    if (dirty) setLeaving(true)
    else close()
  }
  const input = useRef<HTMLInputElement>(null)
  const sourceArea = useRef<HTMLTextAreaElement>(null)
  const view = useMemo(() => sourceView(source?.text ?? ''), [source])

  async function withSource(file?: File, show?: 'masked' | 'raw', location?: SourceSpan) {
    setBusy(true)
    setError('')
    try {
      const document = (file ? undefined : source) ?? await loadBatchSource(sourceRow, files,
        file ?? files.get(rowSourceKey(sourceRow)) ?? files.get(rowSourceKey(row)))
      if (file) {
        files.set(rowSourceKey(sourceRow), file)
        setSelection(undefined)
        setFocused(undefined)
        setMasked(undefined)
      }
      setSource(document)
      if (show === 'masked') {
        const analyzer = documentAnalyzer()
        try { setMasked((await analyzer.analyze(document, true)).judgment) } finally { analyzer.close() }
      }
      if (show === 'raw') {
        setRaw(true)
        if (location) {
          setFocused(location)
          setSelection(location)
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
    setDirty(true)
    setError('')
    setDetail(previous => {
      const draft = structuredClone(previous)
      update(draft)
      reconcileEvidence(previous, draft, row.analysis.criminal)
      return draft
    })
    setNotice('')
  }

  function captureSelection() {
    const box = sourceArea.current
    if (!box || !view.text.slice(box.selectionStart, box.selectionEnd).trim()) {
      setSelection(undefined)
      return
    }
    const start = view.toSource(box.selectionStart)
    const end = view.toSource(box.selectionEnd)
    const part = source?.parts.findLast(part => part.start <= start)
    setSelection(previous => previous?.start === start && previous.end === end ? previous : { start, end,
      part: part ? { kind: part.kind, number: part.number } : undefined })
  }

  useEffect(() => {
    const box = sourceArea.current
    if (!box || !raw || !source) return
    // Native select also fires for programmatic ranges and assistive technologies.
    box.addEventListener('select', captureSelection)
    box.addEventListener('selectionchange', captureSelection)
    return () => {
      box.removeEventListener('select', captureSelection)
      box.removeEventListener('selectionchange', captureSelection)
    }
  }, [raw, source, view])

  function evidenceButtons(evidence: Record<string, SourceSpan>, entity: string, entries: [string, string][]) {
    return <div className="actions wrap batch-evidence-buttons">
      {entries.map(([field, label]) => <span key={field}>
        {evidence[field] && <button type="button" className="text-button" disabled={busy}
          onClick={() => void withSource(undefined, 'raw', evidence[field])}><span><TechnicalText text={label} passive />{t('证据')}</span></button>}
        {editing && selection && <button type="button" className="text-button" aria-label={t('绑定{field}', { field: t(label) })}
          onClick={() => {
            edit(draft => {
              const record = [...draft.defendants, ...draft.offenses, ...draft.sentences].find(item => item.id === entity)
              if (record) record.evidence[field] = selection
            })
            setNotice(t('已绑定 {id} 的{field}证据，字符位置 {start}–{end}。', {
              id: entity, field: t(label), start: selection.start, end: selection.end,
            }))
          }}><span>{t('绑定')}<TechnicalText text={label} passive /></span></button>}
      </span>)}
    </div>
  }

  async function persist(confirm: boolean) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next: CriminalDetail = { ...detail, defendants: getOutcomes(detail), state: confirm ? '通过' : '待复核' }
      if (confirm) {
        validateConfirmation(next, row.analysis.criminal)
        next.issues = []
        next.sentences = next.sentences.map(sentence => ({ ...sentence, unresolved: [] }))
      }
      const saved = await saveReview(row, next)
      onSaved(saved.batch, saved.row)
      setDetail(next)
      setEditing(false)
      setDirty(false)
      setSelection(undefined)
      setNotice(confirm ? '已确认，可导出刑罚明细。' : '已保存为待复核。')
    } catch (problem) { setError(errorMessage(problem)) }
    finally { setBusy(false) }
  }

  const draft = detail
  const displayedActors = useMemo(() => getOutcomes(detail), [detail])
  const addDefendant = () => edit(value => value.defendants.push({
    id: nextId([...value.defendants, ...row.analysis.criminal.defendants], 'D'), kind: '未确认', outcome: null, evidence: {},
  }))
  const addOffense = () => edit(value => value.offenses.push({
    id: nextId([...value.offenses, ...row.analysis.criminal.offenses], 'O'), defendantId: value.defendants[0]?.id ?? '', originalName: null,
    name: null, outcome: '有罪', evidence: {},
  }))
  const addSentence = () => edit(value => {
    const offense = value.offenses.find(item => item.outcome === '有罪' && !value.sentences.some(sentence => sentence.offenseId === item.id))
    value.sentences.push({ id: nextId([...value.sentences, ...row.analysis.criminal.sentences], 'S'), defendantId: offense?.defendantId ?? value.defendants[0]?.id ?? '',
      offenseId: offense?.id ?? null, scope: offense ? '宣告刑' : '决定执行刑', main: null, duration: null,
      probation: null, reprieve: null, fine: null, additional: [], unresolved: [], evidence: {} })
  })
  const editOffense = (id: string, values: Partial<Offense>) => edit(value => Object.assign(value.offenses.find(item => item.id === id)!, values))
  const editSentence = (id: string, values: Partial<Sentence>) => edit(value => Object.assign(value.sentences.find(item => item.id === id)!, values))

  return <Modal title={`${documentNumber(row.number)} · 文书复核`} className="batch-review-dialog" close={requestClose} closeDisabled={busy}>
    <div className="dialog-body section-stack">
      <div className="actions wrap">
        <input ref={input} type="file" hidden accept={documentAccept()} onChange={event => {
          const file = event.currentTarget.files?.[0]
          if (file) void withSource(file, 'masked')
          event.currentTarget.value = ''
        }} />
        <button type="button" className="button secondary" disabled={busy} onClick={() => input.current?.click()}>{t('重新选择原文件')}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void withSource(undefined, 'masked')}>
          <TechnicalText text={t('查看脱敏段落')} passive />
        </button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => {
          if (!raw) void withSource(undefined, 'raw')
          else { setRaw(false); setFocused(undefined); setSelection(undefined) }
        }}>
          {raw ? t('收起原文') : t('在本机查看原文')}
        </button>
        {draft.order && <button type="button" className="text-button" disabled={busy}
          onClick={() => void withSource(undefined, 'raw', draft.order)}><TechnicalText text={t('定位裁判主文')} passive /></button>}
      </div>
      {editing && <p className="notice">{t('修改后请核对字段证据。若缺少依据，可在原文中选中对应片段并绑定，或先保存为待复核。')}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {draft.issues.length > 0 && <p className="notice" role="status">{draft.issues.join('、')}</p>}
      {raw && source && <section className="batch-excerpt">
        <h3>{t('原始提取正文')}</h3>
        {focused && <p>{focused.part?.kind === 'page' ? `PDF 第 ${focused.part.number} 页 · ` :
          focused.part?.kind === 'paragraph' ? `DOCX 第 ${focused.part.number} 段 · ` : ''}
          {t('字符位置')} {focused.start}–{focused.end}</p>}
        {focused && <pre className="batch-source-excerpt">{source.text.slice(Math.max(0, focused.start - 50), focused.start)}
          <mark>{source.text.slice(focused.start, Math.min(focused.end, focused.start + 2800))}</mark>
          {source.text.slice(focused.end, focused.end + 50)}</pre>}
        <textarea ref={sourceArea} className="batch-source" aria-label={t('原始提取正文')} rows={8} readOnly
          value={view.text} onKeyUp={captureSelection} onPointerUp={captureSelection} />
        {editing && <p>{selection ? `已选字符 ${selection.start}–${selection.end}` : t('选中文本后，可为字段绑定证据。')}</p>}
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
          <strong>{row.manual && draft.state === '通过' ? t('人工确认') : draft.state}</strong>
          {row.manual && <span className="muted">{t('自动提取保留在复核记录中')}</span>}
          {!editing && <button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(true)}>{t('校订明细')}</button>}
        </div>
        <section className="batch-excerpt">
          <h3><TechnicalText text={t('被告人')} /></h3>
          {displayedActors.map(actor => <div className="batch-review-entry" key={actor.id}>
            <strong>{actor.id} · {actor.outcome ?? t('裁判结论待核对')}</strong>
            {editing ? <label className="batch-select">{t('主体类型')}<select value={actor.kind} onChange={event => {
              const kind = event.target.value as Defendant['kind']
              edit(value => { value.defendants.find(item => item.id === actor.id)!.kind = kind })
            }}><option value={"未确认"}>{t('未确认')}</option><option value={"个人"}>{t('个人')}</option><option value={"单位"}>{t('单位')}</option></select></label> : <p>{actor.kind}</p>}
            {editing && <button type="button" className="text-button" disabled={draft.offenses.some(offense => offense.defendantId === actor.id) ||
              draft.sentences.some(sentence => sentence.defendantId === actor.id)}
              onClick={() => edit(value => { value.defendants = value.defendants.filter(item => item.id !== actor.id) })}><TechnicalText text={t('移除此被告人')} passive /></button>}
            {evidenceButtons(actor.evidence, actor.id, [['identity', '主体'], ['alias', '别名'], ['outcome', '裁判结论']])}
          </div>)}
          {editing && <button type="button" className="text-button" onClick={addDefendant}><TechnicalText text={t('添加被告人')} passive /></button>}
        </section>
        <section className="batch-excerpt">
          <h3><TechnicalText text={t('单罪裁判')} /></h3>
          {draft.offenses.map(offense => <div className="batch-review-entry" key={offense.id}>
            <strong>{offense.id} · {offense.defendantId || t('被告人待核对')}</strong>
            {editing ? <div className="batch-edit-grid">
              <label><TechnicalText text={t('被告人')} passive /><select value={offense.defendantId} onChange={event => editOffense(offense.id, { defendantId: event.target.value })}>
                <option value="">{t('请选择')}</option>{draft.defendants.map(actor => <option key={actor.id}>{actor.id}</option>)}
              </select></label>
              <label><TechnicalText text={t('裁判结论')} passive /><select data-tip-options value={offense.outcome} onChange={event => editOffense(offense.id, { outcome: event.target.value as Offense['outcome'] })}>
                {outcomes.map(outcome => <option key={outcome}>{outcome}</option>)}
              </select></label>
              <label><TechnicalText text={t('原载罪名')} passive /><input value={offense.originalName ?? ''} maxLength={70}
                onChange={event => editOffense(offense.id, { originalName: event.target.value || null })} /></label>
              <label><TechnicalText text={t('标准罪名')} passive /><input value={offense.name ?? ''} maxLength={70}
                onChange={event => editOffense(offense.id, { name: event.target.value || null })} /></label>
              <button type="button" className="text-button" disabled={draft.sentences.some(sentence => sentence.offenseId === offense.id)}
                onClick={() => edit(value => { value.offenses = value.offenses.filter(item => item.id !== offense.id) })}>{t('移除此裁判')}</button>
            </div> : <p>{offense.name ?? offense.originalName ?? t('未列罪名')} · {offense.outcome}</p>}
            {evidenceButtons(offense.evidence, offense.id, [['defendant', '被告人归属'], ['defendantAlias', '归属别名'], ['name', '罪名'], ['outcome', '裁判结论']])}
          </div>)}
          {editing && <button type="button" className="text-button" onClick={addOffense}><TechnicalText text={t('添加单罪裁判')} passive /></button>}
        </section>
        <section className="batch-excerpt">
          <h3>{t('刑罚')}</h3>
          {draft.sentences.map(sentence => <div className="batch-review-entry" key={sentence.id}>
            <strong>{sentence.id} · {sentence.defendantId || t('被告人待核对')} · <TechnicalText text={sentence.scope} />{sentence.offenseId ? ` · ${sentence.offenseId}` : ''}</strong>
            {editing ? <>
              <div className="batch-edit-grid">
                <label><TechnicalText text={t('刑罚归属')} passive /><select data-tip-options value={sentence.scope} onChange={event => editSentence(sentence.id, {
                  scope: event.target.value as Sentence['scope'], offenseId: null,
                })}><option value={"宣告刑"}>{t('宣告刑')}</option><option value={"决定执行刑"}>{t('决定执行刑')}</option></select></label>
                {sentence.scope === '宣告刑' ? <label><TechnicalText text={t('单罪裁判')} passive /><select value={sentence.offenseId ?? ''} onChange={event => {
                  const offense = draft.offenses.find(item => item.id === event.target.value)
                  editSentence(sentence.id, { offenseId: offense?.id ?? null, defendantId: offense?.defendantId ?? '' })
                }}><option value="">{t('请选择')}</option>{draft.offenses.map(item => <option key={item.id} value={item.id}>
                  {item.id} · {item.defendantId} · {item.name ?? item.originalName ?? item.outcome}</option>)}</select></label> :
                  <label><TechnicalText text={t('被告人')} passive /><select value={sentence.defendantId} onChange={event => editSentence(sentence.id, { defendantId: event.target.value })}>
                    <option value="">{t('请选择')}</option>{draft.defendants.map(actor => <option key={actor.id}>{actor.id}</option>)}</select></label>}
                <label><TechnicalText text={t('主刑')} passive /><select data-tip-options value={sentence.main ?? ''} onChange={event => editSentence(sentence.id, {
                  main: event.target.value ? event.target.value as Sentence['main'] : null,
                })}><option value="">{t('无主刑或待核对')}</option>{mainPenalties.map(item => <option key={item}>{item}</option>)}</select></label>
                <label><TechnicalText text={t('罚金（元）')} passive /><input type="number" min="0" step="0.01" value={sentence.fine ?? ''}
                  onChange={event => editSentence(sentence.id, { fine: nonnegative(event.target.valueAsNumber) })} /></label>
                <DurationInput label={t('主刑期限')} value={sentence.duration} change={duration => editSentence(sentence.id, { duration })} />
                <DurationInput label={t('缓刑考验期')} value={sentence.probation} change={probation => editSentence(sentence.id, { probation })} />
                <DurationInput label={t('死刑缓期执行期限')} value={sentence.reprieve} change={reprieve => editSentence(sentence.id, { reprieve })} />
              </div>
              <button type="button" className="text-button" onClick={() => edit(value => {
                value.sentences = value.sentences.filter(item => item.id !== sentence.id)
              })}>{t('移除此刑罚')}</button>
            </> : <p><TechnicalText text={sentence.main ?? t('无主刑或待核对')} />{formatDuration(sentence.duration)}
              {sentence.probation && <TechnicalText text={` · 缓刑 ${formatDuration(sentence.probation)}`} />}
              {sentence.reprieve && <TechnicalText text={` · 缓期执行 ${formatDuration(sentence.reprieve)}`} />}
              <TechnicalText text={sentence.fine === null ? ` · 罚金${fieldState(draft, sentence, 'fine')}` : ` · 罚金 ${sentence.fine} 元`} /></p>}
            {sentence.additional.map((penalty, index) => <div className="batch-edit-grid" key={index}>
              <span>{penalty.kind}{penalty.lifelong ? ' · 终身' : formatDuration(penalty.duration)}{penalty.extent ? ` · ${penalty.extent}` : ''}
                {penalty.amount === undefined ? '' : ` · ${penalty.amount} 元`}</span>
              <button type="button" className="text-button" disabled={busy} onClick={() => void withSource(undefined, 'raw', penalty.evidence)}><TechnicalText text={t('附加刑证据')} passive /></button>
              {editing && <button type="button" className="text-button" onClick={() => editSentence(sentence.id, {
                additional: sentence.additional.filter((_, other) => index !== other),
              })}><TechnicalText text={t('移除附加刑')} passive /></button>}
            </div>)}
            {editing && selection && <AdditionalInput selection={selection} add={penalty =>
              editSentence(sentence.id, { additional: [...sentence.additional, penalty] })} />}
            {evidenceButtons(sentence.evidence, sentence.id, [['defendant', '刑罚归属'], ['main', '主刑'], ['duration', '主刑期限'], ['probation', '缓刑考验期'],
              ['reprieve', '死刑缓期执行期限'], ['fine', '罚金']])}
          </div>)}
          {editing && <button type="button" className="text-button" onClick={addSentence}>{t('添加刑罚')}</button>}
        </section>
      </>}
      {row.manual && <details className="batch-excerpt"><summary>{t('查看自动提取记录')}</summary>
        <p>{row.analysis.criminal.issues.join('、') || t('自动提取通过')}</p>
        <pre className="batch-source-excerpt">{JSON.stringify(row.analysis.criminal, null, 2)}</pre>
      </details>}
      {masked && <details className="batch-excerpt" open><summary><TechnicalText text={t('规则脱敏段落')} passive /></summary>
        <p>已替换 {masked.redactions} 处内容。请核对同名当事人、未标注的姓名和住址。</p>
        {sections.map(section => <section className="batch-review-entry" key={section.id}>
          <h3>{section.label}</h3><p>{masked.sections[section.id] || t('未提取')}</p>
        </section>)}
        <details><summary><TechnicalText text={t('查看规则脱敏全文')} passive /></summary><p>{masked.text}</p></details>
      </details>}
    </div>
    <footer className="dialog-actions wrap">
      {error && <p className="error" role="alert">{t(error)}</p>}
      {editing && <button type="button" className="button secondary" disabled={busy} onClick={() => void persist(false)}>{t('保存待复核')}</button>}
      {editing && <button type="button" className="button primary" disabled={busy} onClick={() => void persist(true)}>{t('确认明细')}</button>}
      <button type="button" className="button secondary" disabled={busy} onClick={requestClose}>{t('关闭')}</button>
    </footer>
    {leaving && <Modal title={t('校订尚未保存')} close={() => setLeaving(false)}>
      <p className="dialog-body">{t('离开后将丢失当前校订。要保留进度，可继续校订并保存待复核。')}</p>
      <footer className="dialog-actions">
        <button className="button secondary" onClick={() => setLeaving(false)}>{t('继续校订')}</button>
        <button className="button danger" onClick={close}>{t('放弃校订')}</button>
      </footer>
    </Modal>}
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
  const t = useTranslation()
  const [kind, setKind] = useState<AdditionalPenalty['kind']>('剥夺政治权利')
  const [duration, setDuration] = useState<Duration | null>(null)
  const [lifelong, setLifelong] = useState(false)
  const [extent, setExtent] = useState<AdditionalPenalty['extent']>()
  const [amount, setAmount] = useState<number | null>(null)
  return <div className="batch-edit-grid">
    <label><TechnicalText text={t('附加刑')} passive /><select value={kind} onChange={event => setKind(event.target.value as AdditionalPenalty['kind'])}>
      <option value={"剥夺政治权利"}>{t('剥夺政治权利')}</option><option value={"没收财产"}>{t('没收财产')}</option><option value={"驱逐出境"}>{t('驱逐出境')}</option>
    </select></label>
    {kind === '剥夺政治权利' && <>
      <label><input type="checkbox" checked={lifelong} onChange={event => setLifelong(event.target.checked)} />{t('终身')}</label>
      {!lifelong && <DurationInput label={t('剥夺期限')} value={duration} change={setDuration} />}
    </>}
    {kind === '没收财产' && <>
      <label>{t('范围')}<select value={extent ?? ''} onChange={event => setExtent((event.target.value || undefined) as AdditionalPenalty['extent'])}>
        <option value="">{t('选择范围')}</option><option value={"部分"}>{t('部分')}</option><option value={"全部"}>{t('全部')}</option>
      </select></label>
      <label>{t('没收金额（元）')}<input type="number" min="0" step="0.01" value={amount ?? ''} onChange={event => setAmount(nonnegative(event.target.valueAsNumber))} /></label>
    </>}
    <button type="button" className="text-button" disabled={kind === '剥夺政治权利' && !lifelong && !duration ||
      kind === '没收财产' && !extent && amount === null} onClick={() => add({
      kind, evidence: selection, ...(kind === '剥夺政治权利' ? { lifelong, duration: lifelong ? undefined : duration ?? undefined } :
        kind === '没收财产' ? { extent, amount: amount ?? undefined } : {}),
    })}><TechnicalText text={t('按所选证据添加附加刑')} passive /></button>
  </div>
}
