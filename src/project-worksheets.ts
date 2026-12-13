import type { Dataset, Project, ProjectWorksheet } from './research'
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
  return dataset.workbook?.sheet || dataset.sourceFileName?.replace(dataFileExtension, '') || dataset.source || `工作表 ${index + 1}`
}
