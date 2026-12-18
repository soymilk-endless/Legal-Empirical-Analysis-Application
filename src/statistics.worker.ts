import { runAnalysis } from './statistical-analysis'
import type { AnalysisInput, AnalysisReply } from './analysis-job'

self.onmessage = ({ data: { data, rules, settings } }: MessageEvent<AnalysisInput>) => {
  try {
    self.postMessage({ result: runAnalysis(data, rules, settings) } satisfies AnalysisReply)
  } catch (problem) {
    self.postMessage({ error: problem instanceof Error ? problem.message : '统计计算失败。' } satisfies AnalysisReply)
  }
}
