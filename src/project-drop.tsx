import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { FileUp } from 'lucide-react'
import { dataFileAccept, dataFileExtension, dataFileFormats } from './files'

export function ProjectDrop({ filename, useFile, children }: {
  filename?: string
  useFile: (file: File) => void
  children?: ReactNode
}) {
  const picker = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  function select(files: FileList) {
    if (!files.length) return
    if (files.length !== 1 || !dataFileExtension.test(files[0].name)) {
      setError(`请选择一个 ${dataFileFormats} 文件。`)
      return
    }
    setError('')
    useFile(files[0])
  }

  return <section className={`panel project-drop ${dragging ? 'dragging' : ''}`} aria-label="新建项目文件投放区"
    onDragEnter={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      dragDepth.current++
      setDragging(true)
    }}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }}
    onDragLeave={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (!dragDepth.current) setDragging(false)
    }}
    onDrop={event => {
      if (!event.dataTransfer.types.includes('Files') && !event.dataTransfer.files.length) return
      event.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      select(event.dataTransfer.files)
    }}>
    <div className="project-drop-content">
      <span className="small-tile"><FileUp size={22} /></span>
      <div className="project-drop-text">
        <h2>从文件新建项目</h2>
        <p className="muted">{filename || `拖入一个 ${dataFileFormats} 文件，导入时会保存原文件备份。`}</p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <input ref={picker} type="file" accept={dataFileAccept} hidden onChange={event => {
        if (event.currentTarget.files) select(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />
      <button type="button" className="button secondary" onClick={() => picker.current?.click()}>
        {filename ? '更换文件' : '选择文件'}
      </button>
    </div>
    {children}
  </section>
}
