import { useTranslation } from './interface-language'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BarChart3, BookOpen, ChevronLeft, ChevronRight, ClipboardList, Eye, EyeOff, FileStack, FlaskConical, Folder, Plus, Search, Table2, Trash2 } from 'lucide-react'
import { benchNames, removeStudy } from './lab/notebook'
import { chartCatalog } from './chart-catalog'
import { deleteDocumentBatch } from './document-batch-store'
import { downloadFile } from './files'
import { KnowledgeCardEditor } from './knowledge-card-editor'
import { cardKinds, isBuiltInCard, knowledgeCatalog, normalizeKnowledge, onKnowledgeChanged, readKnowledgeEdits, removeKnowledgeCard,
  restoreKnowledgeCard, saveKnowledgeCard } from './knowledge-cards'
import { subjectNames, subjectOf } from './knowledge-subjects'
import type { KnowledgeCard } from './knowledge-cards'
import { deleteLocalGraphic, hiddenChartTemplates, importLocalGraphic, onChartTemplatesChanged, setChartTemplateHidden } from './local-graphics'
import type { LocalGraphic } from './local-graphics'
import { dateTime, numberText } from './research'
import { readLocalInventory } from './storage-inventory'
import type { StorageProjectTarget } from './storage-inventory'
import type { ProjectSummary } from './storage'
import { errorMessage, Modal } from './ui'

const categories = [
  { kind: 'knowledge', label: '知识卡片', icon: BookOpen, unit: '张' },
  { kind: 'graphics', label: '图表', icon: BarChart3, unit: '项' },
  { kind: 'worksheets', label: '工作表', icon: Table2, unit: '张' },
  { kind: 'results', label: '分析结果', icon: ClipboardList, unit: '项' },
  { kind: 'projects', label: '项目', icon: Folder, unit: '个' },
  { kind: 'studies', label: '研究记录', icon: FlaskConical, unit: '份' },
  { kind: 'batches', label: '文书批次', icon: FileStack, unit: '个' },
] as const

type Category = typeof categories[number]['kind']
type Entry = { key: string; title: string; description: string; category: Category; hidden?: boolean } & (
  | { kind: 'knowledge'; id: string; builtIn: boolean }
  | { kind: 'template'; id: string }
  | { kind: 'graphic'; graphic: LocalGraphic }
  | { kind: 'study'; id: string }
  | { kind: 'batch'; id: string }
  | { kind: 'project-content'; target: StorageProjectTarget }
)
export type StorageSettingsActions = {
  showStudy: (id: string) => void
  open: (target: StorageProjectTarget) => void
  add: (category: Exclude<Category, 'knowledge'>, projectId?: string) => void
  remove: (target: StorageProjectTarget) => Promise<string | void>
}
const kindCategories: Record<StorageProjectTarget['kind'], Category> = {
  project: 'projects', worksheet: 'worksheets', result: 'results', 'result-chart': 'graphics',
}
const addLabels: Record<Exclude<Category, 'knowledge'>, string> = {
  graphics: '绘制图表', worksheets: '添加工作表', results: '运行分析', projects: '新建项目', studies: '打开研究记录', batches: '添加文书',
}
const pageSize = 8

function sizeLabel(bytes: number) {
  if (bytes < 1024) return numberText(bytes) + ' B'
  if (bytes < 1024 ** 2) return numberText(bytes / 1024) + ' KB'
  if (bytes < 1024 ** 3) return numberText(bytes / 1024 ** 2) + ' MB'
  return numberText(bytes / 1024 ** 3) + ' GB'
}

