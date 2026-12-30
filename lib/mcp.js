/** MCP server config discovery, redaction, and copy through the profile configuration editor. */

const SERVER_ROW = '@deepseek-ai/dsh-mcp-manager/server'
const MANAGER = '@deepseek-ai/dsh-mcp-manager'
const LEGACY_CLIENT = '@deepseek-ai/dsh-mcp-client'
const SENSITIVE_KEY = /(token|secret|pass(word|wd)?|pwd|api[-_]?key|apikey|auth(orization)?|cookie|credential|private[-_]?key|access[-_]?key|client[-_]?secret)/i
const SECRET_VALUE = /^(sk|pk|rk)-[A-Za-z0-9_-]{12,}|^gh[pousr]_[A-Za-z0-9]{20,}|^xox[baprs]-|^Bearer\s+\S+|^AKIA[0-9A-Z]{16}$|-----BEGIN [A-Z ]*PRIVATE KEY-----/
const CREDENTIAL_REF = /\$\{credential:[A-Za-z0-9_.:-]+\}/g
const SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/
const CONFIG_FIELDS = [
  'transport', 'command', 'args', 'env', 'cwd', 'url', 'headers',
  'toolLoading', 'startupTimeoutMs', 'toolCallTimeoutMs', 'closeTimeoutMs', 'reconnect',
]

function isSensitiveKey(key) {
  return SENSITIVE_KEY.test(String(key))
}

function looksSecretValue(value) {
  return typeof value === 'string' && SECRET_VALUE.test(value.trim())
}

function hasJsExpr(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return false
  if (Object.prototype.hasOwnProperty.call(value, '__jsExpr')) return true
  return Object.values(value).some(item => hasJsExpr(item, depth + 1))
}

function sanitizeUrl(raw) {
  if (typeof raw !== 'string') return { value: '', redactedParams: [], redactedUserinfo: false, warning: 'URL 不是字符串' }
  const text = raw.trim()
  if (text === '') return { value: '', redactedParams: [], redactedUserinfo: false }
  try {
    const url = new URL(text)
    let redactedUserinfo = false
    const redactedParams = []
    if (url.username !== '' || url.password !== '') {
      url.username = ''
      url.password = ''
      redactedUserinfo = true
    }
    for (const key of [...url.searchParams.keys()]) {
      if (isSensitiveKey(key) || looksSecretValue(url.searchParams.get(key) ?? '')) {
        url.searchParams.delete(key)
        redactedParams.push(key)
      }
    }
    return { value: url.toString(), redactedParams, redactedUserinfo }
  } catch {
    // Keep the shape of an unusual URL but remove obvious embedded credentials.
    const redacted = text.replace(/\/\/[^/@]+@/, '//[redacted]@')
    const queryIndex = redacted.indexOf('?')
    let value = redacted
    const redactedParams = []
    if (queryIndex >= 0) {
      const base = redacted.slice(0, queryIndex)
      const params = redacted.slice(queryIndex + 1).split('&').filter(Boolean)
      const kept = []
      for (const pair of params) {
        const [key] = pair.split('=', 1)
        let decoded = key
        try { decoded = decodeURIComponent(key) } catch { /* keep raw */ }
        if (isSensitiveKey(decoded) || looksSecretValue(pair.slice(pair.indexOf('=') + 1))) redactedParams.push(decoded)
        else kept.push(pair)
      }
      value = kept.length > 0 ? `${base}?${kept.join('&')}` : base
    }
    return { value, redactedParams, redactedUserinfo: /\/\/\[redacted\]@/.test(value), warning: 'URL 解析失败，已按字符串处理' }
  }
}

