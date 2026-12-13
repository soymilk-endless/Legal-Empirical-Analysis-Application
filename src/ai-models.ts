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
}
export type AiPreferences = { profiles: AiProfile[]; defaultId: string }
export type AiSecrets = Record<string, { target: string; value: string }>

export function aiEndpoint(endpoint: string) {
  const url = new URL(endpoint)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
      url.username || url.password || url.search || url.hash) throw new Error('请填写完整的 HTTPS 接口地址。本机模型可使用 HTTP，密钥请单独填写。')
  return url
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
        toolsVerified: toolsVerified === true,
      }]
    })
    const preferred = 'defaultId' in saved ? saved.defaultId : undefined
    return { profiles, defaultId: profiles.find(profile => profile.id === preferred)?.id ?? profiles[0]?.id ?? '' }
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

export function aiSecretTarget(profile: AiProfile) {
  return profile.protocol + ':' + profile.endpoint.trim()
}

export function aiSecret(profile: AiProfile, secrets: AiSecrets) {
  const saved = secrets[profile.id]
  return saved?.target === aiSecretTarget(profile) ? saved.value : ''
}

export function aiReadiness(profile: AiProfile, secret: string) {
  if (!profile.endpoint.trim() || !profile.model.trim()) return '请填写接口地址和模型 ID。'
  try { aiEndpoint(profile.endpoint.trim()) } catch { return '请检查接口地址。远程服务使用 HTTPS，本机模型可使用 HTTP。' }
  if (!secret && !['ollama', 'custom'].includes(profile.provider)) return '请填写此配置的 API 密钥。'
  if (/[^\x21-\x7e]/u.test(secret)) return 'API 密钥请使用原值，去掉空格和换行。'
  return ''
}
