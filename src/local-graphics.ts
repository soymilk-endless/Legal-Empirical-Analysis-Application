import { localDatabase, localTransaction } from './local-database'
import { makeId } from './research'

export type LocalGraphic = { id: string; title: string; image: Blob; filename: string; createdAt: number }

const database = localDatabase({
  name: 'legal-empirical-graphics',
  label: '本地图表存储',
  upgrade(db) { db.createObjectStore('graphics', { keyPath: 'id' }) },
})

export async function listLocalGraphics() {
  const items = await localTransaction<LocalGraphic[]>(await database(), 'graphics', 'readonly', store => store.getAll())
  return items.sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveLocalGraphic(title: string, image: Blob, filename: string) {
  const graphic: LocalGraphic = { id: makeId(), title, image, filename, createdAt: Date.now() }
  await localTransaction(await database(), 'graphics', 'readwrite', store => store.add(graphic))
  return graphic
}

export async function importLocalGraphic(file: File) {
  const formats: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }
  const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
  const type = formats[extension]
  if (!type) throw new Error('请选择 PNG、JPEG 或 WebP 图片。')
  const image = file.slice(0, file.size, type)
  const url = URL.createObjectURL(image)
  try {
    const preview = new Image()
    preview.src = url
    await preview.decode()
  } catch { throw new Error('无法读取这张图片。') }
  finally { URL.revokeObjectURL(url) }
  return saveLocalGraphic(file.name.slice(0, -(extension.length + 1)) || '图表', image, file.name)
}

export async function deleteLocalGraphic(id: string) {
  await localTransaction(await database(), 'graphics', 'readwrite', store => store.delete(id))
}

const templatesKey = 'legal-empirical-workbench.hidden-chart-templates'
const templatesChange = 'workbench-chart-templates-change'

export function hiddenChartTemplates(): Set<string> {
  try {
    const stored = JSON.parse(localStorage.getItem(templatesKey) ?? '[]') as unknown
    return new Set(Array.isArray(stored) ? stored.filter(name => typeof name === 'string') : [])
  } catch { return new Set() }
}

export function setChartTemplateHidden(name: string, hidden: boolean) {
  const templates = hiddenChartTemplates()
  if (hidden) templates.add(name)
  else templates.delete(name)
  localStorage.setItem(templatesKey, JSON.stringify([...templates]))
  window.dispatchEvent(new Event(templatesChange))
}

export function onChartTemplatesChanged(refresh: () => void) {
  function receive(event: StorageEvent) {
    if (event.key === templatesKey || event.key === null) refresh()
  }
  window.addEventListener(templatesChange, refresh)
  window.addEventListener('storage', receive)
  return () => {
    window.removeEventListener(templatesChange, refresh)
    window.removeEventListener('storage', receive)
  }
}
