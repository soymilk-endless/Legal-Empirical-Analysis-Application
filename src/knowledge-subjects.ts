export const subjectNames = {
  'natural-language-processing': '自然语言处理',
  statistics: '统计学原理',
  'machine-learning': '机器学习',
  'game-theory': '博弈论',
} as const

export type KnowledgeModule = keyof typeof subjectNames

// Cards saved before the subject field was introduced all belonged to statistics.
export function subjectOf(card: { subject?: KnowledgeModule }): KnowledgeModule {
  return card.subject ?? 'statistics'
}

export function isKnowledgeModule(value: unknown): value is KnowledgeModule {
  return typeof value === 'string' && Object.hasOwn(subjectNames, value)
}
