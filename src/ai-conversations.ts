import { localDatabase, localTransaction } from './local-database'

export type AgentLink = { projectId: string; runId: string }
export type AiTurn = { id: string; prompt: string; answer: string; model: string; analysis?: AgentLink; clarification?: boolean }
export type AiConversation = { id: string; title: string; updatedAt: number; turns: AiTurn[] }

const database = localDatabase({
  name: 'legal-empirical-workbench-conversations',
  label: '本地 AI 对话存储',
  upgrade(db) { db.createObjectStore('conversations', { keyPath: 'id' }) },
})

export async function listAiConversations() {
  return localTransaction<AiConversation[]>(await database(), 'conversations', 'readonly', store => store.getAll())
}

export async function saveAiConversation(conversation: AiConversation) {
  await localTransaction(await database(), 'conversations', 'readwrite', store => store.put(conversation))
}

export async function deleteAiConversation(id: string) {
  await localTransaction(await database(), 'conversations', 'readwrite', store => store.delete(id))
}
