import { print, printWidth } from './report-print'
import { reportLines } from './report-layout'
import type { EmpiricalReport, ReportBlock } from './empirical-report'

// GB/T 7713.3—2014, 4.2 and 5.2.5. The short analysis and a submitted
// technical report share the same evidence. Only an explicit export can add
// attribution, bilingual text or institution-assigned identifiers.
export type Publication = {
  title:string; englishTitle:string; authors:string; organization:string; date:string
  number:string; access:string; funding:string; projectCode:string
  abstract:string; englishAbstract:string; keywords:string; englishKeywords:string
}
export type PublicationDraft = Publication & { introduction:string; conclusion:string }

const terms = [
  ['交叉表','Cross-tabulation'],['二元 Logistic 回归','Binary logistic regression'],['线性回归','Linear regression'],
  ['均值差','Mean difference'],['置信区间','Confidence interval'],['中位数','Median'],['分组比较','Group comparison'],
  ['缺失值','Missing values'],['频数','Frequency'],['相关系数','Correlation coefficient'],['方差分析','Analysis of variance'],
  ['裁判结果','Case outcomes'],['书面凭证','Written evidence'],['审理天数','Case duration'],['买卖合同','Sales contracts'],
  ['判决预测','Judgment prediction'],['法律信息检索','Legal information retrieval'],['合同生成','Contract generation'],
] as const
const firstSection = /^(?:研究问题|引言|研究目的|研究背景|研究背景与目的)$/u
const finalSection = /^(?:结论|结语|总结|主要结论)/u
function section(blocks:ReportBlock[],pattern:RegExp) {
  const index = blocks.findIndex(b => b.kind === 'heading' && pattern.test(b.text.replace(/^\d+[.．、\s]+/u,'')))
  if (index < 0) return
  const paragraph = blocks[index+1]
  return { index,text:paragraph?.kind === 'paragraph' ? paragraph.text : '' }
}

export function publicationDraft(report:EmpiricalReport,now = new Date()):PublicationDraft {
  const { blocks,title } = report
  const keyText = [title,...blocks.map(b => b.kind === 'table' ? b.table.title : b.kind === 'chart' ? b.chart.title : b.text)].join('\n')
  const matches = terms.filter(([word]) => keyText.includes(word)).slice(0,5)
  const purpose = section(blocks,firstSection)?.text ?? ''
  const closing = section(blocks,finalSection)?.text ?? ''
  const main = section(blocks,/^主要发现$/u)?.text
  const firstFinding = blocks.find(b => b.kind === 'paragraph' && /^表\s*\d+显示，/u.test(b.text))
  const chart = blocks.find(b => b.kind === 'chart')
  const finding = main || (firstFinding?.kind === 'paragraph' ? firstFinding.text.replace(/^表\s*\d+显示，/u,'') : chart?.chart.reading)
  const synthetic = /模拟数据/u.test(keyText) && !finding?.includes('模拟数据')
  // Suggestions use only the visible version, including its redactions.
  const summary = [synthetic ? '本报告使用模拟数据。' : '',purpose,finding,closing].filter(Boolean).join('')
  const date = [now.getFullYear(),now.getMonth()+1,now.getDate()].map(v => String(v).padStart(2,'0')).join('-')
  return { title,englishTitle:'',authors:'',organization:'',date,number:'',access:'',funding:'',projectCode:'',
    abstract:summary.length <= 1000 ? summary : '',englishAbstract:'',
    keywords:matches.map(v => v[0]).join('、'),englishKeywords:matches.map(v => v[1]).join(', '),
    introduction:purpose,conclusion:closing }
}

export function keywordList(text:string) {
  return text.split(/[,，;；、\r\n]+/u).map(word => word.trim()).filter(Boolean)
}

const required = {
  title:'中文题名',englishTitle:'英文题名',authors:'作者',organization:'作者单位',date:'完成日期',
  abstract:'中文摘要',englishAbstract:'英文摘要',keywords:'中文关键词',englishKeywords:'英文关键词',
  introduction:'研究目的',conclusion:'结论',
} as const

