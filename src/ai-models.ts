export const aiPresets = {
  openai: { label: 'OpenAI', protocol: 'compatible', endpoint: 'https://api.openai.com/v1/chat/completions' },
  deepseek: { label: 'DeepSeek', protocol: 'compatible', endpoint: 'https://api.deepseek.com/chat/completions' },
  qwen: { label: '通义千问', protocol: 'compatible', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions' },
  gemini: { label: 'Google Gemini', protocol: 'compatible', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' },
  anthropic: { label: 'Anthropic Claude', protocol: 'anthropic', endpoint: 'https://api.anthropic.com/v1/messages' },
  ollama: { label: 'Ollama（本机）', protocol: 'compatible', endpoint: 'http://127.0.0.1:11434/v1/chat/completions' },
  custom: { label: '自定义', protocol: 'compatible', endpoint: '' },
} as const

export type AiProvider = keyof typeof aiPresets
export type AiProtocol = 'compatible' | 'anthropic'
export type AiProfile = {
  id: string; name: string; provider: AiProvider; protocol: AiProtocol; endpoint: string; model: string; toolsVerified?: boolean
  requiresKey?: boolean
}
export type AiPreferences = { profiles: AiProfile[]; defaultId: string; reportId?: string }
export type AiUsage = 'chat' | 'report'
export type AiSecrets = Record<string, { target: string; value: string }>

const keyPattern = /(?:^|[^\w])sk-[A-Za-z0-9_-]{12,}/iu
export function misplacedKey(profile: Pick<AiProfile, 'name' | 'endpoint' | 'model'>, keys: string[]) {
  const fields = [profile.name, profile.model, profile.endpoint].filter(Boolean)
  try { fields.push(decodeURIComponent(profile.endpoint)) } catch { /* Invalid encoding is handled by URL validation. */ }
  if (fields.some(field => keyPattern.test(field) || keys.some(key => key && (field === key || key.length >= 8 && field.includes(key))))) {
    return '密钥请只填在 API 密钥栏，检查配置名称、地址和模型 ID。'
  }
  return ''
}

export function aiEndpoint(endpoint: string) {
  if (!/^https?:\/\//iu.test(endpoint) || /[\s\\?#\u0000-\u001f]/u.test(endpoint)) throw new Error('请检查 API 地址。')
  const url = new URL(endpoint)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
      url.username || url.password || url.search || url.hash) throw new Error('请填写完整的 HTTPS 接口地址。本机模型可使用 HTTP，密钥请单独填写。')
  return url
}

type Target = Pick<AiProfile, 'protocol' | 'endpoint'>

// Resolve only unambiguous base URLs. Preserve vendor-specific request paths.
export function aiChatEndpoint(profile: Target) {
  const url = aiEndpoint(profile.endpoint.trim())
  const base = url.pathname.replace(/\/+$/u, '')
  if (!base || base.endsWith('/v1')) {
    url.pathname = (base || '/v1') + (profile.protocol === 'anthropic' ? '/messages' : '/chat/completions')
  }
  if (url.href.length > 2048) throw new Error('请检查 API 地址。')
  return url
}

export function aiModelsEndpoint(profile: Target) {
  const url = aiChatEndpoint(profile)
  const suffix = profile.protocol === 'anthropic' ? '/messages' : '/chat/completions'
  const path = url.pathname.replace(/\/+$/u, '')
  if (!path.endsWith(suffix)) return
  url.pathname = path.slice(0, -suffix.length) + '/models'
  return url
}

// Treat provider metadata as untrusted. Never expose the credential as a
// model choice, even if a misconfigured server reflects the request header.
export function modelIds(payload: unknown, secret: string) {
  const ids = new Set<string>()
  if (!payload || typeof payload !== 'object' || !('data' in payload) || !Array.isArray(payload.data)) return []
  for (const entry of payload.data) {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : ''
    if (!id || id.length > 160 || /[\s<>\p{Cc}\p{Cf}]/u.test(id) || keyPattern.test(id) ||
      secret && id.includes(secret)) continue
    ids.add(id)
    if (ids.size >= 1000) break
  }
  return [...ids]
}

function readString(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

function isProvider(value: unknown): value is AiProvider {
  return typeof value === 'string' && Object.hasOwn(aiPresets, value)
}

export function readAiPreferences(saved: unknown, previous: unknown): AiPreferences {
  if (saved && typeof saved === 'object' && 'profiles' in saved && Array.isArray(saved.profiles)) {
    const ids = new Set<string>()
    const profiles = saved.profiles.flatMap((item): AiProfile[] => {
      if (!item || typeof item !== 'object') return []
      const { id, provider, protocol, name, model, endpoint, toolsVerified } = item
      if (typeof id !== 'string' || !/^[a-z0-9-]{1,60}$/iu.test(id) || ids.has(id)) return []
      ids.add(id)
      return [{
        id, provider: isProvider(provider) ? provider : 'custom', protocol: protocol === 'anthropic' ? 'anthropic' : 'compatible',
        name: readString(name, 60), model: readString(model, 160), endpoint: readString(endpoint, 2048),
        toolsVerified: toolsVerified === true, requiresKey: item.requiresKey === true,
      }]
    })
    const preferred = 'defaultId' in saved ? saved.defaultId : undefined
    const report = 'reportId' in saved ? saved.reportId : undefined
    return { profiles, defaultId: profiles.find(profile => profile.id === preferred)?.id ?? profiles[0]?.id ?? '',
      reportId: profiles.find(profile => profile.id === report)?.id }
  }
  if (previous && typeof previous === 'object') {
    const endpoint = 'endpoint' in previous ? readString(previous.endpoint, 2048) : ''
    const model = 'model' in previous ? readString(previous.model, 160) : ''
    if (endpoint || model) {
      const provider = (Object.keys(aiPresets) as AiProvider[]).find(key => key !== 'custom' && endpoint === aiPresets[key].endpoint) ?? 'custom'
      return { profiles: [{ id: 'legacy', name: '原 API 配置', provider, protocol: aiPresets[provider].protocol, endpoint, model }], defaultId: 'legacy' }
    }
  }
  return { profiles: [], defaultId: '' }
}

export function callProfile(config: AiPreferences, usage: AiUsage, override = '') {
  return config.profiles.find(profile => profile.id === override) ??
    (usage === 'report' ? config.profiles.find(profile => profile.id === config.reportId) : undefined) ??
    config.profiles.find(profile => profile.id === config.defaultId) ?? config.profiles[0]
}

export function aiProfileLabel(profile: AiProfile) {
  const name = profile.name?.trim() || aiPresets[profile.provider].label
  if (profile.provider === 'custom' && name === aiPresets.custom.label && profile.model) return profile.model
  return profile.model && profile.model !== name ? name + ' · ' + profile.model : name
}

export function aiSecretTarget(profile: AiProfile) {
  return profile.protocol + ':' + profile.endpoint.trim()
}

export function aiSecret(profile: AiProfile, secrets: AiSecrets) {
  const saved = secrets[profile.id]
  return saved?.target === aiSecretTarget(profile) ? saved.value : ''
}

export function aiConnectionWarning(profile: AiProfile, secret: string) {
  const warning = misplacedKey(profile, [secret])
  if (warning) return warning
  if (!profile.endpoint.trim()) return '请填写接口地址。'
  try { aiChatEndpoint(profile) } catch { return '请检查接口地址。远程服务使用 HTTPS，本机模型可使用 HTTP。' }
  if (!secret && (profile.requiresKey || !['ollama', 'custom'].includes(profile.provider))) return '请填写此配置的 API 密钥。'
  if (secret.length > 4096 || /[^\x21-\x7e]/u.test(secret)) return 'API 密钥请使用原值，去掉空格和换行。'
  return ''
}

export function aiReadiness(profile: AiProfile, secret: string) {
  return aiConnectionWarning(profile, secret) || (!profile.model.trim() ? '请填写或选择模型 ID。' : '')
}
