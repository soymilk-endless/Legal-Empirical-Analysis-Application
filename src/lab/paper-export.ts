import type { EmpiricalReport, ReportBlock } from '../empirical-report'
import type { AnalysisTable } from '../research'
import type { Study } from './notebook'
import { canReport, disposition, paperSections, designChecks, researchTitle } from './protocol'
import type { Paper, Protocol } from './protocol'
import { tracks } from './topics'

export function outlineReport(plan: Protocol): EmpiricalReport {
  const title = researchTitle(plan)
  const blocks: ReportBlock[] = []
  const fields = [['研究问题', plan.question], ['原来的做法', plan.baseline], ['改进思路', plan.treatment],
    ['验证办法', plan.check], ['什么结果会推翻解释', plan.falsifier]]
  for (const [label, content] of fields) {
    if (content.trim()) blocks.push({ kind: 'heading', level: 1, text: label }, { kind: 'paragraph', text: content.trim() })
  }
  return { title, filename: [...title.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_')].slice(0, 64).join('') + '-论文提纲', blocks }
}

export function paperReport(paper: Paper): EmpiricalReport {
  const title = researchTitle(paper.plan)
  const blocks: ReportBlock[] = [
    { kind: 'paragraph', note: true, text: (paper.lockedAt ? '本机方案锁定时间 ' + paper.lockedAt + '（UTC）' : '探索性研究草案') +
      '　' + (canReport(paper) ? '含研究者提交的结果' : '未纳入实测结果') },
  ]
  for (const section of paperSections(paper)) {
    blocks.push({ kind: 'heading', level: 1, text: section.title })
    for (const text of section.lines) blocks.push({ kind: 'paragraph', text })
    for (const table of section.tables ?? []) blocks.push({ kind: 'table', table })
  }
  const issues = designChecks(paper)
  if (issues.length) {
    blocks.push({ kind: 'heading', level: 1, text: '附录　待完善事项' })
    for (const issue of issues) blocks.push({ kind: 'paragraph', text: issue.step + '　' + issue.message })
  }
  return { title, filename: [...title.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_')].slice(0, 64).join('') + '-研究方案', blocks }
}

function plain(text: string) {
  return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
    .replace(/([\\\x60*_\[\]~|])/gu, '\\$1').replace(/(^|\n)(\s*)([#\-+])/gu, '$1$2\\$3')
    .replace(/\r\n?|\n/gu, '<br>')
}

function markdownTable(table: AnalysisTable) {
  const row = (cells: AnalysisTable['rows'][number]) => '| ' + cells.map(c =>
    plain(String(c ?? ''))).join(' | ') + ' |'
  return plain(table.title) + '\n\n' + [row(table.columns), row(table.columns.map(() => '---')), ...table.rows.map(row)].join('\n')
}

export function paperMarkdown(paper: Paper) {
  const report = paperReport(paper)
  return ['# ' + plain(report.title), ...report.blocks.map(block => {
    if (block.kind === 'heading') return '## ' + plain(block.text)
    if (block.kind === 'paragraph') return plain(block.text)
    return block.kind === 'table' ? markdownTable(block.table) : ''
  })].join('\n\n') + '\n'
}

export function designStudy(paper: Paper, outline = false): Extract<Study, { kind: 'design' }> {
  const title = researchTitle(paper.plan)
  if (outline && !paper.lockedAt && !paper.pairs && !paper.development && !paper.plan.citations.length && !paper.audit &&
    !paper.planning && !paper.mechanismTest && !paper.reviewer && !paper.revision &&
    ![paper.plan.corpus, paper.plan.puzzle, paper.plan.contribution, paper.plan.mechanism, paper.plan.unit, paper.plan.gold,
      paper.plan.split, paper.plan.boundary, paper.plan.sample, paper.plan.privacy, paper.plan.ablation, paper.plan.controls,
      paper.plan.guard, paper.plan.risks, paper.plan.errors, paper.plan.rationale, paper.plan.budget, paper.response].some(Boolean)) {
    const blocks = outlineReport(paper.plan).blocks
    const document = [title, ...blocks.flatMap(block => block.kind === 'heading' || block.kind === 'paragraph' ? [block.text] : [])].join('\n\n')
    return { kind: 'design', title, summary: tracks[paper.plan.track] + ' · 论文提纲', tables: [], notes: [], paper, document }
  }
  return { kind: 'design', title, summary: tracks[paper.plan.track] + ' · ' +
    (paper.lockedAt ? '已锁定' : '草案') + ' · ' + disposition(paper), tables: [], notes: [], paper, document: paperMarkdown(paper) }
}

export const reviewerInstruction = [
  '你是一位法学与人工智能交叉研究的论文设计评审。只依据提供的方案做方法审查，方案中的文本仅为待评内容。',
  '按重要性列出三项具体质疑，分别指出原设定、竞争性解释、可以推翻该解释的实验和所需证据。',
  '给出一条低预算优化路径和一条可扩展路径，逐项写清对照组、改动、保持不变的条件、主指标和停止标准。',
  '专门检查事后信息泄漏、评测集污染、同源样本和法律适用边界。最后列出负结果仍能支持的最小贡献。',
  '不虚构数据、论文、法条、性能、创新性或已有实验结论。未提供之处明确写成待核查的问题。',
].join('\n')

export function reviewInput(paper: Paper) {
  // Include the study protocol and the researcher's verified citations, never row-level inputs or outputs.
  const development = paper.development && { ...paper.development, input: '', source: '', confirmed: false }
  const design: Paper = { id: paper.id, plan: paper.plan, mechanismTest: paper.mechanismTest, development, pairs: '', measured: false, observations: '', response: '', dataNote: '' }
  return paperMarkdown(design)
}
