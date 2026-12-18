export type TaskReply<T> = { result: T } | { error: string }

// A desktop webview may support scripts but not module workers. Fall back only
// when the worker cannot run, never for a validation error or an explicit stop.
export async function workerTask<T>(create: () => Worker, input: () => unknown, local: () => T | Promise<T>, signal?: AbortSignal,
  onProgress?: (value: number) => void): Promise<T> {
  signal?.throwIfAborted()
  let worker: Worker
  try { worker = create() }
  catch { return local() }
  const unavailable = Symbol('unavailable')
  let stop: (() => void) | undefined
  try {
    const answer = await new Promise<T | typeof unavailable>((resolve, reject) => {
      stop = () => reject(signal?.reason)
      signal?.addEventListener('abort', stop, { once: true })
      worker.onerror = event => { event.preventDefault(); resolve(unavailable) }
      worker.onmessageerror = () => resolve(unavailable)
      worker.onmessage = ({ data }: MessageEvent<TaskReply<T> | { progress: number }>) => {
        if (signal?.aborted) return
        if ('progress' in data) onProgress?.(data.progress)
        else if ('error' in data) reject(new Error(data.error))
        else resolve(data.result)
      }
      worker.postMessage(input())
    })
    signal?.throwIfAborted()
    return answer === unavailable ? local() : answer
  } finally {
    worker.terminate()
    if (stop) signal?.removeEventListener('abort', stop)
  }
}
