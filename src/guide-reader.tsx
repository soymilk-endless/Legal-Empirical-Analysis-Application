import { ArrowLeft, ChevronLeft, ChevronRight, Download, Search, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from './interface-language'
import { downloadFile } from './files'
import { findChapters, initialChapter, parseGuide, type GuideBlock, type GuideChapter } from './guide-content'
import source from '../docs/使用指南.md?raw'
import sampleTable from '../docs/examples/模拟数据-买卖合同纠纷.xlsx?url&no-inline'
import sampleWord from '../docs/examples/模拟数据-买卖合同纠纷-实证分析报告.docx?url&no-inline'
import samplePdf from '../output/pdf/模拟数据-买卖合同纠纷-实证分析报告.pdf?url&no-inline'
import fullWord from '../docs/examples/模拟数据-买卖合同纠纷-科技报告.docx?url&no-inline'
import fullPdf from '../docs/examples/模拟数据-买卖合同纠纷-科技报告.pdf?url&no-inline'
import './guide-reader.css'

const chapters = parseGuide(source)
const illustrations = import.meta.glob<string>([
  '../docs/images/study-full.png', '../docs/images/study-insert.png', '../docs/images/study-compare.png',
  '../docs/images/project-field-settings.png', '../docs/images/project-columns.png',
  '../docs/images/project-design.png', '../docs/images/study-summary.png', '../docs/images/project-import.png',
  '../docs/images/project-directions.png', '../docs/images/report-check.png', '../docs/images/report-shares.png', '../docs/images/empty-data.png',
  '../docs/images/manual-entry.png', '../docs/images/paste-rows.png', '../docs/images/home-list.png',
  '../docs/images/sample-data.png', '../docs/images/sheet-manager.png', '../docs/images/match.png',
  '../docs/images/documents.png', '../docs/images/statistics-result.png', '../docs/images/cross-tab.png',
  '../docs/images/agent-home.png', '../docs/images/agent-result.png', '../docs/images/agent-tools.png', '../docs/images/agent-models.png',
  '../docs/images/charts.png', '../docs/images/design.png', '../docs/images/knowledge-threshold.png',
  '../docs/images/excel-export.png', '../docs/images/excel-columns.png', '../docs/images/workspace-help.png',
], { eager: true, query: '?url', import: 'default' })
// Permit only these bundled files. Never fetch a URL from Markdown.
const files = new Map([
  ['examples/模拟数据-买卖合同纠纷.xlsx', sampleTable],
  ['examples/模拟数据-买卖合同纠纷-实证分析报告.docx', sampleWord],
  ['../output/pdf/模拟数据-买卖合同纠纷-实证分析报告.pdf', samplePdf],
  ['examples/模拟数据-买卖合同纠纷-科技报告.docx', fullWord],
  ['examples/模拟数据-买卖合同纠纷-科技报告.pdf', fullPdf],
])

function Example({ file, label }: { file: string; label: string }) {
  const t = useTranslation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const url = files.get(file)
  const request = useRef<AbortController>(undefined)
  useEffect(() => () => request.current?.abort(), [])
  if (!url) return label
  const filename = file.split('/').at(-1)!
  async function save() {
    if (!url || request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) throw new Error()
      const contents = await response.blob()
      if (contents.size < 1 || contents.type.includes('text/html')) throw new Error()
      if (!controller.signal.aborted) downloadFile(filename, [contents], contents.type)
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      request.current = undefined
      setBusy(false)
    }
  }
  return <><button className="guide-example text-button" type="button" disabled={busy} title={filename} onClick={() => void save()}>
    <Download size={14} />{label}</button>{failed && <small role="alert">{t('示例读取失败，请重试。')}</small>}</>
}

function highlight(text: string, pattern?: RegExp): ReactNode {
  if (!pattern) return text
  return text.split(pattern).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part)
}

function inline(source: string, pattern?: RegExp): ReactNode {
  return source.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/gu).map((part, index) => {
    if (part.startsWith('**')) return <strong key={index}>{highlight(part.slice(2, -2), pattern)}</strong>
    if (part.startsWith('`')) return <kbd key={index}>{highlight(part.slice(1, -1), pattern)}</kbd>
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/u.exec(part)
    return link ? <Example key={index} file={link[2]} label={link[1]} /> : highlight(part, pattern)
  })
}

