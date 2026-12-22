import { useRef, useState } from 'react'
import { ArchiveRestore, Download } from 'lucide-react'
import { downloadFile } from './files'
import { useTranslation } from './interface-language'
import { inspectPackage, packageCopy, packProject, projectExtension, type PackageInfo } from './project-package'
import { dateTime, type Project } from './research'
import { getSourceSnapshot, projectBackupIds, projectSummary, saveProject } from './storage'
import { profilePath } from './project-profile'
import { errorMessage, Modal } from './ui'

function PackageSummary({ project }: { project: Project }) {
  const t = useTranslation()
  const counts = projectSummary(project)
  return <div><h3>{project.name}</h3>
    {project.profile && <p>{profilePath(project.profile, t)}</p>}
    <p className="muted">{t('{count} 张表', { count: counts.worksheetCount || 0 })} · {t('{records} 条记录 · {results} 项结果',
      { records: counts.recordCount ?? 0, results: counts.resultCount })}</p></div>
}

export default function ProjectPackageDialog({ project, file, close, restored }: {
  project?: Project; file?: File; close: () => void; restored: (result: Project) => void
}) {
  const t = useTranslation()
  const [includeFiles, setIncludeFiles] = useState(true)
  const [name, setName] = useState('')
  const [info, setInfo] = useState<PackageInfo>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(file)
  const [checked, setChecked] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const count = project ? projectBackupIds(project).length : 0
  async function submit() {
    if (busy) return
    setBusy(true); setError('')
    try {
      if (project) {
        const blob = await packProject(project, includeFiles && !!count, getSourceSnapshot)
        const base = [...project.name.replace(/[<>:"/\\|?*\x00-\x1f]/gu, '_')].slice(0, 64).join('')
        downloadFile(base + projectExtension, [blob], blob.type)
        close()
      } else if (selected && !info) {
        const next = await inspectPackage(selected)
        setInfo(next); setName(next.project.name.slice(0, 74) + t(' 副本'))
      } else if (info && name.trim() && checked) {
        const { project: copy, sources } = await packageCopy(info, name)
        const result = await saveProject(copy, sources)
        restored(result)
      }
    } catch (issue) { setError(errorMessage(issue)) }
    finally { setBusy(false) }
  }

  return <Modal title={t(project ? '备份项目' : '恢复项目包')} close={close} closeDisabled={busy}>
    <form onSubmit={e => { e.preventDefault(); void submit() }}>
      <div className="dialog-body form-stack">
        {project ? <>
          <PackageSummary project={project} />
          <p>{t('项目包保存各大类的流程图、计划、实施记录、笔记、项目资料、工作表、字段对应关系、变量字典、筛选规则、绘图设置和结果。论文版本、模型配置和 AI 对话单独管理。')}</p>
          {count > 0 && <label className="checkbox"><input disabled={busy} type="checkbox" checked={includeFiles}
            onChange={e => { setIncludeFiles(e.target.checked); setError('') }} />{t('包含导入原文件')} · {count}</label>}
          {count > 0 && !includeFiles && <small>{t('恢复后可继续分析和下载数据。原文件、Excel 样式与绑定不会保留。')}</small>}
          <p className="notice">{t('项目包未经加密，包含筛选前的完整表格。请按研究材料的保密要求保存。')}</p>
        </> : <>
          <p>{t('选择 .lawproj 项目包。校验完成后，可以查看摘要并以新项目恢复。')}</p>
          <input type="file" ref={picker} hidden accept={projectExtension} onChange={event => {
            const next = event.target.files?.[0]; event.target.value = ''
            if (next) { setSelected(next); setInfo(undefined); setChecked(false); setError('') }
          }} />
          <div className="actions wrap"><button type="button" className="button secondary" disabled={busy}
            onClick={() => picker.current?.click()}>{t('选择项目包')}</button>
            {selected && <small className="muted">{selected.name} · {(selected.size / 1048576).toFixed(2)} MB</small>}</div>
          {info && <>
            <PackageSummary project={info.project} />
            <p role="status" className="success">{t('完整性校验通过')} · {dateTime(info.createdAt)} · {t('原文件 {n} 份', { n: info.snapshots.size })}</p>
            <label>{t('新项目名称')}<input autoFocus disabled={busy} required value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
            <p>{t('恢复将新建独立副本，现有项目和源文件保持不变。')}</p>
            <label className="checkbox"><input type="checkbox" disabled={busy} checked={checked} onChange={e => setChecked(e.target.checked)} />
              {t('我已核对项目来源和内容，确认恢复这份备份。')}</label>
          </>}
        </>}
        {error && <p role="alert" className="error">{t(error)}</p>}
        {busy && <p role="status" className="muted">{t('正在处理…')}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={close}>{t('取消')}</button>
        <button type="submit" className="button primary" disabled={busy || !project && (!selected || !!info && (!name.trim() || !checked))}>
          {project ? <Download size={15} /> : <ArchiveRestore size={15} />}
          {t(project ? '下载项目包' : info ? '恢复为新项目' : '校验项目包')}</button>
      </div>
    </form>
  </Modal>
}
