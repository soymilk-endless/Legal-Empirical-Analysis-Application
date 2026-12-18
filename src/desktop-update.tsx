import { useTranslation } from './interface-language'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Channel, invoke } from '@tauri-apps/api/core'
import { RefreshCw } from 'lucide-react'
import { Modal } from './ui'

type Progress = { stage: 'checking' | 'building' | 'verifying' | 'installing' | 'restarting' } |
  { stage: 'downloading'; received: number; total: number }
type UpdateInfo = { version: string; configured: boolean; source?: string }
type Candidate = { kind: 'source'; digest: string } | { kind: 'signed'; version: string }
function key(candidate: Candidate | null) {
  return candidate?.kind === 'source' ? candidate.digest : candidate?.version
}

const checkInterval = 60_000
const focusCheckGap = 1_500
const codeCheckInterval = 8_000
const idleTime = 10_000
const activityEvents = ['pointerdown', 'keydown', 'input', 'wheel'] as const
const labels = {
  checking: '正在检查本机更新…', building: '检测到代码变化，正在本机构建并签名…', downloading: '正在读取更新包…', verifying: '正在验证签名…',
  installing: '正在安装…', restarting: '更新已安装，正在重启…',
}

export function useDesktopUpdate(available: boolean, canRestart: boolean, canAutoInstall: boolean, settingsOpen: boolean) {
  const [info, setInfo] = useState<UpdateInfo>()
  const [pending, setPending] = useState<Candidate | null>(null)
  const [progress, setProgress] = useState<Progress>()
  const [automatic, setAutomatic] = useState(false)
  const [notice, setNotice] = useState('')
  const [issue, setIssue] = useState('')
  const [installed, setInstalled] = useState(false)
  const activityAt = useRef(performance.now())
  const retryAt = useRef(0)
  const installing = useRef(false)
  const installAttempt = useRef(0)
  const ready = useRef({ canRestart, canAutoInstall, settingsOpen })
  const failedDigest = useRef<string | undefined>(undefined)
  const candidateKey = useRef<string | undefined>(undefined)
  // A local publisher may supply a signed package without the app ever observing
  // the source edit. A notice and retry timer belong only to the previous check.
  const trackCandidate = useCallback((next: Candidate | null) => {
    const nextKey = key(next)
    if (candidateKey.current === nextKey) return
    candidateKey.current = nextKey
    failedDigest.current = undefined
    retryAt.current = 0
    setPending(next)
    setIssue('')
    setNotice('')
  }, [])

  useLayoutEffect(() => {
    ready.current = { canRestart, canAutoInstall, settingsOpen }
  }, [canRestart, canAutoInstall, settingsOpen])

  useEffect(() => {
    if (!available) return
    let current = true
    invoke<UpdateInfo>('desktop_update_info').then(value => { if (current) setInfo(value) }, () => {
      if (current) setNotice('当前安装包未提供应用内更新。')
    })
    return () => { current = false }
  }, [available])

  useEffect(() => {
    if (!info?.configured) return
    let current = true
    let checking = false
    let lastCheck = -Infinity

    async function check() {
      if (installing.current || checking || performance.now() - lastCheck < focusCheckGap) return
      const attempt = installAttempt.current
      lastCheck = performance.now()
      checking = true
      try {
        const next = await invoke<Candidate | null>('check_desktop_update')
        if (current && attempt === installAttempt.current) {
          trackCandidate(next)
        }
      } catch {
        // The next scheduled check retries. Manual checks show the native error.
      } finally {
        checking = false
      }
    }

    function recordActivity() { activityAt.current = performance.now() }
    function checkOnReturn() { if (!document.hidden) void check() }
    activityEvents.forEach(event => window.addEventListener(event, recordActivity, { capture: true, passive: true }))
    window.addEventListener('focus', checkOnReturn)
    document.addEventListener('visibilitychange', checkOnReturn)
    const interval = window.setInterval(() => void check(), info.source ? codeCheckInterval : checkInterval)
    void check()
    return () => {
      current = false
      window.clearInterval(interval)
      activityEvents.forEach(event => window.removeEventListener(event, recordActivity, true))
      window.removeEventListener('focus', checkOnReturn)
      document.removeEventListener('visibilitychange', checkOnReturn)
    }
  }, [info, trackCandidate])

  const update = useCallback(async (auto = false) => {
    if (installing.current || (installed && !canRestart) || !info?.configured) return
    installing.current = true
    installAttempt.current++
    setAutomatic(auto)
    setIssue('')
    setNotice('')
    try {
      if (!installed) {
        setProgress({ stage: 'checking' })
        const channel = new Channel<Progress>(setProgress)
        const prepared = await invoke<Candidate | null>('prepare_desktop_update', { progress: channel })
        trackCandidate(prepared)
        if (!prepared) {
          if (!auto) setNotice(info.source ? '本机代码与当前应用一致。' : '当前已是本机发布的最新版本。')
          return
        }
        const idle = ready.current.canAutoInstall && performance.now() >= activityAt.current + idleTime
        if (!ready.current.canRestart || (!idle && (auto || !ready.current.settingsOpen))) {
          setNotice('更新已就绪，保存后可安装并重启。')
          return
        }
        const version = await invoke<string | null>('install_desktop_update', { progress: channel })
        trackCandidate(null)
        if (!version) {
          if (!auto) setNotice('当前已是本机发布的最新版本。')
          return
        }
        setInstalled(true)
      }
      setProgress({ stage: 'restarting' })
      await new Promise(resolve => setTimeout(resolve, 180))
      await invoke('restart_after_update')
    } catch (error) {
      if (pending?.kind === 'source' && !(typeof error === 'string' && /源码正在变化|另一个窗口/.test(error))) failedDigest.current = pending.digest
      retryAt.current = performance.now() + checkInterval
      setIssue(typeof error === 'string' ? error : '更新未完成，请重试。')
    } finally {
      installing.current = false
      setProgress(undefined)
      setAutomatic(false)
    }
  }, [canRestart, info, installed, pending, trackCandidate])

  useEffect(() => {
    if ((!pending && !installed) || progress) return
    const prepareOnly = !installed && pending?.kind === 'source'
    if (!prepareOnly && (!canAutoInstall || !canRestart)) return
    if (pending?.kind === 'source' && failedDigest.current === pending.digest) return
    const stableAt = performance.now() + (pending?.kind === 'source' ? 4500 : 0)
    let timer: number
    function installWhenIdle() {
      const wait = Math.max(prepareOnly ? 0 : activityAt.current + idleTime, retryAt.current, stableAt) - performance.now()
      if (wait > 0) {
        timer = window.setTimeout(installWhenIdle, wait)
        return
      }
      void update(true)
    }
    timer = window.setTimeout(installWhenIdle, 0)
    return () => window.clearTimeout(timer)
  }, [pending, installed, canAutoInstall, canRestart, progress, update])

  return { available, canRestart, info, pending, progress, automatic, notice, issue, installed, update }
}

