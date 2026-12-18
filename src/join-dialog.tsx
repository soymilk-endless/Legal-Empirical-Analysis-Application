import { useMemo, useState } from 'react'
import { Download, Plus, X } from 'lucide-react'
import { downloadCsv } from './files'
import { useTranslation } from './interface-language'
import { defaultKey, inspectJoin, joinAudit, joinedWorksheet, joinFields, type JoinKey } from './join-worksheets'
import { worksheetName } from './project-worksheets'
import { numberText, type Dataset, type ProjectWorksheet } from './research'
import { errorMessage, Metrics, Modal } from './ui'

type Selection = { main: number; extra: number }
type Props = {
  worksheets: ProjectWorksheet[]; active: number; close: () => void; openImport: () => void
  add: (sheet: ProjectWorksheet) => void
}

export default function JoinDialog(props: Props) {
  const { worksheets, active, close, openImport } = props
  const t = useTranslation()
  const [choice, setChoice] = useState<Selection>({ main: active, extra: active === 0 ? 1 : 0 })
  function sheetSelect(role: keyof Selection, label: string) {
    return <label>{t(label)}<select aria-label={t(label)} value={choice[role]} onChange={e => {
      const target = Number(e.target.value)
      const other = role === 'main' ? 'extra' : 'main'
      setChoice({ ...choice, [role]: target, [other]: target === choice[other] ? choice[role] : choice[other] })
    }}>
      {worksheets.map(({ dataset }, i) => <option value={i} key={dataset.id}>{i + 1}. {worksheetName(dataset, i)}</option>)}
    </select></label>
  }
  return <Modal title={t('匹配工作表')} close={close} className="join-dialog">
    {worksheets.length < 2 ? <div className="dialog-body form-stack">
      <p>{t('需要两张工作表。请先导入补充表，再按编号匹配字段。')}</p>
      <button className="button primary" type="button" onClick={openImport}>{t('导入数据')}</button>
    </div> : <>
      <div className="dialog-body join-sources">
        <p className="muted">{t('按原始值匹配，忽略前后空格，保留前导零。主表全部行和样本规则会带到新表。补充表使用全部记录。')}</p>
        <div className="form-grid">{sheetSelect('main', '主表')}{sheetSelect('extra', '补充表')}</div>
      </div>
      <JoinOptions key={choice.main + ':' + choice.extra} main={worksheets[choice.main]} extra={worksheets[choice.extra]}
        add={props.add} close={close} />
    </>}
  </Modal>
}

function JoinOptions({ main, extra, add, close }: Pick<Props, 'add' | 'close'> & {
  main: ProjectWorksheet; extra: ProjectWorksheet
}) {
  const t = useTranslation()
  const left = main.dataset, right = extra.dataset
  const [keys, setKeys] = useState<JoinKey[]>(() => [defaultKey(left, right)])
  const [selected, setSelected] = useState<string[]>(() => right.variables.filter(v => v.id !== keys[0].right).map(v => v.id))
  const [name, setName] = useState(('匹配 · ' + left.source).slice(0, 80))
  const [issue, setIssue] = useState('')
  const possible = right.variables.filter(v => keys.every(k => k.right !== v.id))
  const columns = possible.map(v => v.id).filter(id => selected.includes(id))
  const review = useMemo(() => {
    try { return { result: inspectJoin(left, right, keys) } }
    catch (error) { return { issue: errorMessage(error) } }
  }, [left, right, keys])
  const report = review.result
  let problem = review.issue
  let fields: ReturnType<typeof joinFields> = []
  if (report) {
    if (report.conflicts) problem = '补充表存在重复编号，请核对记录或增加匹配字段。'
    else if (!report.matched) problem = '没有能匹配的记录，请检查字段和编号格式。'
    try { fields = joinFields(report, columns) }
    catch (error) { problem ??= errorMessage(error) }
  }
  function selectKey(data: Dataset, index: number, side: keyof JoinKey) {
    const label = t(side === 'left' ? '主表匹配字段 {n}' : '补充表匹配字段 {n}', { n: index + 1 })
    return <select aria-label={label} value={keys[index][side]} onChange={e => {
      const value = e.target.value
      if (side === 'right') setSelected([...new Set([...selected, keys[index].right])])
      setKeys(keys.map((item, i) => i === index ? { ...item, [side]: value } : item))
      setIssue('')
    }}>
      <option value="">{t('选择字段')}</option>
      {data.variables.map(v => <option key={v.id} value={v.id} disabled={keys.some((item, i) => i !== index && item[side] === v.id)}>{v.name}</option>)}
    </select>
  }
  function create() {
    if (!report || problem) return
    try { add({ dataset: joinedWorksheet(report, columns, name), rules: main.rules.map(rule => ({ ...rule })) }) }
    catch (error) { setIssue(errorMessage(error)) }
  }
  return <>
    <div className="dialog-body form-stack">
      <div className="join-keys">
        {keys.map((_, i) => <div key={i}>
          {selectKey(left, i, 'left')}<span>=</span>{selectKey(right, i, 'right')}
          {i > 0 && <button type="button" className="icon-button" aria-label={t('移除匹配条件 {n}', { n: i + 1 })}
            onClick={() => setKeys(keys.filter((_, j) => i !== j))}><X size={15} /></button>}
        </div>)}
        {keys.length < Math.min(left.variables.length, right.variables.length - 1) &&
          <button className="text-button" type="button" onClick={() => setKeys([...keys, { left: '', right: '' }])}>
            <Plus size={15} />{t('增加匹配字段')}</button>}
      </div>
      {report && <>
        <Metrics items={[{ label: '匹配成功', value: report.matched }, { label: '主表未匹配', value: report.links.length - report.matched },
          { label: '补充表未使用', value: report.unused.length }, { label: '补充表重复行', value: report.conflicts }]} />
        <div className="actions wrap">
          <button type="button" className="text-button" onClick={() => downloadCsv('匹配核对.csv', joinAudit(report))}>
            <Download size={15} />{t('下载匹配清单')}</button>
          {report.reused > 0 && <small className="muted">{t('主表中有 {n} 行复用了同一补充记录。', { n: numberText(report.reused) })}</small>}
        </div>
      </>}
      {problem && <p role="alert" className="notice">{t(problem)}</p>}
      <div className="actions wrap">
        <h3>{t('补充字段')} · {columns.length}</h3>
        <button type="button" className="text-button" onClick={() => setSelected(columns.length === possible.length ? [] : possible.map(v => v.id))}>
          {t(columns.length === possible.length ? '清空选择' : '全选字段')}</button>
      </div>
      <div className="join-fields">
        {possible.map(v => {
          const changed = fields.find(f => f.variable === v)?.name
          return <label className="checkbox" key={v.id}><input type="checkbox" checked={columns.includes(v.id)}
            onChange={e => setSelected(e.target.checked ? [...selected, v.id] : selected.filter(id => id !== v.id))} />
            {v.name}{changed && changed !== v.name && ' → ' + changed}</label>
        })}
      </div>
      <label>{t('新工作表名')}<input maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
      {issue && <p role="alert" className="error">{t(issue)}</p>}
    </div>
    <footer className="dialog-actions">
      <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
      <button type="button" className="button primary" disabled={!!problem || !name.trim()} onClick={create}>{t('生成匹配工作表')}</button>
    </footer>
  </>
}
