import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowDownToLine, FileUp, FolderOpen, Play, Plus, RefreshCw, Search } from 'lucide-react'
import { documentColumns, documentNumber, documentValues } from './document-batch'
import { batchExportOptions, batchProjectDataset, exportBatchPart, exportPartSize, type BatchExport } from './document-batch-export'
import { loadBatchSource, runDocumentBatch } from './document-batch-run'
import { addBatchFiles, countKey, createBatch, currentDetail, listBatches, onDocumentBatchRemoved, readBatchPage, readBatchRow, rowSourceKey, sourceKey, toggleBatchExclusion,
  type Batch, type BatchRow, type Counts, type ReadyRow } from './document-batch-store'
import { collectDocuments, droppedDocuments, pickedDocuments, type DocumentInput } from './document-input'
import { documentAccept, supportsLegacyWord } from './document-formats'
import { dataFileAccept, dataFileExtension, dataFileFormats } from './files'
import { dateTime, numberText, type Dataset } from './research'
import { Metrics, Modal, Paginated, PageHeading, errorMessage } from './ui'

import { documentTables, parseDocumentNumber, statusLabel, statusNames, type DocumentTable } from './document-observations'

const DocumentBatchReview = lazy(() => import('./document-batch-review').then(m => ({ default: m.DocumentBatchReview })))

