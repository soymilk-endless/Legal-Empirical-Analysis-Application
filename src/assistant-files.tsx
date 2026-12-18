import { Download, FileText, FileType2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { bindAgent, sameAgentScope, staleTask } from './agent-workspace'
import { prepareCopy } from './assistant-treatment'
import { loadProject } from './storage'
import { readAiFile, type AiTurn, type GeneratedFile, type ReportAttachment } from './ai-conversations'
import { downloadFile } from './files'
import { useTranslation } from './interface-language'
import { errorMessage } from './ui'
import { answerReport, formatDocument, validDocument } from './assistant-document'
import { prepareAgentReport } from './agent-preview'
import type { DocumentRequest } from './assistant-document-intent'
import type { Execution } from './agent-research'

export async function prepareDocument(turn:AiTurn,request:DocumentRequest,cached:Execution|undefined,signal:AbortSignal) {
  const data = turn.task && (turn.task.jobs.length || turn.task.reviews?.length)
  const display = data ? await prepareAgentReport(turn, cached, signal) : undefined
  const previews = display?.previews
  signal.throwIfAborted()
  const report = previews ? (request.limited ? previews.limited : previews.full) : answerReport(turn, request)
  return formatDocument(report,request,turn,display?.evidence)
}

export function FileLinks({ id, turn, pending }: { id: string; turn: AiTurn; pending?: GeneratedFile[] }) {
  const t = useTranslation()
  const [issue, setIssue] = useState('')
  const [reading, setReading] = useState('')
  const transfer = useRef<AbortController>(undefined)
  useEffect(() => () => transfer.current?.abort(), [id,turn.id])

  // A workbook has source rows. It is never put into the conversation store
  // or sent to a provider. Recheck the snapshot before the explicit download.
  async function downloadCopy() {
    const binding = turn.task?.binding, changes = turn.task?.treatments
    if (!binding || !changes?.length || transfer.current) return
    const controller = new AbortController()
    transfer.current = controller
    const { signal } = controller
    setIssue('')
    setReading('xlsx')
    try {
      const original = await bindAgent(await loadProject(binding.projectId), binding, signal)
      if (!binding.contentHash || !sameAgentScope(binding,original.binding)) throw new Error(staleTask)
      const copy = prepareCopy(original,changes).scope
      if (copy.preparedRows.length !== binding.sample) throw new Error(staleTask)
      const [{ buildWorkbook,sheetForExport,workbookFilename },{ workbookMime }] =
        await Promise.all([import('./workbook-export'),import('./xlsx-workbook')])
      signal.throwIfAborted()
      const bytes = await buildWorkbook([sheetForExport(copy.data,'分析副本',copy.preparedRows)],signal)
      signal.throwIfAborted()
      downloadFile(workbookFilename(binding.sheetName + '-分析副本',!!binding.synthetic) + '.xlsx',[bytes],workbookMime)
    } catch (e) { if (!signal.aborted) setIssue(errorMessage(e)) }
    finally { transfer.current = undefined; if (!signal.aborted) setReading('') }
  }

  async function download(file: ReportAttachment) {
    setIssue('')
    setReading(file.id)
    try {
      const data = pending?.find(f => f.id === file.id)?.data ?? await readAiFile(id, file.id)
      if (!data || data.byteLength !== file.size || !validDocument(data, file.format)) {
        throw new Error('附件无法读取，请根据原回答重新生成。')
      }
      const mime = file.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      downloadFile(file.name, [data], mime)
    } catch (e) { setIssue(errorMessage(e)) }
    finally { setReading('') }
  }
  return <>
    {!!turn.documents?.length && <div className="ai-files">
      {turn.documents.map(file => {
        const pdf = file.format === 'pdf'
        const Icon = pdf ? FileType2 : FileText
        return <button type="button" key={file.id} className="ai-file" data-format={file.format} disabled={!!reading}
          aria-label={t(pdf ? '下载 PDF' : '下载 Word') + ' ' + file.name} title={file.name} onClick={() => void download(file)}>
          <Icon size={23} aria-hidden="true" />
          <span><strong>{file.name.replace(/\.(docx|pdf)$/iu, '')}</strong><span>{pdf ? 'PDF' : 'Word'} · {file.size < 1024 * 1024 ? Math.ceil(file.size / 1024) + ' KB' :
            (file.size / 1024 / 1024).toFixed(1) + ' MB'}</span></span>
          <Download size={17} aria-hidden="true" />
        </button>
      })}
    </div>}
    {!!turn.task?.treatments?.length && turn.task.status === 'completed' && <button type="button"
      className="text-button ai-workbook" disabled={!!reading} onClick={() => void downloadCopy()}>
      <Download size={16} aria-hidden="true" />{t('下载填补后的工作表')}</button>}
    {(issue || turn.documentIssue) && <p role="alert" className="error">{t(issue || turn.documentIssue!)}</p>}
  </>
}
