import { useTranslation } from './interface-language'
import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { dataFileAccept, dataFileExtension, dataFileFormats } from './files'

export function ProjectDrop({ filename, useFile, openImport }: {
  openImport?: () => void
  filename?: string
  useFile: (file: File) => void
}) {
  const t = useTranslation()
  const picker = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  function select(files: FileList) {
    if (!files.length) return
    if (files.length !== 1 || !dataFileExtension.test(files[0].name) && (openImport || !/\.lawproj$/iu.test(files[0].name))) {
      setError(t('请选择一个 {formats} 文件。', { formats: openImport ? dataFileFormats : dataFileFormats + ' / .lawproj' }))
      return
    }
    setError('')
    useFile(files[0])
  }

  return <section className={`panel project-drop ${dragging ? 'dragging' : ''}`} aria-label={t(openImport ? '当前项目文件投放区' : '新建项目文件投放区')}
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
      <svg className="import-art" viewBox="0 0 96 86" aria-hidden="true" fill="none">
        <path d="M12 27q0-5 5-5h24l7 8h32q5 0 5 5v37q0 5-5 5H17q-5 0-5-5z" fill="#256956" />
        <g transform="rotate(10 54 43)">
          <rect x="29" y="9" width="48" height="54" rx="4" fill="#ebd6ad" stroke="#ad8c4e"/>
          <path d="M34 21H72m-38 7h38" stroke="#ad8c4e" strokeWidth="2"/>
        </g>
        <g transform="rotate(-8 42 38)">
          <rect x="20" y="6" width="47" height="57" rx="4" fill="#fff" stroke="#5a907e"/>
          <rect x="27" y="14" width="33" height="5" rx="1.3" fill="#6ea997"/>
          <path d="M27 25h33v21H27zM27 32h33m-33 7h33M38 25v21m11-21v21" stroke="#95bbad"/>
        </g>
        <path d="M9 45q-.5-5 5-5h32l7-6h31q5.5 0 5 5l-4 33q0 5-6 5H19q-6 0-6-5z" fill="#478573" stroke="#2d725d"/>
        <path d="M49 69V49m-8 8 8-8 8 8" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      <div className="project-drop-text">
        <h2>{t(openImport ? '拖入现有表格' : '从文件新建项目')}</h2>
        <p className="muted">{filename || t('拖入一个 {formats} 文件，导入时会保存原文件备份。', { formats: dataFileFormats })}</p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {!openImport && <input ref={picker} type="file" accept={dataFileAccept + ',.lawproj'} hidden onChange={event => {
        if (event.currentTarget.files) select(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />}
      <button type="button" className="button secondary" onClick={openImport ?? (() => picker.current?.click())}>
        <Upload size={15} />{t(openImport ? '导入数据' : filename ? '更换文件' : '选择文件')}
      </button>
    </div>
  </section>
}