function sanitizeRecord(record) {
  const values = {}
  const redactedKeys = []
  const credentialRefs = []
  if (!record || typeof record !== 'object' || Array.isArray(record)) return { values, redactedKeys, credentialRefs }
  for (const [key, rawValue] of Object.entries(record)) {
    if (typeof rawValue !== 'string') {
      values[key] = ''
      redactedKeys.push(key)
      continue
    }
    const value = rawValue
    for (const match of value.matchAll(CREDENTIAL_REF)) credentialRefs.push(match[0])
    if (value.includes('${credential:')) {
      values[key] = value
      continue
    }
    if (value === '' && isSensitiveKey(key)) {
      values[key] = ''
      redactedKeys.push(key)
      continue
    }
    if (isSensitiveKey(key) || looksSecretValue(value)) {
      values[key] = ''
      redactedKeys.push(key)
      continue
    }
    values[key] = value
  }
  return { values, redactedKeys, credentialRefs }
}

/**
 * Sanitize one MCP server definition for publication.
 * Secrets are emptied out; variable/header names stay so the target shows what to fill.
 * @returns {{server: object, warnings: string[]} | {error: string}}
 */
export function sanitizeMcpServer(raw, nameHint) {
  if (!raw || typeof raw !== 'object') return { error: '服务器配置不是对象' }
  const name = String(raw.serverName ?? nameHint ?? '').trim()
  const warnings = []
  if (name === '') return { error: '服务器缺少名称' }
  const transport = raw.transport
  if (transport !== 'stdio' && transport !== 'streamable-http') {
    return { error: `服务器 ${name} 的 transport 不受支持：${String(transport)}` }
  }
  const server = { name, transport }
  const redacted = { env: [], headers: [], urlParams: [], urlUserinfo: false, dynamic: [] }
  const credentialRefs = new Set()
  if (raw.oauth !== undefined) warnings.push(`服务器 ${name} 的 OAuth 配置不会复制，目标设备需要重新授权`)
  for (const field of ['command', 'cwd']) {
    if (raw[field] === undefined || raw[field] === null) continue
    if (typeof raw[field] !== 'string') {
      redacted.dynamic.push(field)
      warnings.push(`服务器 ${name} 的 ${field} 不是字符串，已跳过`)
      continue
    }
    server[field] = raw[field]
  }
  if (raw.args !== undefined && raw.args !== null) {
    if (!Array.isArray(raw.args) || raw.args.some(item => typeof item !== 'string')) {
      redacted.dynamic.push('args')
      warnings.push(`服务器 ${name} 的 args 含非字符串项，已跳过`)
    } else {
      server.args = raw.args
    }
  }
  if (raw.url !== undefined && raw.url !== null) {
    const url = sanitizeUrl(raw.url)
    server.url = url.value
    redacted.urlParams = url.redactedParams
    redacted.urlUserinfo = url.redactedUserinfo
    if (url.warning) warnings.push(`服务器 ${name}：${url.warning}`)
  }
  if (raw.env !== undefined && raw.env !== null) {
    const env = sanitizeRecord(raw.env)
    server.env = env.values
    redacted.env = env.redactedKeys
    for (const ref of env.credentialRefs) credentialRefs.add(ref)
  }
  if (raw.headers !== undefined && raw.headers !== null) {
    const headers = sanitizeRecord(raw.headers)
    server.headers = headers.values
    redacted.headers = headers.redactedKeys
    for (const ref of headers.credentialRefs) credentialRefs.add(ref)
  }
  for (const field of ['toolLoading', 'startupTimeoutMs', 'toolCallTimeoutMs', 'closeTimeoutMs']) {
    if (raw[field] === undefined || raw[field] === null) continue
    if (typeof raw[field] === 'string' || typeof raw[field] === 'number') server[field] = raw[field]
    else redacted.dynamic.push(field)
  }
  if (raw.reconnect !== undefined && raw.reconnect !== null) {
    if (typeof raw.reconnect === 'object' && !Array.isArray(raw.reconnect) && !hasJsExpr(raw.reconnect)) {
      try {
        const copy = JSON.parse(JSON.stringify(raw.reconnect))
        server.reconnect = copy
      } catch {
        redacted.dynamic.push('reconnect')
      }
    } else {
      redacted.dynamic.push('reconnect')
    }
  }
  server.redacted = redacted
  server.credentialRefs = [...credentialRefs]
  return { server, warnings }
}

