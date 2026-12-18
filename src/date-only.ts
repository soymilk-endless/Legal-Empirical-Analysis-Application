// Parse legal dataset dates without browser locale conversion or silent invalid-day rollover.
export function calendarDay(raw: string, allowPartial = false): number {
  const text = raw.trim()
  const full = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/u.exec(text)
  const chinese = /^(\d{4})年(\d{1,2})月(\d{1,2})日?$/u.exec(text)
  const partial = allowPartial && /^(\d{4})(?:年(?:(\d{1,2})月)?|[-/.](\d{1,2}))?$/u.exec(text)
  const fields = full ? [full[1], full[3], full[4]] : chinese ? chinese.slice(1) :
    partial ? [partial[1], partial[2] ?? partial[3] ?? '1', '1'] : undefined
  if (!fields) return NaN
  const [year, month, day] = fields.map(Number)
  if (year < 1000 || month <= 0 || month > 12 || day <= 0 || day > 31) return NaN
  const ms = Date.UTC(year, month - 1, day)
  return new Date(ms).getUTCDate() === day ? ms / 86_400_000 : NaN
}
