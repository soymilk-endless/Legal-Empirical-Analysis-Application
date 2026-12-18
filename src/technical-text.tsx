import type { ReactNode } from 'react'
import { glossaryMatches } from './glossary'

export function TechnicalTerm({ text, explanation, passive = false }: {
  text: string; explanation: string; passive?: boolean
}) {
  return <span className="technical-term" data-tip-term={text} data-tip-definition={explanation}
    tabIndex={passive ? undefined : 0}>{text}</span>
}

export function TechnicalText({ text, passive }: { text: string; passive?: boolean }) {
  const matches = glossaryMatches(text)
  if (!matches.length) return text
  const parts: ReactNode[] = []
  let offset = 0
  for (const { start, term, explanation } of matches) {
    if (offset < start) parts.push(text.slice(offset, start))
    parts.push(<TechnicalTerm key={start} text={term} explanation={explanation} passive={passive} />)
    offset = start + term.length
  }
  if (offset < text.length) parts.push(text.slice(offset))
  // A single inline wrapper keeps a label together inside flex buttons and links.
  return parts.length === 1 ? parts[0] : <span>{parts}</span>
}
