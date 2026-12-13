export type Role = 'x' | 'y' | 'z' | 'series' | 'panel' | 'other' | 'lo' | 'hi' | 'mid' | 'source' | 'target' | 'period' | 'name' | 'row' | 'col' | 'image'
export type Field = { role: Role; label: string; kind: 'number' | 'label' | 'ordered'; optional?: boolean }
export type Control = 'search' | 'highlight' | 'filter' | 'time' | 'cutoffs' | 'window' | 'baseline'
type Family = 'trend' | 'bars' | 'parts' | 'distribution' | 'scatter' | 'tiles' | 'flow' | 'network' | 'radar' | 'heat'
export type Template = { family: Family; style: string; fields: Field[]; controls: Control[] }

const f = (role: Role, label: string, kind: Field['kind'], optional = false): Field => ({ role, label, kind, optional })
const n = (role: Role, label: string, optional = false) => f(role, label, 'number', optional)
const c = (role: Role, label: string, optional = false) => f(role, label, 'label', optional)
const t = (role: Role, label: string) => f(role, label, 'ordered')
const order = t('x', '时间／顺序')
const category = c('x', '类别')
const value = n('y', '数值')
const count = n('y', '数值（留空按记录计数）', true)
const weight = n('y', '权重（留空按记录计数）', true)
const series = c('series', '系列')
const optSeries = c('series', '系列（可选）', true)
const panel = c('panel', '分面字段')
const bounds = [n('lo', '区间下限'), n('hi', '区间上限')]
const coordinates = [n('x', '横轴数值'), n('y', '纵轴数值')]
const temporal = t('period', '时间帧')
const edges = [c('source', '来源节点'), c('target', '目标节点'), weight]
const box = (family: Family, style: string, fields: Field[], ...controls: Control[]): Template => ({ family, style, fields, controls })
const trend = (style: string, fields: Field[] = [order, value, optSeries], ...controls: Control[]) => box('trend', style, fields, ...controls)
const bars = (style: string, fields: Field[] = [category, count], ...controls: Control[]) => box('bars', style, fields, ...controls)
const parts = (style: string, fields: Field[] = [category, count], ...controls: Control[]) => box('parts', style, fields, ...controls)
const dist = (style: string, fields: Field[] = [n('x', '数值'), c('series', '分组（可选）', true)]) => box('distribution', style, fields)
const scatter = (style: string, fields: Field[] = coordinates, ...controls: Control[]) => box('scatter', style, fields, ...controls)
const tiles = (style: string, fields: Field[]) => box('tiles', style, fields)
const flow = (style: string, fields: Field[] = edges, ...controls: Control[]) => box('flow', style, fields, ...controls)
const network = (style: string, fields: Field[] = edges) => box('network', style, fields)
const radar = (style: string, fields: Field[], ...controls: Control[]) => box('radar', style, fields, ...controls)
const heat = (style: string, fields: Field[], ...controls: Control[]) => box('heat', style, fields, ...controls)

const area = [order, value, series]
const stacked = [category, count, series]
const pairs = [category, n('y', '起始值'), n('other', '比较值')]
const coordsAndSize = [...coordinates, n('z', '气泡大小')]
const tile = [c('panel', '分区'), n('row', '网格行'), n('col', '网格列')]
const axes = [c('x', '维度'), n('y', '指标')]
const matrix = [c('row', '行字段'), t('x', '列字段')]

