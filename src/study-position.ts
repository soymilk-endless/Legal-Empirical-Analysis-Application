import { directionKeys, type ProjectDirection } from './project-direction'
import { studySteps } from './project-profile'
import type { StudyView } from './study-board'

function positionKey(id: string, direction: ProjectDirection) {
  return 'legal-empirical-study-step:' + id + ':' + direction
}

// Navigation is local to a device. Opening a project must never rewrite the
// project, its timestamps, its package or its save version.
export function savedStudyStep(id: string, direction: ProjectDirection) {
  const key = positionKey(id, direction)
  for (const storage of ['sessionStorage', 'localStorage'] as const) {
    try {
      const saved = window[storage].getItem(key)
      if (saved && /^[0-9]$/.test(saved) && Number(saved) < studySteps.length) return Number(saved)
    } catch { /* Storage may be disabled in private windows. */ }
  }
}

export function readStudyStep(id: string, direction: ProjectDirection, values: string[]) {
  const saved = savedStudyStep(id, direction)
  if (saved !== undefined) return saved
  const empty = values.findIndex(value => !value.trim())
  return empty < 0 ? values.length - 1 : empty
}

export function rememberStudyStep(id: string, direction: ProjectDirection, step: number) {
  const key = positionKey(id, direction)
  try {
    localStorage.setItem(key, String(step))
    try { sessionStorage.removeItem(key) } catch { /* An older window may still have a tab-local position. */ }
  } catch {
    try { sessionStorage.setItem(key, String(step)) } catch { /* The in-memory step is still usable. */ }
  }
}

function viewKey(id: string, direction: ProjectDirection) {
  return 'legal-empirical-study-view:' + id + ':' + direction
}

export function readStudyView(id: string, direction: ProjectDirection): { view: StudyView; selected?: string; saved?: boolean } {
  for (const storage of ['sessionStorage', 'localStorage'] as const) {
    try {
      const value = window[storage].getItem(viewKey(id, direction))
      const [view, selected] = value?.split(':') ?? []
      if (view === 'design' || view === 'plan' || view === 'work' || view === 'notes')
        return { view, saved: true, selected: selected && /^[a-f0-9]{32}$/.test(selected) ? selected : undefined }
    } catch { /* UI state is optional. */ }
  }
  return { view: 'design' }
}

export function rememberStudyView(id: string, direction: ProjectDirection, view: StudyView, selected?: string) {
  const key = viewKey(id, direction)
  const value = selected ? view + ':' + selected : view
  try {
    localStorage.setItem(key, value)
    try { sessionStorage.removeItem(key) } catch { /* Optional UI state. */ }
  } catch {
    try { sessionStorage.setItem(key, value) } catch { /* Keep the current view in memory. */ }
  }
}

export function clearStudySteps(id: string) {
  for (const key of directionKeys.flatMap(direction => [positionKey(id, direction), viewKey(id, direction)])) {
    try { localStorage.removeItem(key) } catch { /* Optional UI state only. */ }
    try { sessionStorage.removeItem(key) } catch { /* Optional UI state only. */ }
  }
}
