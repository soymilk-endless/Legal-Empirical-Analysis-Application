import { memo } from 'react'
import { answerBlocks, answerSpans } from './ai-answer'
import { useTranslation } from './interface-language'
import type { TableStyle } from './empirical-report'

function inline(text: string) {
  return answerSpans(text).map(({ kind, text }, i) => kind === 'strong' ? <strong key={i}>{text}</strong>
    : kind === 'code' ? <code key={i}>{text}</code> : text)
}

export const AiAnswer = memo(function AiAnswer({ text, style = 'three-line' }: { text: string; style?: TableStyle }) {
  const t = useTranslation()
  return <div className="ai-answer" data-table-style={style}>{answerBlocks(text).map((block, i) => {
    if (block.kind === 'table') return <div className="ai-answer-table" key={i}
      role="region" aria-label={t('模型回复中的表格')} tabIndex={0}>
      <table>
        <thead><tr>{block.columns.map((cell, c) => <th scope="col" key={c}>{inline(cell)}</th>)}</tr></thead>
        <tbody>{block.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{inline(cell)}</td>)}</tr>)}</tbody>
      </table>
    </div>
    if (block.kind === 'list') {
      const items = block.items.map((item, j) => <li key={j}>{inline(item)}</li>)
      return block.ordered ? <ol key={i} start={block.start}>{items}</ol> : <ul key={i}>{items}</ul>
    }
    if (block.kind === 'heading') return <h4 key={i}>{inline(block.text)}</h4>
    if (block.kind === 'code') return <pre key={i}><code>{block.text}</code></pre>
    return <p key={i}>{inline(block.text)}</p>
  })}</div>
})
