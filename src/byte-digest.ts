import { invoke, isTauri } from '@tauri-apps/api/core'

export async function digest(bytes: ArrayBuffer) {
  if (!crypto.subtle) {
    if (isTauri()) return invoke<string>('fingerprint_workbook', new Uint8Array(bytes))
    throw new Error('此页面无法校验文件，请使用受信任的本机页面或 HTTPS。')
  }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    number => number.toString(16).padStart(2, '0')).join('')
}
