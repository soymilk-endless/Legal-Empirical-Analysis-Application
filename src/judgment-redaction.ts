// PII match rules adapted from 无罪哨兵-agent/m0_1_material_intake_redaction.py.
// Aliases are sequential within a single document, with no persisted identity map.
const surnames = new Set('赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜' +
  '戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳鲍史唐' +
  '费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元顾孟平黄' +
  '穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴宋茅庞熊纪舒屈项祝董梁杜' +
  '阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍' +
  '虞万支柯管卢莫房裘缪干解应宗丁宣邓郁单杭洪包诸左石崔吉龚程嵇邢' +
  '裴陆荣翁荀羊惠甄曲家封芮储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车' +
  '侯宓蓬全班仰秋仲伊宫宁仇栾暴甘厉戎祖武符刘景詹束龙叶司韶黎乔苍' +
  '双闻党翟谭贡劳姬申扶堵冉宰郦雍桑桂濮牛寿通边扈燕冀郏浦尚农温别' +
  '庄晏柴瞿阎连习艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广' +
  '禄阙东欧利师巩聂晁勾敖融冷訾辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯' +
  '相查后荆红游竺权逯盖益桓公晋楚闫曾肖覃阿欧买依')
const stopWords = new Set('证言 证据 辩护人 代理人 人民检察院 人民法院 共同犯罪 不服 无罪 有罪 没有 并未 未曾 认为 表示 辩称 供述 陈述 提出 客观 主观 及其 本人 实施 强迫 不构成 不认识 犯罪事实 故意伤害 不在场 不应承担 不得上诉 上诉理由 被害人 被告人 拒不认罪'.split(' '))
const roles = '(?:原审被告人|原审原告|原审被告|犯罪嫌疑人|法定代表人|委托代理人|委托诉讼代理人|诉讼代理人|法定代理人|被申请人|申请执行人|被执行人|第三人|被上诉人|上诉人|被告人|被告单位|被害人|自诉人|证人|辩护人|原告|被告|申请人|审判长|审判员|书记员|公诉人|姓名)'
const terminal = '(?=[，,。；;：:（(]|[ \\t]*$|作证|证言|陈述|供述|辩称|答辩|称|表示|到庭|无罪|犯[^，。,；;\\n]{2,20}罪)'
const name = '(?:[\\p{Script=Han}×*]{2,6}?\\d?|[\\p{Script=Han}]{2,7}·[\\p{Script=Han}]{2,10}|[A-Za-z][A-Za-z .-]{2,38}?)'
const identities = new RegExp(`(${roles})(?:[（(][^\\n，,）)]{1,12}[)）])?[ \\t]*[:：]?[ \\t]*(${name}(?:、[ \\t]*${name})*)${terminal}`, 'gmu')
const organisations = new RegExp(`(${roles})[ \\t]*[:：]?[ \\t]*([\\p{Script=Han}a-zA-Z0-9（）()·]{2,45}?(?:有限责任公司|股份有限公司|有限公司|公司|律师事务所|合作社|个体工商户))${terminal}`, 'gmu')
const orgEnding = /公司|法院|检察院|律师事务所|合作社|委员会|政府|公安局|单位|办事处|中心|个体工商户$/u

