import type { TextSpan } from './judgment-rules'

export type FragmentKind = '刑事判项' | '决定执行刑' | '刑期或缴纳说明' | '财物处置' | '附带民事' | '程序或文书信息' | '未归类'
type KnownSupplement = Exclude<FragmentKind, '刑事判项' | '决定执行刑' | '未归类'>

export const operativeNumber = /^(?:第[一二三四五六七八九十0-9]+项[:、]|[一二三四五六七八九十0-9]+、|\([一二三四五六七八九十0-9]+\)[、.]?|\d+[.．](?=\D))/u
export const executionAction = /(?:数罪并罚[，,]?)?决定执行(?:刑罚)?/u
export const judgmentAction = /犯(?!(?:罪|有犯罪))|有罪|无罪|免(?:予|于)刑事处罚|(?:数罪并罚[,，]?)?决定执行|判处|单处|并处|罚金|剥夺政治权利|没收(?:个人)?(?:全部|部分)?财产|驱逐出境|缓刑(?=[零〇俩两一二三四五六七八九十0-9])/u
const unsupportedRestriction = /(?:禁止令|职业禁止|(?:禁止|不得)(?:从事|进入|接触))[^,，。；;]{0,48}/u
const newFine = /(?:^|[,，])罚金(?:人民币)?[¥￥0-9零〇一二三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾]/u
// Operative predicates provide stronger evidence than a party name or the word “罚金” in a payment notice.
export const mayContainCriminalResult = (value: string) =>
  unsupportedRestriction.test(value) || newFine.test(value) ||
  /犯(?!罪(?:事实|所得|工具|行为|分子|记录|时|期间))[^,，。；;]{1,52}罪|判处|改判|单处\s*(?:罚金|管制|拘役|有期徒刑)|并处\s*(?:罚金|没收|剥夺|驱逐)|宣告.{0,32}(?:无罪|有罪|缓刑)|(?:无罪|有罪)(?=$|[,，。;；和及、)])|免(?:予|于)刑事处罚|决定执行|(?:有期徒刑|拘役|管制|缓刑)(?:[零〇两一二三四五六七八九十百0-9]|[壹贰叁肆伍陆柒捌玖拾])|无期徒刑|死刑|剥夺政治权利|没收(?:(?:个人)?(?:全部|部分)?财产|(?:全部|部分)个人财产)|驱逐出境/u.test(value)

const actorOpening = '(?:(?:附带民事诉讼)?被告(?:人|单位)?|原审被告人|上诉人)'
const actorDecision = '(?:犯[^,，。；;\\n]{1,30}罪|无罪|判处|单处|并处|决定执行|免(?:予|于)刑事处罚|罚金|剥夺政治权利|没收个人财产|缓刑)'
const separateActor = new RegExp('[,，](?=[ \\t]*(?:并对|对|宣告)?' + actorOpening +
  '[^,，。；;\\n]{1,50}' + actorDecision + ')', 'gu')