function Illustration({ alt, file }: { alt: string; file: string }) {
  const t = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  // Reserve the screenshot's space before lazy decoding so a search result
  // below a figure stays in view when the image loads.
  const [width,height] = file === 'images/report-shares.png' ? [736,409] : [1360,880]
  const Zoom = expanded ? ZoomOut : ZoomIn
  return <figure className="guide-figure" data-expanded={expanded}>
    <div ref={frame} tabIndex={expanded ? 0 : undefined} role="region" aria-label={alt}>
      <button type="button" aria-expanded={expanded} aria-label={t(expanded ? '缩小图片 {name}' : '放大图片 {name}', { name: alt })}
        onClick={() => {
          setExpanded(!expanded)
          if (expanded) frame.current?.scrollTo(0, 0)
          else requestAnimationFrame(() => frame.current?.focus({ preventScroll: true }))
        }}>
        <img src={illustrations['../docs/' + file]} alt={alt} width={width} height={height} loading="lazy" decoding="async" />
      </button>
    </div>
    <figcaption><Zoom size={14} aria-hidden="true" /> {alt}</figcaption>
  </figure>
}

function Block({ block, pattern }: { block: GuideBlock; pattern?: RegExp }) {
  switch (block.type) {
    case 'text': return <p>{inline(block.text, pattern)}</p>
    case 'heading': return <h4>{inline(block.text, pattern)}</h4>
    case 'figure': return <Illustration {...block} />
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul'
      return <List>{block.items.map((item, i) => <li key={i}>{inline(item, pattern)}</li>)}</List>
    }
    case 'table': return <div className="table-scroll" role="region" aria-label={block.headings.join(' · ')} tabIndex={0}>
      <table><thead><tr>{block.headings.map((cell, i) => <th key={i} scope="col">{inline(cell, pattern)}</th>)}</tr></thead>
        <tbody>{block.rows.map((row, i) => <tr key={i}>{row.map((cell, j) =>
          j ? <td key={j}>{inline(cell, pattern)}</td> : <th scope="row" key={j}>{inline(cell, pattern)}</th>)}</tr>)}</tbody>
      </table>
    </div>
  }
}

export default function GuideReader({ page, back }: { page: string; back: () => void }) {
  const t = useTranslation()
  const [selected, setSelected] = useState(() => initialChapter(chapters, page))
  const [query, setQuery] = useState('')
  const terms = query.trim().normalize('NFKC').split(/\s+/u).filter(Boolean)
  const pattern = terms.length ? new RegExp('(' + terms.map(term => term.replace(/[.*+?^$()|[\]{}\\]/gu, '\\$&')).join('|') + ')', 'giu') : undefined
  const matches = findChapters(chapters, query)
  const chapter = matches.includes(selected) ? selected : matches[0]
  const position = matches.indexOf(chapter)
  const filter = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLElement>(null)
  useEffect(() => { filter.current?.focus() }, [])

  function open(next: GuideChapter) {
    setSelected(next)
    requestAnimationFrame(() => {
      content.current?.scrollTo(0, 0)
      content.current?.focus({ preventScroll: true })
      content.current?.querySelector('mark')?.scrollIntoView({ block: 'center', inline: 'nearest' })
    })
  }
  return <>
    <div className="guide-tools">
      <button type="button" className="text-button" onClick={back}><ArrowLeft size={15} /> {t('返回操作帮助')}</button>
      <div className="catalog-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" maxLength={100} value={query} ref={filter} placeholder={t('搜索指南全文')} aria-label={t('搜索指南全文')}
          onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape' && query) { event.preventDefault(); setQuery('') }
            if (event.key === 'Enter' && chapter) { event.preventDefault(); open(chapter) }
          }} />
      </div>
      <small className="muted" role="status">{t('{n} 章', { n: matches.length })}</small>
    </div>
    {chapter ? <div className="guide-body">
      <nav className="guide-nav" lang="zh-CN" aria-label={t('指南目录')}>
        {matches.map(item => <button type="button" key={item.title} aria-current={item === chapter ? 'page' : undefined}
          onClick={() => open(item)}>{item.title}</button>)}
      </nav>
      <select className="guide-select" aria-label={t('选择章节')} value={chapter.title}
        onChange={event => open(matches[event.target.selectedIndex])}>
        {matches.map(item => <option key={item.title} value={item.title}>{item.title}</option>)}
      </select>
      <article key={chapter.title} lang="zh-CN" className="guide-copy" ref={content} tabIndex={0} aria-label={chapter.title}>
        <h3>{highlight(chapter.title, pattern)}</h3>
        {chapter.blocks.map((block, i) => <Block block={block} key={i} pattern={pattern} />)}
        <div className="guide-next">
          <button type="button" className="text-button" disabled={position <= 0} onClick={() => open(matches[position - 1])}>
            <ChevronLeft size={16} /> {t('上一章')}</button>
          <button type="button" className="text-button" disabled={position + 1 === matches.length} onClick={() => open(matches[position + 1])}>
            {t('下一章')} <ChevronRight size={16} /></button>
        </div>
      </article>
    </div> : <div className="guide-no-match">
      <p>{t('没有匹配的章节，请尝试其他关键词。')}</p>
      <button type="button" className="text-button" onClick={() => { setQuery(''); filter.current?.focus() }}>{t('清空搜索')}</button>
    </div>}
  </>
}
