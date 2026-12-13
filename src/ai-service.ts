import { invoke, isTauri } from '@tauri-apps/api/core'
import { aiEndpoint, aiReadiness } from './ai-models'
import type { AiProfile, AiProtocol } from './ai-models'

export type AiMessage = { role: 'user' | 'assistant'; content: string }
const maximumResponse = 2 * 1024 * 1024
const recentTurns = 6
const maximumHistory = 65_000
export const maxAiInput = 16_000

function historyWithinBudget(history: AiMessage[]) {
  const last = history.length - 1
  let start = last
  let remaining = maximumHistory - (history[last]?.content.length ?? 0)
  while (start >= 2 && last - start < recentTurns * 2) {
    const size = history[start - 2].content.length + history[start - 1].content.length
    if (size > remaining) break
    remaining -= size
    start -= 2
  }
  return history.slice(start)
}

function responseText(payload: unknown, protocol: AiProtocol): string {
  if (!payload || typeof payload !== 'object') return ''
  if (protocol === 'anthropic') {
    const blocks = 'content' in payload && Array.isArray(payload.content) ? payload.content : []
    return blocks.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n').trim()
  }
  const choices = 'choices' in payload && Array.isArray(payload.choices) ? payload.choices : []
  const content = choices[0]?.message?.content
  return typeof content === 'string' ? content.trim() : ''
}

function statusMessage(status: number) {
  if (status === 401 || status === 403) return '服务拒绝了请求。请核对密钥和模型权限。'
  if (status === 404) return '服务未找到接口或模型。请核对请求地址和模型 ID。'
  if (status === 429) return '服务限制了调用频率或额度。请检查服务商账户。'
  if (status === 400 || status === 422) return '服务未接受请求。请核对接口格式与模型 ID。'
  if (status >= 300 && status < 400) return '接口返回了重定向。请填写最终 API 地址。'
  return `服务返回 HTTP ${status}。`
}

async function readResponse(response: Response) {
  if (!response.ok) return ''
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let size = 0
  let result = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return result + decoder.decode()
      size += value.byteLength
      if (size > maximumResponse) {
        await reader.cancel().catch(() => {})
        throw new Error('服务返回内容过大。')
      }
      result += decoder.decode(value, { stream: true })
    }
  } finally { reader.releaseLock() }
}

export async function requestAi(profile: AiProfile, secret: string, instruction: string, history: AiMessage[], signal: AbortSignal, test = false) {
  const anthropic = profile.protocol === 'anthropic'
  const messages = historyWithinBudget(history)
  const payload = anthropic ?
    { model: profile.model.trim(), messages, system: instruction, max_tokens: test ? 64 : 4096 } :
    { model: profile.model.trim(), messages: [{ role: 'system', content: instruction }, ...messages] }

  const answer = responseText(await requestAiPayload(profile, secret, payload, signal), profile.protocol)
  if (!answer) throw new Error('服务已响应，但没有返回文本。请检查模型及接口格式。')
  return redactAiSecret(answer, secret)
}

export function redactAiSecret(text: string, secret: string) {
  return secret ? text.replaceAll(secret, '[密钥已隐藏]') : text
}

async function waitForDesktop<T>(request: Promise<T>, signal: AbortSignal): Promise<T> {
  let cancel: () => void = () => {}
  const stopped = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason)
    if (signal.aborted) cancel()
    else signal.addEventListener('abort', cancel, { once: true })
  })
  try { return await Promise.race([request, stopped]) }
  finally { signal.removeEventListener('abort', cancel) }
}

export async function requestAiPayload(profile: AiProfile, secret: string, payload: unknown, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted()
  const warning = aiReadiness(profile, secret)
  if (warning) throw new Error(warning)
  const endpoint = aiEndpoint(profile.endpoint.trim()).href
  const anthropic = profile.protocol === 'anthropic'
  let reply: { status: number; body: string }
  if (isTauri()) {
    // Desktop requests go through the app's HTTP client so the provider need not allow browser origins.
    try { reply = await waitForDesktop(invoke('request_ai', { endpoint, protocol: profile.protocol, secret, payload }), signal) }
    catch (error) {
      if (signal.aborted) throw signal.reason
      throw new Error(typeof error === 'string' ? error : '桌面版无法连接此接口。')
    }
  } else {
    const headers = new Headers({ 'Content-Type': 'application/json' })
    if (anthropic) {
      headers.set('anthropic-version', '2023-06-01')
      headers.set('anthropic-dangerous-direct-browser-access', 'true')
      if (secret) headers.set('x-api-key', secret)
    } else if (secret) headers.set('Authorization', 'Bearer ' + secret)
    const controller = new AbortController()
    function cancel() { controller.abort() }
    const timeout = window.setTimeout(cancel, 90_000)
    if (signal.aborted) cancel()
    else signal.addEventListener('abort', cancel, { once: true })
    try {
      const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload),
        signal: controller.signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' })
      reply = { status: response.status, body: await readResponse(response) }
    } catch (error) {
      if (signal.aborted) throw signal.reason
      if (controller.signal.aborted) throw new Error('请求超时，请重试。')
      if (error instanceof TypeError) throw new Error('网页无法连接此接口。请检查地址和网络，或使用桌面版调用。')
      throw error
    } finally {
      signal.removeEventListener('abort', cancel)
      window.clearTimeout(timeout)
    }
  }
  if (signal.aborted) throw signal.reason
  if (reply.status < 200 || reply.status >= 300) throw new Error(statusMessage(reply.status))
  try { return JSON.parse(reply.body) as unknown }
  catch { throw new Error('服务返回了无法读取的内容。请确认填写的是对话接口。') }
}
