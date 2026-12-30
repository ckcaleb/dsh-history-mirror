/** Minimal Git driver for the isolated mirror repository. */
import { spawn } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_BUFFER = 16 * 1024 * 1024
const WORK_NAME = 'DSH History Mirror'
const WORK_EMAIL = 'dsh-history-mirror@localhost'

/** Error raised for a failed git command with a readable message. */
export class GitError extends Error {
  constructor(message, details = {}) {
    super(message)
    this.name = 'GitError'
    this.code = details.code
    this.stderr = details.stderr ?? ''
    this.stdout = details.stdout ?? ''
    this.args = details.args ?? []
  }
}

function gitEnv() {
  const env = { ...process.env }
  env.GIT_TERMINAL_PROMPT = '0'
  delete env.GIT_ASKPASS
  if (env.GIT_SSH_COMMAND === undefined && env.SSH_ASKPASS === undefined) {
    env.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes -o ConnectTimeout=15'
  }
  // Keep messages stable and avoid localized diagnostics in error classification.
  env.LC_ALL = env.LC_ALL || 'C'
  return env
}

/**
 * Run one git command without a shell.
 * @param {string} cwd
 * @param {string[]} args
 * @param {{timeoutMs?: number, env?: Record<string,string|undefined>}} [options]
 * @returns {Promise<{stdout: string, stderr: string, code: number}>}
 */
export function runGit(cwd, args, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const env = { ...gitEnv(), ...(options.env ?? {}) }
  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer
    let child
    try {
      child = spawn('git', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch (error) {
      reject(new GitError(`无法执行 git：${error?.message ?? error}`, { code: error?.code, args }))
      return
    }
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      fn(value)
    }
    child.stdout?.on('data', chunk => {
      stdout += chunk.toString('utf8')
      if (stdout.length > MAX_BUFFER) {
        child.kill('SIGKILL')
        finish(reject, new GitError('git 输出超过上限', { code: 'EOUTPUT', stdout, stderr, args }))
      }
    })
    child.stderr?.on('data', chunk => {
      stderr += chunk.toString('utf8')
      if (stderr.length > MAX_BUFFER) stderr = stderr.slice(0, MAX_BUFFER)
    })
    child.on('error', error => {
      const missing = error?.code === 'ENOENT'
      finish(reject, new GitError(
        missing ? '当前环境找不到 git，请先安装 git（手机本机引擎可在终端执行 apt install git）' : `git 启动失败：${error?.message ?? error}`,
        { code: error?.code, stdout, stderr, args },
      ))
    })
    child.on('close', (code, signal) => {
      if (settled) return
      if (code === 0) {
        finish(resolve, { stdout, stderr, code: 0 })
        return
      }
      const detail = (stderr || stdout).trim().split('\n').slice(-6).join('\n')
      const message = signal === 'SIGKILL' && timerExpired
        ? `git ${args[0] ?? ''} 超时（${timeoutMs}ms）`
        : `git ${args[0] ?? ''} 失败（退出码 ${code ?? signal}）：${detail || '无错误输出'}`
      finish(reject, new GitError(message, { code: code ?? signal, stdout, stderr, args }))
    })
    let timerExpired = false
    timer = setTimeout(() => {
      timerExpired = true
      try { child.kill('SIGKILL') } catch { /* ignore */ }
    }, timeoutMs)
  })
}

async function pathExists(target) {
  try {
    const { stat } = await import('node:fs/promises')
    await stat(target)
    return true
  } catch {
    return false
  }
}