export function SettingsStorage({ actions, projects, currentProject, projectBusy }: {
  actions: StorageSettingsActions; projects: ProjectSummary[]; currentProject?: string; projectBusy: boolean
}) {
  const t = useTranslation()
  const [category, setCategory] = useState<Category>('knowledge')
  const [showHidden, setShowHidden] = useState(false)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [activeProject, setActiveProject] = useState(currentProject ?? '')
  const [data, setData] = useState<Awaited<ReturnType<typeof readLocalInventory>>>()
  const [version, setVersion] = useState(0)
  const [knowledge, setKnowledge] = useState(readKnowledgeEdits)
  const [hiddenTemplates, setHiddenTemplates] = useState(hiddenChartTemplates)
  const [editor, setEditor] = useState<{ card?: KnowledgeCard }>()
  const [preview, setPreview] = useState<LocalGraphic>()
  const [confirm, setConfirm] = useState<Entry>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)

  const { cards, neighbors } = useMemo(() => knowledgeCatalog(knowledge, true), [knowledge])
  const availableCards = useMemo(() => cards.filter(card => !knowledge.hidden?.includes(card.key)), [cards, knowledge.hidden])
  useEffect(() => onKnowledgeChanged(() => setKnowledge(readKnowledgeEdits())), [])
  useEffect(() => onChartTemplatesChanged(() => setHiddenTemplates(hiddenChartTemplates())), [])
  useEffect(() => {
    let active = true
    void readLocalInventory().then(inventory => { if (active) setData(inventory) })
    return () => { active = false }
  }, [version, projects])

  const items = useMemo<Entry[]>(() => [
    ...cards.map((card): Entry => {
      const builtIn = isBuiltInCard(card.key)
      return { key: card.key, category: 'knowledge', kind: 'knowledge', id: card.key, title: card.label, builtIn,
        hidden: knowledge.hidden?.includes(card.key), description: `${subjectNames[subjectOf(card)]} · ${cardKinds[card.kind]} · ${builtIn ? '内置' : '自建'}` }
    }),
    ...(data?.graphics ?? []).map((graphic): Entry => ({
      key: graphic.id, category: 'graphics', kind: 'graphic', graphic, title: graphic.title,
      description: `本地图表 · ${sizeLabel(graphic.image.size)} · ${dateTime(new Date(graphic.createdAt).toISOString())}`,
    })),
    ...(data?.projects ?? []).map(({ target, title, description }): Entry => ({
      key: target.kind + ':' + target.id, category: kindCategories[target.kind], kind: 'project-content', target, title,
      description: target.kind === 'result-chart' ? '分析附图 · ' + description : description,
    })),
    ...chartCatalog.flatMap(group => group.charts.map(([title]): Entry => ({
      key: 'template:' + title, category: 'graphics', kind: 'template', id: title, title, hidden: hiddenTemplates.has(title),
      description: '图表模板 · ' + group.title,
    }))),
    ...(data?.studies ?? []).map((item): Entry => ({
      key: item.id, category: 'studies', kind: 'study', id: item.id, title: item.title,
      description: [benchNames[item.kind], dateTime(item.createdAt), item.summary].join(' · '),
    })),
    ...(data?.batches ?? []).map((batch): Entry => ({
      key: batch.id, category: 'batches', kind: 'batch', id: batch.id, title: batch.label,
      description: `${numberText(batch.total)} 份文书 · ${numberText(batch.counts.pending)} 份待处理`,
    })),
  ], [cards, knowledge.hidden, data, hiddenTemplates])

  const selected = categories.find(item => item.kind === category)!
  const words = normalizeKnowledge(query).trim().split(/\s+/u).filter(Boolean)
  const categoryItems = items.filter(entry => entry.category === category)
  const hiddenCount = categoryItems.filter(entry => entry.hidden).length
  const graphicCount = categoryItems.filter(entry => entry.kind === 'graphic').length
  const resultChartCount = categoryItems.filter(entry => entry.kind === 'project-content' && entry.target.kind === 'result-chart').length
  const chartTemplateCount = categoryItems.filter(entry => entry.kind === 'template' && !entry.hidden).length
  const visible = categoryItems.filter(entry => !!entry.hidden === showHidden &&
    words.every(word => normalizeKnowledge(entry.title + ' ' + entry.description).includes(word)))
  const pages = Math.max(1, Math.ceil(visible.length / pageSize))
  const currentPage = Math.min(page, pages - 1)
  const listed = visible.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const projectForAdd = activeProject && projects.some(project => project.id === activeProject) ? activeProject : projects[0]?.id
  const pickProject = category === 'graphics' || category === 'worksheets' || category === 'results'
  const refresh = () => setVersion(value => value + 1)

  function choose(kind: Category) {
    setCategory(kind)
    setShowHidden(false)
    setQuery('')
    setPage(0)
    setNotice('')
    setError('')
  }

  function toggleBuiltIn(item: Entry) {
    setError('')
    try {
      if (item.kind === 'knowledge') {
        if (item.hidden) restoreKnowledgeCard(item.id)
        else removeKnowledgeCard(item.id)
      } else if (item.kind === 'template') setChartTemplateHidden(item.id, !item.hidden)
      if (item.hidden && hiddenCount === 1) {
        setShowHidden(false)
        setPage(0)
      }
      setNotice(item.hidden ? '已恢复「' + item.title + '」。' : '已隐藏「' + item.title + '」。')
    } catch (problem) { setError(errorMessage(problem)) }
  }

  async function remove(item: Entry) {
    if (busy || item.kind === 'project-content' && projectBusy) return
    setBusy(true)
    setError('')
    try {
      let warning: string | void = undefined
      if (item.kind === 'graphic') await deleteLocalGraphic(item.graphic.id)
      if (item.kind === 'knowledge') removeKnowledgeCard(item.id)
      if (item.kind === 'study') await removeStudy(item.id)
      if (item.kind === 'batch') await deleteDocumentBatch(item.id)
      if (item.kind === 'project-content') warning = await actions.remove(item.target)
      setNotice(warning || '已删除「' + item.title + '」。')
      setConfirm(undefined)
      refresh()
    } catch (problem) { setError(errorMessage(problem)) }
    finally { setBusy(false) }
  }

  async function importImages(files: File[]) {
    if (!files.length || busy) return
    setBusy(true)
    setNotice('')
    setError('')
    const failed: string[] = []
    let count = 0
    for (const file of files) {
      try { await importLocalGraphic(file); count++ }
      catch (problem) { failed.push(file.name + '。' + errorMessage(problem)) }
    }
    if (count) {
      setShowHidden(false)
      setQuery('')
      setPage(0)
      setNotice(`已导入 ${numberText(count)} 张图片。`)
    }
    if (failed.length) setError(failed.join(' '))
    refresh()
    setBusy(false)
  }

  function rowActions(item: Entry) {
    if (item.kind === 'template' || item.kind === 'knowledge' && item.builtIn) {
      return <>
        {!item.hidden && item.kind === 'knowledge' && <button type="button" className="text-button" onClick={() =>
          setEditor({ card: cards.find(card => card.key === item.id) })}>{t('编辑')}</button>}
        <button type="button" className="text-button storage-hide" aria-label={(item.hidden ? '恢复 ' : '隐藏 ') + item.title}
          onClick={() => toggleBuiltIn(item)}>{item.hidden ? <Eye size={15} /> : <EyeOff size={15} />}{item.hidden ? t('恢复') : t('隐藏')}</button>
      </>
    }
    return <>
      {item.kind === 'project-content' && <button type="button" className="text-button" disabled={projectBusy}
        onClick={() => actions.open(item.target)}>{t('打开')}</button>}
      {item.kind === 'study' && <button type="button" className="text-button" onClick={() => actions.showStudy(item.id)}>{t('查看')}</button>}
      {item.kind === 'graphic' && <button type="button" className="text-button" onClick={() => setPreview(item.graphic)}>{t('查看')}</button>}
      {item.kind === 'knowledge' && <button type="button" className="text-button"
        onClick={() => setEditor({ card: cards.find(card => card.key === item.id) })}>{t('编辑')}</button>}
      <button type="button" className="icon-button storage-delete" aria-label={'删除 ' + item.title} title={t('删除')}
        disabled={busy || item.kind === 'project-content' && projectBusy}
        onClick={() => { setError(''); setConfirm(item) }}><Trash2 size={16} aria-hidden="true" /></button>
    </>
  }

  return <>
    <div className="storage-types" role="group" aria-label={t('本机内容分类')}>
      {categories.map(({ kind, label, icon: Icon, unit }) => <button type="button" key={kind} aria-pressed={category === kind}
        onClick={() => choose(kind)}>
        <span className="storage-type-icon"><Icon size={18} aria-hidden="true" /></span>
        <span className="storage-type-name">{t(label)}</span>
        <strong>{!data && kind !== 'knowledge' ? '—' : numberText(items.filter(item =>
          item.category === kind && !item.hidden && item.kind !== 'template').length)} <small>{unit}</small></strong>
      </button>)}
    </div>
    <section className="storage-inventory" aria-label={selected.label + '清单'}>
      <div className="storage-inventory-heading">
        <div>
          <h3>{t(selected.label)}</h3>
          {category === 'graphics' && <p className="storage-graphic-counts">
            {t('本地图表')} {numberText(graphicCount)} {t('· 分析附图')} {numberText(resultChartCount)} {t('· 内置模板')} {numberText(chartTemplateCount)}
          </p>}
        </div>
        <div className="actions wrap">
          {category === 'knowledge' ? <button type="button" className="button primary" onClick={() => setEditor({})}>
            <Plus size={15} aria-hidden="true" />{t('新建卡片')}</button> : <>
            {pickProject && projects.length > 1 && <select aria-label={t('添加内容的目标项目')} value={projectForAdd ?? ''}
              onChange={event => setActiveProject(event.target.value)}>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>}
            {category === 'graphics' && <>
              <input type="file" ref={picker} accept=".png,.jpg,.jpeg,.webp" multiple hidden onChange={event => {
                const files = Array.from(event.currentTarget.files ?? [])
                event.currentTarget.value = ''
                void importImages(files)
              }} />
              <button type="button" className="button primary" onClick={() => picker.current?.click()} disabled={busy}>
                <Plus size={15} aria-hidden="true" />{t('导入图片')}</button>
            </>}
            <button type="button" className={`button ${category === 'graphics' ? 'secondary' : 'primary'}`}
              onClick={() => actions.add(category, projectForAdd)}>{t(addLabels[category])}</button>
          </>}
        </div>
      </div>
      {category === 'studies' && <p className="muted">{t('论文与试验记录独立保存在本机。删除来源项目后，记录中的配对表、片段和备注仍会保留。')}</p>}
      <div className="storage-inventory-filters">
        <label className="search"><Search size={15} aria-hidden="true" /><input type="search" aria-label={'查找' + selected.label}
          placeholder={t('查找名称或来源')} value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} /></label>
        {hiddenCount > 0 && <label className="checkbox"><input type="checkbox" checked={showHidden}
          onChange={event => { setShowHidden(event.target.checked); setPage(0) }} />已隐藏（{numberText(hiddenCount)}）</label>}
      </div>
      {!data && category !== 'knowledge' && <p className="muted storage-inventory-empty" role="status">{t('正在读取本机内容…')}</p>}
      {listed.length > 0 ? <ul className="storage-inventory-list">
        {listed.map(item => <li key={item.key}>
          {item.kind === 'graphic' && <GraphicPreview graphic={item.graphic} />}
          <div><strong>{item.title}</strong><small>{item.description}</small></div>
          <div className="storage-row-actions">{rowActions(item)}</div>
        </li>)}
      </ul> : (data || category === 'knowledge') && <p className="muted storage-inventory-empty">{query ? t('没有匹配的内容') : t('此处暂无内容')}</p>}
      {pages > 1 && <div className="storage-list-pages">
        <span>第 {currentPage + 1} / {pages} 页 · 共 {numberText(visible.length)} {selected.unit}</span>
        <button type="button" className="icon-button" aria-label={t('上一页')} disabled={currentPage === 0}
          onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} /></button>
        <button type="button" className="icon-button" aria-label={t('下一页')} disabled={currentPage + 1 >= pages}
          onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} /></button>
      </div>}
    </section>
    {notice && <p className="muted storage-operation-notice" role="status">{notice}</p>}
    {error && !confirm && <p className="error" role="alert">{error}</p>}
    {data?.errors.map(message => <p className="error" key={message} role="alert">{message}</p>)}
    {data?.estimate?.usage !== undefined && <p className="muted storage-estimate">
      {t('浏览器数据区估算')} {sizeLabel(data.estimate.usage)}{data.estimate.quota !== undefined && ' · 配额 ' + sizeLabel(data.estimate.quota)}
    </p>}

    {editor && createPortal(<KnowledgeCardEditor card={editor.card} defaultKind={editor.card?.kind ?? 'concept'} cards={availableCards}
      connected={editor.card ? (neighbors.get(editor.card.key) ?? []).filter(card => !knowledge.hidden?.includes(card.key)) : []}
      close={() => setEditor(undefined)}
      save={(card, previousLinks, nextLinks) => {
        saveKnowledgeCard(card, previousLinks, nextLinks)
        setEditor(undefined)
        setNotice('已保存「' + card.label + '」。')
        setQuery(card.label)
        setPage(0)
      }} />, document.body)}
    {preview && createPortal(<Modal title={preview.title} close={() => setPreview(undefined)} className="storage-preview-dialog">
      <div className="dialog-body"><GraphicPreview graphic={preview} full /></div>
      <div className="dialog-actions"><button type="button" className="button secondary" onClick={() => {
        downloadFile(preview.filename, [preview.image], preview.image.type)
      }}>{t('下载图片')}</button></div>
    </Modal>, document.body)}
    {confirm && createPortal(<Modal title={'删除' + (confirm.kind === 'project-content' && confirm.target.kind === 'result-chart' ? '分析附图'
      : categories.find(item => item.kind === confirm.category)!.label)} close={() => { setConfirm(undefined); setError('') }} closeDisabled={busy}>
      <div className="dialog-body form-stack">
        <p>确定删除「{confirm.title}」？这项操作无法撤销。</p>
        {confirm.kind === 'project-content' && confirm.target.kind === 'project' && <p>{t('项目内的工作表、分析结果和导入备份也会删除。')}</p>}
        {confirm.kind === 'project-content' && confirm.target.kind === 'worksheet' && <p>{t('此表的数据、筛选规则和导入备份会删除。')}</p>}
        {confirm.kind === 'study' && <p>{t('将删除这个版本的设计、数据与试验记录。后续修订版将无法与它核对样本。')}</p>}
        {confirm.kind === 'batch' && <p>{t('此批次的处理结果和复核记录会删除。')}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={() => { setConfirm(undefined); setError('') }} disabled={busy}>{t('取消删除')}</button>
        <button type="button" className="button danger" onClick={() => void remove(confirm)} disabled={busy || confirm.kind === 'project-content' && projectBusy}>
          {busy ? t('正在删除…') : t('确认删除')}</button>
      </div>
    </Modal>, document.body)}
  </>
}

function GraphicPreview({ graphic, full = false }: { graphic: LocalGraphic; full?: boolean }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(graphic.image)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [graphic.image])
  return url ? <img className={full ? 'storage-image-preview' : 'storage-image-thumb'} src={url} alt={full ? graphic.title : ''} /> : null
}
