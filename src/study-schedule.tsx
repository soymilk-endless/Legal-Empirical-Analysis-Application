import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Columns2, Check, ChevronRight, CirclePlus, Copy, GitFork, Link2Off, RotateCcw, Trash2, X } from 'lucide-react'
import { Modal } from './ui'
import { copyToClipboard } from './copy-text'
import { useTranslation } from './interface-language'
import type { ProjectDirection } from './project-direction'
import { toolNames, toolsFor, technologyGuide } from './study-ai'
import {
  effectDifference, hasEffect as filled, judgments, layersOf, routeChoices, maxEffects, nextMission, nodeRoles, validStudyDate, type Connection, type Effect,
  type NodeRole, type StudyBoard, type StudyNode,
} from './study-board'
import { nodeTitle } from './study-map'

export type PatchNode = (patch: Partial<Omit<StudyNode, 'id'>>, field?: string) => void
type T = ReturnType<typeof useTranslation>

function statusName(node: StudyNode, t: T) {
  return t(node.status === 'done' ? '已完成' : node.status === 'active' ? '进行中' : node.status === 'review' ? '待复核' : '待开始')
}
function comparisonText(effect: Effect, t: T) {
  const unit = effect.unit?.trim() || ''
  const control = effect.control?.trim(), measured = effect.measured?.trim()
  const diff = effectDifference(effect)
  const deltaUnit = unit === '%' || unit === '％' ? t('个百分点') : unit
  return [
    control && t('对照值') + ' ' + control + unit,
    measured && t('本次值') + ' ' + measured + unit,
    diff && t('差值') + ' ' + diff + deltaUnit,
  ].filter(Boolean).join('  ·  ')
}

function MeasurePair({ effect, update }: { effect: Effect; update: (patch: Effect, field: string) => void }) {
  const t = useTranslation()
  const [open, setOpen] = useState(!!(effect.control || effect.measured || effect.unit))
  const hasBoth = effect.control?.trim() && effect.measured?.trim()
  return <details className="measure-pair" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t('对照数值')}</summary>
    <div className="measure-inputs">
      {(['control','measured','unit'] as const).map((field, i) =>
        <label key={field}>{t(['对照值','本次值','单位'][i])}
          <input inputMode={i === 2 ? 'text' : 'decimal'} maxLength={i === 2 ? 24 : 30}
            value={effect[field] ?? ''} onChange={event => update({ [field]: event.target.value }, field)}/>
        </label>)}
    </div>
    {hasBoth && <output>{effectDifference(effect) !== undefined ? comparisonText(effect, t) :
      t('数值请填整数或小数，单位单独填。')}</output>}
  </details>
}

