/** Cross-device mirror orchestration shared by the Web API and the DSH Go native panel. */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { deviceFile, pullMirror, publishMirror, readMirrorDevices, runGit, sessionFile } from './git.js'
import { collectLocalMcpServers, copyMcpServer, mcpNeedsFill } from './mcp.js'
import {
  exportLocalSessions, importMirroredSession, listLocalSessions, listWorkspaces,
  readDshVersion, readLocalSession,
} from './sessions.js'
import { loadSettings, recordSync, resolveDataDir, resolveDshHome, saveSettings, updateSettings } from './settings.js'
import { copySkillFromMirror, exportSkillMarkdown, isPhoneControlSkill, scanUserSkills, skillSummary, writeSkillsToMirror } from './skills.js'
import { formatRawLog, normalizeTranscript, transcriptSummary } from './transcript.js'

async function writeJson(file, value, pretty = false) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(value, null, pretty ? 2 : 0) + '\n', { mode: 0o600 })
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonical(value[key])
    }
    return out
  }
  return value
}

function sameJson(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right))
}

function sameSkillSummary(published, local) {
  if (!published || !local) return false
  for (const key of ['name', 'description', 'layout', 'source']) {
    if (String(published[key] ?? '') !== String(local[key] ?? '')) return false
  }
  if (Number(published.totalBytes ?? 0) !== Number(local.totalBytes ?? 0)) return false
  const leftFiles = Array.isArray(published.files) ? published.files : []
  const rightFiles = Array.isArray(local.files) ? local.files : []
  if (leftFiles.length !== rightFiles.length) return false
  for (let index = 0; index < leftFiles.length; index += 1) {
    const left = leftFiles[index]
    const right = rightFiles[index]
    if ((left?.path ?? '') !== (right?.path ?? '') || (left?.size ?? 0) !== (right?.size ?? 0) || (left?.mode ?? 0) !== (right?.mode ?? 0)) return false
  }
  return true
}

/** Serialize async operations so Git and settings never race. */
class Mutex {
  constructor() { this.tail = Promise.resolve() }
  run(fn) {
    const result = this.tail.then(fn, fn)
    this.tail = result.then(() => undefined, () => undefined)
    return result
  }
}

export class MirrorEngine {
  constructor(ctx, config = {}) {
    this.ctx = ctx
    this.config = config && typeof config === 'object' ? config : {}
    this.dataDir = resolveDataDir(process.env, this.config.dataDir)
    this.repoDir = path.join(this.dataDir, 'repo')
    this.settings = null
    this.mutex = new Mutex()
    this._readyPromise = null
  }

  ready() {
    this._readyPromise ??= this.init()
    return this._readyPromise
  }

  async init() {
    await mkdir(this.dataDir, { recursive: true })
    this.settings = await loadSettings(this.dataDir, this.config)
    return this
  }

  currentSettings() {
    if (!this.settings) throw new Error('引擎尚未初始化')
    return this.settings
  }

  async updateSettings(patch) {
    return await this.mutex.run(async () => {
      const result = await updateSettings(this.dataDir, this.currentSettings(), patch)
      this.settings = result.settings
      return result
    })
  }

  /** Generate the current device's namespace files. */
  async generateNamespace(namespaceDir) {
    const settings = this.currentSettings()
    const { sessions, warnings: sessionWarnings } = await exportLocalSessions(this.ctx)
    await mkdir(path.join(namespaceDir, 'sessions'), { recursive: true })
    for (const item of sessions) {
      await writeJson(path.join(namespaceDir, 'sessions', `${item.id}.json`), item.transcript)
      await writeFile(path.join(namespaceDir, 'sessions', `${item.id}.raw.jsonl`), item.rawLog, { mode: 0o600 })
    }
    const dshHome = resolveDshHome()
    const { skills, warnings: skillWarnings } = await scanUserSkills({ dshHome })
    await writeSkillsToMirror(skills, path.join(namespaceDir, 'skills'))
    const { servers, warnings: mcpWarnings } = await collectLocalMcpServers(this.ctx)
    const manifest = {
      schema: 1,
      deviceId: settings.deviceId,
      deviceName: settings.deviceName,
      platform: process.platform,
      dshVersion: await readDshVersion(),
      webUrl: settings.webUrl || '',
      updatedAt: Date.now(),
      sessions: sessions.map(item => item.summary),
      skills: skills.map(skillSummary),
      mcpServers: servers,
      warnings: [...sessionWarnings, ...skillWarnings, ...mcpWarnings],
    }
    await writeJson(path.join(namespaceDir, 'manifest.json'), manifest, true)
    return {
      counts: { sessions: sessions.length, skills: skills.length, mcpServers: servers.length },
      manifest,
      message: `mirror(${settings.deviceName}): ${sessions.length} 会话 / ${skills.length} 技能 / ${servers.length} MCP`,
    }
  }