const labeled: [RegExp, string][] = [
  [/(户籍所在地|户籍地为|户籍地在|户籍地址|身份证住址|户籍在|联系地址|家庭住址|现住址|住所地|住址|住所在|住在|居住在|居住于|暂住在|通讯地址|送达地址)([ \t]*[:：]?[ \t]*)([^，,。；;\n]{2,100})/gu, '[地址]'],
  [/(出生日期|出生于|出生时间)([ \t]*[:：]?[ \t]*)([^，,。；;\n]{4,32})/gu, '[出生日期]'],
  [/(微信号|QQ号|护照号码|护照号|统一社会信用代码|个人账号|银行卡号|银行账号|账户号码|账户号|账号|卡号|账户)([ \t]*[:：][ \t]*)([^，,。；;\n]{2,48})/giu, '[账号或证件号码]'],
  [/(公民身份号码|公民身份证号码|身份证(?:件)?号码|身份证号|证件号码)([ \t]*[:：]?[ \t]*)(?:[\dXx*×-][ \t]*){6,24}/gu, '[证件号码]'],
]
const generic: [RegExp, string][] = [
  [/(?:\d{2,4}|[〇零一二三四五六七八九]{4})年[\d一二三四五六七八九十]{1,3}月[\d一二三四五六七八九十廿]{1,3}日(?=出生)/gu, '[出生日期]'],
  [/(?<![\dXx])(?:\d[ \t-]?){17}[\dXx](?![\dXx])/gu, '[证件号码]'],
  [/(?<!\d)\d{15}(?!\d)/gu, '[证件号码]'],
  [/(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}(?![A-Z0-9.-])/giu, '[电子邮箱]'],
  [/(?<!\d)(?:\+86[ \t-]?)?1[3-9]\d(?:[ \t-]?\d{4}){2}(?!\d)/gu, '[手机号码]'],
  [/(?<!\d)0\d{2,3}[ \t-]?\d{7,8}(?!\d)/gu, '[座机号码]'],
  [/(?<!\d)(?:\d[ \t-]?){15,18}\d(?!\d)/gu, '[银行账号]'],
  [/(?<![A-Z0-9])[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}(?![A-Z0-9])/giu, '[车辆号牌]'],
  [/(?<!\d)(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?!\d)/gu, '[IP地址]'],
]

function isName(value: string, role: string) {
  return !stopWords.has(value) && !orgEnding.test(value) && !/[的其该与和犯诉]$/u.test(value) &&
    (surnames.has(value[0]) || /[某×*·\d]/u.test(value) || /^[A-Za-z]+(?:[ .-][A-Za-z]+)*$/u.test(value) || role === '姓名')
}

function escapePattern(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function redactJudgment(original: string, caseNumberPattern: RegExp) {
  const people = new Map<string, string>()
  const organisationsMap = new Map<string, string>()
  const defendants = new Set<string>()
  for (const match of original.matchAll(organisations)) {
    const [, role, organisation] = match
    if (!organisationsMap.has(organisation)) organisationsMap.set(organisation, `[单位${organisationsMap.size + 1}]`)
    if (/^被告(?:人|单位)?$/u.test(role) || role === '原审被告人') defendants.add(organisation)
  }
  for (const match of original.matchAll(identities)) {
    const [, role, group] = match
    for (const item of group.split('、').map(value => value.trim())) {
      if (!isName(item, role)) continue
      if (!people.has(item)) people.set(item, `[人员${people.size + 1}]`)
      if (/^(?:原审)?被告(?:人)?$/u.test(role)) defendants.add(item)
    }
  }
  const known = new Map([...organisationsMap, ...people])
  // Prefer the longest matching identity when one name is a prefix of another.
  const names = [...known.keys()].sort((a, b) => b.length - a.length)
  const knownPattern = names.length ? new RegExp(names.map(escapePattern).join('|'), 'gu') : null
  function apply(value: string, track?: () => void) {
    const replacement = (text: string) => { track?.(); return text }
    let result = value.replace(caseNumberPattern, () => replacement('[案号]'))
    for (const [pattern, placeholder] of labeled) {
      result = result.replace(pattern, (_match, prefix, spacing) =>
        replacement(prefix + spacing + placeholder))
    }
    for (const [pattern, placeholder] of generic) result = result.replace(pattern, () => replacement(placeholder))
    if (knownPattern) result = result.replace(knownPattern, match => replacement(known.get(match) ?? match))
    return result
  }
  let count = 0
  return { text: apply(original, () => { count++ }), count, defendants: defendants.size || null, mask: apply }
}
