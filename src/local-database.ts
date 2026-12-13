type DatabaseOptions = {
  name: string
  label: string
  version?: number
  upgrade: (db: IDBDatabase, transaction: IDBTransaction, oldVersion: number) => void
}
const openTimeout = 6_000
const retryOpenAfter = 2_500
const transactionTimeout = 9_000

export class LocalDatabaseUnavailable extends Error {}

export function localDatabase(options: DatabaseOptions) {
  let database: IDBDatabase | undefined
  let opening: Promise<IDBDatabase> | undefined
  let acceptConnection: ((db: IDBDatabase) => void) | undefined

  function connect(db: IDBDatabase) {
    if (database) {
      db.close()
      return
    }
    database = db
    const forget = () => { if (database === db) database = undefined }
    db.onversionchange = () => { forget(); db.close() }
    db.onclose = forget
    acceptConnection?.(db)
  }

  return function getDatabase() {
    if (database) return Promise.resolve(database)
    if (opening) return opening
    const waiting = new Promise<IDBDatabase>((resolve, reject) => {
      let settled = false
      let pending = 0
      let retried = false

      function finish(complete: () => void) {
        if (settled) return
        settled = true
        clearTimeout(deadline)
        clearTimeout(retryTimer)
        acceptConnection = undefined
        complete()
      }
      function fail(error: Error) { finish(() => reject(error)) }
      function retry() {
        if (settled || retried) return
        retried = true
        open()
      }
      function open() {
        let request: IDBOpenDBRequest
        try {
          request = options.version === undefined ? indexedDB.open(options.name) : indexedDB.open(options.name, options.version)
        } catch {
          fail(new LocalDatabaseUnavailable('当前浏览器无法打开' + options.label + '。'))
          return
        }
        pending++
        request.onblocked = () => {
          // An upgrade may still finish after the blocking window releases its connection.
          fail(new LocalDatabaseUnavailable(options.label + '正在等待其他窗口释放连接。'))
        }
        request.onupgradeneeded = event => {
          options.upgrade(request.result, request.transaction!, event.oldVersion)
        }
        request.onerror = () => {
          pending--
          if (settled || pending) return
          const error = request.error ?? new Error('无法访问' + options.label + '。')
          if (!retried && (error.name === 'AbortError' || error.name === 'UnknownError')) retry()
          else if (['AbortError', 'UnknownError', 'InvalidStateError', 'SecurityError'].includes(error.name)) {
            fail(new LocalDatabaseUnavailable('暂时无法连接' + options.label + '。', { cause: error }))
          } else fail(error)
        }
        request.onsuccess = () => connect(request.result)
      }

      // IndexedDB open requests cannot be cancelled. A connection that arrives late remains reusable.
      const deadline = setTimeout(() => fail(new LocalDatabaseUnavailable(options.label + '连接暂未响应。')), openTimeout)
      const retryTimer = setTimeout(retry, retryOpenAfter)
      acceptConnection = db => finish(() => resolve(db))
      open()
    })
    opening = waiting
    const clearOpening = () => { if (opening === waiting) opening = undefined }
    void waiting.then(clearOpening, clearOpening)
    return waiting
  }
}

export function localTransaction<T>(
  db: IDBDatabase, store: string, mode: IDBTransactionMode,
  run: (store: IDBObjectStore, transaction: IDBTransaction) => IDBRequest<T>, additionalStores: string[] = [],
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([store, ...additionalStores], mode)
    let request: IDBRequest<T>
    try {
      request = run(transaction.objectStore(store), transaction)
    } catch (error) {
      transaction.abort()
      reject(error)
      return
    }
    const timeout = setTimeout(() => {
      reject(new Error('本地存储操作超时，请重试。'))
      try { transaction.abort() } catch { /* The transaction has already closed. */ }
    }, transactionTimeout)
    transaction.oncomplete = () => {
      clearTimeout(timeout)
      resolve(request.result)
    }
    transaction.onabort = () => {
      clearTimeout(timeout)
      const requestError = request.readyState === 'done' ? request.error : null
      const reason = transaction.error ?? requestError
      reject(reason && reason.name !== 'AbortError' ? reason : new Error('本地存储操作已中止，请重试。'))
    }
  })
}
