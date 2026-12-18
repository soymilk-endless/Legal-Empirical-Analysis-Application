import { downloadFile } from './files'
import { useTranslation } from './interface-language'
import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { ChevronDown, Download, Save } from 'lucide-react'
import type { ChartPainter } from './chart-drawing'
import { saveLocalGraphic } from './local-graphics'

const formats = [
  { value: 'svg', label: '矢量图（SVG）' },
  { value: 'pdf', label: 'PDF 文档' },
  { value: 'png', label: 'PNG 图片' },
] as const
type ExportFormat = typeof formats[number]['value']
const filenameBytes = new TextEncoder()

function chartFilename(title: string, format: ExportFormat) {
  const chars = [...title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')].slice(0, 150)
  while (filenameBytes.encode(chars.join('')).length > 240) chars.pop()
  return (chars.join('').trim() || '图表') + '.' + format
}

export function ChartExport({ canvas, title, paint, primary = false, currentPage = false }: {
  canvas: RefObject<HTMLCanvasElement | null>; title: string; paint?: ChartPainter; primary?: boolean; currentPage?: boolean
}) {
  const t = useTranslation()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  async function download(format: ExportFormat | 'storage') {
    const element = canvas.current
    if (!element || !paint || busy) return
    const { width, height } = element.getBoundingClientRect()
    setOpen(false)
    trigger.current?.focus()
    setBusy(true)
    setError('')
    setStatus('')
    try {
      if (!width || !height) throw new Error('图表预览尚未完成。')
      let blob: Blob
      if (format === 'svg') {
        const { chartSvg } = await import('./chart-svg')
        blob = new Blob([chartSvg(paint,width,height,title)], { type: 'image/svg+xml' })
      } else if (format === 'pdf') {
        const { chartVectorPdf } = await import('./chart-vector-pdf')
        blob = await chartVectorPdf(paint,width,height)
      } else {
        const raster = document.createElement('canvas')
        const scale = Math.min(3, 4096 / Math.max(width,height), Math.sqrt(12_000_000 / (width * height)))
        raster.width = Math.max(1,Math.round(width * scale))
        raster.height = Math.max(1,Math.round(height * scale))
        const ctx = raster.getContext('2d')
        if (!ctx) throw new Error('无法生成图表。')
        ctx.scale(raster.width / width,raster.height / height)
        paint(ctx,width,height)
        blob = await new Promise((resolve, reject) => raster.toBlob(result => {
          if (result) resolve(result)
          else reject(new Error('无法生成 PNG。'))
        }, 'image/png'))
      }
      if (format === 'storage') {
        await saveLocalGraphic(title, blob, chartFilename(title, 'png'))
        setStatus('已存入本地图表')
        return
      }
      downloadFile(chartFilename(title, format), [blob], blob.type)
    } catch (problem) {
      setError(problem instanceof Error && /[\p{Script=Han}]/u.test(problem.message) ? problem.message : '导出失败，请重试。')
    } finally { setBusy(false) }
  }

  return <div className="chart-export" ref={container}
    onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return
      setOpen(false)
      trigger.current?.focus()
    }}>
    <button ref={trigger} type="button" className={`button ${primary ? 'primary' : 'secondary'}`}
      aria-expanded={open} disabled={!paint || busy} onClick={() => setOpen(value => !value)}>
      <Download size={16} aria-hidden="true" />{busy ? t('正在导出…') : currentPage ? t('导出本幅') : t('导出')}<ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <div className="chart-export-formats" role="group" aria-label={t('导出格式')}>
      {formats.map(format => <button type="button" key={format.value} onClick={() => void download(format.value)}>{t(format.label)}</button>)}
      <button type="button" onClick={() => void download('storage')}><Save size={15} aria-hidden="true" />{t('保存到本地存储')}</button>
    </div>}
    {status && <span className="chart-local-status muted" role="status">{t(status)}</span>}
    {error && <p className="error chart-export-error" role="alert">{t(error)}</p>}
  </div>
}