export function publicationIssues(draft:PublicationDraft) {
  const issues:Partial<Record<keyof PublicationDraft,string>> = {}
  for (const [name,label] of Object.entries(required)) {
    const field = name as keyof PublicationDraft
    if (!draft[field].trim()) issues[field] = '请填写'+label+'。'
  }
  for (const key of ['title','abstract'] as const) {
    if (!issues[key] && !/\p{Script=Han}/u.test(draft[key])) issues[key] = '请核对'+required[key]+'。'
  }
  const date = draft.date.trim()
  if (date && (date.startsWith('0000') || !/^\d{4}-\d\d-\d\d$/u.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date))
    issues.date = '请填写有效的完成日期。'
  for (const key of ['englishTitle','englishAbstract'] as const) {
    if (!issues[key] && !/[a-z]/iu.test(draft[key])) issues[key] = '请核对'+required[key]+'。'
  }
  const cn = keywordList(draft.keywords), en = keywordList(draft.englishKeywords)
  if (cn.length < 3 || cn.length > 8 || new Set(cn.map(v => v.toLowerCase())).size !== cn.length) issues.keywords = '请列出 3 至 8 个不同的中文关键词。'
  if (cn.length !== en.length || en.some(word => !/[a-z]/iu.test(word)) || new Set(en.map(v => v.toLowerCase())).size !== en.length)
    issues.englishKeywords = '请按中文顺序逐一填写英文关键词。'
  if (!issues.title && !issues.englishTitle && !issues.authors && !issues.organization) {
    const {cover,titlePage} = titlePages(draft)
    if ([cover,titlePage].some(lines => layoutHeight(lines) > room))
      issues.title = '封面信息过长，请缩短题名、署名或资助信息。'
  }
  return issues
}

export function technicalReport(base:EmpiricalReport,draft:PublicationDraft):EmpiricalReport {
  const problem = Object.values(publicationIssues(draft))[0]
  if (problem) throw new Error(problem)
  const clean = Object.fromEntries(Object.entries(draft).map(([key,value]) => [key,value.trim()])) as PublicationDraft
  const { introduction,conclusion,...front } = clean
  front.keywords = keywordList(front.keywords).join('、')
  front.englishKeywords = keywordList(front.englishKeywords).join(', ')
  const blocks = base.blocks.flatMap<ReportBlock>(b => {
    if (b.kind!=='table' || b.publicationTable===undefined) return [b]
    return b.publicationTable ? [{kind:'table',table:b.publicationTable}] : []
  })
  function supply(name:RegExp,title:string,text:string,first:boolean) {
    const existing = section(blocks,name)
    const paragraph:ReportBlock = {kind:'paragraph',text}
    if (existing) {
      const index = existing.index+1
      blocks.splice(index,blocks[index]?.kind === 'paragraph' ? 1 : 0,paragraph)
    } else {
      const refs = blocks.findIndex(b => b.kind === 'heading' && /^(?:参考文献|附录)/u.test(b.text))
      const pos = first ? 0 : refs === -1 ? blocks.length : refs
      blocks.splice(pos,0,{kind:'heading',level:1,text:title},paragraph)
    }
  }
  supply(firstSection,'研究目的',introduction,true)
  supply(finalSection,'结论',conclusion,false)
  const title = front.title
  const name = Array.from(title.replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu,'_')).slice(0,68).join('')
  const prefix = base.filename.startsWith('模拟数据-') && !title.includes('模拟数据') ? '模拟数据-' : ''
  return {title,filename:prefix+name+'-科技报告',blocks,tableStyle:'three-line',front}
}

export function roman(number:number) {
  if (!Number.isSafeInteger(number) || number < 1 || number > 3999) throw new RangeError('前置页码超出范围。')
  let rest = number, label = ''
  for (const [value,text] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],
    [40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']] as const) {
    while (rest >= value) { label += text; rest -= value }
  }
  return label
}

