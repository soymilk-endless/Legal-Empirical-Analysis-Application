import type { TableStyle } from './empirical-report'
import type { Format } from './report-download'
import type { AiTurn } from './ai-conversations'

// Only the user's request (or an explicit button) can authorize generating attachments.
// A provider response, tool call or text inside pasted source material cannot do so.
export type DocumentRequest = {
  formats: Format[]; tableStyle: TableStyle; requireTable: boolean; limited: boolean
  previous: boolean; explicitSource?: boolean; brief: boolean; title?: string; academic?: boolean; formal?: boolean
}

const command = /生成|出具|形成|做成|做一|出一|撰写|写一|写份|写个|写成|整理成|排成|制作|给[我出]|帮我|提供|返回|导[出为]|转[为换成]|存[为成]|保存|发送|发我|打包|附上|打印|输出|下载|改成|改为|换成|再来|来一|需要|想要|export|create|generate|download|convert/iu
const formats = { docx: /(?<![a-z])(?:word|docx?)(?![a-z])|可编辑(?:的)?文档/iu, pdf: /(?<![a-z])pdf(?![a-z])/iu }
const stylePattern = /三(?:线|横线?)表|3线表|三线格式|三线形式|三线式|三线制|三条横线|全框线|网格表|全边框|普通表格|three[-\s]?line\s*table/iu
const action = /(?:均值|平均|中位数|四分位|标准差|最大值|最小值|比例|占比|频率|分布|分组|计算|比较|描述(?:性)?统计|追踪|填补|填入|填充|插补|回归|检验|复核|核对|分组|作图|画图|画一|绘制|散点图|直方图|箱线图|相关性|相关系数|交叉表|频数|重新(?:分析|计算)|本项目|当前(?:数据|工作表)|这个(?:项目|工作表)|数据质量|统计图表|概览|缺失|异常值|配对评估)/iu
const reference = /上(?:面|述|文|一?(?:轮|条|次|个|份))|刚(?:才|刚)|以上|前面|之前|这(?:次|个|份|些|一)?(?:结果|回答|报告|内容|表格|段话|段文字|分析)|对话内容|现有(?:结果|回答)|previous|last (?:answer|result)/iu

