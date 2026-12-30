/** Normalize DSH session events into a read-only transcript and serialize raw logs for migration. */

export const TRANSCRIPT_SCHEMA = 1
export const RAW_LOG_SCHEMA = 1
export const SESSION_FORMAT_VERSION = 4
const DEFAULT_MAX_TEXT = 200_000
const DEFAULT_MAX_ARGUMENTS = 100_000

function clip(text, max) {
  if (typeof text !== 'string') return ''
  if (text.length <= max) return text
  return text.slice(0, max) + `\n…[内容过长，已截断；原文 ${text.length} 字符]`
}

function stringifyArguments(value, max) {
  let text
  if (typeof value === 'string') text = value
  else {
    try { text = JSON.stringify(value ?? '') } catch { text = String(value ?? '') }
  }
  return clip(text, max)
}

/**
 * Normalize a content block array. Unknown block types are ignored.
 */
export function normalizeContentBlocks(content, options = {}) {
  const maxText = options.maxText ?? DEFAULT_MAX_TEXT
  const maxArguments = options.maxArguments ?? DEFAULT_MAX_ARGUMENTS
  if (typeof content === 'string') return [{ type: 'text', text: clip(content, maxText) }]
  if (!Array.isArray(content)) return []
  const blocks = []
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    switch (block.type) {
      case 'text':
        blocks.push({ type: 'text', text: clip(String(block.text ?? ''), maxText) })
        break
      case 'reasoning':
        blocks.push({ type: 'reasoning', text: clip(String(block.text ?? ''), maxText) })
        break
      case 'tool-call':
        blocks.push({
          type: 'tool-call',
          id: block.id === undefined ? undefined : String(block.id),
          name: String(block.name ?? ''),
          arguments: stringifyArguments(block.arguments, maxArguments),
        })
        break
      case 'image': {
        const attachment = block.attachment && typeof block.attachment === 'object' ? block.attachment : {}
        blocks.push({
          type: 'image',
          name: typeof attachment.name === 'string' ? attachment.name : undefined,
          mediaType: typeof attachment.mediaType === 'string' ? attachment.mediaType : undefined,
          width: typeof attachment.width === 'number' ? attachment.width : undefined,
          height: typeof attachment.height === 'number' ? attachment.height : undefined,
        })
        break
      }
      case 'file': {
        const attachment = block.attachment && typeof block.attachment === 'object' ? block.attachment : {}
        blocks.push({
          type: 'file',
          name: typeof attachment.name === 'string' ? attachment.name : undefined,
          bytes: typeof attachment.bytes === 'number' ? attachment.bytes : undefined,
        })
        break
      }
      default:
        break
    }
  }
  return blocks
}

function textOf(blocks) {
  return blocks.filter(block => block.type === 'text').map(block => block.text).join('\n\n')
}

function attachmentsOf(blocks) {
  return blocks
    .filter(block => block.type === 'image' || block.type === 'file')
    .map(block => block.type === 'image'
      ? { kind: 'image', name: block.name, mediaType: block.mediaType, width: block.width, height: block.height }
      : { kind: 'file', name: block.name, bytes: block.bytes })
}

function titleFromText(text) {
  const line = String(text ?? '').split(/\r?\n/).map(part => part.trim()).find(Boolean) ?? ''
  return [...line].slice(0, 60).join('')
}

/**
 * Build the normalized transcript from a session header and its raw events.
 * Only human user messages (source.kind === 'user') enter the read-only view;
 * runtime context injections stay in the raw log and are not displayed.
 */