export type FrontLine = {
  text:string; size:number; bold?:boolean; centered?:boolean; before?:number; after?:number
  right?:string; total?:boolean; target?:number; indent?:number
}
const head = (text:string):FrontLine => ({text,size:16,bold:true,centered:true,after:21})
const info = (text:string):FrontLine => ({text,size:10.5,after:5})

const line = (label:string,value:string) => value ? [info(label+'　'+value)] : []
const room = print.height-2*print.marginY-37
// Conservative line estimates leave space for system font substitutions in Word.
function measuredLines({text,size,indent=0,target}:FrontLine) {
  const width = printWidth-indent-(target === undefined ? 0:46)
  return reportLines(text,width,s => {
    let em = 0
    for (const c of s) em += /[a-z0-9]/u.test(c) ? .59 : c === ' ' ? .3 : /[A-Z]/u.test(c) ? .84 : 1
    return em*size
  })
}
function layoutHeight(lines:FrontLine[]) {
  return lines.reduce((sum,line) => sum+measuredLines(line).length*line.size*print.lineHeight+
    (line.before ?? 0)+(line.after ?? 0),0)
}
// Keep type sizes fixed even for long metadata. Use a full row for long
// access labels rather than drawing them over the number or shrinking them.
function titlePages(m:Publication) {
  const number = m.number ? '报告编号　'+m.number : ''
  const separate = m.access && Array.from(number+m.access).length*14>printWidth-28
  const labels:FrontLine[] = separate ?
    [...(number ? [{text:number,size:14}] : []),{text:'',right:m.access,size:14,after:36}] :
    [{text:number,right:m.access,size:14,after:76}]
  const cover:FrontLine[] = [
    ...labels,
    {text:'科技报告',size:16,bold:true,centered:true,after:34},
    {text:m.title,size:22,bold:true,centered:true,after:14},
    {text:m.englishTitle,size:18,centered:true,after:75},
    ...[m.authors,m.organization,m.date].map(text => ({text,size:14,centered:true,after:10})),
    ...[...line('资助机构',m.funding),...line('项目编号',m.projectCode)].map(item => ({...item,size:14})),
  ]
  const titlePage:FrontLine[] = [
    head('题名页'),
    {text:m.title,size:22,bold:true,centered:true,before:40,after:14},
    {text:m.englishTitle,size:18,centered:true,after:52},
    ...[...line('报告类型','分析报告'),...line('报告编号',m.number),...line('密级或使用范围',m.access),
      ...line('作者',m.authors),...line('作者单位',m.organization),...line('完成日期',m.date),
      ...line('资助机构',m.funding),...line('项目编号',m.projectCode)].map(item => ({...item,size:14,after:10})),
  ]
  for (const lines of [cover,titlePage]) {
    const height = layoutHeight(lines)
    if (height <= room) continue
    const space = lines.reduce((n,v) => n+(v.before ?? 0)+(v.after ?? 0),0)
    const scale = Math.max(.2,1-(height-room+6)/space)
    for (const item of lines) {
      if (item.before) item.before = Math.floor(item.before*scale)
      if (item.after) item.after = Math.floor(item.after*scale)
    }
  }
  return {cover,titlePage}
}