// Only an unambiguous format change may reuse the last answer. Stripping
// presentation words leaves a new column, a topic or a metric intact.
function formatChange(text: string) {
  const rest = text.replace(/(?:题[为目]|名称|标题|命名)(?:为|叫|是|:)?\s*[《「“"][^》」”"\n]{1,78}[》」”"]/gu, '')
    .replace(/(?:隐藏|去掉|不含|隐去)(?:来源|项目名?|工作表名?|筛选|表名)/gu, '')
    .replace(/(?:再给我|帮我|请你|麻烦|生成|出具|形成|做成|写成|提供|给我|发我|下载|导出|转换|转为|转成|保存|存为|输出|整理成|排成|改成|换成|改用|换用|改为|制作|打印|打包|还要|需要|想要|附上|另存为|来一|使用|(?:带|含|附|加上|包含)?(?:封面|辑要页|自动目次)|(?:按|按照|采用)?(?:(?:完整|正式|全套)科技报告|正式报告|科技报告(?:完整版|全本)?)|(?:(?:按照|按|采用)\s*)?GB\s*\/?\s*T\s*7713\.[23](?:[—-][0-9]{4})?|(?:按|采用|按照|参照)?(?:学术)?论文(?:的)?(?:格式|样式|体例|排版|规范|版式)|采用|格式|可编辑|文件|附件|简短|简要|简报|简单|一页|中文版|精简|报告|文档|表格|三线表|全框线表?|网格表|普通表格|全边框|或者|同时|以及|word|docx?|pdf|export|convert|download|generate|create|report|[请把将再另出用为成和或与及一篇份个的版要只仅也给下就好吧了及并、，,./+：:\s])/giu, '')
  return !rest
}

export function documentRequest(prompt: string): DocumentRequest | undefined {
  const head = prompt.normalize('NFKC').split(/\n\s*\n|\n(?=\s*(?:#{1,6}\s|\||[^\n]+\t))|(?:以下|如下|正文|原文|内容|材料|表格|数据)\s*[:：]\s*\n|(?:如下|正文|原文)\s*\n/u, 1)[0].trim()
  if (!head || /^(?:请问|想问|(?:请|帮我)?(?:解释|介绍|说明|分析一下.{0,12}的格式|什么是|如何|怎么|为什么|怎样))|(?:是什么|是什么意思|怎么做|如何制作|什么意思|有什么区别|的区别|的定义|的格式要求|支持哪些格式)[?？。!！]*$/iu.test(head)) return
  const clauses = head.split(/[，,。；;！!\n]/u)
  if (/(?:仅|只)(?:需要|要|用)?(?:分析|解释|说明|阅读|审阅|点评|检查).*(?:报告|文档|Word|PDF)/iu.test(head) && !/(?:生成|导出|出具|形成|下载|写成)/u.test(head)) return
  const positive: string[] = []
  let excludeWord = false, excludePdf = false
  for (const clause of clauses) {
    const [yes, no] = clause.split(/(?:不要|不用|无需|不要再|不需要|不必|别再|别|禁止|先不|不想|不导出|不生成|不提供|不做|不输出|do not|don't)/iu, 2)
    if (no !== undefined) {
      excludeWord ||= formats.docx.test(no)
      excludePdf ||= formats.pdf.test(no)
    }
    positive.push(yes)
  }
  const text = positive.join(' ').trim()
  const word = !excludeWord && formats.docx.test(text), pdf = !excludePdf && formats.pdf.test(text)
  const requireTable = stylePattern.test(text)
  const academic = /(?:按|用|采用|参照|按照|依照|套用)(?:照)?(?:学术)?论文(?:的)?(?:格式|样式|体例|排版|规范)|(?:学术)?论文(?:版式|格式|排版)|GB\s*\/?\s*T\s*7713\.2\b/iu.test(text)
  const formal = !academic && /(?:正式|完整|全套)科技报告|正式报告|科技报告(?:完整版|全本)?|(?:带|含|附|加上|包含)(?:封面|辑要页|自动目次)|GB\s*\/?\s*T\s*7713\.3\b/iu.test(text)
  const report = /报告|文档|report\b/iu.test(text) || formal
  if (!word && !pdf && !requireTable && !report) return
  if (/^(?:能否|可否|是否支持|可以|能不能|你能|你会).*(?:吗|么|\?)$/iu.test(head) && !/帮我|替我|给我/u.test(head)) return
  const short = /^(?:再|用|要|仅|只要|只|一份|一篇|给我|来份|出一份|生成|制作|写成|简短|简易|简单|改用|和|或|另|转|个|的|版|格式|文件|报告|文档|三线表|网格表|word|pdf|docx?|[、/+.!\s])+$/iu.test(text)
  if (!command.test(text) && !(formal && formatChange(text)) && !short && !requireTable && !((word || pdf) && (action.test(text) || reference.test(text)))) return
  if (/(?:仅|只)(?:在对话中|在这里|要文字|输出文字|展示|在对话里|用文字)|(?:不要|不用|无需|不需要|不要再|先不|别)(?:生成|导出|下载|制作|提供|输出)?(?:任何|单独|报告)?(?:文件|附件|文档)|(?:不要|无需|不必|别|不用|不需要|先不)(?:导出|生成|下载)(?:[，,。；;!\s]|$)/u.test(head)) return
  if (excludeWord && excludePdf) return
  const chosen: Format[] = word && pdf ? ['docx', 'pdf'] : pdf || excludeWord ? ['pdf'] : ['docx']
  const title = head.match(/(?:题[为目]|名称|标题|命名)(?:为|叫|是|:)?\s*[《「“"](.{1,78}?)[》」”"]/u)?.[1]
  return { formats: chosen, requireTable, tableStyle: 'three-line', ...(academic && {academic}), ...(formal && {formal}),
    brief: /简单|简短|简要|简报|精简|一页/u.test(text), title,
    limited: /隐藏(?:来源|项目|工作表|筛选|表名)|去掉(?:来源|项目名|工作表名)|不含来源|隐去(?:来源|项目|表名)/u.test(head),
    explicitSource: reference.test(text),
    previous: reference.test(text) ?
      !/重新(?:分析|计算|跑)|重做|补(?:上|充|做)|新增|加入|改用|再(?:画|做|求|算|计算|比较|分析)|当前(?:数据|工作表)|(?:改为|改成|换成|换用).+(?:均值|平均|标准差|中位数|方差|缺失率|占比|比例|频数|最大值|最小值|置信区间)|只(?:看|列|比较|保留|分析|统计|计算)|(?:计算|比较|分析|统计|求).+(?:均值|中位数|标准差|占比|缺失率)/u.test(text) :
      !action.test(text) && (short || formatChange(text)) }
}

export function requestedDocument(prompt: string, turn?: AiTurn) {
  const request = documentRequest(prompt)
  if (!request && /^(?:换个|重新开始|取消|改做|先不|单独|另一个|不要|请解释|什么是|为什么|查询|查找)|不导出|仅在对话|无需|不用/u.test(prompt.trim())) return
  return request ?? (turn?.task?.status === 'question' && turn.task.clarification && !/不要|取消|不用|无需/u.test(prompt) ?
    documentRequest(turn.task.goal) : undefined)
}

export const documentGuidance =
  '本次由本机排版工具实际制作 Word 或 PDF 附件。直接撰写可独立阅读的报告正文，先写结论，交代依据和限制。' +
  '先确认用户实际要比较的变量、分组、指标和口径。每张表只回答一个问题，紧接对应解读，交代分母、方向和差异。无计算依据就不填数值。' +
  '使用项目数据时，不重复输出表格，本机按已核对的统计结果生成正式表格及解读。其他情况下，表格用带表头和分隔行的 Markdown 表格，排版程序会处理三线表、题注与跨页。' +
  '不需要介绍导出步骤、承诺文件已经保存、编造下载地址或让用户自行复制。'

export function documentBody(prompt: string) {
  const parts = prompt.replace(/\r\n?/gu, '\n').trim().match(/^([^\n]{1,250}?)(?:\s*[:：]\s*|\n+)([\s\S]+)$/u)
  if (!parts || !documentRequest(parts[1]) || !parts[2].trim()) return
  if (/^(?:#{1,6}\s|\||[^\n]+\t[^\n]+(?:\n|$))/u.test(parts[2]) ||
    /正文|原文|以下(?:文字|内容|数据|材料|表格)|如下(?:文字|内容|数据|材料|表格)|排版|原样|整理成|转为/u.test(parts[1])) return parts[2].trim()
}