const fieldsAtLineStart = new RegExp(`\\n(?=[ \\t]*(?:第[一二三四五六七八九十0-9]+项|[一二三四五六七八九十0-9]+、|\\([一二三四五六七八九十0-9]+\\)|\\d+[.．](?=[ \\t]*[^\\d])|${actorOpening}|刑期(?:从|自|起)|并处(?:罚金|没收|剥夺)|决定执行|审[判理][长员]|书记员|代理审判员|人民陪审员|裁判文书|文书来源|裁判结果|附带民事诉讼))`, 'gu')
const processingClause = /^(?:裁判文书|判决原文|裁判结果|文书来源|案例来源|相关文书|裁判规则|裁判要旨|关联索引|法条链接|相关法条|案例索引)(?:[:：]|$)|^(?:[一二原]审|再审)?刑事(?:附带民事)?(?:判决书|裁定书)$|^(?:审判长|代理审判员|审判员|书记员|人民陪审员|法官助理|书记官|记录员)[:：]?[\p{Script=Han}·×*]{0,12}$|^[\p{Script=Han}\d]{2,45}(?:人民法院|人民检察院)$|^本件与原本核对无异$|^(?:本(?:判决|裁定)(?:为终审(?:判决|裁定)?|自宣判之日起生效)|如不服本(?:判决|裁定)|(?:可|可以|提出|提起|准许撤回)上诉|上诉状副本|(?:立即|予以)?释放|宣判后立即释放)|^(?:\(|〔|\[|【)(?:19|20)\d{2}(?:\)|〕|\]|】)[\p{Script=Han}\d*×-]{1,38}号(?:[一二原]审|再审)?(?:刑事(?:附带民事)?(?:判决书|裁定书))?$/u
const date = '[零〇○一二三四五六七八九十廿0-9]'
const standaloneDate = new RegExp(`^${date}{2,4}年${date}{1,3}月${date}{1,3}日$`, 'u')
const datedPeriod = new RegExp(`^(?:即)?(?:自|从)${date}{2,4}年[^,，。；;]{1,55}日(?:起(?:算|执行)?|止|届满)(?:[,，]|$)`, 'u')
const calculation = /^(?:刑期(?:计算|从|自|起|至|为|按|即|止)|缓刑考验(?:期限?|期)(?:从|自|起算)|(?:本)?判决执行(?:以[前后]|[前后]|之[前后])|(?:此前|此前已|原|已经|已)?先行羁押(?:一日|的|之日|期间)?|羁押(?:一日|期间|期限)|折抵刑期|(?:罚金(?:款项)?(?:于|限|已|在|自|应|须|应当|缴纳)|上述罚金|所判罚金|(?:以上|上述|所处|所判)?罚金[，,]?(?:限|于|已|应|自|在|一律|均于|均在)))/u
const property = /^(?:(?:扣押|查封|冻结|随案移送)(?:在案|的|物|财|款|于)|(?:在案|涉案)(?:扣押|赃|物|财|款|车辆|手机|刀具|工具|证物|违法所得)|(?:予以|依法|继续|一并)?(?:追缴|退赔|发还|返还|退还|销毁|解除扣押|解除查封)|(?:责令)?(?:退赔|追缴)|(?:没收|依法没收)(?:违法所得|犯罪工具|赃款|赃物|作案工具)|(?:作案工具|赃款|赃物|违法所得|犯罪所得)(?:予以|依法|应予|[为人民币0-9一二三四五六七八九十])|(?:被告人|被告单位)[\p{Script=Han}\d×*·]{1,32}(?:的)?(?:违法所得|犯罪所得|退赔|退还|追缴)|扣押在案的)/u
const civil = /^(?:(?:附带民事|刑事附带民事)(?:原告|被告|诉讼|赔偿|请求|部分)|(?:驳回|准许撤回)[^,，。；;]{0,50}(?:附带民事(?:诉讼)?|(?:原告人|自诉人)的(?:赔偿|经济损失)|赔偿请求)|(?:诉讼费|案件受理费|鉴定费|财产保全费)(?:由|计|人民币|[0-9一二三四五六七八九十])|(?:责令|判令)?(?:由)?(?:(?:附带民事诉讼)?(?:被告人|被告单位|原告人|自诉人))?[\p{Script=Han}\d×*·、]{1,38}(?:应?赔偿|向[^,，。；;]{1,24}赔偿|承担赔偿|承担.*诉讼费|承担连带责任|在[^,，。；;]{1,16}(?:之日|之日起|日内)[^,，。；;]{0,20}赔偿)|(?:被害人|附带民事诉讼原告人)[^,，。；;]{1,30}的(?:经济损失|其他诉讼请求))/u
const custody = /^(?:在押)?被告人[\p{Script=Han}\d×*·、]{1,26}(?:立即释放|予以释放|解除[^,，。；;]{0,12}措施)$/u
const oldDecision = /^(?:撤销|维持|变更)(?:本院|原审|原判|原裁定|[\p{Script=Han}]{2,18}(?:人民)?法院|[(〔\[]\d{4})|^(?:原审|一审|二审)(?:法院|判决书|裁定书)(?:认定|判决|载明|裁定|认为)|^(?:引用|参见)(?:原审|原判|一审|二审)/u
const referencedRecord = /^(?:[\p{Script=Han}、:：]{0,15})?(?:\(|\[|〔|【)?(?:一审|二审|原审|再审|抗诉|重审)(?:\)|\]|〕|】|[:：])?[^。；;]{0,65}(?:判决书|裁定书)(?:[、:：,.，]*(?:[(〔\[【]\d{4}[)〕\]】])?[\p{Script=Han}×*\d-]{0,42}号)?$/u
const procedureResult = /^(?:驳回|准许撤回)(?:自诉人|原告人?)[\p{Script=Han}·、×*\d]{1,40}?(?:的)?(?:诉讼请求|诉请|起诉|自诉|反诉|其他请求|其余请求|其他诉讼请求|其余诉讼请求|全部诉讼请求|其他诉请|其余诉请)$/u
const executionCalculation = /^(?:(?:刑期|缓刑考验期限?)[的]?(?:计算)?[:：,，]?)?(?:即)?(?:自|从)(?:本)?(?:判决|裁判|法律文书)(?:确定|执行|生效|送达)(?:之|当)?[日天]起(?:开始)?计算(?:[,，.]|$)|^(?:刑期|缓刑考验期限?)(?:的计算)?[:：,，](?:即|自|从|按|为)|^本判决(?:发生法律效力|生效后)(?:后|即|依法|[,，]|$)/u
const paymentPeriod = /^(?:(?:限|应|应当)?(?:于|自|从))?(?:本)?(?:判决|裁判)(?:书)?(?:生效|送达)(?:之日|当日|后|之日起|日起)[^,，。；;]{0,22}(?:日内|日内一次性)(?:予以|一次性)?(?:交纳|缴纳|交清|缴清|支付|履行|付清|赔偿)/u
const civilPerson = /^(?:(?:应|应当|责令)?赔偿(?:自诉人|被害人|原告|附带民事)|(?:驳回|准许撤回)(?:自诉人|原告)[\p{Script=Han}·×*\d]{1,38}的?(?:附带)?民事(?:诉讼|请求)|(?:维持|撤销)原(?:判|裁判)(?:中|关于|中的)?附带民事(?:部分|判决|裁判))/u

export function isReferencedDecision(text: string) {
  return oldDecision.test(text)
}

function supplementaryKind(value: string): KnownSupplement | undefined {
  const text = value.trim().replace(/^[,，:：(]+|[)]+$/gu, '')
  if (mayContainCriminalResult(text)) return
  if (calculation.test(text) || datedPeriod.test(text) || executionCalculation.test(text) || paymentPeriod.test(text)) return '刑期或缴纳说明'
  if (property.test(text)) return '财物处置'
  if (civil.test(text) || civilPerson.test(text)) return '附带民事'
  if (processingClause.test(text) || standaloneDate.test(text) || custody.test(text) || procedureResult.test(text) ||
    referencedRecord.test(text)) return '程序或文书信息'
}

// Parentheses can contain periods, semicolons and names. Keep those boundaries
// inside the same operative item and classify their content separately.
function parenthesesIn(value: string) {
  const spans: TextSpan[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < value.length; index++) {
    if (value[index] === '(') {
      if (!depth) start = index
      depth++
    } else if (value[index] === ')' && depth > 0 && --depth === 0) spans.push({ start, end: index + 1 })
  }
  return spans
}

export function splitOperativeItems(text: string, offset: number, knownNames: Iterable<string>) {
  const alternatives = [...knownNames].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
  const namedActor = alternatives.length ? new RegExp('[,，](?=[ \\t]*(?:并对|对|宣告)?(?:' +
    alternatives.join('|') + ')[ \\t]*' + actorDecision + ')', 'gu') : undefined
  const cuts = [
    ...text.matchAll(/[。；;！!]+/gu),
    ...text.matchAll(fieldsAtLineStart),
    ...text.matchAll(separateActor),
    ...(namedActor ? text.matchAll(namedActor) : []),
  ].sort((a, b) => a.index - b.index || b[0].length - a[0].length)
  const parentheses = parenthesesIn(text)
  const result: { value: string; offset: number }[] = []
  let start = 0
  let index = 0
  for (const match of cuts) {
    if (match.index < start) continue
    while (parentheses[index] && parentheses[index].end <= match.index) index++
    if (parentheses[index] && parentheses[index].start < match.index) continue
    result.push({ value: text.slice(start, match.index), offset: offset + start })
    start = match.index + match[0].length
  }
  result.push({ value: text.slice(start), offset: offset + start })
  return result
}

type Supplement = TextSpan & { kind: KnownSupplement }
function blank(value: string, spans: TextSpan[]) {
  let output = ''
  let offset = 0
  for (const span of spans) {
    output += value.slice(offset, span.start) + ' '.repeat(span.end - span.start)
    offset = span.end
  }
  return output + value.slice(offset)
}

export function removeRepeatedPageTitles(order: string, heading: string) {
  const titles = [...new Set(heading.split('\n').slice(0, 20)
    .map(line => line.replace(/\s/gu, ''))
    .filter(line => line.length >= 7 && line.length <= 140 &&
      /刑事(?:附带民事)?(?:判决书|裁定书)$/u.test(line) && !/判处|改判|决定执行|免予刑事处罚/u.test(line)))]
    .sort((a, b) => b.length - a.length)
  const pages: TextSpan[] = []
  let previous: { text: string; start: number; end: number } | undefined
  if (!titles.length) return { text: order, pages }
  for (const line of order.matchAll(/[^\n]+/gu)) {
    const current = { text: line[0], start: line.index, end: line.index + line[0].length }
    const content = current.text.replace(/\s/gu, '')
    const page = /(\d{1,5})\/(\d{1,5})$/u.exec(content)
    if (page && +page[1] >= 1 && +page[1] <= +page[2]) {
      const titleLine = page.index ? current : previous
      const beforePage = page.index ? content.slice(0, page.index) : titleLine?.text.replace(/\s/gu, '') ?? ''
      const title = titles.find(candidate => beforePage.endsWith(candidate))
      if (title && titleLine) {
        const compactStart = beforePage.length - title.length
        const positions = [...titleLine.text.matchAll(/\S/g)]
        pages.push({ start: titleLine.start + positions[compactStart].index, end: current.end })
      }
    }
    if (content) previous = current
  }
  return { text: blank(order, pages), pages }
}

export function classifyOperativeItem(value: string): { text: string; supplements: Supplement[]; unparsed: TextSpan[] } {
  const whole = supplementaryKind(value)
  if (whole) return { text: '', supplements: [{ start: 0, end: value.length, kind: whole }], unparsed: [] }

  const inline: Supplement[] = []
  const parentheses = parenthesesIn(value)
  let start = 0
  let index = 0
  for (const match of value.matchAll(/[,，]|$/gu)) {
    while (parentheses[index] && parentheses[index].end <= match.index) index++
    if (parentheses[index] && parentheses[index].start < match.index) continue
    if (match[0] === ',' && /\d$/u.test(value.slice(Math.max(0, match.index - 1), match.index)) &&
      /^\d{3}(?:\D|$)/u.test(value.slice(match.index + 1, match.index + 5))) continue
    const text = value.slice(start, match.index)
    const kind = supplementaryKind(text)
    if (kind) inline.push({ start, end: match.index, kind })
    start = match.index + match[0].length
  }
  const masked = blank(value, inline)
  const supplements = [...inline]
  const unparsed: TextSpan[] = []
  for (const span of parenthesesIn(masked)) {
    const content = masked.slice(span.start + 1, span.end - 1)
    const kind = supplementaryKind(content)
    if (kind) supplements.push({ ...span, kind })
    else if (mayContainCriminalResult(content)) unparsed.push(span)
  }
  const recognized = blank(value, [...supplements, ...unparsed].sort((a, b) => a.start - b.start))
  for (const match of recognized.matchAll(new RegExp(unsupportedRestriction, 'gu'))) {
    unparsed.push({ start: match.index, end: match.index + match[0].trimEnd().length })
  }
  const hidden = [...supplements, ...unparsed].sort((a, b) => a.start - b.start)
  return { text: blank(value, hidden), supplements, unparsed }
}
