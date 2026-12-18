export const chartTypes = [
  { id: 'bar', label: '条形图', purpose: '比较各类别频数', inputs: ['分类变量'] },
  { id: 'histogram', label: '直方图', purpose: '查看数值分布', inputs: ['数值变量'] },
  { id: 'box', label: '箱线图', purpose: '查看中位数、四分位数和离群值', inputs: ['数值变量'] },
  { id: 'scatter', label: '散点图', purpose: '查看两个数值变量的关系', inputs: ['横轴数值变量', '纵轴数值变量'] },
  { id: 'line', label: '折线图', purpose: '按数值顺序展示各组均值', inputs: ['横轴数值变量', '纵轴数值变量'] },
  { id: 'pie', label: '饼图', purpose: '查看各类别构成比例', inputs: ['分类变量'] },
] as const

export type ChartType = typeof chartTypes[number]['id']
