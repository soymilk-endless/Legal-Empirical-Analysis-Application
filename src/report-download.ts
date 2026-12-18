import { useEffect, useRef, useState } from 'react'
import type { EmpiricalReport } from './empirical-report'
import { downloadFile } from './files'
import { useTranslation } from './interface-language'
import { errorMessage } from './ui'
import { workerTask } from './worker-task'
import { offlineFonts } from './offline-assets'

export type Format = 'pdf' | 'docx'
export type ReportJob = { format: Format; report: EmpiricalReport }

export async function generateReportFile(job: ReportJob, signal: AbortSignal, progress: (n: number) => void = () => {}) {
  const blob = await workerTask<Blob | null>(
    () => new Worker(new URL('./report-export.worker.ts', import.meta.url), { type: 'module' }),
    () => job.format === 'pdf' && offlineFonts ? { ...job, offlineFonts } : job, () => null, signal, progress)
  signal.throwIfAborted()
  if (blob) return blob
  if (job.format === 'pdf') {
    const { reportPdf } = await import('./report-pdf')
    return reportPdf(job.report, progress, signal)
  }
  const { reportDocx, docxType } = await import('./report-docx')
  signal.throwIfAborted()
  return new Blob([reportDocx(job.report)], { type: docxType })
}

export function useReportDownload(source?: EmpiricalReport) {
  const t = useTranslation()
  const active = useRef<AbortController>(undefined)
  const [format, setFormat] = useState<Format>()
  const [pages, setPages] = useState(0)
  const [stopped, setStopped] = useState(false)
  const [issue, setIssue] = useState('')

  useEffect(() => {
    setFormat(undefined)
    setStopped(false)
    setIssue('')
    return () => {
      active.current?.abort()
      active.current = undefined
    }
  }, [source])

  async function download(next: Format, build: () => EmpiricalReport, done?: () => void) {
    if (active.current) return
    const controller = new AbortController()
    const { signal } = controller
    active.current = controller
    setFormat(next)
    setIssue('')
    setPages(0)
    setStopped(false)
    try {
      const report = build()
      const file = await generateReportFile({ format: next, report }, signal, setPages)
      signal.throwIfAborted()
      downloadFile(report.filename + '.' + next, [file], file.type)
      done?.()
    } catch (error) {
      if (active.current !== controller) return
      if (signal.aborted) setStopped(true)
      else setIssue(errorMessage(error))
    } finally {
      if (active.current === controller) {
        active.current = undefined
        setFormat(undefined)
      }
    }
  }
  const status = format === 'pdf' && pages ? t('PDF 已排版 {n} 页…', { n: pages }) :
    format ? t('正在生成报告…') : stopped ? t('导出已停止，未生成文件。') : ''
  return { format, issue, status, download, stop: () => active.current?.abort() }
}
