import { createContext } from 'react'
import { readAiPreferences } from './ai-models'
import type { AiPreferences } from './ai-models'
import type { InterfaceLanguage } from './interface-language'

export const pageSizes = [12, 25, 50, 100] as const
export const maxPageSize = 500
export const workspacePages = ['overview', 'documents', 'data', 'variables', 'sample', 'analysis', 'charts', 'results'] as const
export type WorkspacePage = typeof workspacePages[number]
const projectViews = ['data', 'overview'] as const

export type Preferences = {
  language: InterfaceLanguage
  pageSize: number
  worksheetPageSize: number
  tableDensity: 'compact' | 'comfortable'
  tableGrid: boolean
  worksheetNav: 'compact' | 'expanded'
  showValueLabels: boolean
  projectView: typeof projectViews[number]
  excelAutoSync: boolean
  ai: AiPreferences
}

export const defaultPreferences: Preferences = {
  language: 'zh-CN',
  pageSize: 12,
  worksheetPageSize: 25,
  tableDensity: 'compact',
  tableGrid: true,
  worksheetNav: 'compact',
  showValueLabels: false,
  projectView: 'data',
  excelAutoSync: true,
  ai: { profiles: [], defaultId: '' },
}
const preferencesKey = 'legal-empirical-preferences'

export function validPageSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= maxPageSize
}

export const PageSizeContext = createContext<Pick<Preferences, 'pageSize' | 'worksheetPageSize' | 'tableDensity'>>({
  pageSize: defaultPreferences.pageSize,
  worksheetPageSize: defaultPreferences.worksheetPageSize,
  tableDensity: defaultPreferences.tableDensity,
})

export function loadPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null') as (Partial<Preferences> & { api?: unknown }) | null
    const pageSize = validPageSize(saved?.pageSize) ? saved.pageSize : defaultPreferences.pageSize
    return {
      language: saved?.language === 'en' ? 'en' : defaultPreferences.language,
      pageSize,
      worksheetPageSize: validPageSize(saved?.worksheetPageSize) ? saved.worksheetPageSize :
        Math.max(defaultPreferences.worksheetPageSize, pageSize),
      tableDensity: saved?.tableDensity === 'comfortable' ? 'comfortable' : 'compact',
      tableGrid: saved?.tableGrid !== false,
      worksheetNav: saved?.worksheetNav === 'expanded' ? 'expanded' : 'compact',
      showValueLabels: saved?.showValueLabels === true,
      projectView: projectViews.find(view => view === saved?.projectView) ?? defaultPreferences.projectView,
      excelAutoSync: saved?.excelAutoSync !== false,
      ai: readAiPreferences(saved?.ai, saved?.api),
    }
  } catch {
    return defaultPreferences
  }
}

export function savePreferences(preferences: Preferences) {
  localStorage.setItem(preferencesKey, JSON.stringify(preferences))
}

