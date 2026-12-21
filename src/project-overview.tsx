import { ProfileFields } from './direction-picker'
import { directionName } from './project-direction'
import { previousStudy, profileOf, profilePath } from './project-profile'
import { DesignWorkspace, type AnalysisLink } from './design-workspace'
import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronRight, FileSpreadsheet, FlaskConical, PencilLine } from 'lucide-react'
import { useTranslation } from './interface-language'
import { projectWorksheets, worksheetName } from './project-worksheets'
import { dateTime, methodName, numberText, resultTitle, ruleName, sampleRecords, type Project } from './research'
import { Metrics, Modal, PageHeading, Paginated } from './ui'

function ProjectDetails({ project, close, save }: { project: Project; close: () => void; save: (next: Project) => void }) {
  const t = useTranslation()
  const [profile, setProfile] = useState(project.profile ?? '')
  const [name, setName] = useState(project.name)
  const [question, setQuestion] = useState(project.question ?? '')
  const [description, setDescription] = useState(project.description ?? '')
  return <Modal title={t('编辑项目资料')} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      if (!name.trim()) return
      const topic = profileOf(profile)
      save({ ...project, ...(topic && { profile, direction: topic.direction }),
        name: name.trim(), question: question.trim(), description: description.trim() })
      close()
    }}>
      <div className="dialog-body form-stack">
        <label>{t('项目名称')}<input required autoFocus value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
        <ProfileFields value={profile} optional={!project.profile} change={setProfile} />
        {project.profile && profile && profile !== project.profile && <p className="muted" role="status">
          {t('切换大类会保留研究问题、工作表和分析结果。各大类的笔记分别保存。')}</p>}
        <label>{t('研究问题')}<textarea rows={3} maxLength={1500} value={question}
          onChange={e => setQuestion(e.target.value)} /></label>
        <label>{t('项目说明')}<textarea rows={5} maxLength={5000} value={description}
          placeholder={t('记录数据来源、编码口径、研究范围和待核实事项。')} onChange={e => setDescription(e.target.value)} /></label>
      </div>
      <footer className="dialog-actions">
        <button type="button" className="button secondary" onClick={close}>{t('取消')}</button>
        <button className="button primary" disabled={!name.trim()}>{t('保存项目资料')}</button>
      </footer>
    </form>
  </Modal>
}

