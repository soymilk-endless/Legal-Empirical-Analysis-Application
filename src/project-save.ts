import { makeId } from './research'
import type { Project } from './research'

export const versionConflict = '其他窗口已保存这个项目的新版本。当前更改仍在此窗口。'
export const projectRemoved = '该项目已在其他窗口删除。当前更改仍在此窗口。'

export function checkVersion(current: Project | undefined, expected: Pick<Project, 'saveVersion'>) {
  if (!current) throw new Error(projectRemoved)
  if (current.saveVersion !== expected.saveVersion) throw new Error(versionConflict)
}

// Agent-only results merge with user edits and do not invalidate the user's edit version.
export function stampProject(project: Project, agentOnly = false): Project {
  return { ...project, updatedAt: new Date().toISOString(), saveVersion: agentOnly ? project.saveVersion : makeId() }
}

type Pending = { project: Project; existing: boolean }
type SaveCallbacks = {
  write: (project: Project, existing: boolean) => Promise<Project>
  committed: (project: Project, sync: ReadonlySet<string>) => void
  failed: (error: unknown) => void
}

// The editor may submit snapshots faster than disk writes. Keep the latest full snapshot,
// carrying forward the committed version and every worksheet needing Excel sync.
export class ProjectWriter {
  private pending?: Pending
  private writing?: Promise<boolean>
  private sync = new Set<string>()
  private stopped = false
  private scheduled?: ReturnType<typeof setTimeout>

  constructor(private callbacks: SaveCallbacks) {}

  get dirty() { return !!this.pending || !!this.writing }
  get failed() { return this.stopped }

  submit(project: Project, existing: boolean, sync: boolean, coalesceText = false) {
    if (this.pending && this.pending.project.id !== project.id) throw new Error('请先保存当前项目。')
    this.pending = { project, existing: this.pending?.existing ?? existing }
    if (sync && project.dataset) this.sync.add(project.dataset.id)
    if (this.stopped) return
    // A metadata edit should not clone a large worksheet into IndexedDB on
    // every keystroke. Bound the delay even during continuous typing.
    if (coalesceText && project.dataset && !this.writing) {
      this.scheduled ??= setTimeout(() => this.start(), 350)
    } else this.start()
  }

  async flush() {
    if (this.scheduled !== undefined) this.start()
    while (this.writing) await this.writing
    return !this.pending
  }

  retry() {
    this.stopped = false
    this.start()
  }

  discard() {
    if (this.writing) throw new Error('请等待项目保存完成。')
    this.cancelSchedule()
    this.pending = undefined
    this.stopped = false
    this.sync.clear()
  }

  private cancelSchedule() {
    clearTimeout(this.scheduled)
    this.scheduled = undefined
  }

  private start() {
    this.cancelSchedule()
    if (!this.pending || this.writing) return
    // A microtask combines synchronous changes and ensures writing is set before callbacks run.
    this.writing = Promise.resolve().then(async () => {
      try {
        while (this.pending) {
          const request = this.pending
          const saved = await this.callbacks.write(request.project, request.existing)
          if (request !== this.pending) {
            this.pending = { project: { ...this.pending.project, saveVersion: saved.saveVersion }, existing: true }
            continue
          }
          this.pending = undefined
          const sync = this.sync
          this.sync = new Set()
          this.callbacks.committed(saved, sync)
        }
        return true
      } catch (error) {
        this.stopped = true
        this.callbacks.failed(error)
        return false
      } finally {
        this.writing = undefined
      }
    })
  }
}