export function DocumentBatchPage({ importData, importTables, projectActions, pendingWork }: {
  pendingWork: (value: boolean) => void
  importData: (data: Dataset) => void
  importTables: (files: File[]) => void
  projectActions?: ReactNode
}) {
  const t = useTranslation()
  const [batches, setBatches] = useState<Batch[]>([])
  const [batch, setBatch] = useState<Batch>()
  const [ready, setReady] = useState(false)
  const [readAttempt, setReadAttempt] = useState(0)
  const [working, setWorking] = useState<'running' | 'other'>()
  const [stopping, setStopping] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState<number>()
  const [dragging, setDragging] = useState(false)
  const [detail, setDetail] = useState<{ canonical?: ReadyRow; source: BatchRow; column?: string }>()
  const [coding, setCoding] = useState<ReadyRow>()
  const [number, setNumber] = useState('')
  const [table, setTable] = useState<DocumentTable>('documents')
  const [kind, setKind] = useState<BatchExport>('csv')
  const [part, setPart] = useState(1)
  const [filter, setFilter] = useState<keyof Counts | ''>('')
  const files = useRef(new Map<string, File>())
  const stop = useRef(false)
  const busy = useRef(false)
  const dragDepth = useRef(0)
  const filePicker = useRef<HTMLInputElement>(null)
  const folderPicker = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let ignore = false
    listBatches().then(all => {
      if (ignore) return
      setBatches(all)
      setBatch(all[0])
      setReady(true)
    }, problem => {
      if (!ignore) setError(errorMessage(problem))
    })
    return () => { ignore = true }
  }, [readAttempt])
  useEffect(() => onDocumentBatchRemoved(id => {
    setBatches(items => items.filter(item => item.id !== id))
    if (batch?.id === id) {
      files.current.clear()
      setBatch(undefined)
      setDetail(undefined)
      setCoding(undefined)
      setNotice('')
    }
  }), [batch?.id])

  async function refresh(id: string) {
    const all = await listBatches()
    setBatches(all)
    setBatch(all.find(item => item.id === id))
  }

  async function action(type: 'running' | 'other', work: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setWorking(type)
    setNotice('')
    setError('')
    try { await work() } catch (problem) { setError(errorMessage(problem)) }
    finally {
      busy.current = false
      setWorking(undefined)
    }
  }

  function select(id: string) {
    files.current.clear()
    setBatch(batches.find(item => item.id === id))
    setNotice('')
    setError('')
    setPart(1)
    setFilter('')
    setNumber('')
    setTable('documents')
  }

  function addInputs(inputs: Iterable<DocumentInput> | AsyncIterable<DocumentInput>) {
    if (!ready) return
    void action('other', async () => {
      setScanning(0)
      try {
        const { documents, skipped, errors } = await collectDocuments(inputs, setScanning)
        const problem = [...errors.slice(0, 3), errors.length > 3 ? `另有 ${errors.length - 3} 项未能读取。` : ''].join(' ').trim()
        if (!documents.length) throw new Error(problem || '所选内容没有可处理的文书。请检查文件格式。')
        setScanning(documents.length)
        const target = batch ?? await createBatch(`批次 ${dateTime(new Date().toISOString())}`)
        try {
          for (const { file, path } of documents) files.current.set(sourceKey(file, path), file)
          const added = await addBatchFiles(target.id, documents)
          const count = (added.batch?.total ?? target.total) - target.total
          setNotice([
            count ? `已添加 ${numberText(count)} 份文书。` : '',
            added.attached ? `已重新关联 ${numberText(added.attached)} 份批次文件。` : '',
            skipped ? `已略过 ${numberText(skipped)} 个临时文件或不支持的文件。` : '',
          ].filter(Boolean).join(' '))
          if (problem) setError(problem)
        } finally {
          await refresh(target.id)
        }
      } finally {
        setScanning(undefined)
      }
    })
  }

  async function routeInputs(inputs: Iterable<DocumentInput> | AsyncIterable<DocumentInput>) {
    const sheets: File[] = []
    const documents: DocumentInput[] = []
    try {
      for await (const input of inputs) {
        if (dataFileExtension.test(input.file.name)) sheets.push(input.file)
        else documents.push(input)
      }
    } catch (problem) { setError(errorMessage(problem)) }
    if (documents.length) {
      if (ready) addInputs(documents)
      else setError('本地文书批次尚未就绪，文书可稍后重新添加。')
    }
    if (sheets.length) importTables(sheets)
  }

  function run(mode: 'pending' | 'retry' | 'refresh', only?: number) {
    if (!batch) return
    void action('running', async () => {
      stop.current = false
      setStopping(false)
      let lastPaint = 0
      try {
        const output = await runDocumentBatch(batch, mode, row => files.current.get(rowSourceKey(row)), () => stop.current, next => {
          const now = Date.now()
          if (now - lastPaint >= 125) {
            lastPaint = now
            setBatch(next)
          }
        }, only)
        setNotice([
          stop.current ? '已在文书处理完成后暂停。' : '',
          `本次${mode === 'refresh' ? '补摘' : '处理'} ${numberText(output.processed)} 份文书。`,
          output.failed ? `${numberText(output.failed)} 份${mode === 'refresh' ? '补摘未成功，旧记录仍可查看' : '读取失败'}。` : '',
          output.missing ? `${numberText(output.missing)} 份需要重新关联原文件、文件夹或 ZIP。` : '',
        ].filter(Boolean).join(' '))
      } finally {
        await refresh(batch.id)
        setStopping(false)
      }
    })
  }

  function inspect(row: BatchRow | string, column?: string) {
    if (!batch) return
    void action('other', async () => {
      const index = typeof row === 'string' ? parseDocumentNumber(row) : row.number
      if (!index || index > batch.total) throw new Error('请输入当前批次的文书编号，例如 W0001。')
      const source = await readBatchRow(batch.id, index)
      if (!source) throw new Error('文书记录已变化，请重新打开批次。')
      const canonical = source.status === 'duplicate' ? await readBatchRow(source.batchId, source.canonical) : source
      if (column === 'coding' && source.status === 'ready') setCoding(source)
      else setDetail({ canonical: canonical?.status === 'ready' ? canonical : undefined, source, column })
    })
  }

  function exclude(row: BatchRow) {
    void action('other', async () => {
      const updated = await toggleBatchExclusion(row)
      setBatch(updated)
      setBatches(all => all.map(item => item.id === updated.id ? updated : item))
    })
  }

  const counts = batch?.counts
  const running = working === 'running'
  const activeTotal = batch && counts ? batch.total - (counts.excluded ?? 0) : 0
  const processed = counts ? activeTotal - counts.pending : 0
  const extracted = counts ? counts.passed + counts.review + counts.outside : 0
  const activeFilter = filter && counts?.[filter] ? filter : ''
  const oldCount = Math.max(0, extracted - (batch?.excerptCount ?? 0))
  const partCount = batch ? Math.max(1, Math.ceil(batch.total / exportPartSize)) : 1
  const disabled = !ready || !!working
  const inProgress = !!(working || coding || scanning !== undefined || counts?.pending && files.current.size)
  useEffect(() => pendingWork(inProgress), [inProgress, pendingWork])
  const criminal = counts && (counts.passed || counts.review)
  const output = table === 'audit' || extracted && (table === 'documents' || criminal) ? table : extracted ? 'documents' : 'audit'
  const detailed = output === 'offenses' || output === 'sentences'
  const canOutput = !disabled && (!detailed || !!counts?.passed)

  return <>
    <PageHeading compact title={t('数据预处理')} actions={<>
      <input type="file" ref={filePicker} accept={`${dataFileAccept},${documentAccept()},.zip`} multiple hidden
        onChange={event => {
          if (event.currentTarget.files?.length) void routeInputs(pickedDocuments(event.currentTarget.files))
          event.currentTarget.value = ''
        }} />
      <input type="file" ref={node => { folderPicker.current = node; node?.setAttribute('webkitdirectory', '') }} multiple hidden
        onChange={event => {
          if (event.currentTarget.files?.length) void routeInputs(pickedDocuments(event.currentTarget.files))
          event.currentTarget.value = ''
        }} />
      <button type="button" className="button secondary" onClick={() => filePicker.current?.click()} disabled={disabled}>
        <Plus size={17} />{t('选择文件')}
      </button>
      <button type="button" className="button secondary" onClick={() => folderPicker.current?.click()} disabled={disabled}>
        <FolderOpen size={17} />{t('选择文件夹')}
      </button>
      {!!counts?.pending && <button type="button" className="button primary" onClick={() => run('pending')} disabled={disabled}>
        <Play size={16} />{processed ? t('继续处理') : t('开始处理')}
      </button>}
      {projectActions}
    </>}>{t('整理多个工作表，或从裁判文书中摘取研究字段。')}</PageHeading>
    <section className={`panel project-drop${dragging ? ' dragging' : ''}`} aria-label={t('预处理文件投放区')}
      onDragEnter={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        dragDepth.current++
        if (!working) setDragging(true)
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = working ? 'none' : 'copy'
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragging(false)
      }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes('Files') && !event.dataTransfer.files.length) return
        event.preventDefault()
        dragDepth.current = 0
        setDragging(false)
        if (!working) void routeInputs(droppedDocuments(event.dataTransfer))
      }}>
      <div className="project-drop-content">
        <span className="small-tile"><FileUp size={22} aria-hidden="true" /></span>
        <div className="project-drop-text">
          <h2>{dragging ? t('松开以添加文件') : t('拖入文件、文件夹或文书 ZIP')}</h2>
          <p className="muted">{t('表格支持 {formats}。文书支持带文字层的 PDF、{word}、Markdown 和 TXT。', {
            formats: dataFileFormats, word: supportsLegacyWord() ? 'DOCX、DOC' : 'DOCX',
          })}</p>
          {scanning !== undefined && <p role="status">{scanning ? `已识别 ${numberText(scanning)} 份文书，正在添加…` : t('正在读取文件和压缩包…')}</p>}
        </div>
      </div>
    </section>
    {!!batches.length && <div className="actions wrap batch-controls">
      <label className="batch-select batch-picker">{t('批次')}
        <select aria-label={t('批次')} value={batch?.id ?? ''} onChange={event => select(event.target.value)} disabled={disabled}>
          <option value="">{t('新批次')}</option>
          {batches.map(record => <option value={record.id} key={record.id}>{record.label} · {record.total} 份</option>)}
        </select>
      </label>
      {!!batch && <>
        <button type="button" className="button secondary" disabled={disabled} onClick={() => select('')}>{t('新建批次')}</button>
        <button type="button" className="icon-button" title={t('刷新批次')} aria-label={t('刷新批次')} disabled={disabled}
          onClick={() => void action('other', () => refresh(batch.id))}><RefreshCw size={16} /></button>
      </>}
    </div>}
    {!ready && !error && <p className="notice" role="status">{t('正在读取本地批次…')}</p>}
    {error && <div className="error storage-issue" role="alert">
      <span>{error}</span>
      {!ready && <button type="button" className="button secondary" onClick={() => {
        setError('')
        setReadAttempt(attempt => attempt + 1)
      }}>{t('重试读取批次')}</button>}
    </div>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {batch && counts ? <>
      <Metrics items={[
        { label: '文书总数', value: batch.total },
        { label: '已摘取', value: extracted },
        { label: '待处理', value: counts.pending },
        ...(counts.review ? [{ label: '刑事待复核', value: counts.review }] : []),
        ...(counts.failed ? [{ label: '处理失败', value: counts.failed }] : []),
        ...(counts.excluded ? [{ label: '已排除', value: counts.excluded }] : []),
      ]} />
      {running && <div className="panel batch-progress">
        <div>
          <p role="status">{stopping ? t('当前文件完成后暂停') : `已处理 ${processed} / ${activeTotal}`}</p>
          <progress value={processed} max={activeTotal || 1} aria-label={t('文书处理进度')} />
        </div>
        <button type="button" className="button secondary" disabled={stopping} onClick={() => {
          stop.current = true
          setStopping(true)
        }}>{t('处理完当前文件后暂停')}</button>
      </div>}
      <section className="panel">
        <div className="panel-header wrap">
          <h2>{t('文书摘取')}</h2>
          <form className="batch-locate" onSubmit={event => { event.preventDefault(); inspect(number) }}>
            <input type="search" aria-label={t('文书编号')} placeholder={t('输入编号定位')} value={number}
              onChange={e => setNumber(e.target.value)} maxLength={30} />
            <button type="submit" className="icon-button" aria-label={t('定位文书')} title={t('定位文书')} disabled={disabled || !number.trim()}>
              <Search size={16} /></button>
          </form>
          <select aria-label={t('按处理状态筛选')} className="batch-state" value={activeFilter}
            onChange={event => setFilter(event.target.value as keyof Counts | '')}>
            <option value="">{t('全部文书')} · {numberText(batch.total)}</option>
            {(['pending', 'review', 'passed', 'outside', 'failed', 'duplicate', 'excluded'] as const).map(key =>
              !!counts[key] && <option key={key} value={key}>{t(key === 'outside' ? '其他已摘取文书' : statusNames[key])} · {numberText(counts[key] ?? 0)}</option>)}
          </select>
          {!!counts.failed && <button type="button" className="button secondary" disabled={disabled}
            onClick={() => run('retry')}>{t('重试失败文书')}</button>}
          {!!oldCount && <button type="button" className="button secondary" disabled={disabled}
            onClick={() => run('refresh')}>补摘旧记录（{numberText(oldCount)}）</button>}
        </div>
        {!!oldCount && <p className="table-note">{t('旧记录的正文缺列时，拖入原文件重新关联，再点击「补摘旧记录」。')}</p>}
        <Paginated key={`${batch.id}:${activeFilter}`} count={activeFilter ? counts[activeFilter] ?? 0 : batch.total}>{(start, end) =>
          <BatchTable batch={batch} start={start} end={end} filter={activeFilter || undefined} disabled={disabled} inspect={inspect} />
        }</Paginated>
      </section>
      {batch.total > 0 && <section className="panel batch-output">
        <div className="panel-header"><h2>{t('导出与导入项目')}</h2></div>
        <div className="actions wrap batch-controls">
          <label className="batch-select">{t('数据表')}<select aria-label={t('选择输出表')} value={output} disabled={disabled}
            onChange={e => { setTable(e.target.value as DocumentTable); setPart(1) }}>
            {!!extracted && <option value="documents">{t(documentTables.documents)}</option>}
            {!!criminal && <>
              <option value="offenses">{t('单罪裁判')}</option>
              <option value="sentences">{t('刑罚明细')}</option>
            </>}
            <option value="audit">{t('处理清单')}</option>
          </select></label>
          <label className="batch-select">{t('导出格式')}<select data-tip-options value={kind} disabled={disabled}
            onChange={event => { setKind(event.target.value as BatchExport); setPart(1) }}>
            {batchExportOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select></label>
          {partCount > 1 && <label className="batch-select"><TechnicalText text="分片（共" passive /> {partCount} 份）
            <input type="number" min={1} max={partCount} value={part} disabled={disabled}
              onChange={event => setPart(event.target.valueAsNumber || 1)} />
          </label>}
          <button type="button" className="button secondary" disabled={!canOutput || part < 1 || part > partCount || !Number.isInteger(part)}
            onClick={() => void action('other', async () => setNotice(await exportBatchPart(batch, kind, part, output)))}>
            <ArrowDownToLine size={16} /><TechnicalText text={partCount > 1 ? t('下载所选分片') : t('下载')} passive />
          </button>
          <button type="button" className="button primary" disabled={!canOutput}
            onClick={() => void action('other', async () => importData(await batchProjectDataset(batch, output)))}>
            {t('导入项目')}
          </button>
        </div>
        <p className="table-note">{t(output === 'documents' ? '每份已摘取文书一行，共九列。' :
          output === 'audit' ? '每份文书一行，含处理状态和纳入数量，省略文件名与正文。' :
          output === 'offenses' ? '仅纳入已通过的刑事明细，每项单罪裁判一行，含无罪与免罚。' :
          '仅纳入已通过的刑事明细，每项刑罚一行。宣告刑和决定执行刑须分开统计。')}
          {' '}{t('列表筛选只影响查看，导入项目使用整个批次。')}
          {partCount > 1 && ' ' + t('每个下载分片按原编号划分，最多含 100 份文书。')}</p>
      </section>}
    </> : null}
    {coding && <Suspense fallback={<p role="status">{t('正在读取复核记录…')}</p>}>
      <DocumentBatchReview key={coding.number} sourceRow={coding} row={coding} files={files.current}
        onSaved={(updated, row) => {
          setBatch(updated)
          setBatches(all => all.map(item => item.id === updated.id ? updated : item))
          setCoding(row)
        }} close={() => setCoding(undefined)} />
    </Suspense>}
    {detail && <ExtractionDialog review={row => { setDetail(undefined); setCoding(row) }} key={detail.source.number} {...detail} files={files.current} close={() => setDetail(undefined)}
      retry={number => { setDetail(undefined); run('retry', number) }}
      exclude={row => { setDetail(undefined); exclude(row) }}
      refresh={number => { setDetail(undefined); run('refresh', number) }} />}
  </>
}

function BatchTable({ batch, start, end, filter, disabled, inspect }: {
  batch: Batch; start: number; end: number; filter?: keyof Counts; disabled: boolean
  inspect: (row: BatchRow, column?: string) => void
}) {
  const t = useTranslation()
  const [data, setData] = useState<{ start: number; batchId: string; rows: BatchRow[] }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let ignore = false
    readBatchPage(batch.id, start, end, filter).then(rows => {
      if (!ignore) {
        setData({ start, batchId: batch.id, rows })
        setError('')
      }
    }, () => { if (!ignore) setError('无法读取本页批次记录。') })
    return () => { ignore = true }
  }, [batch, start, end, filter])
  const rows = data?.start === start && data.batchId === batch.id ? data.rows : []
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={t('裁判文书摘取表')}>
    <table className="batch-extract-table">
      <thead><tr><th scope="col">{t('编号')}</th><th scope="col">{t('处理状态')}</th>{documentColumns.slice(1).map(([id, name]) => <th scope="col" key={id}><TechnicalText text={name} /></th>)}</tr></thead>
      <tbody>{rows.map(row => {
        const values = documentValues(row.number, row.status === 'ready' ? row.analysis.judgment : undefined)
        return <tr key={row.number}>
          <th scope="row"><button type="button" className="text-button" disabled={disabled} title={row.path}
            onClick={() => inspect(row)}>{values[0]}</button></th>
          <td className="batch-status" data-kind={countKey(row)}>
            {row.status === 'ready' && currentDetail(row).state !== '范围外' ?
              <button type="button" className="text-button" aria-label={t('复核 {id}', { id: values[0] ?? '' })}
                disabled={disabled} onClick={() => inspect(row, 'coding')}>{t(statusLabel(row))} ↗</button> :
              <span>{t(statusLabel(row))}</span>}
          </td>
          {row.status !== 'ready' ? <td colSpan={8} className="batch-not-ready">
            <span>{row.name}</span>{row.status === 'failed' && <small>{row.message}</small>}
          </td> : documentColumns.slice(1).map(([id, label], index) => {
            const value = values[index + 1]
            const full = value === null ? '' : String(value)
            const long = id === 'title' || index >= 4
            return <td key={id} className={long ? 'batch-extract-text' : undefined}>
              {long && full ? <button type="button" className="batch-extract-cell" disabled={disabled}
                onClick={() => inspect(row, id)} aria-label={`查看 ${documentNumber(row.number)} 的${label}`}>
                {full.length > 140 ? full.slice(0, 140) + '…' : full}
              </button> : full || <span className="muted">—</span>}
            </td>
          })}
        </tr>
      })}</tbody>
    </table>
    {error && <p className="error" role="alert">{error}</p>}
  </div>
}

