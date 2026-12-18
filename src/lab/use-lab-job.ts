import { useEffect, useRef, useState } from 'react'
import type { LabJob } from './analysis.worker'
import type { PredictionResult } from './prediction'
import type { SearchResult } from './retrieval'
import type { Evidence } from './paired'

export function useLabJob<T extends LabJob['kind']>() {
  type Output = T extends 'predict' ? PredictionResult : T extends 'compare' ? Evidence : SearchResult
  const worker = useRef<Worker>(undefined)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => worker.current?.terminate(), [])
  function stop() {
    worker.current?.terminate()
    worker.current = undefined
    setRunning(false)
  }
  function run(job: Extract<LabJob, { kind: T }>, done: (result: Output) => void) {
    stop()
    setRunning(true)
    setError('')
    try {
      const task = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' })
      worker.current = task
      task.onmessage = ({ data }) => {
        if (worker.current !== task) return
        stop()
        if (data.error) setError(data.error)
        else done(data.result)
      }
      task.onerror = () => {
        if (worker.current !== task) return
        stop()
        setError('计算线程中断，请缩小样本后重试。')
      }
      task.postMessage(job)
    } catch {
      stop()
      setError('无法启动计算线程，请重新打开工作台。')
    }
  }
  return { running, error, run, stop, clearError: () => setError('') }
}
