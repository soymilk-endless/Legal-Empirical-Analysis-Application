import type { DocumentAnalysis } from './document-analysis'
import type { CriminalDetail } from './criminal-judgment'
import type { DocumentInput } from './document-input'
import { makeId } from './research'
import { localDatabase, localTransaction } from './local-database'

export type Counts = { pending: number; passed: number; review: number; outside: number; failed: number; duplicate: number; excluded?: number }
export type Batch = { id: string; label: string; createdAt: number; total: number; revision?: number; counts: Counts; excerptCount?: number }
type SourceEntry = { batchId: string; number: number; path: string; name: string; size: number; modified: number; attempt: number }
export type ReadyRow = SourceEntry & {
  status: 'ready'; analysis: DocumentAnalysis; sourceDigest?: string; manual?: { detail: CriminalDetail; modifiedAt: number }
}
export type BatchRow = ReadyRow
  | SourceEntry & { status: 'pending' | 'excluded' }
  | SourceEntry & { status: 'failed'; message: string }
  | SourceEntry & { status: 'duplicate'; canonical: number }
export type Completed = { status: 'ready'; analysis: DocumentAnalysis; sourceDigest?: string } | { status: 'failed'; message: string }

const stepSize = 250
const activeBatches = new Set<string>()
const batchRemoved = 'workbench-document-batch-removed'
const database = localDatabase({
  name: 'legal-empirical-document-batches',
  label: '本地批次存储',
  version: 2,
  upgrade(db, transaction, oldVersion) {
    const rows = oldVersion === 0 ? db.createObjectStore('rows', { keyPath: ['batchId', 'number'] }) :
      transaction.objectStore('rows')
    if (oldVersion === 0) {
      db.createObjectStore('batches', { keyPath: 'id' })
      rows.createIndex('bySource', ['batchId', 'path', 'size', 'modified'])
    } else {
      const existing = rows.openCursor()
      existing.onsuccess = () => {
        const cursor = existing.result
        if (!cursor) return
        cursor.update({ ...cursor.value, bucket: countKey(cursor.value) })
        cursor.continue()
      }
    }
    rows.createIndex('byBucket', ['batchId', 'bucket', 'number'])
  },
})

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function write<T>(update: (batches: IDBObjectStore, rows: IDBObjectStore) => Promise<T>) {
  const transaction = (await database()).transaction(['batches', 'rows'], 'readwrite')
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('本地存储已中止。'))
  })
  try {
    const value = await update(transaction.objectStore('batches'), transaction.objectStore('rows'))
    await done
    return value
  } catch (error) {
    try { transaction.abort() } catch { /* Already closed. */ }
    await done.catch(() => {})
    throw error
  }
}

export function sourceKey(file: Pick<File, 'size' | 'lastModified'>, path: string) {
  return JSON.stringify([path, file.size, file.lastModified])
}

export function rowSourceKey(row: BatchRow) {
  return sourceKey({ size: row.size, lastModified: row.modified }, row.path)
}

export async function listBatches() {
  const batches = await localTransaction<Batch[]>(await database(), 'batches', 'readonly', store => store.getAll())
  return batches.sort((a, b) => b.createdAt - a.createdAt)
}

export function withBatchLock<T>(id: string, action: () => Promise<T>) {
  async function run() {
    if (activeBatches.has(id)) throw new Error('此批次正在处理，请稍后再试。')
    activeBatches.add(id)
    try { return await action() }
    finally { activeBatches.delete(id) }
  }
  return navigator.locks ? navigator.locks.request(`document-batch:${id}`, { ifAvailable: true }, lock => {
    if (!lock) throw new Error('此批次正在处理，请稍后再试。')
    return run()
  }) : run()
}

export async function deleteDocumentBatch(id: string) {
  await withBatchLock(id, () => write(async (batches, rows) => {
    const current: Batch | undefined = await result(batches.get(id))
    if (!current) return
    if (current.total > 0) await result(rows.delete(IDBKeyRange.bound([id, 1], [id, current.total])))
    await result(batches.delete(id))
  }))
  window.dispatchEvent(new CustomEvent(batchRemoved, { detail: id }))
}

