import { evaluatePrediction } from './prediction'
import type { PredictConfig } from './prediction'
import { retrieve } from './retrieval'
import type { SearchConfig } from './retrieval'
import type { RecordRow } from '../research'
import { pairedComparison } from './paired'
import type { PairedJob } from './paired'
import { readStudy } from './notebook'
import { checkAncestry } from './holdout-audit'
import { parsePairs } from './pair-data'

export type LabJob =
  | { kind: 'predict'; config: PredictConfig; rows: RecordRow[] }
  | { kind: 'search'; config: SearchConfig; rows: RecordRow[] }
  | { kind: 'compare'; config: PairedJob }

async function compare(job: PairedJob) {
  const data = parsePairs(job.input, job.setup)
  const result = pairedComparison(job, data)
  if (job.parentId && !result.example) {
    result.overlap = await checkAncestry(data, job.parentId, async id => {
      const entry = await readStudy(id)
      return entry.kind === 'design' ? entry.paper : undefined
    })
  }
  return result
}

self.onmessage = async ({ data }: MessageEvent<LabJob>) => {
  try {
    const result = data.kind === 'compare' ? await compare(data.config) :
      data.kind === 'predict' ? evaluatePrediction(data.rows, data.config) : retrieve(data.rows, data.config)
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '本机计算未完成，请检查数据。' })
  }
}
