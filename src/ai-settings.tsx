import { useTranslation } from './interface-language'
import { useEffect, useId, useRef, useState } from 'react'
import { Eye, EyeOff, ListFilter, Plus, Trash2, Wrench } from 'lucide-react'
import { aiChatEndpoint, aiConnectionWarning, aiModelsEndpoint, aiPresets, aiProfileLabel, aiReadiness, aiSecret, aiSecretTarget, callProfile } from './ai-models'
import type { AiPreferences, AiProfile, AiProvider, AiSecrets } from './ai-models'
import { listAiModels } from './ai-service'
import { verifyAiConnection } from './ai-tools-api'
import { makeId } from './research'
import { errorMessage } from './ui'

export function AiSettings({ config, secrets, change, changeSecrets, pending, setPending }: {
  config: AiPreferences; secrets: AiSecrets; change: (value: AiPreferences) => void; changeSecrets: (value: AiSecrets) => void
  pending: boolean; setPending: (value: boolean) => void
}) {
  const t = useTranslation()
  const [selected, select] = useState(config.defaultId)
  const profile = config.profiles.find(item => item.id === selected) ?? callProfile(config, 'chat')
  const [managing, manage] = useState(!profile || !!profile.requiresKey && !aiSecret(profile, secrets))

  function add() {
    const entry: AiProfile = { id: makeId(), name: '', provider: 'custom', protocol: 'compatible', endpoint: '', model: '' }
    change({ ...config, profiles: [...config.profiles, entry], defaultId: config.defaultId || entry.id })
    select(entry.id)
    manage(true)
  }

  return <>
    {config.profiles.length > 1 && <section className="ai-call-settings" aria-label={t('选择调用模型')}>
      <h4>{t('调用模型')}</h4>
      <div className="form-grid">
        <label>{t('AI 辅助')}<select disabled={pending} aria-label={t('AI 辅助默认模型')} value={config.defaultId}
          onChange={event => change({ ...config, defaultId: event.target.value })}>
          {config.profiles.map(item => <option key={item.id} value={item.id}>{aiProfileLabel(item)}</option>)}
        </select></label>
        <label>{t('一站式实证分析')}<select disabled={pending} aria-label={t('一站式实证分析默认模型')} value={config.reportId ?? ''} onChange={event =>
          change({ ...config, reportId: event.target.value || undefined })}>
          <option value="">{t('跟随 AI 辅助')}</option>
          {config.profiles.map(item => <option key={item.id} value={item.id}>{aiProfileLabel(item)}</option>)}
        </select></label>
      </div>
      <p className="muted">{t('选择各功能默认调用的模型，也可在对应页面临时切换。')}</p>
    </section>}
    <div className="actions wrap">
      {config.profiles.length > 1 && <button type="button" className="button secondary" disabled={pending} aria-expanded={managing} onClick={() => manage(!managing)}>{t(managing ? '收起连接' : '管理 API 连接')}</button>}
      {config.profiles.length === 1 && <span className="muted ai-single-hint">{t('此连接用于 AI 辅助和一站式分析。')}</span>}
      <button type="button" className="button secondary" disabled={pending} onClick={add}><Plus size={16} />{t('添加连接')}</button>
    </div>
    {(managing || config.profiles.length === 1) && profile && <>
      {config.profiles.length > 1 && <label>{t('编辑连接')}<select disabled={pending} value={profile.id} onChange={event => select(event.target.value)}>
        {config.profiles.map(item => <option key={item.id} value={item.id}>{aiProfileLabel(item)}</option>)}
      </select></label>}
      <ProfileFields key={profile.id} profile={profile} secret={aiSecret(profile, secrets)} setPending={setPending}
        save={entry => change({ ...config, profiles: config.profiles.map(item => item.id === entry.id ? entry : item) })}
        setSecret={value => changeSecrets({ ...secrets, [profile.id]: { value, target: aiSecretTarget(profile) } })}
        remove={() => {
          const profiles = config.profiles.filter(item => item.id !== profile.id)
          const next = { ...secrets }
          delete next[profile.id]
          changeSecrets(next)
          change({ profiles, defaultId: profile.id === config.defaultId ? profiles[0]?.id ?? '' : config.defaultId,
            reportId: config.reportId === profile.id ? undefined : config.reportId })
        }} />
    </>}
    {!profile && <p className="muted">{t('添加 API 连接后，即可选择调用模型。')}</p>}
  </>
}