/** Ensure the mirror repository exists, its remote matches, and HEAD is on the configured branch. */
export async function ensureRepo({ repoDir, remote, branch }) {
  await mkdir(repoDir, { recursive: true })
  const gitDir = path.join(repoDir, '.git')
  const initialized = await pathExists(gitDir)
  if (!initialized) {
    await runGit(repoDir, ['init'])
    await runGit(repoDir, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`])
    if (remote) await runGit(repoDir, ['remote', 'add', 'origin', remote])
  } else if (remote) {
    const remotes = (await runGit(repoDir, ['remote'])).stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    if (!remotes.includes('origin')) {
      await runGit(repoDir, ['remote', 'add', 'origin', remote])
    } else {
      const current = (await runGit(repoDir, ['remote', 'get-url', 'origin'])).stdout.trim()
      if (current !== remote) await runGit(repoDir, ['remote', 'set-url', 'origin', remote])
    }
  }
  return repoDir
}

async function hasRef(repoDir, ref) {
  try {
    await runGit(repoDir, ['rev-parse', '--verify', '--quiet', ref])
    return true
  } catch {
    return false
  }
}

/** Fetch origin and return whether the configured branch exists on the remote. */
export async function fetchRemoteBranch(repoDir, branch) {
  await runGit(repoDir, ['fetch', 'origin', '--prune'], { timeoutMs: 180_000 })
  return await hasRef(repoDir, `refs/remotes/origin/${branch}`)
}

async function checkoutBranch(repoDir, branch, ref) {
  if (ref) await runGit(repoDir, ['checkout', '-f', '-B', branch, ref])
  else if (await hasRef(repoDir, 'HEAD')) await runGit(repoDir, ['checkout', '-f', '-B', branch])
  else await runGit(repoDir, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`])
}

/** Reflect remote state into the working tree for the configured branch. */
export async function syncWorkingTree({ repoDir, remote, branch }) {
  await ensureRepo({ repoDir, remote, branch })
  if (!remote) {
    await checkoutBranch(repoDir, branch)
    return { hasRemote: false, hasRemoteBranch: false }
  }
  await ensureRepo({ repoDir, remote, branch })
  const hasRemoteBranch = await fetchRemoteBranch(repoDir, branch)
  if (hasRemoteBranch) await checkoutBranch(repoDir, branch, `refs/remotes/origin/${branch}`)
  else await checkoutBranch(repoDir, branch)
  return { hasRemote: true, hasRemoteBranch }
}

function isNonFastForward(error) {
  if (!(error instanceof GitError)) return false
  const text = `${error.stderr}\n${error.message}`.toLowerCase()
  return text.includes('non-fast-forward') || text.includes('fetch first') || text.includes('failed to push some refs')
    || text.includes('rejected') || text.includes('cannot lock ref')
}

const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,120}$/

function assertSegment(value, label) {
  if (typeof value !== 'string' || !SAFE_SEGMENT.test(value) || value === '.' || value === '..') {
    throw new Error(`${label} 含非法字符`)
  }
  return value
}

/** Remove one device's namespace from the working tree before regenerating it. */
export async function resetDeviceNamespace(repoDir, deviceId) {
  assertSegment(deviceId, '设备 ID')
  const { rm } = await import('node:fs/promises')
  const dir = path.join(repoDir, 'devices', deviceId)
  await rm(dir, { recursive: true, force: true })
  await mkdir(path.join(dir, 'sessions'), { recursive: true })
  await mkdir(path.join(dir, 'skills'), { recursive: true })
  return dir
}

/** Ensure one device namespace directory exists without removing its contents. */
export async function ensureDeviceNamespace(repoDir, deviceId) {
  assertSegment(deviceId, '设备 ID')
  const dir = path.join(repoDir, 'devices', deviceId)
  await mkdir(path.join(dir, 'sessions'), { recursive: true })
  await mkdir(path.join(dir, 'skills'), { recursive: true })
  return dir
}

/**
 * Publish the local device namespace.
 * @param {{repoDir: string, remote: string, branch: string, deviceId: string, deviceName: string,
 *          generate: (repoDir: string) => Promise<{message?: string}> | {message?: string}}} options
 */
