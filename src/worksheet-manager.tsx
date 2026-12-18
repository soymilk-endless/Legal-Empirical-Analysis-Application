import { useState } from 'react'
import { Copy, Trash2 } from 'lucide-react'
import { useTranslation } from './interface-language'
import { arrangeWorksheet, copyWorksheet, projectWorksheets, worksheetName } from './project-worksheets'
import { numberText, type Project } from './research'
import { errorMessage, Modal } from './ui'

export default function WorksheetManager({ project, busy, close, apply, remove }: {
  project: Project; busy: boolean; close: () => void
  apply: (edit: (current: Project) => Project) => void
  remove: (id: string) => Promise<void>
}) {
  const t = useTranslation()
  const sheets = projectWorksheets(project)
  const [id, setId] = useState(project.dataset!.id)
  const index = sheets.findIndex(sheet => sheet.dataset.id === id)
  const { dataset, rules } = sheets[index] ?? sheets[0]
  const original = worksheetName(dataset, index)
  const [label, setLabel] = useState<string>()
  const [order, setOrder] = useState<number>()
  const [confirm, setConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [problem, setProblem] = useState('')
  const name = label ?? original
  const position = order ?? index
  const changed = original !== name.trim() || index !== position
  const results = project.results.filter(r => r.dataId === id).length

  function submit(copy = false) {
    try {
      apply(current => copy ? copyWorksheet(current, id, t('副本')) : arrangeWorksheet(current, id, name, position))
    } catch (error) { setProblem(errorMessage(error)) }
  }
  async function erase() {
    setDeleting(true)
    setProblem('')
    try { await remove(id) }
    catch (error) { setProblem(errorMessage(error)); setDeleting(false) }
  }
  function cancelDeletion() { setConfirm(false); setProblem('') }

  return <Modal title={t('管理工作表')} className="manage-sheets" close={close} closeDisabled={deleting}>
    <form onSubmit={event => { event.preventDefault(); if (changed && name.trim()) submit() }}>
      <div className="dialog-body form-stack">
        <label>{t('选择工作表')}<select value={id} disabled={changed} onChange={event => {
          setId(event.target.value); setLabel(undefined); setOrder(undefined); setProblem('')
        }}>
          {sheets.map(({ dataset: sheet }, i) =>
            <option key={sheet.id} value={sheet.id}>{i + 1}. {worksheetName(sheet, i)}{sheet.id === project.dataset?.id && ' · ' + t('当前表')}</option>)}
        </select></label>
        <div className="sheet-source-note">
          <span>{dataset.source}</span>
          <small>{t('{rows} 行 · {fields} 列', { rows: numberText(dataset.records.length), fields: dataset.variables.length })}
            {' · '}{t('{n} 条样本规则', { n: rules.length })}{' · '}{t('{n} 项分析结果', { n: results })}</small>
        </div>
        <div className="sheet-label-edit">
          <label>{t('工作表名称')}<input value={name} maxLength={80} required onFocus={e => e.target.select()}
            onChange={e => { setLabel(e.target.value); setProblem('') }} /></label>
          {sheets.length > 1 && <label>{t('显示位置')}<select value={position}
            onChange={e => { setOrder(Number(e.target.value)); setProblem('') }}>
            {sheets.map(({ dataset }, i) => <option value={i} key={dataset.id}>{i + 1}</option>)}
          </select></label>}
        </div>
        <small className="muted">{t('改名和排序只在本项目生效。副本保留数据、变量、规则与绘图设置，独立于原文件。')}</small>
        {!confirm && problem && <p className="error" role="alert">{t(problem)}</p>}
        <div className="actions wrap">
          {changed ? <button type="button" className="text-button" onClick={() => {
            setLabel(undefined); setOrder(undefined); setProblem('')
          }}>{t('撤销本次修改')}</button> : <>
            <button type="button" className="text-button" disabled={busy} onClick={() => submit(true)}>
              <Copy size={15} />{t('复制工作表')}</button>
            <button type="button" className="text-button remove-sheet" disabled={busy} onClick={() => { setProblem(''); setConfirm(true) }}>
              <Trash2 size={15} />{t('删除工作表')}</button>
          </>}
        </div>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button className="button primary" disabled={!changed || !name.trim() || busy}>{t('保存更改')}</button>
      </footer>
    </form>
    {confirm && <Modal title={t('删除工作表')} close={cancelDeletion} closeDisabled={deleting}>
      <div className="dialog-body form-stack">
        <p>{t('确认从项目中删除「{name}」？此操作无法撤销。', { name: original })}</p>
        <p>{t('本表的数据、规则、绘图设置和独有的导入备份会删除。原文件和历史分析结果会保留。')}</p>
        {problem && <p className="error" role="alert">{t(problem)}</p>}
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" disabled={deleting} onClick={cancelDeletion}>{t('取消删除')}</button>
        <button type="button" className="button danger" disabled={deleting || busy} onClick={() => void erase()}>
          {t(deleting ? '正在删除…' : '确认删除')}</button>
      </footer>
    </Modal>}
  </Modal>
}
