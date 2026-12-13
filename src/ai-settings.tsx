import { useEffect, useId, useRef, useState } from 'react'
import { Cable, CircleCheck, Eye, EyeOff, Plus, Trash2, Wrench } from 'lucide-react'
import { aiPresets, aiReadiness, aiSecret, aiSecretTarget } from './ai-models'
import type { AiPreferences, AiProfile, AiProvider, AiSecrets } from './ai-models'
import { requestAi } from './ai-service'
import { testAiTools } from './ai-tools-api'
import { makeId } from './research'
import { TechnicalText } from './technical-text'
import { errorMessage } from './ui'

export function AiSettings({ config, secrets, change, changeSecrets }: {
  config: AiPreferences; secrets: AiSecrets; change: (value: AiPreferences) => void; changeSecrets: (value: AiSecrets) => void
}) {
  const [selected, select] = useState(config.defaultId)
  const profile = config.profiles.find(item => item.id === selected) ?? config.profiles[0]

  function add() {
    const entry: AiProfile = { id: makeId(), name: '配置 ' + (config.profiles.length + 1), provider: 'custom', protocol: 'compatible', endpoint: '', model: '' }
    change({ profiles: [...config.profiles, entry], defaultId: config.defaultId || entry.id })
    select(entry.id)
  }

  return <>
    <div className="ai-settings-toolbar">
      {profile && <label>正在编辑的配置<select value={profile.id} onChange={event => select(event.target.value)}>
        {config.profiles.map(item => <option key={item.id} value={item.id}>{item.name || '未命名配置'}{item.id === config.defaultId ? '（默认）' : ''}</option>)}
      </select></label>}
      <button type="button" className="button secondary" onClick={add}><Plus size={17} aria-hidden="true" />添加配置</button>
    </div>
    {profile ? <ProfileFields key={profile.id} profile={profile} secret={aiSecret(profile, secrets)}
      save={entry => change({ ...config, profiles: config.profiles.map(item => item.id === entry.id ? entry : item) })}
      setSecret={value => changeSecrets({ ...secrets, [profile.id]: { value, target: aiSecretTarget(profile) } })}
      isDefault={profile.id === config.defaultId} makeDefault={() => change({ ...config, defaultId: profile.id })}
      remove={() => {
        const profiles = config.profiles.filter(item => item.id !== profile.id)
        const next = { ...secrets }
        delete next[profile.id]
        changeSecrets(next)
        change({ profiles, defaultId: profile.id === config.defaultId ? profiles[0]?.id ?? '' : config.defaultId })
      }} /> : <p className="muted">添加服务商配置后，即可在 AI 辅助中选择模型。</p>}
  </>
}

