import { useState } from 'react'
import { ArchiveRestore, ArrowRight, BookOpenCheck } from 'lucide-react'
import { useTranslation } from './interface-language'
import { ProjectBuilder, type ProjectBuilderProps } from './project-builder'
import { ProjectCatalog } from './project-catalog'
import type { Project } from './research'
import type { ProjectSummary } from './storage'
import { errorMessage, Modal } from './ui'

export function WorkspaceHome({ projects, unfinished, opening, select, askToDelete, builder, restore, notice, example }: {
  unfinished: { research: string[]; report: string[] }
  projects: ProjectSummary[]; opening: string; select: (id: string, destination?: 'overview') => void; askToDelete: (item: ProjectSummary) => void
  builder: ProjectBuilderProps; restore: () => void; notice: string; example: (item: Project) => Promise<void>
}) {
  const t = useTranslation()
  const [learn, setLearn] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  function showExample() {
    const taken = new Set(projects.map(p => p.name))
    const base = t('买卖合同纠纷 · 示例')
    let proposal = base
    for (let i = 2; taken.has(proposal); i++) proposal = base + ' ' + i
    setIssue(''); setName(proposal); setLearn(true)
  }
  async function openExample() {
    if (busy || !name.trim()) return
    setBusy(true); setIssue('')
    try {
      const { starterProject } = await import('./starter-project')
      await example(starterProject(name.trim()))
    } catch (problem) { setIssue(errorMessage(problem)); setBusy(false) }
  }
  return <div className="workspace-home">
    <header className="work-title">
      <div><h1>{t('项目')}</h1></div>
      <div className="actions wrap">
        <button type="button" className="button secondary" onClick={showExample}><BookOpenCheck size={16} />{t('体验示例项目')}</button>
        <button type="button" className="button secondary" onClick={restore}><ArchiveRestore size={16} />{t('恢复项目包')}</button>
      </div>
    </header>
    <ProjectBuilder {...builder} />
    {notice && <p className="notice" role="status">{notice}</p>}
    <ProjectCatalog projects={projects} unfinished={unfinished} opening={opening} select={select} askToDelete={askToDelete} />
    {learn && <Modal title={t('体验示例项目')} close={() => setLearn(false)} closeDisabled={busy}>
      <form onSubmit={event => { event.preventDefault(); void openExample() }}>
        <div className="dialog-body form-stack">
          <h3>{t('有无书面凭证的买卖合同纠纷，裁判结果分布有何差异？')}</h3>
          <p>{t('在本机创建独立项目，包含 72 条模拟案件、8 个变量和 2 项分析结果。可以直接编辑、筛选和复算。')}</p>
          <label>{t('项目名称')}<input required autoFocus maxLength={80} disabled={busy} value={name} onChange={e => setName(e.target.value)} /></label>
          {issue && <p className="error" role="alert">{t(issue)}</p>}
        </div>
        <footer className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => setLearn(false)}>{t('取消')}</button>
          <button className="button primary" disabled={busy || !name.trim()}>{t(busy ? '正在打开…' : '创建示例项目')} <ArrowRight size={15} /></button>
        </footer>
      </form>
    </Modal>}
  </div>
}
