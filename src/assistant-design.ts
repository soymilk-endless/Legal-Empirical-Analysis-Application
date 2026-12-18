import type { AgentReview } from './agent-types'
import type { EmpiricalReport } from './empirical-report'
import { answerText } from './ai-answer'
import type { Protocol } from './lab/protocol'
import { tracks } from './lab/topics'
import { toolInput } from './ai-tools-api'

export const designPrompt = '复核本项目最近保存的论文设计'
export const designTool = {
  name: 'review_design', label: '复核论文设计',
  description: '核对用户选定项目最近保存的论文提纲，返回研究方向、填写情况、重复项和优先复核问题。无法读取正文、实验数据或其他项目。',
  input: toolInput({}),
}

export function designRequested(text: string) {
  // Access to a saved outline must come from an explicit request, never a
  // provider's plan, knowledge question or a column with a similar label.
  return /^(?:请|帮我|请帮我)?(?:复核|核对|检查|审阅)(?:一下)?(?:(?:本|当前|这个|所选)项目的?)?(?:(?:最近|最新|上次)(?:保存)?的?|已保存的?)?(?:论文设计|论文提纲|论文研究方案|论文方案)(?:[，,](?:并)?(?:指出|给出|说明)(?:优先|主要|下一步)?(?:要)?(?:修改|改进|优化|复核)?(?:的问题|建议|要点|方向|之处|问题))?[。!！]?$/u.test(text.replace(/\s+/gu, ''))
}

const clean = (s: string) => s.normalize('NFKC').replace(/[\s，。！？；,.;!?]/gu, '').toLowerCase()
const focus = {
  predict: ['明确预测发生的时间和要预测的裁判结果。', '对两版使用相同输入，排查裁判后才产生的信息。', '按案件和时间划分样本，在相同案件上逐项比较两版预测。'],
  search: ['界定检索需求、相关性标准和评价单位。', '固定候选文档范围，分开核对召回和排序环节的改动。', '预先确定截断位置，在同一批独立查询上比较两版结果。'],
  contract: ['界定生成任务和必须满足的法律约束。', '固定输入事实与审查规则，区分生成改动和审查口径变化。', '按交易或模板隔离样本，盲审两版条款并逐项核对约束。'],
}
const fields = { question: '研究问题', baseline: '原有做法', treatment: '改进思路', check: '验证办法', falsifier: '反证条件' } as const

export type DesignSnapshot = { id: string; createdAt: string; plan: Protocol; previous?: Protocol }

export function designReport(review: AgentReview, answer?: string): EmpiricalReport {
  const report: EmpiricalReport = { title: '论文设计复核', filename: '论文设计复核', blocks: [
    { kind: 'paragraph', text: review.detail },
    { kind: 'table', table: review.table },
  ] }
  if (review.note) report.blocks.push({ kind: 'paragraph', text: review.note, note: true })
  if (answer) report.blocks.push({ kind: 'heading', level: 2, text: '模型建议' }, { kind: 'paragraph', text: answerText(answer) })
  return report
}

export async function savedDesign(projectId: string): Promise<DesignSnapshot | undefined> {
  const { listStudies, readStudy } = await import('./lab/notebook')
  const entries = (await listStudies(projectId)).filter(entry => entry.kind === 'design' && entry.projectId === projectId)
  if (!entries.length) return
  const entry = await readStudy(entries[0].id)
  if (entry.kind !== 'design' || entry.projectId !== projectId) return
  const { id, createdAt, paper } = entry
  const snapshot: DesignSnapshot = { id, createdAt, plan: paper.plan }
  const parent = paper.revision?.parentId
  const prior = entries.slice(1).find(item => item.id === parent) ?? entries[1]
  if (prior) {
    const older = await readStudy(prior.id)
    if (older.kind === 'design' && older.projectId === projectId && older.paper.plan.track === paper.plan.track &&
        (older.id === parent || older.paper.id === paper.id)) snapshot.previous = older.paper.plan
  }
  return snapshot
}

export function reviewDesign({ plan, previous, createdAt }: DesignSnapshot) {
  if (!Object.hasOwn(focus, plan.track)) throw new Error('请在论文设计中核对研究方向。')
  const [questionTip, changeTip, checkTip] = focus[plan.track]
  const track = tracks[plan.track]
  const question = clean(plan.question), base = clean(plan.baseline), treatment = clean(plan.treatment)
  const check = clean(plan.check), falsifier = clean(plan.falsifier)
  const repeated = !!treatment && (treatment === question || treatment === base)
  const sameTest = !!check && (check === treatment || check === question)
  const priorities = [
    !question && questionTip,
    (!treatment || repeated) && '写清准备单独改变的环节。' + changeTip,
    (!check || sameTest) && checkTip,
    !base && '补记用于比较的原有做法，便于判断改进来自哪个环节。',
    (!falsifier || falsifier === check) && '写下什么观察结果会推翻预期解释。',
  ].filter((v): v is string => !!v)
  const priority = priorities[0] ?? '核对验证办法能否排除其他解释。' + changeTip
  const rows = [
    ['研究问题', question ? '已填写' : '尚未填写', questionTip],
    ['改进思路', !treatment ? '尚未填写' : repeated ? '与问题或原有做法重复' : base ? '已分别填写两种做法' : '已填写，原有做法未记录', changeTip],
    ['验证办法', !check ? '尚未填写' : sameTest ? '重复了研究问题或改进思路' : '已填写', checkTip],
    ['反证条件', !falsifier ? '尚未记录' : falsifier === check ? '与验证办法相同' : '已填写', '核对什么结果会削弱或推翻预期解释。'],
  ]
  let changed: string[] | undefined
  if (previous?.track === plan.track) {
    changed = (Object.keys(fields) as Array<keyof typeof fields>).filter(k => clean(previous[k]) !== clean(plan[k])).map(k => fields[k])
    rows.push(['版本对照', changed.length ? changed.join('、') + '有变化' : '五项提纲内容相同', '保留修改理由，另用独立样本验证调整后的方案。'])
  }
  // Only fixed vocabulary, flags and suggested checks go to the model. No
  // user-entered text, essay title, study IDs, saved dates or experiment rows.
  const output = { track, priority, checks: rows.map(([item, state]) => ({ item, state })) }
  const date = new Date(createdAt).toLocaleString('zh-CN', { hour12: false })
  const detail = track + '。建议先' + priority + (changed?.length ? '本版改动涉及' + changed.join('、') + '。' : '')
  const review: AgentReview = { title: '论文设计复核', detail,
    note: '对应本项目 ' + date + ' 保存的版本。仅核对提纲的填写情况、文字重复和版本差异。研究结论需要实验数据支持。',
    table: { title: '论文提纲与验证安排', columns: ['核对项', '当前记录', '复核要点'], rows } }
  return { output, detail, review }
}
