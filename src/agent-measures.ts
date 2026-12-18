// The indices refer to the local result tables, not model-provided cells.
const measures = [
  ['均值', 1, 2, /均值|平均(?:值|数)?|(?<![a-z])mean(?![a-z])/iu],
  ['标准差', 2, 3, /标准差|离散程度|(?<![a-z])sd(?![a-z])/iu],
  ['中位数', 7, 4, /中位(?:数|值)?|median/iu],
  ['最小值', 5, 5, /最小(?:值)?|最低值|取值范围|极值/u],
  ['最大值', 9, 6, /最大(?:值)?|最高值|取值范围|极值/u],
  ['标准误', 3, 9, /标准误/u],
  ['方差', 4, 10, /(?<!协|等|异)方差(?!分析|膨胀|齐性)/u],
  ['Q1', 6, 11, /(?:第一|下)四分位|(?<!第三|上)四分位数|q1/iu],
  ['Q3', 8, 12, /(?:第三|上)四分位|(?<!第一|下)四分位数|q3/iu],
] as const

export function requestedMeasures(text: string) {
  // A preparation instruction describes how to make a copy. It does not
  // select a statistic for the downstream table.
  const request = text.replace(/(?:均值|平均值?|中位数)(?=(?:对.{0,15})?(?:插补|填补|填充|填入))|(?:插补|填补|填充|填入|填为)(?:为|成)?(?:均值|平均值?|中位数)/gu,'')
  const selected = measures.map(([label, index, group, rx]) => ({ label, index, group, at:request.search(rx) }))
    .filter(m => m.at >= 0).sort((a,b) => a.at - b.at)
  const only = /(?:只|仅)(?:需|要|看|列|比较|给出|展示|保留|报告|统计|分析|计算|输出)/u.test(request)
  const interval = /置信区间|均值区间|95%|95％/u.test(request)
  const missing = /缺失(?:值)?(?:率|比例|占比|个数|数目|数量|条数)|缺失或无效(?:率|比例|占比)|多少(?:条|个)?缺失/u.test(request)
  const narrow = !!selected.length && (only || !/完整(?:的)?描述|全部指标|各项指标|完整统计|常规指标/u.test(request))
  const order = /从低到高|由低到高|从小到大|由小到大|升序/u.test(request) ? 1 :
    /从高到低|由高到低|从大到小|由大到小|降序|排名|排行|排序/u.test(request) ? -1 : 0
  return { selected, only, narrow, interval, missing, order }
}

export const asksSignificance = (text: string) =>
  /(?:是否|有无|有没有|能否|具有|达到|统计上|差异|差别|差距|差值|相差).{0,8}显著|显著(?:性|吗|么)|有(?:无|没有)?统计学意义/u.test(text)
export const independentMeans = (text: string) =>
  asksSignificance(text) && /均值|平均/u.test(text) && /(?<!不|非)(?:独立样本|两组独立|组间独立|相互独立|相互独立的两组|彼此独立|各组独立)/u.test(text) &&
  !/不独立|非独立|无法确认|不确定|配对|多组|三组|四组|重复测量|方差分析|相关|回归/u.test(text)