export function EffectReview({ board, select }: { board: StudyBoard; select: (id:string) => void }) {
  const [open, setOpen] = useState(false)
  const t = useTranslation()
  if (!board.nodes.some(n => n.effects?.some(filled))) return null
  const columns = [t('研究节点'),t('预期与验证'),t('实际观察'),t('效果判断')]
  return <>
    <button type="button" className="text-button" onClick={() => setOpen(true)}>
      <Columns2 size={15}/>{t('效果对照')}</button>
    {open && <Modal title={t('效果对照')} close={() => setOpen(false)} className="effect-review">
      <div className="dialog-body">
        <table>
          <thead><tr>{columns.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{layersOf(board).flat().map(node => node.effects?.map((effect, i) => {
            if (!filled(effect)) return null
            const numbers = comparisonText(effect, t)
            return <tr key={node.id + '-' + i}>
              <th scope="row"><button type="button" className="text-button" onClick={() => {
                setOpen(false)
                select(node.id)
              }}>{nodeTitle(node, board, t)}<ChevronRight size={14}/></button>
                <small data-state={node.status}>{statusName(node, t)}</small>
              </th>
              <td data-title={columns[1]}>{effect.expected?.trim() || '—'}
                {effect.test?.trim() && <small>{effect.test}</small>}</td>
              <td data-title={columns[2]}>{effect.observed?.trim() || (numbers ? '' : '—')}
                {numbers && <strong>{numbers.split('  ·  ').map((value,index) =>
                  <span key={index}>{value}</span>)}</strong>}</td>
              <td data-title={columns[3]}>{effect.verdict ? t(judgments[effect.verdict]) : t('待判断')}</td>
            </tr>
          }))}</tbody>
        </table>
      </div>
    </Modal>}
  </>
}

function listText(title: string, board: StudyBoard, t: T, work: boolean) {
  const nodes = new Map(board.nodes.map(n => [n.id, nodeTitle(n, board, t)]))
  const lines = [title + ' · ' + t(work ? '研究实施' : '研究计划')]
  const field = (name: string, value?: string) => { if (value?.trim()) lines.push(t(name) + '  ' + value.trim()) }
  for (const [layer, group] of layersOf(board).entries()) {
    for (const [i, node] of group.entries()) {
      lines.push('', (layer + 1) + (group.length > 1 ? '.' + (i+1) : '') + '  ' + nodes.get(node.id) +
        '  ·  ' + t(nodeRoles[node.role]) + (work ? '  ·  ' + statusName(node, t) : ''))
      for (const edge of board.links.filter(edge => edge.to === node.id)) {
        field(edge.feedback ? '反馈来自' : '接收自', [nodes.get(edge.from), edge.label].filter(Boolean).join(' → '))
      }
      field('计划日期', node.due)
      field('作用与做法', node.action)
      if (node.tool) field('关联工具', t(toolNames[node.tool]))
      for (const effect of node.effects ?? []) {
        field('预期效果', effect.expected)
        field('如何验证', effect.test)
        if (work) {
          field('实际观察', effect.observed)
          field('对照数值', comparisonText(effect, t))
          if (effect.verdict) field('效果判断', t(judgments[effect.verdict]))
        }
      }
      if (work) field('实施记录', node.record)
    }
  }
  return lines.join('\n')
}

export function CopyRoute({ board, title, work }: { board: StudyBoard; title: string; work: boolean }) {
  const t = useTranslation()
  const [status, setStatus] = useState<'ready' | 'copying' | 'done' | 'failed'>('ready')
  useEffect(() => {
    if (status !== 'done' && status !== 'failed') return
    const timer = setTimeout(() => setStatus('ready'), 1800)
    return () => clearTimeout(timer)
  }, [status])
  return <div className="actions wrap copy-route">
    {status === 'failed' && <span role="status">{t('复制失败')}</span>}
    <button type="button" className="text-button" disabled={status === 'copying'} onClick={async () => {
      setStatus('copying')
      try {
        await copyToClipboard(listText(title, board, t, work))
        setStatus('done')
      } catch { setStatus('failed') }
    }}>
      {status === 'done' ? <Check size={15}/> : <Copy size={15}/>}
      {t(status === 'done' ? '已复制' : work ? '复制实施记录' : '复制计划')}</button>
  </div>
}

export function RoutePlan({ board, select, update, current, begin }: {
  board: StudyBoard; select: (id: string) => void; update: PatchNode; current: StudyNode; begin: () => void
}) {
  const t = useTranslation()
  const names = new Map(board.nodes.map(n => [n.id, nodeTitle(n, board, t)]))
  const groups = layersOf(board)
  const field = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const button = field.current
    const menu = button?.closest('.mission-list')
    if (button && menu && (button.offsetTop < menu.scrollTop || button.offsetTop + button.offsetHeight > menu.scrollTop + menu.clientHeight))
      menu.scrollTop = button.offsetTop - 18
  }, [current.id])
  return <div className="route-plan">
    <div className="mission-list" role="group" aria-label={t('流程顺序')}>
      {groups.map((group, i) => <section key={group[0].id}>
        <span className="mission-level">{i+1}</span>
        <div>{group.map(node => <button type="button" key={node.id} className="mission-item" ref={node.id === current.id ? field : undefined}
          aria-current={node.id === current.id ? 'step' : undefined} onClick={() => select(node.id)}>
          <span>{names.get(node.id)}</span>
          {node.due && <time>{node.due}</time>}
          {node.status === 'done' && <Check size={15}/>}
        </button>)}</div>
      </section>)}
    </div>
    <div className="mission-detail">
      <h3>{names.get(current.id)}</h3>
      {board.links.filter(e => e.to === current.id).map(edge => <button type="button" key={edge.from}
        className="flow-reference" onClick={() => select(edge.from)}>
        {t(edge.feedback ? '反馈来自' : '接收自')} · {names.get(edge.from)}{edge.label && ' · ' + edge.label}</button>)}
      <label>{t('计划日期')}<input type="date" min="0001-01-01" max="9999-12-31" value={current.due ?? ''}
        onChange={event => {
          const due = event.target.value
          if (!due || validStudyDate(due)) update({ due: due || undefined })
        }}/></label>
      <label>{t('作用与做法')}<textarea aria-label={t('作用与做法')} value={current.action ?? ''} rows={3} maxLength={2000}
        onChange={e => update({ action: e.target.value }, 'action')}/></label>
      {current.effects?.filter(filled).map((effect, i) => <div className="effect-note" key={i}>
        {effect.expected && <p><strong>{t('预期效果')}</strong>{effect.expected}</p>}
        {effect.test && <p><strong>{t('如何验证')}</strong>{effect.test}</p>}
      </div>)}
      <button className="button primary" type="button" onClick={begin}>{t('进入实施')}<ArrowRight size={15}/></button>
    </div>
  </div>
}

