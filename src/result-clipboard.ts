import { invoke, isTauri } from '@tauri-apps/api/core'
import type { AnalysisTable, Cell } from './research'

type ClipboardContent = { text: string; html?: string }

function cellText(value: Cell | undefined, missing = '') {
  return value == null || (typeof value === 'number' && !Number.isFinite(value)) ? missing : String(value)
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function tsvCell(value: Cell | undefined) {
  let text = cellText(value)
  // Keep formula-like category labels as text when pasted into a spreadsheet.
  if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text = "'" + text
  return /[\t\r\n"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function excelTable({ columns, rows }: AnalysisTable): ClipboardContent {
  function htmlCell(value: Cell | undefined, header: boolean, last: boolean) {
    const numeric = typeof value === 'number' && Number.isFinite(value)
    const text = cellText(value)
    const type = numeric ? ` x:num="${text}"` : typeof value === 'string' ? ' x:str' : ''
    const upperBorder = header ? 'border-top:1.5pt solid #000' : 'border-top:none'
    const lowerBorder = last ? 'border-bottom:1.5pt solid #000' : header ? 'border-bottom:0.75pt solid #000' : 'border-bottom:none'
    const style = [
      upperBorder, lowerBorder, 'border-left:none', 'border-right:none',
      `text-align:${header ? 'center' : numeric ? 'right' : 'left'}`,
      header && 'font-weight:bold',
      typeof value === 'string' && "mso-number-format:'\\@'",
      'padding:4pt 8pt',
    ].filter(Boolean).join(';')
    const content = escapeHtml(text).replace(/\r\n?|\n/g, '<br style="mso-data-placement:same-cell">')
    const cellClass = header ? last ? ' class="table-empty"' : ' class="table-header"' : last ? ' class="table-footer"' : ''
    return `<td${cellClass}${type} style="${style}">${content}</td>`
  }

  const header = columns.map(column => htmlCell(column, true, rows.length === 0)).join('')
  const body = rows.map((row, rowIndex) =>
    `<tr>${columns.map((_, column) => htmlCell(row[column], false, rowIndex === rows.length - 1)).join('')}</tr>`).join('')
  return {
    // Excel for Mac imports borders from the worksheet clipboard HTML styles.
    html: '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"' +
      ' xmlns="http://www.w3.org/TR/REC-html40"><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8">' +
      '<meta name="ProgId" content="Excel.Sheet"><style>' +
      'td{border:none;color:black}.table-header{border-top:1.5pt solid windowtext;border-bottom:0.75pt solid windowtext}' +
      '.table-footer{border-bottom:1.5pt solid windowtext}.table-empty{border-top:1.5pt solid windowtext;border-bottom:1.5pt solid windowtext}' +
      '</style></head><body><table border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' +
      `<!--StartFragment--><tr>${header}</tr>${body}<!--EndFragment--></table></body></html>`,
    text: [columns.map(tsvCell).join('\t'), ...rows.map(row => columns.map((_, i) => tsvCell(row[i])).join('\t'))].join('\r\n'),
  }
}

export function markdownTable({ title, columns, rows }: AnalysisTable) {
  const escape = (text: string) => escapeHtml(text).replace(/[\\`*_~|\[\]]/g, '\\$&').replace(/\r\n?|\n/g, '<br>')
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  const align = columns.map((_, i) => {
    const values = rows.map(row => row[i]).filter(value => value != null)
    return values.length && values.every(value => typeof value === 'number') ? '---:' : ':---'
  })
  return [
    `### ${escape(title)}`, '', line(columns.map(escape)), line(align),
    ...rows.map(row => line(columns.map((_, i) => escape(cellText(row[i], '—'))))),
  ].join('\n')
}

export async function copyResultTable(table: AnalysisTable, format: 'excel' | 'markdown') {
  const content = format === 'excel' ? excelTable(table) : { text: markdownTable(table) }
  if (isTauri() && /Mac/.test(navigator.platform)) {
    await invoke('copy_result_table', { ...content, html: content.html ?? null })
    return
  }

  try {
    if (!content.html) {
      await navigator.clipboard.writeText(content.text)
    } else {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([content.html], { type: 'text/html' }),
        'text/plain': new Blob([content.text], { type: 'text/plain' }),
      })])
    }
    return
  } catch {
    // The synchronous copy event also supports rich clipboard data in older webviews.
  }

  let handled = false
  const attach = (event: ClipboardEvent) => {
    if (!event.clipboardData) return
    event.preventDefault()
    if (content.html) event.clipboardData.setData('text/html', content.html)
    event.clipboardData.setData('text/plain', content.text)
    handled = true
  }
  document.addEventListener('copy', attach)
  try {
    if (!document.execCommand('copy') || !handled) throw new Error('剪贴板不可用。')
  } finally {
    document.removeEventListener('copy', attach)
  }
}
