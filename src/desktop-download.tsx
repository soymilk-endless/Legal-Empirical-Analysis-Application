import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, X } from 'lucide-react'
import { caseTemplateUrl, downloadFile } from './files'
import { workbookMime } from './xlsx-workbook'
import { useTranslation } from './interface-language'

type DownloadStatus = { state: 'started' | 'saved' | 'failed'; filename: string }

export function DesktopDownloads() {
  const t = useTranslation()
  const [notice, setNotice] = useState<DownloadStatus>()
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    // WKDownload can't stream a tauri:// resource. Read the bundled template
    // through the app protocol and hand WebKit an ordinary local Blob.
    const template = new URL(caseTemplateUrl, document.baseURI)
    const saveTemplate = async (event: MouseEvent) => {
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[download]')
      if (!link || link.href !== template.href) return
      event.preventDefault()
      const filename = decodeURIComponent(template.pathname.split('/').at(-1)!)
      try {
        const response = await fetch(template, { signal: AbortSignal.timeout(12000) })
        if (!response.ok) throw new Error('模板读取失败。')
        const bytes = await response.arrayBuffer()
        if (active) downloadFile(filename, [bytes], workbookMime)
      } catch { if (active) setNotice({ filename, state: 'failed' }) }
    }
    document.addEventListener('click', saveTemplate, true)
    const stop = import('@tauri-apps/api/event').then(({ listen }) =>
      listen<DownloadStatus>('workbench-download', event => {
        if (active) setNotice(event.payload)
      })).catch(() => undefined)
    return () => {
      active = false
      document.removeEventListener('click', saveTemplate, true)
      void stop.then(unsubscribe => unsubscribe?.())
    }
  }, [])
  useEffect(() => {
    if (!notice) return
    // The export button may be inside a modal, on the browser's top layer.
    const box = element.current
    if (box?.showPopover && !box.matches(':popover-open')) box.showPopover()
    const timer = setTimeout(() => setNotice(undefined), notice.state === 'failed' ? 10000 : 5500)
    return () => clearTimeout(timer)
  }, [notice])
  if (!notice) return null
  const failed = notice.state === 'failed'
  const pending = notice.state === 'started'
  const Icon = failed ? AlertCircle : pending ? Download : CheckCircle2
  return <div className="desktop-download" data-state={notice.state} ref={element} popover="manual">
    <Icon size={18} aria-hidden="true" />
    <div role={failed ? 'alert' : 'status'}>
      <strong>{t(failed ? '未能保存文件，请检查下载目录和可用空间。' : pending ? '正在下载…' : '已保存到下载文件夹')}</strong>
      {notice.filename && <small>{notice.filename}</small>}
    </div>
    <button type="button" className="icon-button" aria-label={t('关闭下载提示')} onClick={() => setNotice(undefined)}><X size={16} /></button>
  </div>
}