// Front matter is generated from one normalized record in both formats.
// Page references are indices into the numbered body, never user-provided
// page numbers or links. A split matrix gets a single index entry.
export function frontSections(report:EmpiricalReport) {
  const m = report.front!
  const {cover,titlePage} = titlePages(m)
  const record = [head('辑要页'),info('题名　'+m.title),info('英文题名　'+m.englishTitle),
    info('作者　'+m.authors),info('作者单位　'+m.organization),info('完成日期　'+m.date),
    ...line('报告编号',m.number),...line('密级或使用范围',m.access),
    ...line('资助机构',m.funding),...line('项目编号',m.projectCode),
    {...info('报告总页数　'),total:true},
    {...info('摘要'),bold:true,before:9},info(m.abstract),{...info('关键词　'+m.keywords),before:6},
    info('Keywords　'+m.englishKeywords)]
  const abstract = [head('Abstract'),{...info(m.englishTitle),centered:true,after:17},info(m.englishAbstract),
    {...info('Keywords　'+m.englishKeywords),before:10}]
  const contents = [head('目次')], tables:FrontLine[] = [], figures:FrontLine[] = []
  const seen = new Set<string>()
  report.blocks.forEach((block,target) => {
    if (block.kind === 'heading') contents.push({...info(block.text),target,indent:block.level===2 ? 21 : 0})
    if (block.kind === 'chart') figures.push({...info(block.caption),target})
    if (block.kind === 'table') {
      const text = block.table.title.replace(/（\d+\/\d+）$/u,'')
      if (!seen.has(text)) tables.push({...info(text),target})
      seen.add(text)
    }
  })
  const lists:FrontLine[] = []
  if (figures.length+tables.length >= 3) {
    if (figures.length) lists.push(head('插图清单'),...figures)
    if (tables.length) lists.push({...head('附表清单'),before:lists.length ? 20:0},...tables)
  }
  const pages = [record,abstract,contents,...(lists.length ? [lists] : [])].flatMap(frontPages)
  // A separate title page is optional. Use it when the body would otherwise
  // switch folio series on a verso. Word-compatible editors may silently
  // count a blank sheet there even if they omit it from the visible document.
  if (pages.length % 2) pages.unshift(titlePage)
  return [cover,...pages]
}

// Reserve space for font substitution on other computers. Keep headings with
// the next entry and split a long abstract only at measured line boundaries.
function frontPages(input:FrontLine[]) {
  const pages:FrontLine[][] = [[]]
  let left = room
  function nextPage() {
    pages.push([])
    left = room
  }
  for (const [index,item] of input.entries()) {
    const {before=0,after=0,size} = item
    const lead = size*print.lineHeight
    const lines = measuredLines(item)
    const need = lead*lines.length+after+before
    const next = input[index+1]
    const keep = item.bold && next ? Math.min(3,measuredLines(next).length)*next.size*print.lineHeight : 0
    if (left < room && left < Math.min(need,3*lead+after+before)+keep) nextPage()
    if (need <= left) {
      pages.at(-1)!.push(item)
      left -= need
      continue
    }
    if (need <= room && !input[index-1]?.bold) {
      nextPage()
      pages.at(-1)!.push(item)
      left -= need
      continue
    }
    // Split by offsets in the original paragraph. Reconstructing text by
    // joining rendered lines changes spaces, punctuation and hyphenated words.
    const text = item.text.replace(/\r\n?/gu,'\n')
    let offset = 0, start = 0
    while (start < lines.length) {
      if (left<lead*3+before+after) nextPage()
      let stop = Math.min(lines.length,start+Math.max(1,Math.floor((left-before-after)/lead)))
      if (stop===lines.length-1 && stop>start+2) stop--
      // Prefer the preceding hard break to leaving one fragment of a
      // paragraph at the top of the next page.
      if (stop<lines.length && stop>start+3) {
        const tail = text.slice(offset)
        let cursor = 0, lastBreak = 0
        for (let i=start;i<stop;i++) {
          const at = tail.indexOf(lines[i],cursor)
          if (at<0) break
          cursor = at+lines[i].length
          if (tail[cursor]==='\n') { cursor++; lastBreak = i+1 }
        }
        if (lastBreak>start && stop-lastBreak<=3) stop = lastBreak
      }
      const pos = offset
      for (let i=start;i<stop;i++) {
        if (!lines[i]) {
          const end = text.indexOf('\n',offset)
          offset = end === -1 ? offset : end+1
        } else {
          const at = text.indexOf(lines[i],offset)
          if (at === -1) throw new Error('请核对摘要中的换行。')
          offset = at+lines[i].length
          if (text[offset]==='\n') offset++
        }
      }
      if (stop === lines.length) offset = text.length
      pages.at(-1)!.push({...item,text:text.slice(pos,offset)})
      left -= (stop-start)*lead+after+before
      start = stop
      if (start < lines.length) nextPage()
    }
  }
  return pages
}