  /** Publish this device's namespace to the configured Git remote (or the local mirror repo). */
  async publish() {
    return await this.mutex.run(async () => {
      const settings = this.currentSettings()
      let generated
      const result = await publishMirror({
        repoDir: this.repoDir,
        remote: settings.remote,
        branch: settings.branch,
        deviceId: settings.deviceId,
        deviceName: settings.deviceName,
        generate: async namespaceDir => {
          generated = await this.generateNamespace(namespaceDir)
          return { message: generated.message }
        },
      })
      this.settings = await recordSync(this.dataDir, settings, 'publish')
      return {
        pushed: result.pushed,
        commit: result.commit,
        counts: generated?.counts ?? { sessions: 0, skills: 0, mcpServers: 0 },
        warnings: generated?.manifest?.warnings ?? [],
        lastPublishAt: this.settings.lastPublishAt,
      }
    })
  }

  /** Read the current device manifest from the mirror working tree, or build an empty one. */
  async baseManifest(namespaceDir, settings) {
    let manifest = null
    try { manifest = JSON.parse(await readFile(path.join(namespaceDir, 'manifest.json'), 'utf8')) } catch { /* new namespace */ }
    const base = {
      schema: 1,
      deviceId: settings.deviceId,
      deviceName: settings.deviceName,
      platform: process.platform,
      dshVersion: await readDshVersion(),
      webUrl: settings.webUrl || '',
      updatedAt: Date.now(),
      sessions: [],
      skills: [],
      mcpServers: [],
      warnings: [],
    }
    if (manifest && typeof manifest === 'object' && manifest.deviceId === settings.deviceId) {
      return {
        ...base,
        ...manifest,
        deviceId: settings.deviceId,
        deviceName: settings.deviceName,
        webUrl: settings.webUrl || '',
        dshVersion: base.dshVersion,
      }
    }
    return base
  }

  /** Publish one item into this device's existing namespace without removing other published items. */
  async publishSingle(run) {
    return await this.mutex.run(async () => {
      const settings = this.currentSettings()
      let generated
      const result = await publishMirror({
        repoDir: this.repoDir,
        remote: settings.remote,
        branch: settings.branch,
        deviceId: settings.deviceId,
        deviceName: settings.deviceName,
        resetNamespace: false,
        generate: async namespaceDir => {
          generated = await run(namespaceDir, settings)
          return { message: generated.message }
        },
      })
      this.settings = await recordSync(this.dataDir, settings, 'publish')
      return {
        pushed: result.pushed,
        commit: result.commit,
        ...generated,
        lastPublishAt: this.settings.lastPublishAt,
      }
    })
  }