function RouteActions({ board, current, relocate, bypass }: {
  board: StudyBoard; current: StudyNode; relocate: (destination: Connection) => void
  bypass: (direct: Connection) => void
}) {
  const t = useTranslation()
  const [target, setTarget] = useState('')
  const choices = routeChoices(board, current.id)
  if (!choices || (!choices.bypass && !choices.targets.length)) return null
  const names = new Map(board.nodes.map(n => [n.id, nodeTitle(n, board, t)]))
  const destination = choices.targets.find(e => e.from + e.to === target)
  const direct = choices.bypass
  const describe = (link: Connection) => names.get(link.from) + ' → ' + names.get(link.to)
  return <details className="route-actions">
    <summary>{t('调整路线')}</summary>
    {direct && <button type="button" className="text-button" title={describe(direct)}
      onClick={() => bypass(direct)}><GitFork size={15}/>{t('新增绕过此节点的对照路线')}</button>}
    {!!choices.targets.length && <>
      <label>{t('移动到哪条线')}<select value={destination ? target : ''} aria-label={t('移动到哪条线')}
        onChange={event => setTarget(event.target.value)}>
        <option value="">{t('选择连线')}</option>
        {choices.targets.map(link => <option key={link.from + link.to} value={link.from + link.to}>{describe(link)}</option>)}
      </select></label>
      {destination && <div>
        <p>{describe(destination)}</p>
        {choices.input && choices.output && <small>{t('移动后，原来的前后节点直接相连。')}</small>}
        <button type="button" className="button secondary" onClick={() => {
          relocate(destination)
          setTarget('')
        }}>{t('移动节点')}</button>
      </div>}
    </>}
  </details>
}