export function onDocumentBatchRemoved(refresh: (id: string) => void) {
  const receive = (event: Event) => refresh((event as CustomEvent<string>).detail)
  window.addEventListener(batchRemoved, receive)
  return () => window.removeEventListener(batchRemoved, receive)
}

export async function createBatch(label: string) {
  const batch: Batch = { id: makeId(), label, createdAt: Date.now(), total: 0,
    counts: { pending: 0, passed: 0, review: 0, outside: 0, failed: 0, duplicate: 0 } }
  return write(async batches => {
    await result(batches.add(batch))
    return batch
  })
}

async function saveBatch(store: IDBObjectStore, batch: Batch) {
  batch.revision = (batch.revision ?? 0) + 1
  await result(store.put(batch))
}

export async function checkBatchVersion(input: Batch) {
  const batch = await localTransaction<Batch | undefined>(await database(), 'batches', 'readonly', store => store.get(input.id))
  if (!batch || batch.total !== input.total || batch.revision !== input.revision) {
    throw new Error('批次已更新，请刷新批次后再导出或导入项目。')
  }
}

export async function addBatchFiles(batchId: string, files: DocumentInput[]) {
  let updated: Batch | undefined
  let attached = 0
  for (let offset = 0; offset < files.length; offset += stepSize) {
    const chunk = await write(async (batches, rows) => {
      const batch: Batch | undefined = await result(batches.get(batchId))
      if (!batch) throw new Error('此批次已不存在。')
      let matched = 0
      for (const { file, path } of files.slice(offset, offset + stepSize)) {
        const key = [batchId, path, file.size, file.lastModified]
        if (await result(rows.index('bySource').getKey(key))) {
          matched++
          continue
        }
        const entry: BatchRow = { batchId, number: ++batch.total, path, name: file.name, size: file.size,
          modified: file.lastModified, status: 'pending', attempt: 0 }
        batch.counts.pending++
        await result(rows.add({ ...entry, bucket: 'pending' }))
      }
      await saveBatch(batches, batch)
      return { batch, matched }
    })
    updated = chunk.batch
    attached += chunk.matched
  }
  return { batch: updated, attached }
}

export async function readBatchPage(batchId: string, start: number, end: number, bucket?: keyof Counts) {
  if (end <= start) return []
  const store = (await database()).transaction('rows').objectStore('rows')
  if (bucket) {
    const range = IDBKeyRange.bound([batchId, bucket, 0], [batchId, bucket, Number.MAX_SAFE_INTEGER])
    const request = store.index('byBucket').openCursor(range)
    return new Promise<BatchRow[]>((resolve, reject) => {
      const rows: BatchRow[] = []
      let skip = start
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) resolve(rows)
        else if (skip) {
          cursor.advance(skip)
          skip = 0
        } else {
          rows.push(cursor.value)
          if (rows.length >= end - start) resolve(rows)
          else cursor.continue()
        }
      }
    })
  }
  return result<BatchRow[]>(store.getAll(IDBKeyRange.bound([batchId, start + 1], [batchId, end])))
}

export async function* batchChunks(batch: Batch, size = stepSize) {
  for (let offset = 0; offset < batch.total; offset += size) {
    yield await readBatchPage(batch.id, offset, Math.min(offset + size, batch.total))
  }
}

export async function readBatchRow(batchId: string, number: number) {
  const rows = (await database()).transaction('rows').objectStore('rows')
  return result<BatchRow | undefined>(rows.get([batchId, number]))
}

export function currentDetail(row: ReadyRow) {
  return row.manual?.detail ?? row.analysis.criminal
}

export function countKey(row: BatchRow): keyof Counts {
  if (row.status !== 'ready') return row.status
  const detail = currentDetail(row)
  if (detail.state === '范围外') return 'outside'
  return detail.state === '通过' ? 'passed' : 'review'
}