export function DesktopUpdateStatus({ state }: { state: ReturnType<typeof useDesktopUpdate> }) {
  const t = useTranslation()
  if (!state.automatic || !state.progress || state.progress.stage === 'checking' || state.progress.stage === 'building') return null
  return <Modal title={t('正在自动更新')} close={() => {}} closeDisabled>
    <div className="dialog-body"><UpdateProgress progress={state.progress} /></div>
  </Modal>
}

function UpdateProgress({ progress }: { progress: Progress }) {
  const t = useTranslation()
  const percent = progress.stage === 'downloading' && progress.total > 0 ?
    Math.min(100, Math.floor(progress.received / progress.total * 100)) : undefined
  return <div className="desktop-update-progress">
    <span role="status">{t(labels[progress.stage])}{percent !== undefined ? ` ${percent}%` : ''}</span>
    <progress max={100} value={percent} aria-label={t('更新进度')} />
  </div>
}

export function DesktopUpdate({ state }: { state: ReturnType<typeof useDesktopUpdate> }) {
  const t = useTranslation()
  const { available, canRestart, info, pending, progress, notice, issue, installed, update } = state
  if (!available) return null
  if (info && !info.configured) return <div className="desktop-update">{t('当前版本 {version}', { version: info.version })}</div>
  return <div className="desktop-update">
    <div className="desktop-update-controls">
      <span>{info ? t('当前版本 {version}', { version: info.version }) : t('应用更新')}</span>
      <button type="button" className="button secondary" onClick={() => void update()}
        disabled={!!progress || (installed && !canRestart) || !info?.configured}>
        <RefreshCw className={progress ? 'spinning' : ''} size={15} />{installed ? t('重新启动') : t('检查并更新')}
      </button>
    </div>
    {progress && <UpdateProgress progress={progress} />}
    {info?.configured && <p className="muted">{!progress && (pending?.kind === 'source' ? t('已检测到本机代码变化。') + ' ' :
        pending ? t('已发现版本 {version}。', { version: pending.version }) + ' ' : '')}
      {t(info.source ? '每 8 秒比对一次本机源码。有改动时自动构建并验签，项目列表空闲时安装。' :
        '应用启动和运行期间自动检查，在项目列表空闲时或下次启动时自动安装。')}</p>}
    {!canRestart && !notice && !progress && !issue && <p className="muted">{t('可先检查更新。保存草稿、完成任务后再安装并重启。')}</p>}
    {(notice || info?.configured === false) && <p className="muted" role="status">{t(notice || '当前安装包未配置本机更新来源。')}</p>}
    {issue && <p className="error" role="alert">{t(issue)}</p>}
  </div>
}