export function NodeEditor({ current, direction, update, fork, remove, close, focusName, board, relocate, bypass }: {
  board: StudyBoard; relocate: (destination: Connection) => void; bypass: (direct: Connection) => void
  current: StudyNode; direction: ProjectDirection; update: PatchNode; fork: () => void; remove: () => void
  close: () => void; focusName: boolean
}) {
  const t = useTranslation()
  const [pending, setPending] = useState<number>()
  const [confirm, setConfirm] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const effects = current.effects?.length ? current.effects : [{}]
  const guide = technologyGuide[direction]
  const activeTech = guide.find(([label]) => current.role === 'technology' && t(label) === current.name)
  const technical = current.role === 'technology' || current.role === 'model'
  const name = t(current.role === 'technology' ? '技术名称' : current.role === 'model' ? '模型名称' : '节点名称')
  useEffect(() => {
    if (focusName) { field.current?.focus({ preventScroll: true }); field.current?.select() }
  }, [])
  function editEffect(i: number, patch: Effect, key: string) {
    update({ effects: effects.map((e,j) => j === i ? { ...e, ...patch } : e) }, key + i)
  }
  function removeEffect(i: number) {
    setPending(undefined)
    update({ effects: effects.filter((_,index) => index !== i) })
  }
  return <div className="flow-fields">
    <div className="flow-edit-head">
      <select aria-label={t('节点类型')} value={current.role} onChange={event => update({ role: event.target.value as NodeRole })}>
        {Object.entries(nodeRoles).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
      </select>
      <button className="text-button branch-copy" type="button" onClick={fork} title={t('复制设计，共用输入和去向，单独记录结果。')}>
        <GitFork size={15}/>{t('并行复制')}</button>
      <button type="button" onClick={close} className="flow-icon" aria-label={t('收起编辑栏')}><X size={16}/></button>
    </div>
    <label>{name}<input ref={field} aria-label={name} value={current.name} maxLength={100}
      onChange={event => update({ name: event.target.value }, 'name')}/></label>
    {current.role === 'technology' && !current.name.trim() &&
      <details className="tech-library"><summary>{t('按用途找技术')}</summary>
        {guide.map(([name, description]) => <button key={name} type="button" aria-label={t(name)}
          onClick={() => { update({ name: t(name) }); field.current?.focus({ preventScroll: true }) }}>
          <strong>{t(name)}</strong><small>{t(description)}</small>
        </button>)}
      </details>}
    {activeTech && <p className="technology-info">{t(activeTech[1])}</p>}
    <label>{t(technical ? '怎样产生作用' : '作用与做法')}<textarea aria-label={t(technical ? '怎样产生作用' : '作用与做法')}
      maxLength={2000} value={current.action ?? ''} rows={2} onChange={e => update({ action: e.target.value }, 'action')}/></label>
    {effects.map((effect, i) => <section key={i} className="effect-edit">
      <div className="effect-heading">
        <label htmlFor={'effect-' + i}>{t('预期效果')}{effects.length > 1 ? ' ' + (i+1) : ''}</label>
        {effects.length > 1 && <button type="button" className="flow-icon" aria-label={t('移除效果 {n}', { n: i+1 })}
          onClick={() => filled(effect) ? setPending(i) : removeEffect(i)}><X size={15}/></button>}
      </div>
      {pending === i && <div className="actions wrap deletion-check">
        <span>{t('同时移除这一项的观察记录？')}</span>
        <button type="button" className="text-button" onClick={() => setPending(undefined)}>{t('取消')}</button>
        <button type="button" className="text-button remove-flow" onClick={() => removeEffect(i)}>{t('确认移除')}</button>
      </div>}
      <input id={'effect-' + i} value={effect.expected ?? ''} maxLength={800}
        onChange={e => editEffect(i, { expected: e.target.value }, 'effect')}/>
      <label>{t('如何验证')}<input aria-label={t('如何验证')} value={effect.test ?? ''} maxLength={800}
        onChange={e => editEffect(i, { test: e.target.value }, 'test')}/></label>
    </section>)}
    {effects.length < maxEffects && <button type="button" className="text-button add-effect" onClick={() => {
      update({ effects: [...effects, {}] })
      requestAnimationFrame(() => document.getElementById('effect-' + effects.length)?.focus())
    }}><CirclePlus size={15}/>{t('再加一种效果')}</button>}
    <label>{t('关联工具（可选）')}<select aria-label={t('关联工具（可选）')} value={current.tool ?? ''}
      onChange={e => update({ tool: (e.target.value || undefined) as StudyNode['tool'] })}>
      <option value="">{t('自行实施')}</option>
      {toolsFor[direction].map(key => <option key={key} value={key}>{t(toolNames[key])}</option>)}
    </select></label>
    <RouteActions board={board} current={current} relocate={relocate} bypass={bypass}/>
    {current.status === 'review' && <p className="muted">{t('设计已改变，原记录保留待复核。')}</p>}
    {confirm ? <div className="actions wrap deletion-check">
      <span>{t('移除这个节点、相连的线和实施记录？')}</span>
      <button type="button" className="text-button" onClick={() => setConfirm(false)}>{t('取消')}</button>
      <button type="button" className="text-button remove-flow" onClick={remove}>{t('确认移除')}</button>
    </div> : <button type="button" className="text-button remove-flow" onClick={() => setConfirm(true)}>
      <Trash2 size={14}/>{t('删除节点')}</button>}
  </div>
}

export function EdgeEditor({ board, edge, change, insert, remove, close, keep, setKeep }: {
  keep: boolean; setKeep: (value:boolean) => void
  board: StudyBoard; edge: Connection; change: (label: string) => void
  insert: (role: NodeRole, keep: boolean) => void; remove: () => void; close: () => void
}) {
  const t = useTranslation()
  const title = (id: string) => nodeTitle(board.nodes.find(n => n.id === id)!, board, t)
  return <div className="flow-fields edge-editor">
    <div className="flow-edit-head"><h3>{t(edge.feedback ? '反馈' : '编辑连线')}</h3>
      <button type="button" onClick={close} className="flow-icon" aria-label={t('收起编辑栏')}><X size={16}/></button></div>
    <p className="connection-path">{title(edge.from)} <ArrowRight size={15}/> {title(edge.to)}</p>
    <label>{t('传递什么')}<input value={edge.label ?? ''} maxLength={100} onChange={e => change(e.target.value)}/></label>
    {!edge.feedback && <label className="branch-keep"><input type="checkbox" checked={keep}
      onChange={e => setKeep(e.target.checked)}/>{t('保留原路线作对照')}</label>}
    <button type="button" className="button primary" onClick={() => insert('technology', keep)}>{t('插入技术')}</button>
    <button type="button" className="button secondary" onClick={() => insert('study', keep)}>{t('插入节点')}</button>
    <button className="text-button remove-flow" type="button" onClick={remove}><Link2Off size={15}/>{t('断开连线')}</button>
  </div>
}

export function Mission({ current, board, update, select, tools, design }: {
  current: StudyNode; board: StudyBoard; update: PatchNode; select: (id: string) => void; tools?: ReactNode
  design: () => void
}) {
  const t = useTranslation()
  const done = current.status === 'done'
  const next = nextMission(board, current.id)
  const items = current.effects?.length ? current.effects : [{}]
  function edit(i: number, patch: Effect, field?: string) {
    const effects = items.map((item,j) => j === i ? { ...item, ...patch } : item)
    update({ effects, status: current.status === 'review' ? 'review' : 'active' }, field)
  }
  return <div className="flow-fields mission-panel">
    <div className="flow-edit-head">
      <span className="mission-status" data-state={current.status}>{statusName(current, t)}</span>
      {current.due && <time>{current.due}</time>}
      <button className="text-button" type="button" onClick={design}>{t('回到设计')}</button>
    </div>
    <h3>{nodeTitle(current, board, t)}</h3>
    {current.action && <p className="flow-action">{current.action}</p>}
    {tools && <div className="actions wrap">{tools}</div>}
    {items.map((effect,i) => <section key={i} className="effect-edit effect-note">
      {!!effect.expected && <p><strong>{t('预期效果')}</strong>{effect.expected}</p>}
      {!!effect.test && <p><strong>{t('如何验证')}</strong>{effect.test}</p>}
      <label>{t('实际观察')}<textarea aria-label={t('实际观察')} rows={2} maxLength={1500} value={effect.observed ?? ''}
        onChange={e => edit(i, { observed: e.target.value }, 'observation' + i)}/></label>
      <MeasurePair effect={effect} update={(patch, key) => edit(i, patch, key + i)}/>
      <label>{t('效果判断')}<select aria-label={t('效果判断')} value={effect.verdict ?? ''}
        onChange={e => edit(i, { verdict: (e.target.value || undefined) as Effect['verdict'] })}>
        <option value="">{t('待判断')}</option>
        {Object.entries(judgments).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
      </select></label>
    </section>)}
    <label>{t('实施记录')}<textarea aria-label={t('实施记录')} rows={3} value={current.record ?? ''} maxLength={3000}
      onChange={e => update({ record: e.target.value, status: current.status === 'review' ? 'review' : 'active' }, 'record')}/></label>
    <div className="actions wrap work-actions">
      <button type="button" className={'button ' + (done ? 'secondary' : 'primary')}
        onClick={() => update({ status: done ? 'active' : 'done' })}>
        {done ? <RotateCcw size={15}/> : <Check size={15}/>}{t(done ? '重新打开' : '标记完成')}</button>
      {next && <button type="button" className="text-button" onClick={() => select(next.id)}>
        {done ? t('前往「{step}」', { step: nodeTitle(next, board, t) }) : t('下一项')}<ChevronRight size={15}/></button>}
    </div>
  </div>
}
