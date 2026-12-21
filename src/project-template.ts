import { downloadFile } from './files'
import { profileOf, profilePath } from './project-profile'
import { workbookMime, workbookTemplate } from './xlsx-workbook'

export function projectTemplate(profile: string, t: (label: string) => string) {
  const topic = profileOf(profile)
  if (!topic) throw new Error(t('请选择项目大类。'))
  const name = topic.historical ? t(topic.historical.title) : profilePath(topic.id, t)
  const variables = topic.fields.map((field, i) => ({
    id: 'column-' + i, sourceName: t(field.name), name: t(field.name), type: field.type,
    codes: [], missing: [],
  }))
  return {
    filename: name + '-' + t('数据模板') + '.xlsx',
    bytes: workbookTemplate({ name, unit: t(topic.unit), variables }),
  }
}

export function downloadProjectTemplate(profile: string, t: (label: string) => string) {
  const { filename, bytes } = projectTemplate(profile, t)
  downloadFile(filename, [bytes], workbookMime)
}
