import { makeId, type Dataset, type Project, type ProjectWorksheet } from './research'
import { dataFileExtension } from './files'

export function projectWorksheets(project: Project): ProjectWorksheet[] {
  const sheets = [...(project.otherWorksheets ?? [])]
  if (project.dataset) sheets.splice(project.worksheetIndex ?? 0, 0, { dataset: project.dataset, rules: project.rules })
  return sheets
}

function withWorksheet(project: Project, sheets: ProjectWorksheet[], index: number): Project {
  const active = sheets[index]
  if (!active) return project
  return { ...project, dataset: active.dataset, rules: active.rules, worksheetIndex: index,
    otherWorksheets: sheets.filter((_, position) => position !== index) }
}

export function selectProjectWorksheet(project: Project, index: number) {
  if (index === (project.worksheetIndex ?? 0) && project.dataset) return project
  return withWorksheet(project, projectWorksheets(project), index)
}

export function appendProjectWorksheets(project: Project, datasets: Dataset[]) {
  if (!datasets.length) return project
  const existing = projectWorksheets(project)
  const sheets = [...existing, ...datasets.map(dataset => ({ dataset, rules: [] }))]
  return withWorksheet(project, sheets, existing.length)
}

export function removeProjectWorksheet(project: Project, datasetId: string) {
  const existing = projectWorksheets(project)
  const index = existing.findIndex(sheet => sheet.dataset.id === datasetId)
  if (index < 0) return project
  const sheets = existing.filter((_, position) => position !== index)
  if (!sheets.length) return { ...project, dataset: null, rules: [], otherWorksheets: [], worksheetIndex: 0 }
  const active = sheets.findIndex(sheet => sheet.dataset.id === project.dataset?.id)
  return withWorksheet(project, sheets, active < 0 ? Math.min(index, sheets.length - 1) : active)
}

export function worksheetName(dataset: Dataset, index: number) {
  return dataset.alias || originalWorksheetName(dataset, index)
}

function originalWorksheetName(dataset: Dataset, index: number) {
  return dataset.workbook?.sheet || dataset.sourceFileName?.replace(dataFileExtension, '') || dataset.source || `工作表 ${index + 1}`
}

function activeSheet(project: Project, sheets: ProjectWorksheet[]) {
  return withWorksheet(project, sheets, sheets.findIndex(sheet => sheet.dataset.id === project.dataset?.id))
}

export const labelKey = (name: string) => name.trim().normalize('NFKC').toLowerCase()
export function checkWorksheetName(project: Project, name: string, except?: string) {
  const label = name.trim()
  if (!label || label.length > 80 || /[\x00-\x1f]/u.test(label)) throw new Error('请填写 1 至 80 个字符的工作表名称。')
  if (projectWorksheets(project).some(({ dataset }, i) => dataset.id !== except && labelKey(worksheetName(dataset, i)) === labelKey(label))) {
    throw new Error('已有同名工作表，请改用其他名称。')
  }
  return label
}

export function arrangeWorksheet(project: Project, id: string, name: string, position: number) {
  const sheets = projectWorksheets(project)
  const before = sheets.findIndex(sheet => sheet.dataset.id === id)
  if (before < 0) throw new Error('此工作表已不存在。')
  if (!Number.isSafeInteger(position) || position < 0 || position >= sheets.length) throw new Error('请选择有效的工作表位置。')
  const entry = sheets[before]
  const label = name.trim()
  const renamed = label !== worksheetName(entry.dataset, before)
  if (renamed) checkWorksheetName(project, label, id)
  if (!renamed && before === position) return project
  const alias = label === originalWorksheetName(entry.dataset, position) ? undefined : label
  sheets.splice(before, 1)
  sheets.splice(position, 0, renamed ? { ...entry, dataset: { ...entry.dataset, alias } } : entry)
  return activeSheet(project, sheets)
}

// A scratch copy keeps the current values and dictionary, with no link to the source file.
export function copyWorksheet(project: Project, id: string, suffix = '副本') {
  const sheets = projectWorksheets(project)
  const index = sheets.findIndex(sheet => sheet.dataset.id === id)
  const entry = sheets[index]
  if (!entry) throw new Error('此工作表已不存在。')
  const base = worksheetName(entry.dataset, index).slice(0, 64).replace(/[\uD800-\uDBFF]$/u, '').trimEnd()
  const names = new Set(sheets.map(({ dataset }, i) => labelKey(worksheetName(dataset, i))))
  let alias = base + ' · ' + suffix
  for (let i = 2; names.has(labelKey(alias)); i++) alias = base + ' · ' + suffix + ' ' + i
  const { workbook, sourceFileName, legacyExcelEdits, ...data } = entry.dataset
  const dataset: Dataset = structuredClone({ ...data, id: makeId(), alias, detached: true,
    chartViews: data.chartViews?.map(view => ({ ...view, id: makeId() })) })
  sheets.splice(index + 1, 0, { dataset, rules: entry.rules.map(rule => ({ ...rule, id: makeId() })) })
  return withWorksheet(project, sheets, index + 1)
}
