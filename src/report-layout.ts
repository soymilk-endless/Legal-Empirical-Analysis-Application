import type { AnalysisTable, Cell } from './research'

const reportNumber = new Intl.NumberFormat('zh-CN', { useGrouping: false, maximumSignificantDigits: 8 })

export function reportCell(value: Cell | undefined): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—'
    return value && Math.abs(value) < 0.0001 ? value.toExponential(5) : reportNumber.format(value)
  }
  return value ?? '—'
}

export function splitWideReportTable(table: AnalysisTable, fixed: 1 | 2 = 1): AnalysisTable[] {
  const maxColumns = 6
  // Print percentages to the same precision as their interpretation.
  // Preserve small, nonzero values and the source result used for calculations.
  if (table.title.startsWith('频数') && table.columns[1] === '频数' && table.columns[2] === '有效百分比 (%)') {
    const rows = table.rows.map(row => row.map((v,i) => {
      if (i<2 || !table.columns[i]?.endsWith('百分比 (%)') || typeof v!=='number' || !Number.isFinite(v)) return v
      return v>0 && v<.005 || v<100 && v>=99.995 ? reportCell(v) : v.toFixed(2)
    }))
    return [{...table,rows}]
  }
  if (table.columns.length <= maxColumns) return [table]
  // Cross-tabs repeat both group and denominator, leaving an even number
  // of slots so counts never separate from their within-group proportions.
  const stride = maxColumns - fixed
  const parts = Math.ceil((table.columns.length - fixed) / stride)
  return Array.from({ length: parts }, (_, index) => {
    const start = fixed + index * stride
    const select = <T,>(row: T[]) => [...row.slice(0, fixed), ...row.slice(start, start + stride)]
    return { title: `${table.title}（${index + 1}/${parts}）`,
      columns: select(table.columns), rows: table.rows.map(select) }
  })
}

// Physical line weights in points. OOXML expresses border size in eighths of a point.
export const tableRules = { outer: 1.5, header: .75, grid: .5 } as const

export function numericReportCell(value: Cell | undefined) {
  if (typeof value === 'string' && /^\d+（\d+(?:\.\d+)?%）$/u.test(value)) return true
  return typeof value === 'number' || typeof value === 'string' && /^(?:[<>≤≥]\s*)?[+−-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?%?$/u.test(value)
}

// Keep column headings aligned with the values underneath. Mixed metadata
// columns (such as source, unit and count) keep a left-aligned header.
export function numericReportColumns({ columns, rows }: AnalysisTable) {
  return columns.map((_, i) => {
    let found = false
    for (const row of rows) {
      const value = row[i]
      if (value == null || value === '' || value === '—') continue
      if (!numericReportCell(value)) return false
      found = true
    }
    return found
  })
}

// Share the same proportions across the fixed and editable versions. The
// final column absorbs rounding in twips for Word and points for PDF.
export function reportColumnWidths({ columns }: AnalysisTable, width: number) {
  let weights = columns.map(() => 1)
  if (columns.length === 7 && columns[6] === '均值 95% 置信区间') weights = [16, 9, 10, 10, 10, 21, 24]
  if (columns.length === 7 && columns[1] === '有效数') weights = [20,10,14,14,14,14,14]
  if (columns[2] === '有效数' && columns[3] === '缺失或无效数') weights = [20,12,11,16,19, ...columns.slice(5).map(() => 15)]
  if (columns.length === 6 && columns[5].endsWith('95% 区间')) weights = [19,15,17,10,14,25]
  if (columns.length === 6 && columns[0] === '均值差') weights = [14,14,14,13,15,30]
  if (columns.length === 2 && columns[0] === '项目') weights = [1, 2]
  if (columns.length === 4 && columns[0] === '分析方法') weights = [38, 20, 17, 25]
  if (columns.length === 4 && columns[0] === '顺序') weights = [12, 41, 27, 20]
  if (columns[1]==='分母' && columns[2]?.endsWith('（数及组内占比）')) {
    if (columns.length===5) weights = [14,8,26,26,26]
    if (columns.length===6) weights = [13,7,20,20,20,20]
  }
  if (columns[1] === '分母' && columns[2]?.endsWith('（数）')) {
    if (columns.length === 6) weights = [13, 8, 15, 21, 18, 25]
    if (columns.length === 4) weights = [25, 15, 25, 35]
  }
  const total = weights.reduce((sum, n) => sum + n, 0)
  let remaining = width
  return weights.map((weight, i) => {
    if (i === weights.length - 1) return remaining
    const share = Math.round(width * weight / total)
    remaining -= share
    return share
  })
}

// Keep common legal and statistical units, signed percentages, opening and
// closing punctuation on the same line as their text. Only break up a token
// if it is longer than an entire cell. Iteration is by Unicode code point.
const words = /(?:「[^「」\n]{1,20}」(?=[−+-]?\d)|[(（「《“]*)(?:[−+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?(?:%| ?(?:个百分点|件|条|组|元|人|天|年|月|日|号))?|[A-Za-z_][\w.%+-]*|\s+|.)[,.;:!?，。；！？、：)）」》”]*/gu

export function reportLines(text: string, width: number, measure: (s: string) => number, first = width) {
  return text.replace(/\r\n?/g, '\n').split('\n').flatMap(paragraph => {
    const lines: string[] = []
    const limit = () => lines.length ? width : first
    let line = ''
    for (const word of paragraph.match(words) ?? []) {
      if (measure(line + word) <= limit()) {
        line += word
        continue
      }
      if (line) lines.push(line.trimEnd())
      line = word.trimStart()
      if (measure(line) <= limit()) continue
      const characters = line
      line = ''
      for (const char of characters) {
        if (line && measure(line + char) > limit()) {
          lines.push(line)
          line = ''
        }
        line += char
      }
    }
    if (line || !lines.length) lines.push(line.trimEnd())
    return lines
  })
}