function ProfileFields({ profile, secret, save, setSecret, isDefault, makeDefault, remove }: {
  profile: AiProfile; secret: string; save: (value: AiProfile) => void; setSecret: (value: string) => void
  isDefault: boolean; makeDefault: () => void; remove: () => void
}) {
  const [showSecret, setShowSecret] = useState(false)
  const secretId = useId()
  const [busy, setBusy] = useState<'connection' | 'tools'>()
  const [status, setStatus] = useState<{ text: string; success: boolean }>()
  const request = useRef<AbortController>(undefined)
  const readiness = aiReadiness(profile, secret.trim())
  useEffect(() => () => request.current?.abort(), [])

  function update(values: Partial<AiProfile>) {
    setStatus(undefined)
    const next = { ...profile, ...values }
    if (aiSecretTarget(next) !== aiSecretTarget(profile)) setSecret('')
    if (aiSecretTarget(next) !== aiSecretTarget(profile) || next.model.trim() !== profile.model.trim()) next.toolsVerified = false
    save(next)
  }

  async function test(kind: 'connection' | 'tools') {
    if (request.current || readiness) return
    const controller = new AbortController()
    request.current = controller
    setBusy(kind)
    setStatus(undefined)
    try {
      if (kind === 'connection') {
        await requestAi(profile, secret.trim(), '仅用于测试对话接口，请简短回复。', [{ role: 'user', content: '请回复 OK。' }], controller.signal, true)
        if (!controller.signal.aborted) setStatus({ text: '连接成功，模型已返回文本。', success: true })
      } else {
        const verified = await testAiTools(profile, secret.trim(), controller.signal)
        if (!controller.signal.aborted) {
          save({ ...profile, toolsVerified: verified })
          setStatus({ success: verified, text: verified ? '工具调用测试通过。保存设置后可用于 Agent。' : '模型未返回有效的工具调用。请检查服务商的模型能力。' })
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) setStatus({ text: errorMessage(error), success: false })
    } finally {
      request.current = undefined
      if (!controller.signal.aborted) setBusy(undefined)
    }
  }

  return <fieldset className="ai-profile" aria-label="模型连接" disabled={!!busy}>
    <div className="form-grid">
      <label>服务商预设<select value={profile.provider} onChange={event => {
        const provider = event.target.value as AiProvider
        const preset = aiPresets[provider]
        update({ provider, name: provider === 'custom' ? profile.name : preset.label,
          protocol: provider === 'custom' ? profile.protocol : preset.protocol,
          endpoint: provider === 'custom' ? profile.endpoint : preset.endpoint, model: provider === 'custom' ? profile.model : '' })
      }}>{Object.entries(aiPresets).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}</select></label>
      <label>配置名称<input value={profile.name} maxLength={60} onChange={event => update({ name: event.target.value })} /></label>
    </div>
    {profile.provider === 'custom' && <label>接口格式<select value={profile.protocol}
      onChange={event => update({ protocol: event.target.value === 'anthropic' ? 'anthropic' : 'compatible' })}>
      <option value="compatible">OpenAI 兼容（Chat Completions）</option><option value="anthropic">Anthropic Messages</option>
    </select></label>}
    <label><TechnicalText text="API 请求地址" passive /><input type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2048}
      placeholder="https://…/v1/chat/completions" value={profile.endpoint}
      onChange={event => update({ endpoint: event.target.value })} /></label>
    <label><TechnicalText text="模型 ID" passive /><input value={profile.model} spellCheck={false} autoComplete="off" maxLength={160}
      placeholder="填写服务商提供的模型 ID" onChange={event => update({ model: event.target.value })} /></label>
    <div>
      <label htmlFor={secretId}><TechnicalText text="API 密钥" passive /></label>
      <div className="ai-secret-input">
        <input id={secretId} type={showSecret ? 'text' : 'password'} autoComplete="off" spellCheck={false} maxLength={4096} value={secret}
          placeholder={profile.provider === 'ollama' || profile.provider === 'custom' ? '按接口要求填写' : '粘贴此模型所用的密钥'}
          onChange={event => { setStatus(undefined); setSecret(event.target.value) }} />
        <button type="button" className="icon-button" aria-label={showSecret ? '隐藏密钥' : '显示密钥'} onClick={() => setShowSecret(value => !value)}>
          {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
    <p className="muted ai-field-help">配置保存在本机，密钥在关闭或刷新程序后清除。修改接口地址或格式时，请重新填写密钥。</p>
    <div className="ai-profile-actions">
      <button type="button" className="button secondary" onClick={() => void test('connection')} disabled={!!readiness}>
        <Cable size={16} aria-hidden="true" />{busy === 'connection' ? '正在测试…' : '测试连接'}</button>
      <button type="button" className="button secondary" onClick={() => void test('tools')} disabled={!!readiness}>
        <Wrench size={16} aria-hidden="true" />{busy === 'tools' ? '正在测试工具…' : '测试工具调用'}</button>
      {isDefault ? <span className="ai-default"><CircleCheck size={15} aria-hidden="true" />默认模型</span> :
        <button type="button" className="text-button" onClick={makeDefault}>设为默认</button>}
      <button type="button" className="text-button ai-remove" onClick={remove}><Trash2 size={15} aria-hidden="true" />删除配置</button>
    </div>
    {status && <p className={status.success ? 'success' : 'error'} role={status.success ? 'status' : 'alert'}>{status.text}</p>}
    {!status && profile.toolsVerified && <p className="success">工具调用已验证</p>}
    {readiness && (profile.endpoint || profile.model) && <p className="muted ai-field-help">{readiness}</p>}
  </fieldset>
}
