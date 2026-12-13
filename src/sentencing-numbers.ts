const digitCharacters = '零一二三四五六七八九'
const formalDigits = '零壹贰叁肆伍陆柒捌玖'
export const numberTextPattern = '[0-9０-９零〇○一二三四五六七八九两兩壹贰貳叁參肆伍陆陸柒捌玖十拾百佰千仟万萬亿億]+'

function decimalDigits(value: string) {
  return value.replace(/[零〇○一二三四五六七八九两兩壹贰貳叁參肆伍陆陸柒捌玖]/gu, char => {
    const simplified = ({ 〇: '零', '○': '零', 两: '二', 兩: '二', 貳: '贰', 參: '叁', 陸: '陆' } as Record<string, string>)[char] ?? char
    return String(Math.max(digitCharacters.indexOf(simplified), formalDigits.indexOf(simplified)))
  })
}

function integer(value: string): number | null {
  const digits = decimalDigits(value.replace(/[拾佰仟萬億]/gu, char => ({ 拾: '十', 佰: '百', 仟: '千', 萬: '万', 億: '亿' }[char] ?? char)))
  if (/^\d+$/u.test(digits)) {
    const number = Number(digits)
    return Number.isSafeInteger(number) ? number : null
  }
  for (const [unit, multiplier] of [['亿', 100_000_000], ['万', 10_000]] as const) {
    if (!digits.includes(unit)) continue
    const [before, after, extra] = digits.split(unit)
    if (!before || extra !== undefined || (/^[1-9]$/u.test(after))) return null
    const high = integer(before)
    const low = after ? integer(after) : 0
    const number = (high ?? 0) * multiplier + (low ?? 0)
    return high !== null && low !== null && low < multiplier && Number.isSafeInteger(number) ? number : null
  }
  const match = /^(?:(\d{1,2})千)?(?:(\d{1,2})百)?(?:(\d{1,2})?十)?(\d{1,2})?$/u.exec(digits)
  if (!match || (/^[1-9]$/u.test(match[4] ?? '') && /[千百]$/u.test(digits.slice(0, -1)))) return null
  let total = Number(match[1] ?? 0) * 1000 + Number(match[2] ?? 0) * 100
  if (digits.includes('十')) total += Number(match[3] ?? 1) * 10
  total += Number(match[4] ?? 0)
  return Number.isSafeInteger(total) ? total : null
}

export type Duration = { months: number; days: number }

const durationPattern = new RegExp(`^(?:(${numberTextPattern})年)?(?:(?:零|又)?(${numberTextPattern})个?月)?(?:(?:零|又)?(${numberTextPattern})[日天])?`, 'u')
export function durationAt(value: string): { value: Duration; length: number } | null {
  const match = durationPattern.exec(value)
  if (!match?.[0]) return null
  const years = match[1] ? integer(match[1]) : 0
  const months = match[2] ? integer(match[2]) : 0
  const days = match[3] ? integer(match[3]) : 0
  if (years === null || months === null || days === null) return null
  const normalized = years * 12 + months
  return Number.isSafeInteger(normalized) && (normalized > 0 || days > 0)
    ? { value: { months: normalized, days }, length: match[0].length } : null
}

const amountPattern = new RegExp(
  `^(?:人民币)?[¥￥]?((?:\\d{1,3}(?:,\\d{3})+|${numberTextPattern})(?:[.点](?:\\d+|${numberTextPattern}))?[万萬亿億]?)[元圆圓](?:整|正|(?:(${numberTextPattern})角)?(?:(${numberTextPattern})分)?)?`, 'u',
)
export function amountAt(value: string): { value: number; length: number } | null {
  const match = amountPattern.exec(value)
  if (!match) return null
  const amount = match[1].replace(/,/gu, '')
  const decimal = /[.点]/u.test(amount)
  const scale = /[万萬]$/u.test(amount) ? 10_000 : /[亿億]$/u.test(amount) ? 100_000_000 : 1
  const parts = decimal ? (scale === 1 ? amount : amount.slice(0, -1)).split(/[.点]/u) : []
  const whole = integer(decimal ? parts[0] : amount)
  const fraction = decimal ? decimalDigits(parts[1]) : ''
  if (whole === null || (decimal && !/^\d{1,10}$/u.test(fraction))) return null
  // Reject a fractional cent and use the integer cents as the normalization boundary.
  const tenths = match[2] ? integer(match[2]) : 0
  const hundredths = match[3] ? integer(match[3]) : 0
  if (tenths === null || tenths > 9 || hundredths === null || hundredths > 9 || (decimal && (match[2] || match[3]))) return null
  const cents = whole * (decimal ? scale : 1) * 100 + (fraction ? Number(fraction) * scale * 100 / 10 ** fraction.length : 0) +
    tenths * 10 + hundredths
  return Number.isSafeInteger(cents) ? { value: cents / 100, length: match[0].length } : null
}