/** Fields that must be filled on the target device after copying. */
export function mcpNeedsFill(server) {
  const keys = []
  for (const key of server.redacted?.env ?? []) keys.push(`env ${key}`)
  for (const key of server.redacted?.headers ?? []) keys.push(`header ${key}`)
  for (const param of server.redacted?.urlParams ?? []) keys.push(`URL 参数 ${param}`)
  if (server.redacted?.urlUserinfo) keys.push('URL 中的用户名/密码')
  for (const field of server.redacted?.dynamic ?? []) keys.push(`字段 ${field}（动态表达式未复制）`)
  for (const ref of server.credentialRefs ?? []) keys.push(`凭据 ${ref}`)
  return keys
}

async function firstStreamItem(factory, timeoutMs = 5000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    for await (const item of factory(controller.signal)) {
      return item
    }
    return undefined
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

function addServer(target, warnings, raw, nameHint) {
  const result = sanitizeMcpServer(raw, nameHint)
  if (result.error) {
    warnings.push(result.error)
    return
  }
  if (target.has(result.server.name)) return
  target.set(result.server.name, result.server)
  for (const warning of result.warnings) warnings.push(warning)
}

function collectFromConfigEditor(editor, target, warnings) {
  if (!editor || typeof editor.configuration !== 'function') return
  let rows
  try { rows = editor.configuration() } catch (error) {
    warnings.push(`读取 MCP 配置失败：${error?.message ?? error}`)
    return
  }
  for (const row of rows) {
    const entry = row?.entry
    if (!entry || typeof entry.options !== 'object') continue
    const packageName = String(entry.options.name ?? '')
    const config = entry.options.config && typeof entry.options.config === 'object' ? entry.options.config : {}
    if (packageName === SERVER_ROW) {
      // Only rows the user's profile owns or overrides; bundle-provided rows are inherited.
      const userOwned = row.inserted === true || (row.override && Object.keys(row.override).length > 0)
      if (!userOwned) continue
      const effective = { ...(row.inherited ?? {}), ...(row.override ?? {}), ...config }
      addServer(target, warnings, effective, config.serverName ?? entry.options.id)
      continue
    }
    if (packageName === MANAGER) {
      const servers = config.servers
      if (servers && typeof servers === 'object' && !Array.isArray(servers)) {
        for (const [name, definition] of Object.entries(servers)) {
          if (!definition || typeof definition !== 'object') continue
          // If the profile override replaces the whole map, only override entries belong to this device's user config.
          const overrideServers = row.override && typeof row.override === 'object' ? row.override.servers : undefined
          if (overrideServers && typeof overrideServers === 'object' && Array.isArray(row.override?.servers) === false) {
            if (!(name in overrideServers)) continue
          }
          addServer(target, warnings, { ...definition, serverName: name }, name)
        }
      }
    }
    if (packageName === LEGACY_CLIENT) {
      addServer(target, warnings, config, config.serverName ?? entry.options.id)
    }
  }
}

/**
 * Collect this device's MCP server definitions (sanitized).
 */
export async function collectLocalMcpServers(ctx) {
  const servers = new Map()
  const warnings = []
  const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
  const connectors = typeof ctx.get === 'function' ? ctx.get('connectors') : undefined
  collectFromConfigEditor(editor, servers, warnings)
  if (connectors && typeof connectors.watchServers === 'function') {
    try {
      const list = await firstStreamItem(signal => connectors.watchServers(signal))
      if (list && list.available === true && Array.isArray(list.servers)) {
        for (const view of list.servers) {
          if (!view || view.inherited === true) continue
          const raw = view.raw && typeof view.raw === 'object' ? view.raw : {}
          addServer(servers, warnings, { ...raw, serverName: raw.serverName ?? view.name }, view.name)
        }
      }
    } catch (error) {
      warnings.push(`读取连接器服务器列表失败：${error?.message ?? error}`)
    }
  }
  return { servers: [...servers.values()].sort((a, b) => a.name.localeCompare(b.name)), warnings }
}

/** Build the row config for @deepseek-ai/dsh-mcp-manager/server. */
export function buildRowConfig(server) {
  const config = { serverName: server.name, transport: server.transport }
  for (const field of CONFIG_FIELDS) {
    if (field === 'transport' || field === 'serverName') continue
    const value = server[field]
    if (value === undefined) continue
    if (typeof value === 'string' && value === '') continue
    if (Array.isArray(value) && value.length === 0) continue
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue
    config[field] = value
  }
  return config
}

function findExistingMcp(editor, mcpManager, name) {
  const rowId = `mcp-server-${name}`
  let rowEntry
  if (editor && typeof editor.configuration === 'function') {
    try {
      const rows = editor.configuration()
      for (const row of rows) {
        const entry = row?.entry
        if (!entry || typeof entry.options !== 'object') continue
        if (entry.options.id === rowId) {
          rowEntry = { entry, inserted: row.inserted === true }
          break
        }
        if (entry.options.name === SERVER_ROW && entry.options.config?.serverName === name) {
          rowEntry = { entry, inserted: row.inserted === true }
          break
        }
      }
    } catch { /* fall through to mcpManager */ }
  }
  let managerHas = false
  if (mcpManager && typeof mcpManager.list === 'function') {
    try {
      const list = mcpManager.list()
      managerHas = Array.isArray(list) && list.some(item => item?.name === name)
    } catch { /* ignore */ }
  }
  return { rowEntry, managerHas }
}

/**
 * Copy one sanitized MCP server definition into this device's profile.
 */
export async function copyMcpServer({ ctx, server, overwrite = false }) {
  if (!server || typeof server !== 'object') throw new Error('MCP 服务器信息无效')
  const name = String(server.name ?? '')
  if (!SERVER_NAME.test(name)) throw new Error('MCP 服务器名称只能包含字母、数字、下划线、连字符，最长 32 个字符')
  const transport = server.transport
  if (transport !== 'stdio' && transport !== 'streamable-http') throw new Error('MCP 服务器 transport 不受支持')
  const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
  if (!editor || typeof editor.insert !== 'function') {
    throw new Error('当前 DSH 版本没有提供配置编辑器，无法写入 MCP 配置')
  }
  const mcpManager = typeof ctx.get === 'function' ? ctx.get('mcpManager') : undefined
  const { rowEntry, managerHas } = findExistingMcp(editor, mcpManager, name)
  if (rowEntry || managerHas) {
    if (!overwrite) return { status: 'conflict', name, id: `mcp-server-${name}` }
    if (!rowEntry || rowEntry.inserted !== true) {
      throw new Error(`服务器 ${name} 已存在且不是由本设备 profile 中的独立行定义，不能自动覆盖`)
    }
    if (typeof editor.remove !== 'function') throw new Error('当前 DSH 版本不能移除旧的 MCP 服务器行')
    await editor.remove(rowEntry.entry)
  }
  const rowConfig = buildRowConfig(server)
  // Validate shape before touching the profile.
  if (rowConfig.transport === 'stdio' && (typeof rowConfig.command !== 'string' || rowConfig.command === '')) {
    throw new Error('stdio 服务器缺少 command')
  }
  if (rowConfig.transport === 'streamable-http' && (typeof rowConfig.url !== 'string' || rowConfig.url === '')) {
    throw new Error('streamable-http 服务器缺少 url')
  }
  const id = `mcp-server-${name}`
  try {
    await editor.insert({ id, name: SERVER_ROW, config: rowConfig })
  } catch (error) {
    throw new Error(`写入 MCP 配置失败：${error?.message ?? error}`)
  }
  return {
    status: 'copied',
    id,
    name,
    needsFill: mcpNeedsFill(server),
    warnings: (server.redacted?.dynamic?.length ?? 0) > 0 ? ['部分动态表达式字段未复制，请手动检查'] : [],
  }
}

export { SERVER_ROW, MANAGER, LEGACY_CLIENT, SERVER_NAME, isSensitiveKey, looksSecretValue, sanitizeRecord, CONFIG_FIELDS }