export const advancedTemplates: Record<string, Template> = {
  '折线图（投影）': trend('projection', [order, n('y', '实际值', true), n('other', '预测值', true), optSeries]),
  '折线图（可搜索）': trend('line', area, 'search'),
  '折线图（高亮）': trend('line', area, 'highlight'),
  '折线图（同比）': trend('line', [t('x', '年内位置（月、周或日）'), value, c('series', '年份')]),
  '排名变化折线图': trend('rank', area),
  '终点标注折线图': trend('terminal', area),
  '带形状标记的折线图': trend('shape'),
  '垂直折线图': trend('vertical'),
  '阶梯图': trend('step'),
  '循环图': trend('cycle', [t('x', '周期内位置'), value, c('panel', '周期')]),
  '圆形时间线': trend('timeline', [order, n('z', '圆点大小'), c('name', '事件名', true)]),
  '扇形预测图': trend('fan', [order, n('y', '实际值或预测中心', true), ...bounds, c('series', '区间级别（可选）', true)]),
  '堆叠面积图': trend('stack', area),
  '百分比堆叠面积图': trend('percent', area),
  '非堆叠面积图': trend('area'),
  '面积图（高亮）': trend('area', area, 'highlight'),
  '流图': trend('stream', area),
  '面积凸起图': trend('bump', area),
  '面积凸起图（比例）': trend('bumpPercent', area),
  '地平线图': trend('horizon', [order, value, panel], 'baseline'),
  '地震图': trend('wave', [order, n('y', '振幅')]),
  '折线区间带': trend('band', [order, ...bounds]),
  '盈余／赤字区域图': trend('signed', [order, n('y', '差额')]),
  '折线＋面积组合图': trend('combo', [order, n('y', '面积指标'), n('other', '折线指标（同量纲）')]),
  '面积图网格': trend('area', [order, value, panel]),
  '折线图网格': trend('line', [order, value, panel]),
  '区间带图网格': trend('band', [order, value, ...bounds, panel]),

  '条形图（比例式）': bars('horizontalPercent', stacked),
  '条形图（堆叠式）': bars('horizontalStack', stacked),
  '条形图（带筛选器）': bars('horizontal', [category, count, c('series', '筛选字段')], 'filter'),
  '按行着色条形图': bars('colored', [category, count, optSeries]),
  '柱状图': bars('column'),
  '柱状图（分组）': bars('group', stacked),
  '柱状图（比例）': bars('percent', stacked),
  '柱状图（堆叠式）': bars('stack', stacked),
  '柱状图（高亮）': bars('column', [category, count, optSeries], 'highlight'),
  '李克特量表柱状图': bars('likert', [c('x', '题项'), count, t('series', '有序答复等级')]),
  '柱状图＋折线组合图': bars('combo', [t('x', '类别或时间'), n('y', '柱状指标'), n('other', '折线指标（同量纲）')]),
  '条形图网格': bars('horizontal', [category, count, panel]),
  '柱状图网格': bars('column', [category, count, panel]),
  '柱状图网格（堆叠式）': bars('stack', [...stacked, panel]),
  '人口金字塔': bars('pyramid', [t('x', '年龄段或有序类别'), count, c('series', '左右分组（两组）')]),
  '发散条形图': bars('signed', [category, n('y', '带正负号的指标')]),
  '发散堆叠条形图': bars('signedStack', [category, n('y', '带正负号的指标'), series]),
  '表现与目标条': bars('target', [category, n('y', '实际值'), n('other', '目标值')]),
  '调查条形图': bars('horizontal', [c('x', '题项'), count, c('panel', '答复类别')]),
  '瀑布图': bars('waterfall', [t('x', '步骤'), n('y', '增减值')]),
  '连接点图': bars('dumbbell', pairs),
  '箭头图': bars('arrow', pairs),
  '克利夫兰点图': bars('dot', [category, value]),
  '水平棒棒糖图': bars('lollipop', [category, value]),
  '比例符号图': bars('symbols', [c('row', '行类别'), c('x', '列类别'), n('y', '符号大小')]),

  '环形图': parts('donut'),
  '饼图网格': parts('pie', [category, count, panel]),
  '环形图网格': parts('donut', [category, count, panel]),
  '缩放环形图': parts('scaled', [category, count, panel]),
  '带时间滑块的环形图': parts('donut', [category, count, temporal], 'time'),
  '状态图标阵列': parts('icons', [c('x', '状态'), n('y', '人数（留空按记录计数）', true)]),

  '小提琴图': dist('violin'),
  '蜂群图': dist('swarm'),
  '点阵图': dist('strip'),
  '条形码图': dist('rug', [order, c('series', '分组（可选）', true)]),
  '森林图': dist('forest', [c('series', '估计项'), n('x', '点估计'), ...bounds]),

  '气泡图': scatter('bubble', [...coordsAndSize, optSeries]),
  '网格散点图': scatter('points', [...coordinates, panel, optSeries]),
  '带筛选器的散点图': scatter('points', [...coordinates, c('series', '筛选字段')], 'filter'),
  '动态图泡图': scatter('bubble', [...coordsAndSize, c('name', '主体'), temporal, optSeries], 'time'),
  '连通散点图': scatter('connected', [...coordinates, temporal, optSeries]),
  '象限图': scatter('quadrant', coordinates, 'cutoffs'),
  '带高亮的象限图网格': scatter('quadrant', [...coordinates, panel, c('series', '高亮类别')], 'highlight', 'cutoffs'),
  '带移动平均线的散点图': scatter('average', [order, value], 'window'),
  '带趋势线的散点图': scatter('regression', coordinates),
  '图像散点图': scatter('image', [...coordinates, c('name', '主体或图片文件名'), c('image', '图片文件名（可选）', true)]),
  '可搜索散点图': scatter('points', [...coordinates, c('name', '观测名称')], 'search'),

  '自定义网格（列）': tiles('column', [...tile, category, count]),
  '自定义网格（圆形）': tiles('circle', [...tile, n('y', '大小指标')]),
  '自定义网格（线条）': tiles('line', [...tile, order, value]),
  '自定义网格（欧洲）': tiles('europe', [c('panel', '欧洲地区代码'), n('row', '自定义行', true), n('col', '自定义列', true), c('x', '分项（可选）', true), count]),
  '自定义网格（法国）': tiles('france', [c('panel', '法国地区代码'), n('row', '自定义行', true), n('col', '自定义列', true), count]),
  '自定义网格（伦敦行政区）': tiles('london', [c('panel', '伦敦行政区代码'), n('row', '自定义行', true), n('col', '自定义列', true), c('x', '分项（可选）', true), count]),

  '冲积图': flow('alluvial'),
  '按来源着色的冲积图': flow('source'),
  '冲积图网格': flow('alluvial', [...edges, panel]),
  '带链接高亮的冲积图': flow('alluvial', edges, 'highlight'),
  '多步骤冲积图': flow('steps', [edges[0], c('mid', '中间阶段'), edges[1], c('period', '附加阶段（可选）', true), weight]),
  '连接流向图': flow('connections'),
  '扇形汇聚桑基图': flow('fan'),
  '漏斗桑基图': flow('funnel', [t('x', '阶段'), n('y', '阶段人数')]),
  '损益流向图': flow('profit', [...edges, c('series', '财务类别（可选）', true)]),
  '桑基图': flow('network'),

  '有向网络图': network('directed', [...edges, c('series', '节点组（可选）', true)]),
  '网络图': network('force', [...edges, optSeries]),
  '带图像的网络图': network('image', [...edges, c('image', '来源节点图片名（可选）', true)]),
  '密集径向网络图': network('dense', [...edges, optSeries]),
  '径向网络图': network('radial', [...edges, c('series', '节点排序（可选）', true)]),
  '带图像的径向网络图': network('radialImage', [...edges, c('image', '来源节点图片名（可选）', true)]),

  '简易雷达图': radar('simple', axes),
  '组合雷达图': radar('overlay', [...axes, c('series', '比较对象')]),
  '带时间滑块的极坐标图': radar('polar', [t('x', '角度或周期类别'), value, temporal], 'time'),
  '带筛选器的雷达图': radar('simple', [...axes, c('series', '对象')], 'filter'),
  '径向条形图': radar('bars', [...axes, c('panel', '分面（可选）', true)]),
  '带对比线的雷达图': radar('reference', [...axes, n('other', '基准值'), c('panel', '对象')]),

  '分类热图': heat('category', [...matrix, c('series', '单元格类别')]),
  '数值热图': heat('numeric', [...matrix, value]),
  '气候条纹': heat('stripe', [order, value], 'baseline'),
  '队列热图': heat('cohort', [c('row', '队列'), t('x', '相对期数'), value]),
  '带筛选器的热图': heat('numeric', [...matrix, value, c('series', '筛选字段')], 'filter'),
}
