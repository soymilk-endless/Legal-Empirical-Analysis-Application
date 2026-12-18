import type { AgentRecord } from './agent-workspace'
import type { TableStyle } from './empirical-report'
import type { Format } from './report-download'
import type { DocumentRequest } from './assistant-document-intent'
import { localDatabase, localTransaction } from './local-database'

export type AgentLink = { projectId: string; runId: string }
export type ReportAttachment = { id: string; name: string; format: Format; size: number }
export type GeneratedFile = ReportAttachment & { data: ArrayBuffer }
export type AiTurn = {
  id: string; prompt: string; answer: string; model: string; chatContext?: string; analysis?: AgentLink; clarification?: boolean; task?: AgentRecord
  documents?: ReportAttachment[]; tableStyle?: TableStyle; documentSource?: string; documentIssue?: string; limited?: boolean
  documentLayout?: DocumentRequest
}
export type AiConversation = { id: string; title: string; updatedAt: number; turns: AiTurn[] }

const database = localDatabase({
  name: 'legal-empirical-workbench-conversations',
  label: '本地 AI 对话存储',
  version: 2,
  upgrade(db, _, oldVersion) {
    if (oldVersion < 1) db.createObjectStore('conversations', { keyPath: 'id' })
    if (oldVersion < 2) db.createObjectStore('files')
  },
})

export async function listAiConversations() {
  return localTransaction<AiConversation[]>(await database(), 'conversations', 'readonly', store => store.getAll())
}

// Keep bytes out of the conversation list and model context. Conversation and
// attachments commit atomically. Use ArrayBuffer for older WebKit IDB engines.
export async function saveAiConversation(conversation: AiConversation, files: GeneratedFile[] = []) {
  await localTransaction(await database(), 'conversations', 'readwrite', (store, tx) => {
    for (const file of files) tx.objectStore('files').put(file.data, [conversation.id, file.id])
    return store.put(conversation)
  }, files.length ? ['files'] : [])
}

export async function readAiFile(conversationId: string, id: string): Promise<ArrayBuffer | undefined> {
  return localTransaction(await database(), 'files', 'readonly', store => store.get([conversationId, id]))
}

export async function deleteAiConversation(id: string) {
  await localTransaction(await database(), 'conversations', 'readwrite', (store, tx) => {
    tx.objectStore('files').delete(IDBKeyRange.bound([id], [id, []], false, true))
    return store.delete(id)
  }, ['files'])
}
