export type JudgmentExtract = {
  title: string
  date: string
  evidence: string
  facts: string
  reasoning: string
  order: string
}

const digit = '[0-9〇零○ＯO一二三四五六七八九]'
const dayPart = '[0-9〇零一二三四五六七八九十廿卅]{1,3}'
const dateText = `(?:[12]\\d{3}\\s*[-./]\\s*\\d{1,2}\\s*[-./]\\s*\\d{1,2}|${digit}{4}\\s*年\\s*${dayPart}\\s*月\\s*${dayPart}\\s*日)`
export const signatureDate = new RegExp(`^[ \\t]*(${dateText})[ \\t]*$`, 'gmu')
const datePrefix = new RegExp(`^\\s*(${dateText})(?!\\d)`, 'u')
const digits = '零一二三四五六七八九'

function dateNumber(text: string) {
  const numeric = (value: string) => Number(value.replace(/[〇○ＯO]/gu, '0')
    .replace(/[零一二三四五六七八九]/gu, digit => String(digits.indexOf(digit))))
  if (text.startsWith('廿') || text.startsWith('卅')) return (text[0] === '廿' ? 20 : 30) + numeric(text.slice(1))
  const ten = text.indexOf('十')
  return ten < 0 ? numeric(text) : (ten === 0 ? 1 : numeric(text.slice(0, ten))) * 10 + numeric(text.slice(ten + 1))
}

export function normalizeJudgmentDate(value: string) {
  const found = datePrefix.exec(value)
  if (!found) return ''
  const [year, month, day] = found[1].replace(/\s+/gu, '').replace(/日$/u, '').split(/[年月./-]/u).map(dateNumber)
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return ''
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const footer = /(?:^|[。；;！!])[ \t\n]*(?:如不服(?:本|上述)(?:判决|裁定|决定)|本(?:判决|裁定|决定)为终审|(?:权利告知|上诉(?:权利|期间|告知)|申请再审告知)(?=[:： \t]|$)|(?:审判长|审判员|人民陪审员|法官助理|书[记記]员|代书[记記]员)(?=[：: \t]|\p{Script=Han}{2,5}[ \t]*$)|附(?:相关|录)?法律条文|本件与原本核对无异|扫一扫[,，]?手机阅读|(?:裁判要旨|相关法条|案件来源|发布日期|文书来源)[：:])/mu
const proceduralLine = /^(?:[ \t]*(?:审理程序|审级|文书类型|案件类型|案件来源|文书来源|发布日期|审判日期|书记员|法官助理)[ \t]*[:：]|[ \t]*(?:本院|本案)(?:于[^。；;\n]{1,36}?)?(?:立案后|依法受理后|依法组成合议庭|依法适用简易程序|依法适用速裁程序|公开开庭进行了审理|不公开开庭进行了审理|现已审理终结))/mu

export function cleanJudgmentExcerpt(value: string, title: string, section: 'evidence' | 'facts' | 'reasoning' | 'order') {
  const stop = footer.exec(value)
  let text = stop ? value.slice(0, stop.index + (/^[。；;！!]/u.test(stop[0]) ? 1 : 0)) : value
  const compactTitle = title.replace(/\s+/gu, '')
  text = text.split('\n').filter(line => {
    const compact = line.replace(/\s+/gu, '')
    if (/^\d{1,5}\/\d{1,5}$/u.test(compact)) return false
    return !compactTitle || !compact.startsWith(compactTitle) || (compact !== compactTitle && !/^\d{1,5}\/\d{1,5}$/u.test(compact.slice(compactTitle.length)))
  }).join('\n')
  if (section !== 'order') {
    text = text.split('\n').map(line => line.split(/(?<=[。；;！!])/u)
      .filter(sentence => !proceduralLine.test(sentence)).join('')).join('\n')
  }
  if (section === 'evidence') {
    text = text.replace(/^(?:下列|以下)?证据(?:有|如下)?[ \t]*[:：][ \t]*/u, '')
      .replace(/(?<=[。；;])[ \t]*(?=(?:\([\d一二三四五六七八九十百]{1,4}\)|[\d一二三四五六七八九十百]{1,4}[、.](?=\D)))/gu, '\n')
  }
  return text.replace(/^\s*[:：,，]+[ \t]*/u, '').replace(/\n{3,}/gu, '\n\n').trim()
}
