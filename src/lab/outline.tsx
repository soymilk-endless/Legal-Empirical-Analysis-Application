import { useState } from 'react'
import { FileText, ListChecks } from 'lucide-react'
import { downloadFile } from '../files'
import { useTranslation } from '../interface-language'
import { errorMessage } from '../ui'
import { outlineReport } from './paper-export'
import type { Paper, Protocol } from './protocol'

export function Outline({ paper, edit, projectQuestion }: {
  paper: Paper; edit: (change: Partial<Protocol>) => void; projectQuestion?: string
}) {
  const t = useTranslation()
  const { plan, lockedAt } = paper
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  async function download() {
    setBusy(true); setProblem('')
    try {
      const report = outlineReport(plan)
      const { reportDocx, docxType } = await import('../report-docx')
      downloadFile(report.filename + '.docx', [reportDocx(report)], docxType)
    } catch (error) { setProblem(errorMessage(error)) }
    finally { setBusy(false) }
  }
  function text(id: 'question' | 'baseline' | 'treatment' | 'check' | 'falsifier', label: string, rows: number) {
    return <label>{t(label)}<textarea id={'design-' + id} disabled={!!lockedAt} rows={rows} maxLength={4000}
      value={plan[id]} onChange={e => edit({ [id]: e.target.value })} /></label>
  }
  return <div className="lab-outline">
    <section className="panel">
      <div className="panel-header wrap">
        <h2>{t('论文提纲')}</h2>
        <button type="button" className="text-button" disabled={busy} onClick={() => void download()}>
          <FileText size={16} />{t('导出提纲 Word')}</button>
      </div>
      <fieldset className="lab-controls panel-body" disabled={!!lockedAt}>
        {problem && <p className="error" role="alert">{t(problem)}</p>}
        <label>{t('论文题目')}<input id="design-title" value={plan.title} maxLength={160} onChange={e => edit({ title: e.target.value })} /></label>
        {text('question', '研究问题', 2)}
        {projectQuestion && !plan.question.includes(projectQuestion) && !lockedAt &&
          <div className="actions wrap lab-project-question">
            <small>{t('当前项目的研究问题')} · {projectQuestion}</small>
            <button type="button" className="text-button" disabled={plan.question.length + projectQuestion.length + 1 > 4000}
              onClick={() => edit({ question: [plan.question, projectQuestion].filter(Boolean).join('\n') })}>
              {t('追加到研究问题')}</button>
          </div>}
        {text('treatment', '改进思路', 3)}
        <details className="outline-extra" open={!!plan.baseline}>
          <summary>{t('原有做法（选填）')}</summary>
          {text('baseline', '原来的做法', 2)}
        </details>
      </fieldset>
    </section>
    <section className="panel lab-outline-check">
      <div className="panel-header"><h2><ListChecks size={17} />{t('怎样验证改进')}</h2></div>
      <fieldset className="lab-controls panel-body" disabled={!!lockedAt}>
        {text('check', '验证办法', 6)}
        <details className="outline-extra" open={!!plan.falsifier}>
          <summary>{t('反证条件（选填）')}</summary>
          {text('falsifier', '什么结果会推翻解释', 3)}
        </details>
      </fieldset>
      <p className="panel-footer muted">{t(lockedAt ? '方案已锁定。进入详细设计可另起修订版。' :
        paper.pairs || paper.development ? '在详细设计中查看已有实验记录与结果。' : '需要补充文献、数据或实验结果时，进入详细设计。')}</p>
    </section>
  </div>
}
