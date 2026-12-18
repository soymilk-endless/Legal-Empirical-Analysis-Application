import { analysisSections } from './assistant-sections'
import { crossSection, decimal, percent, quote, unit } from './assistant-tables'
import { reportCell } from './report-layout'
import type { AnalysisTable, Result } from './research'

// Project exports keep their original, editable tables. Attach each reading
// to its actual source table; never paste a model's summary of other rows.
export function resultReadings(result:Result, goal='') {
  const notes = new Map<string,string>()
  const {detail,settings:{method},variableNames:[a,b]} = result
  if (detail.kind === 'crosstab') {
    const entry = crossSection(result,goal)
    if (entry) notes.set('',entry.lead)
  } else if (detail.kind === 'numeric') {
    notes.set('',a+'的均值为 '+decimal(detail.mean)+'，中位数为 '+decimal(detail.median)+
      '，取值介于 '+decimal(detail.min)+' 和 '+decimal(detail.max)+unit(a)+' 之间。')
  } else if (detail.kind === 'frequencies') {
    const sorted = [...detail.series].sort((x,y) => y.counts[0]-x.counts[0])
    const first = sorted[0]
    if (first) notes.set('',quote(first.name)+'有 '+first.counts[0]+' 条，占 '+first.total+' 条记录的 '+
      percent(first.counts[0],first.total)+'。')
  } else {
    // The user selected the whole result, including all diagnostics available
    // for the model. The Agent's narrower question still has its own selection.
    const full = '完整描述，累计、常规与 HC3 对比、共线性和杠杆值、题项诊断、期望频数、双侧检验'
    const [section] = analysisSections([result],method === 'frequencies' ? goal : full)
    const tables = detail.tables, first = tables[0]
    for (const entry of section.entries) {
      const exact = tables.find(t => t.title === entry.table.title)
      if (exact) notes.set(exact.title,entry.reading)
      else if (entry.table.title.endsWith('HC3 稳健推断')) notes.set('HC3 稳健推断',entry.reading)
      else if (/回归系数$/u.test(entry.table.title)) notes.set('回归系数',entry.reading)
    }
    if (first.title === '数值描述') {
      const row = first.rows[0]
      const variable = method === 'paired' ? a+'减'+b+'的配对差' :
        method === 'oneSample' ? a+'减检验值 '+reportCell(result.settings.testValue ?? 0)+' 的差' : a
      notes.set(first.title,variable+'的均值为 '+decimal(row[1])+'，中位数为 '+decimal(row[7])+
        '，中间 50% 的观测值介于 '+decimal(row[6])+' 和 '+decimal(row[8])+' 之间。')
    } else if (first.title === '分组描述') {
      notes.set(first.title,section.lead.split('Welch 检验')[0]+section.entries[0].reading)
    } else if (first.title === '模型摘要') {
      const row = first.rows[0]
      notes.set(first.title,method === 'logistic' ? '以'+quote(row[1])+'为事件，'+row[0]+' 条记录中有 '+row[2]+' 条事件，占 '+
        percent(Number(row[2]),Number(row[0]))+'。' : '纳入 '+row[0]+' 条完整记录，R² 为 '+decimal(row[1],4)+
        '，调整 R² 为 '+decimal(row[2],4)+'。')
    } else if (first.title === '频数' || first.title === '缺失值概况' || first.title === '量表内部一致性' ||
      first.title === 'Pearson r 矩阵' || ['partial','pearson','kendall','spearman'].includes(method)) {
      notes.set(first.title,section.lead+section.entries[0].reading)
    }
    if (detail.chart?.kind === 'histogram') {
      const {bins,title} = detail.chart
      const top = [...bins].sort((x,y) => y.count-x.count)[0]
      if (top) notes.set(title+'分组频数','区间「'+top.label+'」有 '+top.count+' 条观测，占有效样本的 '+
        percent(top.count,result.included.length)+(bins.filter(v => v.count === top.count).length > 1 ? '，与其他区间并列最多。' : '，在各区间中最多。'))
    }
  }
  return notes
}

export function resultReading(notes:Map<string,string>,table:AnalysisTable,number:number,compact=false) {
  if (compact) {
    // A row suppressed by the user's compact setting must not reappear in prose.
    const {rows,columns} = table
    if (columns[1] !== '频数' && columns[1] !== '计数') return ''
    const total = rows.reduce((sum,r) => sum+Number(r[1]),0)
    return '表 '+number+'所列 '+rows.length+' 类共计 '+total+' 条记录。占比仍以全部有效记录为分母。'
  }
  const text = notes.get(table.title) ?? notes.get('')
  return text ? '表 '+number+'显示，'+text : ''
}