function ExtractionDialog({ canonical, source, column, files, close, retry, exclude, refresh, review }: {
  review: (row: ReadyRow) => void
  canonical?: ReadyRow; source: BatchRow; column?: string; files: Map<string, File>; close: () => void
  retry: (number: number) => void; exclude: (row: BatchRow) => void; refresh: (number: number) => void
}) {
  const t = useTranslation()
  const [original, setOriginal] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const values = documentValues(source.number, canonical?.analysis.judgment)
  const focused = column && documentColumns.findIndex(([id]) => id === column)
  const index = typeof focused === 'number' && focused > 0 ? focused : undefined
  const title = index === undefined ? documentNumber(source.number) + ' 文书摘取' : documentColumns[index][1]
  const message = source.status === 'failed' ? source.message : source.status === 'excluded' ? '此文书已排除。' :
    source.status === 'pending' ? '此文书待处理。' : ''
  async function showSource(replacement?: File) {
    setReading(true)
    setError('')
    try {
      const row = canonical ?? source
      const document = await loadBatchSource(row, files, replacement)
      if (replacement) files.set(rowSourceKey(row), replacement)
      setOriginal(document.text)
    } catch (problem) { setError(errorMessage(problem)) }
    finally { setReading(false) }
  }

  return <Modal title={title} close={close} className="batch-review-dialog">
    <div className="dialog-body form-stack">
      <p className="muted">{source.path}</p>
      {canonical && <input ref={picker} type="file" accept={documentAccept()} hidden onChange={e => {
        const file = e.currentTarget.files?.[0]
        e.currentTarget.value = ''
        if (file) void showSource(file)
      }} />}
      {canonical && !canonical.sourceDigest &&
        <small className="muted">{t('此记录没有内容校验值，重新关联时仅比对文件名、大小和修改时间。')}</small>}
      {source.status === 'duplicate' && <p className="muted">旧批次中的重复文书，原记录 {documentNumber(source.canonical)}。</p>}
      {message && <p className={source.status === 'failed' ? 'error' : 'notice'}>{message}</p>}
      {canonical && canonical.analysis.judgment.issues.length > 0 &&
        <p className="notice">{canonical.analysis.judgment.issues.join('、')}</p>}
      {canonical && (index !== undefined
        ? <p className="batch-extracted-content">{values[index] ?? t('未摘取到内容。')}</p>
        : <dl className="batch-extracted-fields">{documentColumns.map(([id, label], i) => <div key={id}>
          <dt><TechnicalText text={label} /></dt><dd>{values[i] ?? '—'}</dd>
        </div>)}</dl>)}
      {error && <p className="error" role="alert">{error}</p>}
      {original && <section><h3>{t('原文')}</h3><textarea className="batch-source-box" readOnly value={original} rows={14} aria-label={t('文书原文')} /></section>}
    </div>
    <div className="dialog-actions wrap">
      {canonical && currentDetail(canonical).state !== '范围外' &&
        <button type="button" className="button secondary" disabled={reading} onClick={() => review(canonical)}>{t('复核刑事明细')}</button>}
      {canonical && <button type="button" className="button secondary" disabled={reading}
        onClick={() => picker.current?.click()}>{t('重新选择原文件')}</button>}
      {canonical && <button type="button" className="button secondary" disabled={reading}
        onClick={() => original ? setOriginal('') : void showSource()}>{reading ? t('正在读取…') : original ? t('收起原文') : t('查看原文')}</button>}
      {canonical && !canonical.analysis.judgment.extract && source.status === 'ready' &&
        <button type="button" className="button secondary" disabled={reading} onClick={() => refresh(source.number)}>{t('补摘此文书')}</button>}
      {source.status === 'failed' && <button type="button" className="button secondary" onClick={() => retry(source.number)}>{t('重试')}</button>}
      {(source.status === 'pending' || source.status === 'excluded') && <button type="button" className="button secondary"
        onClick={() => exclude(source)}>{source.status === 'excluded' ? t('恢复处理') : t('排除文书')}</button>}
      <button type="button" className="button primary" onClick={close}>{t('关闭')}</button>
    </div>
  </Modal>
}
