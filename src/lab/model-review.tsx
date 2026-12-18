import { useEffect, useRef, useState } from 'react'
import { Send, Square } from 'lucide-react'
import { AiCallPicker } from '../ai-call-picker'
import { aiEndpoint, aiReadiness, aiSecret, callProfile } from '../ai-models'
import type { AiPreferences, AiSecrets } from '../ai-models'
import { maxAiInput, requestAi } from '../ai-service'
import { useTranslation } from '../interface-language'
import { errorMessage, Modal } from '../ui'

export type ModelAccess = { config: AiPreferences; secrets: AiSecrets; openSettings: () => void }
export function ModelReview({ access, title, initial, instruction, close, accept }: {
  access: ModelAccess; title: string; initial: string; instruction: string; close: () => void
  accept: (result: { answer: string; model: string; date: string }) => void
}) {
  const t = useTranslation()
  const { config, secrets, openSettings } = access
  const [message, setMessage] = useState(initial)
  const [picked, setPicked] = useState('')
  const profile = callProfile(config, 'chat', picked)
  const secret = profile ? aiSecret(profile, secrets) : ''
  const warning = profile ? aiReadiness(profile, secret) : '请先在设置中添加模型配置。'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController>(undefined)
  useEffect(() => () => pending.current?.abort(), [])

  async function send() {
    if (!profile || busy || pending.current || !message.trim() || message.length > maxAiInput || warning) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true); setError('')
    try {
      const answer = await requestAi(profile, secret, instruction, [{ role: 'user', content: message }], controller.signal)
      if (!controller.signal.aborted) accept({ answer, model: profile.model, date: new Date().toISOString() })
    } catch (error) {
      if (!controller.signal.aborted) setError(errorMessage(error))
    } finally {
      pending.current = undefined; setBusy(false)
    }
  }
  return <Modal title={t(title)} close={close} closeDisabled={busy} className="lab-library">
    <div className="dialog-body form-stack">
      <AiCallPicker config={config} usage="chat" selected={picked} change={setPicked} disabled={busy} label={t('调用模型')} />
      {profile && !warning && <p>{t('发送至')} <strong>{aiEndpoint(profile.endpoint.trim()).host}</strong> · {profile.model}</p>}
      {warning && <div className="actions wrap">
        <p className="muted">{t(warning)}</p>
        <button type="button" className="text-button" disabled={busy} onClick={() => { close(); openSettings() }}>{t('配置模型')}</button>
      </div>}
      <p className="notice">{t('确认后仅发送下方系统指令和正文。请先移除个人信息与不宜外发的研究材料。')}</p>
      <details className="lab-help"><summary>{t('系统指令')}</summary><p className="lab-long-text">{instruction}</p></details>
      <label>{t('发送正文，可编辑')}<textarea value={message} rows={13} disabled={busy} onChange={event => setMessage(event.target.value)} /></label>
      <small className={message.length > maxAiInput ? 'save-failed' : 'muted'}>{message.length} / {maxAiInput}</small>
      {error && <p className="error" role="alert">{t(error)}</p>}
    </div>
    <footer className="dialog-actions">
      {busy ? <button className="button secondary" onClick={() => pending.current?.abort()}><Square size={15} />{t('停止等待')}</button> : <>
        <button className="button secondary" onClick={close}>{t('取消')}</button>
        <button className="button primary" disabled={!!warning || !message.trim() || message.length > maxAiInput} onClick={() => void send()}>
          <Send size={15} />{t('确认发送')}</button>
      </>}
    </footer>
  </Modal>
}
