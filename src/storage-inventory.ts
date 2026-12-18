import { listStudies } from './lab/notebook'
import { listBatches } from './document-batch-store'
import { listLocalGraphics } from './local-graphics'
import type { LocalGraphic } from './local-graphics'
import { projectWorksheets, worksheetName } from './project-worksheets'
import { dateTime, methodName, numberText } from './research'
import type { Project } from './research'
import { listProjectIds, loadProject, projectSummary } from './storage'
import type { StoredProjectContent } from './storage'

export type StorageProjectTarget = StoredProjectContent | { kind: 'project'; projectId: string; id: string }
type ProjectStorageEntry = { target: StorageProjectTarget; title: string; description: string }

function projectItems(project: Project): ProjectStorageEntry[] {
  const worksheets = projectWorksheets(project)
  const summary = projectSummary(project)
  const resultName = (names: string[]) => names.join(' × ')
  const reference = (kind: StorageProjectTarget['kind'], id: string) => ({ kind, id, projectId: project.id })
  return [
    { target: reference('project', project.id), title: project.name,
      description: `${numberText(worksheets.length)} 张工作表 · ${numberText(summary.resultCount)} 项分析结果` },
    ...worksheets.map(({ dataset }, index) => ({
      target: reference('worksheet', dataset.id), title: worksheetName(dataset, index),
      description: `${project.name} · ${numberText(dataset.records.length)} 行 × ${numberText(dataset.variables.length)} 列`,
    })),
    ...project.results.flatMap(result => {
      const title = resultName(result.variableNames)
      const description = `${project.name} · ${methodName(result.settings.method)} · ${dateTime(result.createdAt)}`
      return [
        { target: reference('result', result.id), title, description },
        ...(result.detail.kind === 'statistical' && result.detail.chart ? [{
          target: reference('result-chart', result.id),
          title: result.detail.chart.kind === 'histogram' ? result.detail.chart.title : result.detail.chart.x + ' × ' + result.detail.chart.y,
          description,
        }] : []),
      ]
    }),
  ]
}

async function readProjectInventory() {
  const rows: ProjectStorageEntry[] = []
  const errors: string[] = []
  for (const id of await listProjectIds()) {
    try {
      const project = await loadProject(id)
      if (project) rows.push(...projectItems(project))
    } catch { errors.push('有项目未能读取，其他项目仍可管理。') }
  }
  return { rows, errors: [...new Set(errors)] }
}

export async function readLocalInventory() {
  const [projects, graphics, batches, studies, estimate] = await Promise.allSettled([
    readProjectInventory(), listLocalGraphics(), listBatches(), listStudies(), navigator.storage?.estimate?.(),
  ])
  return {
    projects: projects.status === 'fulfilled' ? projects.value.rows : [],
    graphics: graphics.status === 'fulfilled' ? graphics.value : [] as LocalGraphic[],
    studies: studies.status === 'fulfilled' ? studies.value : [],
    batches: batches.status === 'fulfilled' ? batches.value : [],
    estimate: estimate.status === 'fulfilled' ? estimate.value : undefined,
    errors: [
      ...(projects.status === 'rejected' ? ['本机项目读取失败。'] : projects.value.errors),
      ...(graphics.status === 'rejected' ? ['本地图表读取失败。'] : []),
      ...(studies.status === 'rejected' ? ['研究记录读取失败。'] : []),
      ...(batches.status === 'rejected' ? ['文书批次读取失败。'] : []),
    ],
  }
}