export async function commitBatchRow(source: BatchRow, completed: Completed) {
  return write(async (batches, rows) => {
    const batch: Batch = await result(batches.get(source.batchId))
    const old: BatchRow | undefined = await result(rows.get([source.batchId, source.number]))
    if (!batch || !old || old.attempt !== source.attempt || (old.status !== 'pending' && old.status !== 'failed')) {
      throw new Error('文书记录已变化，请重新打开批次。')
    }
    const entry = { batchId: old.batchId, number: old.number, path: old.path, name: old.name, size: old.size,
      modified: old.modified, attempt: old.attempt + 1 }
    const next: BatchRow = { ...entry, ...completed }
    applyCount(batch, old, -1)
    applyCount(batch, next, 1)
    if (next.status === 'ready' && next.analysis.judgment.extract) batch.excerptCount = (batch.excerptCount ?? 0) + 1
    await result(rows.put({ ...next, bucket: countKey(next) }))
    await saveBatch(batches, batch)
    return batch
  })
}

export async function refreshBatchExtraction(row: ReadyRow, judgment: DocumentAnalysis['judgment'], sourceDigest?: string) {
  return write(async (batches, rows) => {
    const batch: Batch | undefined = await result(batches.get(row.batchId))
    const previous: BatchRow | undefined = await result(rows.get([row.batchId, row.number]))
    if (!batch || previous?.status !== 'ready' || previous.attempt !== row.attempt ||
        previous.manual?.modifiedAt !== row.manual?.modifiedAt) {
      throw new Error('文书记录已变化，请重新打开批次。')
    }
    const updated = { ...previous, sourceDigest: sourceDigest ?? previous.sourceDigest, attempt: previous.attempt + 1, analysis: { ...previous.analysis, judgment } }
    await result(rows.put({ ...updated, bucket: countKey(updated) }))
    if (!previous.analysis.judgment.extract && judgment.extract) batch.excerptCount = (batch.excerptCount ?? 0) + 1
    await saveBatch(batches, batch)
    return batch
  })
}

function applyCount(batch: Batch, row: BatchRow, delta: number) {
  const key = countKey(row)
  batch.counts[key] = (batch.counts[key] ?? 0) + delta
}

export async function toggleBatchExclusion(row: BatchRow) {
  return write(async (batches, rows) => {
    const batch: Batch = await result(batches.get(row.batchId))
    const previous: BatchRow = await result(rows.get([row.batchId, row.number]))
    if (!batch || !previous) throw new Error('此批次或文书已不存在。')
    if (previous.attempt !== row.attempt || previous.status !== row.status) throw new Error('文书记录已变化，请重新打开批次。')
    if (previous.status !== 'pending' && previous.status !== 'excluded') return batch
    const status = previous.status === 'pending' ? 'excluded' : 'pending'
    const updated: BatchRow = { ...previous, status, attempt: previous.attempt + 1 }
    applyCount(batch, previous, -1)
    applyCount(batch, updated, 1)
    await result(rows.put({ ...updated, bucket: status }))
    await saveBatch(batches, batch)
    return batch
  })
}

export async function saveReview(row: ReadyRow, detail: CriminalDetail) {
  return write(async (batches, rows) => {
    const batch: Batch = await result(batches.get(row.batchId))
    const previous: BatchRow | undefined = await result(rows.get([row.batchId, row.number]))
    if (!batch || previous?.status !== 'ready') throw new Error('此批次或文书已不存在。')
    if (previous.attempt !== row.attempt || previous.manual?.modifiedAt !== row.manual?.modifiedAt) {
      throw new Error('此文书已有新的复核记录，请重新打开后再修改。')
    }
    const updated: ReadyRow = { ...previous, manual: { detail, modifiedAt: Math.max(Date.now(), (previous.manual?.modifiedAt ?? 0) + 1) } }
    applyCount(batch, previous, -1)
    applyCount(batch, updated, 1)
    await result(rows.put({ ...updated, bucket: countKey(updated) }))
    await saveBatch(batches, batch)
    return { batch, row: updated }
  })
}