export async function publishMirror(options) {
  const { repoDir, remote, branch, deviceId, deviceName, generate, resetNamespace = true } = options
  if (remote && /\s/.test(remote)) throw new Error('同步仓库地址不能包含空白字符')
  let attempts = 0
  while (attempts < 3) {
    attempts += 1
    await ensureRepo({ repoDir, remote, branch })
    let hasRemoteBranch = false
    if (remote) {
      try {
        hasRemoteBranch = await fetchRemoteBranch(repoDir, branch)
      } catch (error) {
        // An empty remote is valid; some git transports report an empty repository as an error only on ref lookup.
        if (attempts === 1 && error instanceof GitError && /couldn't find remote ref|does not appear to be a git repository|repository not found/i.test(error.message)) {
          throw error
        }
        throw error
      }
    }
    if (hasRemoteBranch) await checkoutBranch(repoDir, branch, `refs/remotes/origin/${branch}`)
    else await checkoutBranch(repoDir, branch)
    const namespaceDir = resetNamespace === false
      ? await ensureDeviceNamespace(repoDir, deviceId)
      : await resetDeviceNamespace(repoDir, deviceId)
    const result = await generate(namespaceDir) ?? {}
    await runGit(repoDir, ['add', '-A'])
    const status = (await runGit(repoDir, ['status', '--porcelain'])).stdout
    const headExists = await hasRef(repoDir, 'HEAD')
    if (status.trim() !== '' || !headExists) {
      const message = result.message || `mirror(${deviceName}): update ${new Date().toISOString()}`
      await runGit(repoDir, [
        '-c', `user.name=${WORK_NAME}`,
        '-c', `user.email=${WORK_EMAIL}`,
        'commit', '--no-gpg-sign', '-m', message,
      ])
    }
    const commit = (await runGit(repoDir, ['rev-parse', 'HEAD'])).stdout.trim()
    if (!remote) return { pushed: false, commit, attempts }
    try {
      await runGit(repoDir, ['push', '-u', 'origin', `HEAD:refs/heads/${branch}`], { timeoutMs: 180_000 })
      return { pushed: true, commit, attempts }
    } catch (error) {
      if (attempts < 2 && isNonFastForward(error)) continue
      throw error
    }
  }
  throw new Error('推送多次失败')
}

/** Pull the remote branch into the working tree. */
export async function pullMirror({ repoDir, remote, branch }) {
  if (!remote) throw new Error('尚未配置同步仓库')
  if (/\s/.test(remote)) throw new Error('同步仓库地址不能包含空白字符')
  await ensureRepo({ repoDir, remote, branch })
  let hasRemoteBranch
  try {
    hasRemoteBranch = await fetchRemoteBranch(repoDir, branch)
  } catch (error) {
    if (error instanceof GitError && /couldn't find remote ref/i.test(error.message)) hasRemoteBranch = false
    else throw error
  }
  if (!hasRemoteBranch) throw new Error('远端还没有同步数据，请先在没有数据的设备上点“发布本机”')
  await checkoutBranch(repoDir, branch, `refs/remotes/origin/${branch}`)
  const commit = (await runGit(repoDir, ['rev-parse', 'HEAD'])).stdout.trim()
  return { commit }
}

/** Read and validate a mirror manifest from the working tree. */
export async function readMirrorDevices(repoDir) {
  const devices = []
  const warnings = []
  let entries
  try {
    const { readdir } = await import('node:fs/promises')
    entries = await readdir(path.join(repoDir, 'devices'), { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return { devices, warnings }
    throw error
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (!SAFE_SEGMENT.test(entry.name)) continue
    const manifestPath = path.join(repoDir, 'devices', entry.name, 'manifest.json')
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
      if (!manifest || typeof manifest !== 'object' || manifest.deviceId !== entry.name) {
        warnings.push(`设备目录 ${entry.name} 的 manifest.json 无效`)
        continue
      }
      devices.push(manifest)
    } catch (error) {
      if (error?.code !== 'ENOENT') warnings.push(`读取设备 ${entry.name} 的 manifest.json 失败：${error?.message ?? error}`)
    }
  }
  devices.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  return { devices, warnings }
}

/** Resolve one file inside a device namespace safely. */
export function deviceFile(repoDir, deviceId, ...parts) {
  assertSegment(deviceId, '设备 ID')
  return path.join(repoDir, 'devices', deviceId, ...parts)
}

/** Safe session file lookup. */
export function sessionFile(repoDir, deviceId, sessionId, suffix) {
  if (typeof sessionId !== 'string' || !SAFE_SEGMENT.test(sessionId) || sessionId === '.' || sessionId === '..') {
    throw new Error('会话 ID 含非法字符')
  }
  assertSegment(deviceId, '设备 ID')
  return path.join(repoDir, 'devices', deviceId, 'sessions', `${sessionId}.${suffix}`)
}

export { assertSegment, SAFE_SEGMENT }
