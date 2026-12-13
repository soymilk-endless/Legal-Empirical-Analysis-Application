import type { KnowledgeCard } from './knowledge-cards'

export type TextbookCard<Kind extends KnowledgeCard['kind']> = Extract<KnowledgeCard, { kind: Kind }> & {
  reference: string
  related: `${KnowledgeCard['kind']}:${string}`[]
  aliases?: string
}

export const textbookName = '弗里德曼等著、魏宗舒等译《统计学（第二版）》，中国统计出版社，1997 年'

export const revisedCardReferences: Record<string, string> = {
  'concept:spread': '第 4 章，第 72–86 页；第 23 章，第 457–466 页',
  'concept:interval': '第 21 章，第 419–426 页',
  'concept:hypothesis': '第 26 章，第 519–524 页；第 29 章，第 591–604 页',
  'concept:correlation': '第 9 章，第 165–174 页',
  'concept:effect': '第 29 章，第 600–605 页',
  'formula:histogram': '第 3 章，第 38–47 页（分箱规则按应用实现）',
  'formula:sample-summary': '第 4 章，第 72–86 页；第 23 章，第 457–466 页（样本方差按应用实现）',
  'formula:pearson': '第 8 章，第 140–150 页',
  'formula:chi-square': '第 28 章，第 583–587 页',
}
