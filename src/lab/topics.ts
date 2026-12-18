export const tracks = {
  predict: '法律判决预测', search: '法律信息检索', contract: '合同生成',
} as const
export type Track = keyof typeof tracks

export const metrics = {
  macroF1: { name: '宏平均 F1', higher: true, definition: '在固定的结果类别上分别计算 2TP / (2TP + FP + FN)，再等权平均。分母为 0 的类别记 0。' },
  accuracy: { name: '准确率', higher: true, definition: '预测与真实标签完全相同的案件占比，每案只计一次。' },
  ndcg: { name: 'nDCG@K', higher: true, definition: '每个查询用 (2^相关等级 − 1) / log₂(排名 + 1) 累加前 K 位增益，除以该查询的理想增益，再按查询平均。' },
  recall: { name: 'Recall@K', higher: true, definition: '前 K 位中相关等级大于 0 的文档数除以该查询已标注的全部相关文档数，再按查询平均。' },
  mrr: { name: 'MRR@K', higher: true, definition: '每个查询取前 K 位首条相关文档的倒数排名，未检出记 0，再按查询平均。' },
  coverage: { name: '约束满足率', higher: true, definition: '先计算每份任务满足的约束数占该任务适用约束数的比例，再对任务等权平均。' },
  violation: { name: '约束违反率', higher: false, definition: '先计算每份任务违反的约束数占该任务适用约束数的比例，再对任务等权平均。越低越好。' },
  pass: { name: '严格通过率', higher: true, definition: '满足全部适用约束的任务数除以全部任务数。任一必需条件未满足，该任务就不通过。' },
} as const
export type Metric = keyof typeof metrics
export const metricChoices: Record<Track, Metric[]> = {
  predict: ['macroF1', 'accuracy'], search: ['ndcg', 'recall', 'mrr'], contract: ['coverage', 'violation', 'pass'],
}
export const primaryMetric: Record<Track, Metric> = {
  predict: 'macroF1', search: 'ndcg', contract: 'violation',
}

// Old JSON records carry a topic identifier. Preserve the researcher's
// fields on import without regenerating any of the former template text.
const previous: Record<Track, string[]> = {
  predict: ['elements', 'tail', 'leakage'],
  search: ['issue', 'hybrid', 'version'],
  contract: ['constraints', 'clause', 'revision'],
}
export function knownTopic(track: Track, id: string) {
  return Object.hasOwn(tracks, track) && (id === 'own-' + track || previous[track].includes(id))
}