  /** Publish one local conversation to the mirror. */
  async publishSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') throw new Error('缺少会话 ID')
    return await this.publishSingle(async (namespaceDir, settings) => {
      const { header, events, inheritedEventCount } = await readLocalSession(this.ctx, sessionId)
      const transcript = normalizeTranscript({ header, events })
      if (transcript.userMessageCount === 0) throw new Error('空白会话没有可发布的对话内容')
      let localUpdatedAt = 0
      try {
        const local = await listLocalSessions(this.ctx)
        localUpdatedAt = local.sessions.find(item => item.id === sessionId)?.updatedAt ?? 0
      } catch { /* best effort */ }
      await writeJson(path.join(namespaceDir, 'sessions', `${sessionId}.json`), transcript)
      await writeFile(path.join(namespaceDir, 'sessions', `${sessionId}.raw.jsonl`), formatRawLog(header, events), { mode: 0o600 })
      const manifest = await this.baseManifest(namespaceDir, settings)
      const summary = {
        ...transcriptSummary(transcript),
        ...(localUpdatedAt > 0 ? { updatedAt: Math.max(transcript.updatedAt, localUpdatedAt) } : {}),
        ...(typeof inheritedEventCount === 'number' && inheritedEventCount > 0 ? { inheritedEventCount } : {}),
      }
      manifest.sessions = [summary, ...manifest.sessions.filter(item => item.id !== sessionId)]
        .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      manifest.updatedAt = Date.now()
      await writeJson(path.join(namespaceDir, 'manifest.json'), manifest, true)
      return { kind: 'session', sessionId, title: transcript.title, message: `mirror(${settings.deviceName}): 发布会话 ${transcript.title}` }
    })
  }

  /** Publish one local user-level skill to the mirror. */
  async publishSkill(name) {
    if (typeof name !== 'string' || name === '') throw new Error('缺少技能名称')
    return await this.publishSingle(async (namespaceDir, settings) => {
      const { skills } = await scanUserSkills({ dshHome: resolveDshHome() })
      const skill = skills.find(item => item.name === name)
      if (!skill) throw new Error(`本机没有技能 ${name}`)
      await writeSkillsToMirror([skill], path.join(namespaceDir, 'skills'))
      const manifest = await this.baseManifest(namespaceDir, settings)
      manifest.skills = [...manifest.skills.filter(item => item.name !== name), skillSummary(skill)]
        .sort((a, b) => a.name.localeCompare(b.name))
      manifest.updatedAt = Date.now()
      await writeJson(path.join(namespaceDir, 'manifest.json'), manifest, true)
      return { kind: 'skill', name, message: `mirror(${settings.deviceName}): 发布技能 ${name}` }
    })
  }

  /** Publish one local MCP server definition (sanitized) to the mirror. */
  async publishMcp(name) {
    if (typeof name !== 'string' || name === '') throw new Error('缺少 MCP 服务器名称')
    return await this.publishSingle(async (namespaceDir, settings) => {
      const { servers } = await collectLocalMcpServers(this.ctx)
      const server = servers.find(item => item.name === name)
      if (!server) throw new Error(`本机没有 MCP 服务器 ${name}`)
      const manifest = await this.baseManifest(namespaceDir, settings)
      manifest.mcpServers = [...manifest.mcpServers.filter(item => item.name !== name), server]
        .sort((a, b) => a.name.localeCompare(b.name))
      manifest.updatedAt = Date.now()
      await writeJson(path.join(namespaceDir, 'manifest.json'), manifest, true)
      return { kind: 'mcp', name, message: `mirror(${settings.deviceName}): 发布 MCP ${name}` }
    })
  }

  /** Fetch the latest remote mirror into the isolated working tree. */
  async pull() {
    return await this.mutex.run(async () => {
      const settings = this.currentSettings()
      const result = await pullMirror({ repoDir: this.repoDir, remote: settings.remote, branch: settings.branch })
      this.settings = await recordSync(this.dataDir, settings, 'pull')
      return { commit: result.commit, lastPullAt: this.settings.lastPullAt }
    })
  }

  /** Publish local changes and then fetch everything (the primary "立即更新" action). */
  async sync() {
    return await this.mutex.run(async () => {
      const settings = this.currentSettings()
      let generated
      const result = await publishMirror({
        repoDir: this.repoDir,
        remote: settings.remote,
        branch: settings.branch,
        deviceId: settings.deviceId,
        deviceName: settings.deviceName,
        generate: async namespaceDir => {
          generated = await this.generateNamespace(namespaceDir)
          return { message: generated.message }
        },
      })
      // publishMirror already started from the remote branch before writing our namespace.
      const next = { ...settings, lastPublishAt: Date.now(), lastPullAt: Date.now() }
      await saveSettings(this.dataDir, next)
      this.settings = next
      return {
        pushed: result.pushed,
        commit: result.commit,
        counts: generated?.counts ?? { sessions: 0, skills: 0, mcpServers: 0 },
        warnings: generated?.manifest?.warnings ?? [],
        lastPublishAt: next.lastPublishAt,
        lastPullAt: next.lastPullAt,
      }
    })
  }

  async readDevicesFromRepo() {
    const { devices, warnings } = await readMirrorDevices(this.repoDir)
    return { devices, warnings }
  }

  /** Device list for the panel: live local summaries plus published remote manifests. */
  async getDevices() {
    const settings = this.currentSettings()
    const { devices, warnings } = await this.readDevicesFromRepo()
    let localSessions = []
    let localWarnings = []
    try {
      const result = await listLocalSessions(this.ctx)
      localSessions = result.sessions
      localWarnings = result.warnings
    } catch (error) {
      localWarnings = [`读取本机会话列表失败：${error?.message ?? error}`]
    }
    const selfManifest = devices.find(device => device.deviceId === settings.deviceId)
    const publishedSessions = new Map((selfManifest?.sessions ?? []).map(session => [session.id, session]))
    localSessions = localSessions.map(session => {
      const published = publishedSessions.get(session.id)
      const synced = Boolean(published && (typeof published.updatedAt !== 'number' || published.updatedAt >= session.updatedAt))
      return { ...session, published: synced }
    })
    const local = {
      schema: 1,
      deviceId: settings.deviceId,
      deviceName: settings.deviceName,
      platform: process.platform,
      dshVersion: await readDshVersion(),
      webUrl: settings.webUrl || '',
      updatedAt: selfManifest?.updatedAt ?? null,
      publishedAt: selfManifest?.updatedAt ?? null,
      isSelf: true,
      sessions: localSessions,
      skills: selfManifest?.skills ?? [],
      mcpServers: selfManifest?.mcpServers ?? [],
      warnings: localWarnings,
    }
    const others = devices
      .filter(device => device.deviceId !== settings.deviceId)
      .map(device => ({ ...device, isSelf: false }))
    return { devices: [local, ...others], warnings: [...warnings, ...localWarnings] }
  }

  /** Read one session transcript from the local host or from a published device manifest. */
  async readTranscript({ deviceId, sessionId }) {
    const settings = this.currentSettings()
    if (typeof deviceId !== 'string' || typeof sessionId !== 'string') throw new Error('缺少设备或会话 ID')
    if (deviceId === settings.deviceId) {
      const { header, events } = await readLocalSession(this.ctx, sessionId)
      return normalizeTranscript({ header, events })
    }
    const { devices } = await this.readDevicesFromRepo()
    const device = devices.find(item => item.deviceId === deviceId)
    if (!device) throw new Error('找不到该设备，请先“立即更新”')
    const file = sessionFile(this.repoDir, deviceId, sessionId, 'json')
    let transcript
    try { transcript = JSON.parse(await readFile(file, 'utf8')) } catch (error) {
      if (error?.code === 'ENOENT') throw new Error('镜像中没有这条会话，请先在有该会话的设备上发布')
      throw error
    }
    if (!transcript || typeof transcript !== 'object' || transcript.sessionId !== sessionId) {
      throw new Error('镜像中的会话文件无效')
    }
    return transcript
  }

  /** Move one mirrored conversation to a new local session. */
  async importSession({ deviceId, sessionId, workspaceId }) {
    const settings = this.currentSettings()
    if (deviceId === settings.deviceId) throw new Error('这条会话已经在本机，无需搬家')
    const { devices } = await this.readDevicesFromRepo()
    const device = devices.find(item => item.deviceId === deviceId)
    if (!device) throw new Error('找不到该设备，请先“立即更新”')
    const file = sessionFile(this.repoDir, deviceId, sessionId, 'raw.jsonl')
    const rawText = await readFile(file, 'utf8')
    const summary = (device.sessions ?? []).find(session => session.id === sessionId)
    return await importMirroredSession(this.ctx, rawText, {
      workspaceId,
      ...(typeof summary?.inheritedEventCount === 'number' ? { inheritedEventCount: summary.inheritedEventCount } : {}),
    })
  }

  /** Copy one mirrored user-level skill into this device's user skills directory. */
  async copySkill({ deviceId, name, overwrite = false }) {
    const settings = this.currentSettings()
    if (deviceId === settings.deviceId) throw new Error('这是本机技能')
    const { devices } = await this.readDevicesFromRepo()
    const device = devices.find(item => item.deviceId === deviceId)
    if (!device) throw new Error('找不到该设备，请先“立即更新”')
    const skill = (device.skills ?? []).find(item => item.name === name)
    if (!skill) throw new Error('镜像中没有这个技能')
    const mirrorSkillsDir = deviceFile(this.repoDir, deviceId, 'skills')
    if (await isPhoneControlSkill({ mirrorSkillsDir, skill })) {
      try {
        const exported = await exportSkillMarkdown({ mirrorSkillsDir, skill })
        return {
          status: 'exported',
          phoneSkill: true,
          path: exported.path,
          exportedTo: exported.path,
          fileCount: Array.isArray(skill.files) ? skill.files.length : 0,
        }
      } catch (error) {
        throw new Error(`已识别为手机操控技能，但导出到下载目录失败：${error?.message ?? error}`)
      }
    }
    const result = await copySkillFromMirror({
      mirrorSkillsDir,
      skill,
      dshHome: resolveDshHome(),
      agentsHome: path.join(homedir(), '.agents', 'skills'),
      overwrite: Boolean(overwrite),
    })
    if (result.status !== 'copied') return result
    try {
      const exported = await exportSkillMarkdown({
        mirrorSkillsDir,
        skill,
      })
      return { ...result, exportedTo: exported.path }
    } catch (error) {
      return {
        ...result,
        exportWarning: `技能已复制，但未能导出到下载目录：${error?.message ?? error}`,
      }
    }
  }

  /** Copy one mirrored MCP server config into this device's profile. */
  async copyMcp({ deviceId, name, overwrite = false }) {
    const settings = this.currentSettings()
    if (deviceId === settings.deviceId) throw new Error('这是本机的 MCP 配置')
    const { devices } = await this.readDevicesFromRepo()
    const device = devices.find(item => item.deviceId === deviceId)
    if (!device) throw new Error('找不到该设备，请先“立即更新”')
    const server = (device.mcpServers ?? []).find(item => item.name === name)
    if (!server) throw new Error('镜像中没有这个 MCP 服务器')
    const result = await copyMcpServer({ ctx: this.ctx, server, overwrite: Boolean(overwrite) })
    return { ...result, needsFill: result.needsFill ?? mcpNeedsFill(server) }
  }

  /** Current local user skills for preview. */
  async localSkills() {
    const dshHome = resolveDshHome()
    const { skills, warnings } = await scanUserSkills({ dshHome })
    const settings = this.currentSettings()
    let publishedSkills = []
    try {
      const { devices } = await this.readDevicesFromRepo()
      publishedSkills = devices.find(device => device.deviceId === settings.deviceId)?.skills ?? []
    } catch { /* no mirror yet */ }
    const publishedMap = new Map(publishedSkills.map(skill => [skill.name, skill]))
    return {
      skills: skills.map(skill => {
        const summary = skillSummary(skill)
        return { ...summary, published: sameSkillSummary(publishedMap.get(skill.name), summary) }
      }),
      warnings,
    }
  }

  /** Current local MCP servers (sanitized, redacted). */
  async localMcp() {
    const { servers, warnings } = await collectLocalMcpServers(this.ctx)
    const settings = this.currentSettings()
    let publishedServers = []
    try {
      const { devices } = await this.readDevicesFromRepo()
      publishedServers = devices.find(device => device.deviceId === settings.deviceId)?.mcpServers ?? []
    } catch { /* no mirror yet */ }
    const publishedMap = new Map(publishedServers.map(server => [server.name, server]))
    return {
      servers: servers.map(server => ({
        ...server,
        published: sameJson(publishedMap.get(server.name), server),
      })),
      warnings,
    }
  }

  /** Panel state snapshot: settings, capabilities, workspaces, devices. */
  async state() {
    const settings = this.currentSettings()
    let gitAvailable = true
    let gitVersion = ''
    try { gitVersion = (await runGit(process.cwd(), ['--version'], { timeoutMs: 5000 })).stdout.trim() } catch { gitAvailable = false }
    const { devices, warnings } = await this.getDevices()
    let workspaces = []
    try { workspaces = await listWorkspaces(this.ctx) } catch { workspaces = [] }
    return {
      settings: {
        remote: settings.remote,
        branch: settings.branch,
        deviceName: settings.deviceName,
        webUrl: settings.webUrl,
        deviceId: settings.deviceId,
        lastPublishAt: settings.lastPublishAt,
        lastPullAt: settings.lastPullAt,
      },
      capabilities: {
        git: gitAvailable,
        gitVersion,
        platform: process.platform,
        dshVersion: await readDshVersion(),
      },
      workspaces,
      devices,
      warnings,
    }
  }
}

export { resolveDshHome }
