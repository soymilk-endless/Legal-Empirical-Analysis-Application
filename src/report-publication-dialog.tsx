import { useEffect, useRef, useState } from 'react'
import { BookOpenText, Download } from 'lucide-react'
import type { GeneratedFile } from './ai-conversations'
import type { EmpiricalReport } from './empirical-report'
import type { Format } from './report-download'
import { downloadFile } from './files'
import { useTranslation } from './interface-language'
import { publicationDraft, publicationIssues, technicalReport, type PublicationDraft } from './report-publication'
import { Modal, errorMessage } from './ui'

export type PublicationJob = {
  report:EmpiricalReport
  formats?:Format[]
  finish:(files?:GeneratedFile[]) => void
}

export function PublicationButton({build,disabled=false}:{build:()=>EmpiricalReport;disabled?:boolean}) {
  const t = useTranslation()
  const [report,setReport] = useState<EmpiricalReport>()
  return <>
    <button className="button secondary" type="button" disabled={disabled} onClick={() => setReport(build())}>
      <BookOpenText size={16} aria-hidden="true"/>{t('正式科技报告')}
    </button>
    {report && <PublicationDialog report={report} finish={() => setReport(undefined)}/>}
  </>
}

const labels = {
  title:'中文题名',englishTitle:'英文题名',authors:'作者',organization:'作者单位',date:'完成日期',
  number:'报告编号',access:'密级或使用范围',funding:'资助机构',projectCode:'项目编号',
  abstract:'中文摘要',englishAbstract:'英文摘要',keywords:'中文关键词',englishKeywords:'英文关键词',
  introduction:'研究目的',conclusion:'结论',
} satisfies Record<keyof PublicationDraft,string>

// No provider call, local storage or project write. Export the immutable
// visible snapshot, keeping new author details out of subsequent model input.
export function PublicationDialog({report,formats,finish}:PublicationJob) {
  const t = useTranslation()
  const [draft,setDraft] = useState(() => publicationDraft(report))
  const [attempted,setAttempted] = useState(false)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const active = useRef<AbortController>(undefined)
  const body = useRef<HTMLDivElement>(null)
  const issues = publicationIssues(draft)
  useEffect(() => () => active.current?.abort(),[])
  function field(key:keyof PublicationDraft,maxLength:number,rows=0) {
    const message = attempted && issues[key]
    const props = {
      name:key,value:draft[key],maxLength,spellCheck:false,'aria-label':t(labels[key]),'aria-invalid':!!message,
      onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>) => {
        setDraft({...draft,[key]:e.target.value})
        setError('')
        setStatus('')
      },
    }
    return <label>{t(labels[key])}
      {rows ? <textarea rows={rows} {...props}/> : <input type={key === 'date' ? 'date':'text'} {...props}/>}
      {message && <span className="error">{t(message)}</span>}
    </label>
  }
  async function submit(wanted:Format[]) {
    if (active.current) return
    setAttempted(true)
    setError('')
    setStatus('')
    const first = Object.keys(issues)[0]
    if (first) {
      body.current?.querySelector<HTMLElement>('[name="'+first+'"]')?.focus()
      return
    }
    const control = new AbortController()
    active.current = control
    setBusy(true)
    setStatus('正在生成报告…')
    try {
      const publication = technicalReport(report,draft)
      const { renderDocuments } = await import('./assistant-document')
      const files = await renderDocuments(publication,wanted,control.signal,setStatus)
      control.signal.throwIfAborted()
      if (formats) {
        finish(files)
        return
      }
      const file = files[0]
      const mime = file.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      downloadFile(file.name,[file.data],mime)
      setStatus(file.format === 'pdf' ? '已导出 PDF':'已导出 Word')
    } catch (e) {
      setStatus('')
      setError(control.signal.aborted ? '导出已停止，未生成文件。' : errorMessage(e))
    } finally {
      active.current = undefined
      setBusy(false)
    }
  }
  const action = (wanted:Format[],label:string,primary=false) => <button type="button"
    className={'button '+(primary ? 'primary':'secondary')} disabled={busy} onClick={() => void submit(wanted)}>
    <Download size={16} aria-hidden="true"/>{t(label)}
  </button>
  return <Modal title={t('正式科技报告')} close={() => finish()} closeDisabled={busy} className="publication-dialog">
    <div ref={body} className="dialog-body">
      <p>{t('按 GB/T 7713.3—2014 编排封面、辑要页、摘要、目次和正文。署名与摘要仅用于本次文件。')}</p>
      <fieldset className="form-stack" disabled={busy}>
        <div className="form-grid">{field('title',100)}{field('englishTitle',220)}</div>
        <div className="form-grid">{field('authors',90)}{field('organization',100)}{field('date',10)}</div>
        <details>
          <summary>{t('报告编号、密级与资助信息（选填）')}</summary>
          <div className="form-grid">{field('number',34)}{field('access',16)}</div>
          <div className="form-grid">{field('funding',100)}{field('projectCode',60)}</div>
        </details>
        <div className="publication-writing">{field('abstract',2400,5)}{field('englishAbstract',6800,5)}</div>
        <div className="publication-keywords">
          <div className="publication-writing">{field('keywords',220)}{field('englishKeywords',350)}</div>
          <small>{t('中英文关键词按同一顺序填写 3 至 8 组，用逗号分开。')}</small>
        </div>
        <div className="publication-writing">{field('introduction',2400,3)}{field('conclusion',2400,3)}</div>
      </fieldset>
    </div>
    <footer className="dialog-actions wrap">
      {status && <span className="muted" role="status">{t(status)}</span>}
      {error && <p className="error" role="alert">{t(error)}</p>}
      <button type="button" className="button secondary" onClick={() => busy ? active.current?.abort() : finish()}>
        {t(busy ? '停止导出':'关闭')}
      </button>
      {formats ? action(formats,formats.length === 2 ? '生成 Word 和 PDF' : formats[0] === 'pdf' ? '生成 PDF':'生成 Word',true) :
        <>{action(['docx'],'导出 Word')}{action(['pdf'],'导出 PDF',true)}</>}
    </footer>
  </Modal>
}
