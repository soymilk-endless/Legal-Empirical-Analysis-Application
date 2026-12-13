import { isTauri } from '@tauri-apps/api/core'

export const documentFileLimit = 40 * 1024 * 1024
export const supportsLegacyWord = () => isTauri() && /Mac/.test(navigator.platform)
export const documentAccept = () => ['.pdf', '.docx', '.md', '.markdown', '.txt', ...(supportsLegacyWord() ? ['.doc'] : [])].join(',')

export function ignoredPath(path: string) {
  return path.split(/[\\/]/u).some(name => /^(?:\.|~\$|__MACOSX$)/iu.test(name))
}
