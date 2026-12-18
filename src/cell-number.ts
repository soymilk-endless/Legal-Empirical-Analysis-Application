// Decimal data only. Identifiers outside the exact integer range must remain text.
export function measure(value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' ||
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value.trim()))) return NaN
  const number = Number(value)
  if (!Number.isFinite(number) || Number.isInteger(number) && !Number.isSafeInteger(number)) return NaN
  return number
}

export function likelyNumber(value: string | number) {
  return !/^[+-]?0\d/u.test(String(value).trim()) && Number.isFinite(measure(value))
}
