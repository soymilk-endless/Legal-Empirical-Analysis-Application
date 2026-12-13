import { documentAccept, ignoredPath } from './document-formats'

export type DocumentInput = { file: File; path: string }

const archiveFileLimit = 128 * 1024 * 1024
const archiveContentLimit = 256 * 1024 * 1024

function selectedFile(file: File): DocumentInput {
  return { file, path: file.webkitRelativePath || file.name }
}

// Capture entries during the drop event. Browsers restrict DataTransfer access after it returns.
export function droppedDocuments(transfer: DataTransfer) {
  const entries = [...transfer.items].filter(item => item.kind === 'file').map(item => ({
    entry: item.webkitGetAsEntry?.(), file: item.getAsFile(),
  }))
  const list = [...transfer.files]

  async function* walk(entry: FileSystemEntry): AsyncGenerator<DocumentInput> {
    if (ignoredPath(entry.fullPath.slice(1))) return
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
      yield { file, path: entry.fullPath.slice(1) || file.name }
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      for (;;) {
        const children = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
        if (!children.length) return
        for (const child of children) yield* walk(child)
      }
    }
  }

  return (async function* (): AsyncGenerator<DocumentInput> {
    if (!entries.length) {
      yield* list.map(selectedFile)
      return
    }
    for (const { entry, file } of entries) {
      if (entry) yield* walk(entry)
      else if (file) yield selectedFile(file)
    }
  })()
}

export function pickedDocuments(list: FileList | null) {
  return [...(list ?? [])].map(selectedFile)
}

type ArchiveEntry = { path: string; bytes: Uint8Array<ArrayBuffer> }
export type ArchiveResult = { entries: ArchiveEntry[]; skipped: number }

export async function collectDocuments(inputs: Iterable<DocumentInput> | AsyncIterable<DocumentInput>, progress: (count: number) => void) {
  const documents: DocumentInput[] = []
  const errors: string[] = []
  const accepted = documentAccept().split(',')
  let skipped = 0
  let extractedBytes = 0

  function accept(input: DocumentInput) {
    documents.push(input)
    if (documents.length % 50 === 0) progress(documents.length)
  }

  try {
    for await (const input of inputs) {
      const { file, path } = input
      const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      if (ignoredPath(path)) skipped++
      else if (accepted.includes(extension)) accept(input)
      else if (extension === '.zip') {
        try {
          if (file.size < 22) throw new Error('ZIP 文件不完整。')
          if (file.size > archiveFileLimit) throw new Error('ZIP 超过 128 MB，请分成多个文件后逐次导入。')
          const archive = await readArchive(file, accepted, archiveContentLimit - extractedBytes)
          skipped += archive.skipped
          if (!archive.entries.length) errors.push(`${path} 中没有可处理的文书。`)
          for (const entry of archive.entries) {
            const name = entry.path.split('/').at(-1)!
            const member = new File([entry.bytes], name, { lastModified: file.lastModified })
            extractedBytes += member.size
            accept({ file: member, path: `${path}/${entry.path}` })
          }
        } catch (error) {
          errors.push(`${path}：${error instanceof Error ? error.message : 'ZIP 无法读取。'}`)
        }
      } else if (extension === '.doc') errors.push(`${path}：请将旧版 Word 文件另存为 DOCX 后导入。`)
      else skipped++
    }
  } catch {
    errors.push('部分拖入内容无法读取，请重新拖入，或使用「选择文件夹」。')
  }
  return { documents, skipped, errors }
}

async function readArchive(file: File, accepted: string[], limit: number): Promise<ArchiveResult> {
  const bytes = await file.arrayBuffer()
  const worker = new Worker(new URL('./document-archive.worker.ts', import.meta.url), { type: 'module' })
  let timeout: number | undefined
  try {
    return await new Promise((resolve, reject) => {
      timeout = window.setTimeout(() => reject(new Error('ZIP 解压超时，请检查压缩包或分批导入。')), 45_000)
      worker.onmessage = ({ data }: MessageEvent<ArchiveResult | { error: string }>) => {
        if ('error' in data) reject(new Error(data.error))
        else resolve(data)
      }
      const failed = () => reject(new Error('ZIP 无法读取，请检查文件是否完整。'))
      worker.onerror = failed
      worker.onmessageerror = failed
      worker.postMessage({ bytes, accepted, limit }, [bytes])
    })
  } finally {
    window.clearTimeout(timeout)
    worker.terminate()
  }
}
