import { extractCriminalDetail, type CriminalDetail } from './criminal-judgment'
import { extractJudgment, locateJudgmentSections, normalizeJudgment, type Judgment } from './judgment-rules'
import type { SourceDocument } from './document-batch'

export type DocumentAnalysis = { judgment: Judgment; criminal: CriminalDetail }

export function analyzeDocument(source: SourceDocument, includeText = false): DocumentAnalysis {
  const normalized = normalizeJudgment(source.text)
  const sections = locateJudgmentSections(normalized.text)
  const judgment = extractJudgment(source.text, normalized, sections)
  judgment.issues.unshift(...source.issues)
  const criminal = extractCriminalDetail(judgment, normalized, sections, source.parts, source.issues.length > 0)
  if (!includeText) {
    judgment.text = ''
    judgment.sections = {}
  }
  return { judgment, criminal }
}
