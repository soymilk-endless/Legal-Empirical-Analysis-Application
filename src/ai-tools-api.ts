import type { AiProfile } from './ai-models'
import { redactAiSecret, requestAiPayload } from './ai-service'

type JsonFields = Record<string, unknown>
export type AiTool = { name: string; description: string; input: JsonFields }
export type ToolCall = { id: string; name: string; input: unknown }

function fields(value: unknown): JsonFields {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonFields : {}
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map(fields) : []
}

function textField(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function parseArguments(value: unknown) {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) as unknown } catch { return null }
}

export function toolInput(properties: JsonFields, required: string[] = []) {
  return { type: 'object', properties, required, additionalProperties: false }
}

export function toolConversation(profile: AiProfile, secret: string, instruction: string, question: string, tools: AiTool[]) {
  const anthropic = profile.protocol === 'anthropic'
  const messages: JsonFields[] = anthropic ? [{ role: 'user', content: question }] :
    [{ role: 'system', content: instruction }, { role: 'user', content: question }]
  const definitions = tools.map(({ name, description, input }) => anthropic ? { name, description, input_schema: input } :
    { type: 'function', function: { name, description, parameters: input } })

  async function next(signal: AbortSignal): Promise<{ text: string; calls: ToolCall[] }> {
    const payload = { model: profile.model.trim(), messages, tools: definitions,
      ...(anthropic ? { system: instruction, max_tokens: 4096 } : { tool_choice: 'auto' }) }
    const reply = fields(await requestAiPayload(profile, secret, payload, signal))
    if (anthropic) {
      const blocks = list(reply.content)
      const calls = blocks.filter(block => block.type === 'tool_use').map(block => ({
        id: textField(block.id), name: textField(block.name), input: block.input,
      }))
      if (calls.length) messages.push({ role: 'assistant', content: blocks })
      return { text: redactAiSecret(blocks.filter(block => block.type === 'text').map(block => textField(block.text)).join('\n').trim(), secret), calls }
    }
    const message = fields(list(reply.choices)[0]?.message)
    const calls = list(message.tool_calls).map(call => {
      const fn = fields(call.function)
      return { id: textField(call.id), name: textField(fn.name), input: parseArguments(fn.arguments) }
    })
    if (calls.length) messages.push({ role: 'assistant', content: message.content ?? null, tool_calls: message.tool_calls,
      ...(typeof message.reasoning_content === 'string' ? { reasoning_content: message.reasoning_content } : {}) })
    return { text: redactAiSecret(textField(message.content).trim(), secret), calls }
  }

  function reply(results: { id: string; output: unknown; error?: boolean }[]) {
    const content = (result: unknown) => JSON.stringify(result)
    if (anthropic) {
      messages.push({ role: 'user', content: results.map(result => ({ type: 'tool_result', tool_use_id: result.id,
        content: content(result.output), ...(result.error ? { is_error: true } : {}) })) })
    } else {
      messages.push(...results.map(result => ({ role: 'tool', tool_call_id: result.id, content: content(result.output) })))
    }
  }

  return { next, reply }
}

export async function testAiTools(profile: AiProfile, secret: string, signal: AbortSignal) {
  const tools = [{ name: 'check_tools', description: '验证模型能调用应用提供的函数。', input: toolInput({ code: { type: 'string', enum: ['ready'] } }, ['code']) }]
  const conversation = toolConversation(profile, secret, '这是一次工具调用能力测试。请实际调用提供的工具。',
    '调用 check_tools，参数 code 填 ready。', tools)
  const { calls } = await conversation.next(signal)
  return calls.length === 1 && !!calls[0].id && calls[0].name === 'check_tools' && fields(calls[0].input).code === 'ready'
}
