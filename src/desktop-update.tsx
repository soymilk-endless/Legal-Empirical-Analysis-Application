import { useEffect, useState } from 'react'
import { Channel, invoke } from '@tauri-apps/api/core'
import { RefreshCw } from 'lucide-react'

type Progress = { stage: 'checking' | 'verifying' | 'installing' } |
  { stage: 'downloading'; received: number; total: number }
type UpdateInfo = { version: string; configured: boolean }

const labels = {
  checking: '正在检查本机更新…', downloading: '正在读取更新包…', verifying: '正在验证签名…',
  installing: '正在安装…', restarting: '更新已安装，正在重启…',
}

export function DesktopUpdate({ available, canRestart, reportBusy }: {
  available: boolean; canRestart: boolean; reportBusy: (busy: boolean) => void
}) {
  const [info, setInfo] = useState<UpdateInfo>()
  const [progress, setProgress] = useState<Progress | { stage: 'restarting' }>()
  const [notice, setNotice] = useState('')
  const [issue, setIssue] = useState('')
  const [installed, setInstalled] = useState(false)

  useEffect(() => {
    if (!available) return
    let current = true
    invoke<UpdateInfo>('desktop_update_info').then(value => { if (current) setInfo(value) }, () => {
      if (current) setNotice('当前安装包未提供应用内更新。')
    })
    return () => { current = false }
  }, [available])

  if (!available) return null
  async function restart() {
    setProgress({ stage: 'restarting' })
    await new Promise(resolve => setTimeout(resolve, 180))
    await invoke('restart_after_update')
  }

  async function update() {
    if (progress || !canRestart || !info?.configured) return
    reportBusy(true)
    setIssue('')
    setNotice('')
    try {
      if (!installed) {
        setProgress({ stage: 'checking' })
        const channel = new Channel<Progress>(setProgress)
        const version = await invoke<string | null>('install_desktop_update', { progress: channel })
        if (!version) {
          setNotice('当前已是本机发布的最新版本。')
          return
        }
        setInstalled(true)
      }
      await restart()
    } catch (error) {
      setIssue(typeof error === 'string' ? error : '更新未完成，请重试。')
    } finally {
      setProgress(undefined)
      reportBusy(false)
    }
  }

  const percent = progress?.stage === 'downloading' && progress.total > 0 ?
    Math.min(100, Math.floor(progress.received / progress.total * 100)) : undefined
  return <div className="desktop-update">
    <div className="desktop-update-controls">
      <span>{info ? `当前版本 ${info.version}` : '应用更新'}</span>
      <button type="button" className="button secondary" onClick={() => void update()}
        disabled={!!progress || !canRestart || !info?.configured}>
        <RefreshCw className={progress ? 'spinning' : ''} size={15} />{installed ? '重新启动' : '检查并更新'}
      </button>
    </div>
    {progress && <div className="desktop-update-progress">
      <span role="status">{labels[progress.stage]}{percent !== undefined ? ` ${percent}%` : ''}</span>
      <progress max={100} value={percent} aria-label="更新进度" />
    </div>}
    {!canRestart && <p className="muted">保存项目更改后即可更新。</p>}
    {(notice || info?.configured === false) && <p className="muted" role="status">{notice || '当前安装包未配置本机更新来源。'}</p>}
    {issue && <p className="error" role="alert">{issue}</p>}
  </div>
}