export function normalizeTranscript(input, options = {}) {
  const header = input?.header ?? {}
  const events = Array.isArray(input?.events) ? input.events : []
  const maxText = options.maxText ?? DEFAULT_MAX_TEXT
  const maxArguments = options.maxArguments ?? DEFAULT_MAX_ARGUMENTS
  const entries = []
  const toolNames = new Map()
  let title = ''
  let updatedAt = typeof header.createdAt === 'number' ? header.createdAt : 0

  for (const event of events) {
    if (!event || typeof event !== 'object') continue
    if (typeof event.time === 'number' && event.time > updatedAt) updatedAt = event.time
    const data = event.data && typeof event.data === 'object' ? event.data : {}
    switch (event.type) {
      case 'user/message': {
        const sourceKind = data.source && typeof data.source === 'object' ? data.source.kind : undefined
        if (sourceKind !== undefined && sourceKind !== 'user') break
        const blocks = normalizeContentBlocks(data.content, { maxText, maxArguments })
        const text = textOf(blocks)
        const attachments = attachmentsOf(blocks)
        if (text === '' && attachments.length === 0) break
        entries.push({ role: 'user', time: event.time, text, attachments })
        break
      }
      case 'assistant/message': {
        const message = data.message && typeof data.message === 'object' ? data.message : {}
        const blocks = normalizeContentBlocks(message.content, { maxText, maxArguments })
        const text = textOf(blocks)
        const reasoning = blocks.filter(block => block.type === 'reasoning').map(block => block.text).join('\n\n')
        const toolCalls = blocks
          .filter(block => block.type === 'tool-call')
          .map(block => ({ id: block.id, name: block.name, arguments: block.arguments }))
        const attachments = attachmentsOf(blocks)
        if (text === '' && reasoning === '' && toolCalls.length === 0 && attachments.length === 0) break
        entries.push({
          role: 'assistant',
          time: event.time,
          text,
          reasoning,
          toolCalls,
          attachments,
          ...(data.interrupted ? { interrupted: true } : {}),
        })
        break
      }
      case 'tool/call': {
        if (typeof data.callId === 'string') toolNames.set(data.callId, String(data.name ?? ''))
        break
      }
      case 'tool/result': {
        const message = data.message && typeof data.message === 'object' ? data.message : {}
        const callId = typeof message.toolCallId === 'string'
          ? message.toolCallId
          : (typeof data.callId === 'string' ? data.callId : undefined)
        const blocks = normalizeContentBlocks(message.content, { maxText, maxArguments })
        const text = textOf(blocks)
        const attachments = attachmentsOf(blocks)
        const name = (callId !== undefined ? toolNames.get(callId) : undefined) ?? ''
        entries.push({
          role: 'tool',
          time: event.time,
          callId,
          name,
          text,
          attachments,
          isError: message.isError === true || data.error !== undefined,
        })
        break
      }
      case 'session/title': {
        if (typeof data.title === 'string' && data.title.trim() !== '') title = data.title.trim()
        break
      }
      default:
        break
    }
  }

  if (title === '') {
    const firstUser = entries.find(entry => entry.role === 'user' && entry.text !== '')
    title = firstUser ? titleFromText(firstUser.text) : ''
  }
  if (title === '') title = '未命名会话'

  const transcript = {
    schema: TRANSCRIPT_SCHEMA,
    sessionId: typeof header.id === 'string' ? header.id : '',
    title,
    cwd: typeof header.cwd === 'string' ? header.cwd : '',
    createdAt: typeof header.createdAt === 'number' ? header.createdAt : 0,
    updatedAt,
    ...(typeof header.agentPreset === 'string' ? { agentPreset: header.agentPreset } : {}),
    messageCount: entries.length,
    userMessageCount: entries.filter(entry => entry.role === 'user').length,
    entries,
  }
  return transcript
}

/** Summarize a transcript for a device manifest. */
export function transcriptSummary(transcript) {
  return {
    id: transcript.sessionId,
    title: transcript.title,
    cwd: transcript.cwd,
    createdAt: transcript.createdAt,
    updatedAt: transcript.updatedAt,
    agentPreset: transcript.agentPreset,
    messageCount: transcript.messageCount,
    userMessageCount: transcript.userMessageCount,
  }
}

/** Whether a session header describes an ordinary user conversation. */
export function isOrdinarySessionHeader(header) {
  if (!header || typeof header !== 'object') return false
  if (header.origin === 'subagent') return false
  if (typeof header.delegationDepth === 'number' && header.delegationDepth > 0) return false
  return true
}

/** Serialize a header and events into the raw JSONL session log. */
export function formatRawLog(header, events) {
  const first = { type: 'session', ...header }
  const lines = [JSON.stringify(first)]
  for (const event of events) lines.push(JSON.stringify(event))
  return lines.join('\n') + '\n'
}

/**
 * Parse the raw JSONL session log. Throws on malformed input.
 * @returns {{header: object, events: object[]}}
 */
export function parseRawLog(text) {
  if (typeof text !== 'string' || text.trim() === '') throw new Error('会话日志为空')
  const lines = text.split(/\r?\n/).filter(line => line.trim() !== '')
  if (lines.length === 0) throw new Error('会话日志为空')
  let first
  try { first = JSON.parse(lines[0]) } catch { throw new Error('会话日志头部不是有效 JSON') }
  if (!first || typeof first !== 'object' || first.type !== 'session') throw new Error('会话日志缺少 session 头部')
  if (typeof first.id !== 'string') throw new Error('会话日志头部缺少 id')
  const { type: _discard, ...header } = first
  const events = []
  for (let index = 1; index < lines.length; index += 1) {
    let event
    try { event = JSON.parse(lines[index]) } catch { throw new Error(`会话日志第 ${index + 1} 行不是有效 JSON`) }
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
      throw new Error(`会话日志第 ${index + 1} 行缺少事件类型`)
    }
    events.push(event)
  }
  return { header, events }
}

/**
 * Validate that events have contiguous seq from 0 and return the unique tool names
 * useful for previews. Throws when the log cannot be imported safely.
 */
export function validateImportableLog(header, events) {
  if (typeof header?.id !== 'string') throw new Error('源会话缺少 id')
  if (typeof header?.version !== 'number') throw new Error('源会话缺少 format version')
  if (header.version !== SESSION_FORMAT_VERSION) {
    throw new Error(`源会话格式版本为 ${header.version}，本机只支持 v${SESSION_FORMAT_VERSION}`)
  }
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]
    if (typeof event.seq !== 'number' || event.seq !== index) {
      throw new Error(`源会话事件序号不连续（第 ${index + 1} 条 seq=${String(event.seq)}）`)
    }
  }
  return true
}
