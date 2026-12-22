import { ArrowRight, BookOpen, ChevronDown, Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from './interface-language'
import type { Destination } from './quick-find'
import { Modal } from './ui'
import './workspace-help.css'

const GuideReader = lazy(() => import('./guide-reader'))

const topics = [
  { key: 'overview', title: '从哪里开始创建项目？',
    steps: ['在法学实证、法经济学、法律人工智能中选择一类，填写名称即可创建。',
      '在研究沙盘添加任意节点。从同一起点可以分支，点“连线”可汇合。点连线中的加号可插入技术，并保留原路线作对照。',
      '在“计划”中安排日期，在“实施”中逐项核对效果。原有四步笔记在“笔记”里。',
      '在“编辑项目资料”中可更换大类。按 Ctrl / ⌘ + \\ 可收起或展开功能栏。'],
    actions: ['新建项目', '手工建表', '导入数据'] },
  { key: 'data', title: '怎样补录记录和增加列？',
    steps: ['点“追加记录”可连续录入。粘贴多行时，首行带变量名就能换序。无表头时按原顺序粘贴全部列，包含隐藏列。',
      '从变量视图添加空列。给导入表追加记录或添加变量时，会先生成独立副本，原表仍在项目里。'],
    actions: ['追加记录', '添加变量', '手工建表'] },
  { key: 'variables', title: '怎样处理编号和缺失值？',
    steps: ['把案号、条款编号设为编号类型以保留前导零。双击单元格或按 F2 编辑，Enter 确认，Esc 取消。',
      '例如用 −99 表示未记录时，在变量视图为该列设置缺失代码，再用“检查数据”查看缺失、重复和无效数值。'],
    actions: ['变量视图', '检查数据'] },
  { key: 'sample', title: '为什么筛选后统计数量没变？',
    steps: ['表内搜索、列筛选和隐藏列只影响显示。进入“筛选样本”添加条件，检查每一步排除的记录，再点“应用条件”。',
      '重新运行分析并核对有效样本量。旧结果保留运行时的样本和变量信息。'],
    actions: ['筛选样本', '统计分析'] },
  { key: 'analysis', title: '怎样选变量并核对分析结果？',
    steps: ['比较两组裁判结果占比，可用交叉表。比较审理天数，先看各组的分布、缺失和异常值。',
      '记录样本规则、统计单位和有效分母。按结果中的来源行回查，区分统计关联与因果解释。'],
    actions: ['统计分析', '筛选样本', '知识卡片'] },
  { key: 'results', title: '怎样保存、复算和分享结果？',
    steps: ['结果页保留运行记录。表格或筛选条件变动后，先检查版本提示，再复用分析设定运行。',
      '在结果页勾选分析结果，可逐项核对表格和图形后导出。'],
    actions: ['结果', '一站式实证分析'] },
  { key: 'charts', title: '怎样保存图表供下次调整？',
    steps: ['先在图表库选图形和变量，核对分组、坐标与样本范围，再保存图表。',
      '项目保存图表配置。要保留此刻图形的样子，另行导出图片。'],
    actions: ['图表库'] },
  { key: 'documents', title: '怎样把裁判文书整理成表？',
    steps: ['在数据预处理里选择文书。先查看处理清单，定位读取失败和需要复核的文件。',
      '对照原文核对字段，确认每行代表的单位，再把记录加入项目。文书批次需要单独保留。'],
    actions: ['数据预处理'] },
  { key: 'report', title: '如何在本机生成 Word 或 PDF 报告？',
    steps: ['打开项目，在“一站式实证分析”中选择工作表和样本，检查数据并确认处理方式。',
      '生成计划，逐项核对变量、分组和分母。执行后预览表格和图形，导出可编辑的 Word 或 PDF。'],
    actions: ['一站式实证分析'] },
  { key: 'research', title: '如何设计一项法律人工智能论文研究？',
    steps: ['在法律人工智能项目中打开“人工智能研究”，可切换法律判决预测、法律信息检索和合同生成。',
      '写下研究问题、改进思路和验证办法。可以随时保存版本或导出提纲 Word。'],
    actions: ['人工智能研究'] },
  { key: 'knowledge', title: '怎样查概念和做练习？',
    steps: ['在知识卡片首页输入术语或别名，例如 Recall@K。按回车打开首个匹配概念。',
      '调整练习中的参数，对照图形和计算过程，查看查准率与召回率如何变化。'],
    actions: ['知识卡片'] },
  { key: 'export', title: '怎样只分享部分工作表或字段？',
    steps: ['从“文件”菜单打开“选表导出 Excel”。勾选工作表，再点“选列”排除编号或其他字段。隐藏列默认也会导出。',
      '可逐表应用样本规则，省略原列名和取值标签。分享前核对表名、保留的值和缺失代码。'],
    actions: ['选表导出 Excel'] },
  { key: 'backup', title: '换设备或清理前如何备份？',
    steps: ['打开项目后备份为 .lawproj。项目包未经加密，按需要选择是否包含导入原件。恢复时创建独立副本。',
      '研究记录、文书批次、AI 对话和一站式任务历史独立保存。请分别导出需要保留的内容。'],
    actions: ['备份项目', '恢复项目包', '设置'] },
  { key: 'ai', title: '如何让 Agent 处理任务？哪些内容会发给模型？',
    steps: ['在“AI 辅助”里用“项目数据”选择工作表和样本。点“工具”可查看常用任务，选择“本机工具”可离线计算。',
      '在问题里指定 Word、PDF 或三线表。回答下方可直接下载附件，也可以点“生成文件”排版已有回答。展开“执行过程”核对步骤，点“预览报告”查看表格或保存到项目。',
      '在右上角的“对话选项”打开“模型设置”。填写地址和密钥，选择模型并测试。中断后可点“继续未完成步骤”或“改用本机工具”。',
      '选择通过工具测试的模型后，任务、相关对话、字段名和统计摘要可发送到该服务。执行前请核对地址，移除敏感信息。'],
    actions: ['模型配置', 'AI 辅助'] },
]

export default function WorkspaceHelp({ context, workbench, items, shortcut, close, quick }: {
  workbench?: 'research' | 'report'
  context: string; items: Destination[]; shortcut: string; close: () => void; quick: () => void
}) {
  const t = useTranslation()
  const id = useId()
  const [query, setQuery] = useState('')
  const [reader, setReader] = useState(false)
  const [expanded, setExpanded] = useState<string>()
  const filter = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!reader) filter.current?.focus() }, [reader])
  const normalize = (s: string) => s.trim().normalize('NFKC').toLowerCase()
  const words = normalize(query).split(/\s+/u)
  const choices = topics.filter(topic =>
    !workbench || topic.key !== 'research' && topic.key !== 'report' || topic.key === workbench).map(topic => {
    const heading = normalize(t(topic.title))
    const all = normalize([topic.title, ...topic.steps, ...topic.actions].flatMap(text => [text, t(text)]).join(' '))
    return { ...topic, matches: words.every(w => all.includes(w)),
      rank: Number(topic.key === context) + words.filter(w => w && heading.includes(w)).length * 2 }
  }).filter(topic => topic.matches).sort((a, b) => b.rank - a.rank)
  const selected = expanded ?? choices[0]?.key
  const commands = new Map(items.filter(item => item.command).map(item => [item.command, item]))
  function search(value: string) {
    setQuery(value)
    setExpanded(undefined)
    list.current?.scrollTo(0, 0)
  }
  function toggle(key: string, element: HTMLElement) {
    setExpanded(selected === key ? '' : key)
    requestAnimationFrame(() => {
      if (element.isConnected) element.parentElement?.scrollIntoView({ block: 'nearest' })
    })
  }

  if (reader) return <Modal title={t('图文指南')} className="workspace-help guide-open" close={close}>
    <Suspense fallback={<div className="dialog-body" role="status">{t('正在打开指南…')}</div>}>
      <GuideReader page={selected ?? context} back={() => setReader(false)} />
    </Suspense>
  </Modal>
  return <Modal title={t('操作帮助')} className="workspace-help" close={close}>
    <div className="help-search">
      <Search size={17} aria-hidden="true" />
      <input type="search" ref={filter} autoComplete="off" aria-label={t('查找操作帮助')} placeholder={t('搜索操作或常见问题')}
        value={query} onChange={e => search(e.target.value)} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape' && query) { event.preventDefault(); search('') }
          if (event.key === 'ArrowDown' || event.key === 'Enter') {
            event.preventDefault()
            setExpanded(choices[0]?.key)
            list.current?.querySelector<HTMLButtonElement>('.help-toggle')?.focus()
          }
        }} />
    </div>
    <div ref={list} className="help-topics">
      {!choices.length && <div className="form-stack" role="status">
        <p>{t('没有匹配的帮助。试试“编号”“导出”或“备份”。')}</p>
        <button className="text-button" type="button" onClick={() => { search(''); filter.current?.focus() }}>{t('清空搜索')}</button>
      </div>}
      {choices.map(topic => {
        const open = selected === topic.key
        const actions = topic.actions.map(label => commands.get(label)).filter((item): item is Destination => !!item)
        return <section key={topic.key}>
          <button className="help-toggle" type="button" aria-expanded={open} aria-controls={id + topic.key}
            onClick={event => toggle(topic.key, event.currentTarget)}>
            <span>{t(topic.title)}</span>
            {context === topic.key && <small>{t('当前页面')}</small>}
            <ChevronDown size={16} />
          </button>
          <div className="help-copy" id={id + topic.key} hidden={!open}>
            {topic.steps.map(step => <p key={step}>{t(step)}</p>)}
            {!actions.length && topic.key !== 'research' && <p className="muted">{t('先打开项目或导入数据以使用这项功能。')}</p>}
            <div className="actions wrap">{(actions.length ? actions : items.filter(item => item.command === (topic.key === 'research' || topic.key === 'report' ? '新建项目' : '导入数据'))).map(action =>
              <button type="button" className="text-button" key={action.command} onClick={() => { close(); action.run() }}>
                {action.label} <ArrowRight size={14} />
              </button>)}</div>
          </div>
        </section>
      })}
    </div>
    <footer>
      <button type="button" className="text-button" onClick={quick}><Search size={15} /> {t('快速查找')} <kbd>{shortcut}</kbd></button>
      <button type="button" className="button secondary" onClick={() => setReader(true)}><BookOpen size={16} /> {t('图文指南')}</button>
    </footer>
  </Modal>
}