export default function Overview({ project, save, navigate, openResult, selectSheet, activateSheet, createSheet, manage, research, report, model, compute, importData }: {
  report: () => void; model: AnalysisLink; compute: () => void; importData: () => void
  project: Project; save: (next: Project, typing?: boolean) => void; navigate: (page: 'data' | 'analysis' | 'sample' | 'variables' | 'results') => void
  createSheet: () => void; openResult: (id: string) => void; selectSheet: (index: number) => void; activateSheet: (index: number) => void; manage: () => void; research: () => void
}) {
  const t = useTranslation()
  const [editing, setEditing] = useState(false)
  const topic = profileOf(project.profile)
  const data = project.dataset
  const sheets = useMemo(() => projectWorksheets(project).map(({ dataset, rules }, i) => {
    const sample = sampleRecords(dataset, rules).included
    return { dataset, rules, name: worksheetName(dataset, i), n: sample.length,
      sample: i === (project.worksheetIndex ?? 0) ? sample : undefined }
  }), [project.dataset, project.rules, project.otherWorksheets, project.worksheetIndex])
  const current = sheets[project.worksheetIndex ?? 0]
  return <>
    <PageHeading title={project.name} compact actions={<>
      <button className="button secondary" onClick={() => setEditing(true)}><PencilLine size={15} />{t('编辑项目资料')}</button>
      {(!topic || topic.direction === 'ai' || data) && <button className="button secondary" onClick={research}><FlaskConical size={16} />{t('打开论文设计')}</button>}
      {!topic && !data && <button className="button secondary" onClick={createSheet}>{t('手工建表')}</button>}
      {(data || !topic) && <button className="button primary" onClick={() => navigate(data ? 'analysis' : 'data')}>{data ? t('开始分析') : t('导入数据')}</button>}
    </>}>{profilePath(project.profile, t) || project.question || t('项目概览')}</PageHeading>
    {topic && <DesignWorkspace key={topic.id} project={project} save={save} model={model}
      sheet={{ names: sheets.map(item => item.name), index: project.worksheetIndex ?? 0,
        sample: current?.sample ?? [], activate: activateSheet }}
      createSheet={createSheet} importData={importData} report={report}
      dataPage={() => navigate('data')} results={() => navigate('results')} />}
    {!topic && project.direction === 'economics' && <section className="panel economics-start">
      <div><h2>{t('制度与经济效果')}</h2>
        <p className="muted">{t(data ? '先确定成本或收益的计量单位，再根据结果变量选择模型。'
          : '记录研究问题，导入经济数据后可计算成本、收益并估计制度影响。')}</p></div>
      <div className="actions wrap">
        {data ? <>
          <button type="button" className="button secondary" onClick={compute}>{t('计算变量')}</button>
          <button type="button" className="button secondary" onClick={() => model('linear')}>{t('多元线性回归')}</button>
          <button type="button" className="button secondary" onClick={() => model('logistic')}>{t('二元 Logistic 回归')}</button>
          <button type="button" className="text-button" onClick={report}>{t('生成分析报告')} <ArrowUpRight size={14} /></button>
        </> : <button type="button" className="text-button" onClick={() => setEditing(true)}>
          {t(project.question ? '编辑研究问题' : '记录研究问题')} <ArrowUpRight size={14} /></button>}
      </div>
    </section>}
    {Object.entries(project.designNotes ?? {}).map(([id, notes]) => {
      const history = previousStudy(id)
      if (!history || !notes.some(note => note.trim())) return null
      return <details className="panel prior-design" key={id} open={!topic && project.profile === id}>
        <summary>{t('旧版设计笔记')} · {t(history.title)}</summary>
        {history.headings.map((name, index) => notes[index]?.trim() && <div key={name}>
          <strong>{t(name)}</strong><p>{notes[index]}</p>
        </div>)}
      </details>
    })}
    {(!topic || data || !!project.results.length) && <>
    <Metrics items={[
      { label: '工作表', value: sheets.length },
      { label: '当前表记录', value: data?.records.length ?? 0 },
      { label: '纳入样本', value: current?.n ?? 0 },
      { label: '分析结果', value: project.results.length },
    ]} />
    <div className="overview-grid">
      <section className="panel">
        <div className="panel-header"><h2>{t('项目资料')}</h2></div>
        <dl className="panel-body facts">
          <div><dt>{t('项目大类')}</dt><dd>{profilePath(project.profile, t) || t(directionName(project.direction))}</dd></div>
          <div><dt>{t('数据来源')}</dt><dd>{data?.source ?? t('待导入')}</dd></div>
          <div><dt>{t('数据单位')}</dt><dd>{data?.unit ?? '—'}</dd></div>
          <div><dt>{t('筛选条件')}</dt><dd>{data && project.rules.length ?
            project.rules.map(rule => ruleName(data, rule)).join(' · ') : t('全部记录')}</dd></div>
          {project.description && <div><dt>{t('项目说明')}</dt><dd className="project-description">{project.description}</dd></div>}
          {project.updatedAt && <div><dt>{t('最近更新')}</dt><dd>{dateTime(project.updatedAt)}</dd></div>}
        </dl>
        {data && <div className="panel-footer actions wrap">
          <button className="text-button" onClick={() => navigate('variables')}>{t('变量编码')} <ArrowUpRight size={15} /></button>
          <button className="text-button" onClick={() => navigate('sample')}>{t('筛选样本')} <ArrowUpRight size={15} /></button>
        </div>}
      </section>
      <section className="panel">
        <div className="panel-header"><h2>{t('最近分析')}</h2></div>
        {project.results.length ? <ul className="recent-list">{project.results.slice(0, 4).map(result =>
          <li key={result.id}><span className="small-tile"><FileSpreadsheet size={19} /></span>
            <button type="button" className="text-button recent-result" onClick={() => openResult(result.id)}>
              <strong>{resultTitle(result)}</strong><small>{methodName(result.settings.method)} · {dateTime(result.createdAt)}</small>
            </button>
          </li>)}</ul> : <p className="panel-body muted">{t('暂无分析结果。')}</p>}
        {project.results.length > 0 && <div className="panel-footer"><button className="text-button" onClick={() => navigate('results')}>
          {t('查看结果')} <ArrowUpRight size={15} /></button></div>}
      </section>
    </div>
    </>}
    {topic && !data && !project.results.length && project.description &&
      <p className="panel panel-body project-description">{project.description}</p>}
    {!!sheets.length && <section className="panel overview-sheets">
      <div className="panel-header"><h2>{t('项目工作表')}</h2>
        <button type="button" className="text-button" onClick={manage}>{t('管理工作表')}</button></div>
      <Paginated count={sheets.length}>{(start, end) => sheets.slice(start, end).map(({ dataset, name, n }, i) =>
        <button key={dataset.id} type="button" className="project-item" onClick={() => selectSheet(start + i)} aria-current={current?.dataset.id === dataset.id}>
          <span className="small-tile"><FileSpreadsheet size={18} /></span>
          <span><strong>{name}</strong>{current?.dataset.id === dataset.id && <span className="pill">{t('当前表')}</span>}
            <small>{t('{n} 个变量 · 纳入 {sample} / {total} 条', { n: dataset.variables.length, sample: numberText(n), total: numberText(dataset.records.length) })}</small>
          </span>
          <ChevronRight size={16} />
        </button>)}</Paginated>
    </section>}
    {editing && <ProjectDetails project={project} save={save} close={() => setEditing(false)} />}
  </>
}