function ProfileFields({ profile, secret, save, setSecret, remove, setPending }: {
  profile: AiProfile; secret: string; save: (value: AiProfile) => void; setSecret: (value: string) => void; remove: () => void
  setPending: (value: boolean) => void
}) {
  const t = useTranslation()
  const [showSecret, setShowSecret] = useState(false)
  const secretId = useId()
  const modelId = useId()
  const [busy, setBusy] = useState<'models' | 'test'>()
  const [models, setModels] = useState<string[]>([])
  const [manual, setManual] = useState(true)
  const [status, setStatus] = useState<{ text: string; success: boolean }>()
  const request = useRef<AbortController>(undefined)
  const response = useRef<HTMLParagraphElement>(null)
  const stopButton = useRef<HTMLButtonElement>(null)
  const key = secret.trim()
  const readiness = aiReadiness(profile, key)
  const connectionWarning = aiConnectionWarning(profile, key)
  const custom = profile.provider === 'custom'
  let addressHint = '', canDiscover = false
  try {
    const target = aiChatEndpoint(profile)
    if (target.href !== profile.endpoint.trim()) addressHint = target.href
    canDiscover = !!aiModelsEndpoint(profile)
  } catch { /* Shown by the readiness hint below. */ }
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (status) response.current?.scrollIntoView({ block: 'nearest' })
    if (busy) stopButton.current?.scrollIntoView({ block: 'nearest' })
  }, [status, busy])

  function resetList() {
    setModels([])
    setManual(true)
    setStatus(undefined)
  }

  function update(values: Partial<AiProfile>) {
    setStatus(undefined)
    const next = { ...profile, ...values }
    const targetChanged = aiSecretTarget(next) !== aiSecretTarget(profile)
    if (targetChanged) {
      setSecret('')
      setShowSecret(false)
      resetList()
      next.requiresKey = false
    }
    if (targetChanged || next.model.trim() !== profile.model.trim()) next.toolsVerified = false
    save(next)
  }

  async function connect(action: 'models' | 'test') {
    if (request.current || (action === 'test' ? readiness : connectionWarning || !canDiscover)) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setBusy(action)
    setStatus(undefined)
    try {
      if (action === 'models') {
        const list = await listAiModels(profile, key, controller.signal)
        if (controller.signal.aborted) return
        setModels(list)
        setManual(false)
        return
      }
      const verified = await verifyAiConnection(profile, key, controller.signal)
      if (!controller.signal.aborted) {
        save({ ...profile, toolsVerified: verified, requiresKey: !!key })
        setStatus({ success: true, text: verified
          ? '连接和工具调用均通过，保存后可用于 Agent 和一站式分析。'
          : '对话连接成功，工具调用未通过。可使用普通对话，或切换到 Agent 的本机工具。' })
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (action === 'test' && profile.toolsVerified) save({ ...profile, toolsVerified: false })
        setStatus({ text: errorMessage(error), success: false })
      }
    } finally {
      request.current = undefined
      setPending(false)
      setBusy(undefined)
    }
  }

  const address = <div>
    <label>{t('API 请求地址')}<input type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2048}
      placeholder="https://…" value={profile.endpoint} onChange={event => update({ endpoint: event.target.value })} /></label>
    {custom && <p className="muted ai-field-help">{addressHint
      ? <>{t('实际请求地址')} <bdi>{addressHint}</bdi></> : t('可填写根地址、以 /v1 结尾的地址或完整对话地址。')}</p>}
  </div>

  return <>
  <fieldset className="ai-profile" aria-label={t('模型连接')} disabled={!!busy} aria-busy={!!busy}>
    <div className={custom ? 'form-grid' : ''}>
      <label>{t('服务商')}<select value={profile.provider} onChange={event => {
        const provider = event.target.value as AiProvider
        const preset = aiPresets[provider]
        update(provider === 'custom' ? { provider } : { provider, name: '', protocol: preset.protocol, endpoint: preset.endpoint, model: '' })
      }}>{Object.entries(aiPresets).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}</select></label>
      {custom && <label>{t('接口格式')}<select value={profile.protocol}
        onChange={event => update({ protocol: event.target.value === 'anthropic' ? 'anthropic' : 'compatible' })}>
        <option value="compatible">{t('OpenAI 兼容')}</option><option value="anthropic">Anthropic Messages</option>
      </select></label>}
    </div>
    {custom && address}
    <div>
      <label htmlFor={secretId}>{t('API 密钥')}</label>
      <div className="ai-secret-input">
        <input id={secretId} type={showSecret ? 'text' : 'password'} autoComplete="off" spellCheck={false} maxLength={4096} value={secret}
          placeholder={profile.provider === 'ollama' || custom ? t('按接口要求填写') : t('粘贴 API 密钥')}
          onChange={event => {
            const value = event.target.value
            resetList()
            setSecret(value)
            save({ ...profile, toolsVerified: false, requiresKey: !!value.trim() })
          }} />
        <button type="button" className="icon-button" aria-label={showSecret ? t('隐藏密钥') : t('显示密钥')} onClick={() => setShowSecret(value => !value)}>
          {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      <p className="muted ai-field-help">{t('密钥仅在当前会话使用。修改地址或格式后需重新填写。')}</p>
    </div>
    <div>
      <div className="ai-model-label">
        <label htmlFor={modelId}>{t('模型 ID')}</label>
        {!!models.length && <button type="button" className="text-button" onClick={() => setManual(!manual)}>
          {t(manual ? '从列表选择' : '手动填写')}</button>}
      </div>
      <div className="ai-model-input">
        {manual ? <input id={modelId} value={profile.model} spellCheck={false} autoComplete="off" maxLength={160}
          placeholder={t('填写服务商提供的模型 ID')} onChange={event => update({ model: event.target.value })} /> :
          <select id={modelId} value={profile.model} onChange={event => update({ model: event.target.value })}>
            <option value="" disabled>{t('选择可用模型')}</option>
            {profile.model && !models.includes(profile.model) && <option value={profile.model}>{profile.model} {t('（手动填写）')}</option>}
            {models.map(id => <option key={id} value={id}>{id}</option>)}
          </select>}
        {(canDiscover || !profile.endpoint.trim()) && <button type="button" className="button secondary" disabled={!!connectionWarning}
          onClick={() => void connect('models')}><ListFilter size={15} />{t(busy === 'models' ? '正在读取…' : '读取模型')}</button>}
      </div>
      {!!models.length && !status && !busy && <p className="muted ai-field-help" role="status">{t('已读取 {n} 个模型，选择后可测试工具调用。', { n: models.length })}</p>}
    </div>
    <details className="ai-profile-details">
      <summary>{t('高级设置')}</summary>
      <div className="form-stack">
        <label>{t('显示名称')}<input value={profile.name} maxLength={60} placeholder={aiPresets[profile.provider].label}
          onChange={event => update({ name: event.target.value })} /></label>
        {!custom && address}
        <button type="button" className="text-button ai-remove" onClick={remove}><Trash2 size={15} />{t('删除连接')}</button>
      </div>
    </details>
    <div className="ai-profile-actions">
      <button type="button" className="button secondary" onClick={() => void connect('test')} disabled={!!readiness}>
        <Wrench size={16} />{t(busy === 'test' ? '正在测试…' : '测试模型')}</button>
      {!status && profile.toolsVerified && <span className="success">{t('工具调用已验证')}</span>}
    </div>
    {status && <p ref={response} className={status.success ? 'success' : 'error'} role={status.success ? 'status' : 'alert'}>{t(status.text)}</p>}
    {readiness && !status && !busy && (connectionWarning || !models.length) && (profile.endpoint || profile.model) &&
      <p className="muted ai-field-help">{t(readiness)}</p>}
  </fieldset>
  {busy && <button ref={stopButton} type="button" className="button secondary" onClick={() => request.current?.abort()}>{t('停止请求')}</button>}
  </>
}
