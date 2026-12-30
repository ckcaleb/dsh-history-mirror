/** Plugin-owned settings and device identity stored under the DSH home directory. */
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir, hostname } from 'node:os'
import path from 'node:path'

/** Resolve the DSH home directory the same way the host does. */
export function resolveDshHome(env = process.env) {
  return env.DSH_HOME ? path.resolve(env.DSH_HOME) : path.join(homedir(), '.dsh')
}

/** Resolve plugin-owned data directory. */
export function resolveDataDir(env = process.env, configured) {
  if (typeof configured === 'string' && configured.trim() !== '') return path.resolve(configured.trim())
  return path.join(resolveDshHome(env), 'history-mirror')
}

/** Default device identifier, stable for the lifetime of one data directory. */
export function newDeviceId() {
  return 'device-' + randomBytes(6).toString('hex')
}

function randomSessionId() {
  return 'session-' + randomUUID()
}

/** Validate the branch name; git arguments are passed without a shell but still avoid ambiguous refs. */
export function isValidBranch(branch) {
  if (typeof branch !== 'string') return false
  if (branch.length === 0 || branch.length > 100) return false
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch)) return false
  if (branch.includes('..') || branch.includes('//') || branch.endsWith('/') || branch.endsWith('.lock')) return false
  if (branch.split('/').some(part => part === '' || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))) return false
  return true
}

/** Validate a remote URL or local path used for the mirror repository. */
export function isValidRemote(remote) {
  if (typeof remote !== 'string') return false
  const value = remote.trim()
  if (value.length === 0 || value.length > 2048) return false
  if (value.startsWith('-')) return false
  if (/[\u0000-\u001f\u007f]/.test(value)) return false
  return true
}

/** Validate the optional web address of the source device for "open source device". */
export function isValidWebUrl(value) {
  if (typeof value !== 'string') return false
  if (value.length === 0) return true
  if (value.length > 2048) return false
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function cleanDeviceName(value, fallback) {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim() : ''
  if (text === '') return fallback
  return [...text].slice(0, 80).join('')
}

/** Fields a user may set from the panel or plugin config. */
const EDITABLE = ['remote', 'branch', 'deviceName', 'webUrl']

/** Build defaults from plugin config and current environment. */
export function defaultSettings(config = {}) {
  const cfg = config && typeof config === 'object' ? config : {}
  return {
    schema: 1,
    remote: typeof cfg.remote === 'string' ? cfg.remote.trim() : '',
    branch: isValidBranch(cfg.branch) ? cfg.branch : 'main',
    deviceName: cleanDeviceName(cfg.deviceName, hostname() || 'DSH device'),
    webUrl: isValidWebUrl(cfg.webUrl) ? (cfg.webUrl || '') : '',
    deviceId: newDeviceId(),
    lastPublishAt: null,
    lastPullAt: null,
  }
}

function settingsPath(dataDir) {
  return path.join(dataDir, 'settings.json')
}

/** Read settings, creating and saving defaults on first use. */
export async function loadSettings(dataDir, config = {}) {
  const defaults = defaultSettings(config)
  let raw
  try {
    raw = JSON.parse(await readFile(settingsPath(dataDir), 'utf8'))
  } catch (error) {
    if (error?.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
    raw = null
  }
  const file = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const merged = {
    ...defaults,
    ...file,
    schema: 1,
  }
  // Re-validate persisted values defensively; a corrupt file must not break the host.
  merged.remote = isValidRemote(merged.remote) ? String(merged.remote).trim() : ''
  merged.branch = isValidBranch(merged.branch) ? merged.branch : defaults.branch
  merged.deviceName = cleanDeviceName(merged.deviceName, defaults.deviceName)
  merged.webUrl = isValidWebUrl(merged.webUrl) ? String(merged.webUrl || '') : ''
  merged.deviceId = /^device-[a-f0-9-]{4,64}$/.test(String(merged.deviceId || '')) ? String(merged.deviceId) : defaults.deviceId
  merged.lastPublishAt = typeof merged.lastPublishAt === 'number' ? merged.lastPublishAt : null
  merged.lastPullAt = typeof merged.lastPullAt === 'number' ? merged.lastPullAt : null
  if (raw === null || raw.schema !== 1 || raw.deviceId !== merged.deviceId) await saveSettings(dataDir, merged)
  return merged
}

/** Write settings atomically. */
export async function saveSettings(dataDir, settings) {
  await mkdir(dataDir, { recursive: true })
  const target = settingsPath(dataDir)
  const temporary = path.join(dataDir, `.settings.${process.pid}.${randomBytes(4).toString('hex')}.tmp`)
  await writeFile(temporary, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 })
  await rename(temporary, target)
  return settings
}

/**
 * Apply a partial settings patch.
 * @returns {{settings: object, changed: string[]}}
 */
export async function updateSettings(dataDir, current, patch) {
  const next = { ...current }
  const changed = []
  if (!patch || typeof patch !== 'object') return { settings: current, changed }
  if ('remote' in patch) {
    const value = typeof patch.remote === 'string' ? patch.remote.trim() : ''
    if (value !== '' && !isValidRemote(value)) throw new Error('同步仓库地址格式无效')
    if (value !== next.remote) { next.remote = value; changed.push('remote') }
  }
  if ('branch' in patch) {
    const value = typeof patch.branch === 'string' ? patch.branch.trim() : ''
    if (!isValidBranch(value)) throw new Error('分支名无效，只能包含字母、数字、点、下划线、斜杠和连字符')
    if (value !== next.branch) { next.branch = value; changed.push('branch') }
  }
  if ('deviceName' in patch) {
    const value = cleanDeviceName(patch.deviceName, '')
    if (value === '' && typeof patch.deviceName === 'string' && patch.deviceName.trim() !== '') {
      // whitespace-only names fall through to the default below
    }
    const name = value || hostname() || 'DSH device'
    if (name !== next.deviceName) { next.deviceName = name; changed.push('deviceName') }
  }
  if ('webUrl' in patch) {
    const value = typeof patch.webUrl === 'string' ? patch.webUrl.trim() : ''
    if (!isValidWebUrl(value)) throw new Error('网页地址必须是 http:// 或 https:// 开头的地址，或留空')
    if (value !== next.webUrl) { next.webUrl = value; changed.push('webUrl') }
  }
  if (changed.length > 0) await saveSettings(dataDir, next)
  return { settings: next, changed }
}

/** Record the time of a successful publish or pull. */
export async function recordSync(dataDir, current, kind) {
  const next = { ...current }
  if (kind === 'publish') next.lastPublishAt = Date.now()
  else if (kind === 'pull') next.lastPullAt = Date.now()
  else throw new Error(`unknown sync kind: ${kind}`)
  await saveSettings(dataDir, next)
  return next
}

export { EDITABLE, randomSessionId }
