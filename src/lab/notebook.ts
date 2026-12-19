import { localDatabase, localTransaction } from '../local-database'
import { makeId, worksheetSource } from '../research'
import type { AnalysisTable, Cell } from '../research'
import type { Corpus } from './corpus'
import type { PredictConfig } from './prediction'
import type { SearchConfig } from './retrieval'
import type { ContractTerms } from './contract'
import type { Labels } from './annotation'
import type { Track } from './topics'
import type { Paper } from './protocol'

export const benchNames = {
  design: '论文研究方案', predict: '判决预测试验', search: '检索试验', contract: '合同试验', annotation: '语料标注',
} as const
export type Bench = keyof typeof benchNames

export function sourceInfo({ dataset, projectName, projectId, rows, filtered, filters }: Corpus) {
  return { projectId, projectName, datasetId: dataset.id, revision: dataset.revision ?? 0, source: worksheetSource(dataset),
    size: rows.length, filtered, filters }
}
type Origin = ReturnType<typeof sourceInfo>
export type Study = {
  title: string; summary: string; tables: AnalysisTable[]; notes: string[]
} & (
  | { kind: 'predict'; origin: Origin; config: PredictConfig }
  | { kind: 'search'; origin: Origin; config: SearchConfig; grades: Record<number, boolean> }
  | { kind: 'annotation'; origin: Origin; labels: Labels; choices: string; field: string; column: string }
  | { kind: 'contract'; terms: ContractTerms; draft: string; author: string; alternative: string; task: string; checks: ClauseCheck[] }
  | { kind: 'design'; paper: Paper; document: string }
)
export type EntryInfo = { id: string; projectId?: string; kind: Bench; track?: Track; title: string; summary: string; createdAt: string }
export type Entry = Study & EntryInfo
export type ClauseCheck = { name: string; a: '' | 'pass' | 'fail'; b: '' | 'pass' | 'fail'; note: string }

const notebook = localDatabase({
  name: 'legal-empirical-ai-research', label: '人工智能研究记录',
  upgrade(db) {
    db.createObjectStore('studies', { keyPath: 'id' })
    db.createObjectStore('index', { keyPath: 'id' })
  },
})

export async function saveStudy(study: Study, projectId: string) {
  if (!projectId || 'origin' in study && study.origin.projectId !== projectId) {
    throw new Error('记录与当前项目不匹配，请重新打开工作台。')
  }
  const { kind, title, summary } = study
  const item: EntryInfo = { id: makeId(), projectId, kind, title, summary, createdAt: new Date().toISOString(),
    ...(study.kind === 'design' && { track: study.paper.plan.track }) }
  await localTransaction(await notebook(), 'studies', 'readwrite', (store, tx) => {
    tx.objectStore('index').add(item)
    return store.add({ ...study, ...item })
  }, ['index'])
  return item
}

export async function listStudies(projectId?: string) {
  const items = await localTransaction<EntryInfo[]>(await notebook(), 'index', 'readonly', store => store.getAll())
  return items.filter(item => !projectId || item.projectId === projectId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function latestPaper(projectId: string, track?: Track): Promise<Paper | undefined> {
  for (const item of await listStudies(projectId)) {
    if (item.kind !== 'design' || track && item.track && item.track !== track) continue
    const record = await readStudy(item.id)
    if (record.kind === 'design' && record.projectId === projectId && (!track || record.paper.plan.track === track)) return record.paper
  }
}

export async function readStudy(id: string) {
  const entry = await localTransaction<Entry | undefined>(await notebook(), 'studies', 'readonly', store => store.get(id))
  if (!entry) throw new Error('记录已删除，请重新打开研究记录。')
  return entry
}

export async function removeStudy(id: string) {
  await localTransaction(await notebook(), 'studies', 'readwrite', (store, tx) => {
    tx.objectStore('index').delete(id)
    return store.delete(id)
  }, ['index'])
}

export function studyRows(study: Study): Cell[][] {
  const rows: Cell[][] = [['研究工作台', benchNames[study.kind]], ['实验', study.title], ['摘要', study.summary]]
  if (study.kind !== 'contract' && study.kind !== 'design') {
    const source = study.origin
    rows.push(['项目', source.projectName], ['来源', source.source], ['工作表版本', source.revision], ['记录数', source.size],
      ['筛选条件', ...(source.filters.length ? source.filters : ['全部'])])
  }
  rows.push(...study.notes.map(note => [note]))
  if (study.kind === 'design') rows.push([], ['论文研究方案'], ...study.document.split(/\r?\n/u).map(line => [line]))
  if (study.kind === 'contract') rows.push([], ['合同草稿'], ...study.draft.split(/\r?\n/u).map(line => [line]))
  for (const table of study.tables) rows.push([], [table.title], table.columns, ...table.rows)
  return rows
}
