/** Local session reading, export, and import through DSH Host services. */
import { readFile, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  SESSION_FORMAT_VERSION, formatRawLog, isOrdinarySessionHeader, normalizeTranscript,
  parseRawLog, transcriptSummary, validateImportableLog,
} from './transcript.js'
import { randomSessionId, resolveDshHome } from './settings.js'

function get(ctx, name) {
  return typeof ctx?.get === 'function' ? ctx.get(name) : undefined
}

async function readDshVersion() {
  const installDir = process.env.DSH_INSTALL_DIR
  if (!installDir) return ''
  try {
    const pkg = JSON.parse(await readFile(path.join(installDir, 'package.json'), 'utf8'))
    return typeof pkg.version === 'string' ? pkg.version : ''
  } catch {
    return ''
  }
}

/**
 * List ordinary local sessions with titles.
 * @returns {Promise<{sessions: object[], warnings: string[]}>}
 */
export async function listLocalSessions(ctx, options = {}) {
  const warnings = []
  const query = get(ctx, 'sessionQuery')
  const persistence = get(ctx, 'sessionPersistence')
  let records = []
  if (query && typeof query.listSessions === 'function') {
    records = await query.listSessions(options.signal)
  } else if (persistence && typeof persistence.list === 'function') {
    const snapshots = await persistence.list({ signal: options.signal })
    records = snapshots.map(snapshot => ({ header: snapshot.header, live: false, persisted: true, formatStatus: snapshot.formatStatus }))
  } else {
    throw new Error('当前 DSH 版本没有可用的会话查询服务')
  }
  const controller = get(ctx, 'sessionController')
  let summaryMap = new Map()
  if (controller && typeof controller.list === 'function' && typeof ctx.get === 'function') {
    try {
      const controller_ = ctx.get('sessionController')
      const result = await controller_.list({}, new AbortController().signal)
      if (result && Array.isArray(result.items)) {
        for (const item of result.items) summaryMap.set(item.sessionId, item)
      }
    } catch (error) {
      warnings.push(`读取会话摘要失败：${error?.message ?? error}`)
    }
  }
  const sessions = []
  const seen = new Set()
  for (const record of records) {
    const header = record?.header
    if (!header || typeof header.id !== 'string' || seen.has(header.id)) continue
    seen.add(header.id)
    if (!isOrdinarySessionHeader(header)) continue
    if (record.formatStatus === 'migration-required') {
      warnings.push(`跳过需要格式迁移的会话 ${header.id}`)
      continue
    }
    const summary = summaryMap.get(header.id)
    if (summary?.blank === true) continue
    let title = '';
    let titleUpdatedAt = null
    if (query && typeof query.readTitle === 'function') {
      try {
        const snapshot = await query.readTitle(header.id)
        if (snapshot && typeof snapshot.title === 'string' && snapshot.title.trim() !== '') title = snapshot.title.trim()
        if (snapshot && typeof snapshot.updatedAt === 'number') titleUpdatedAt = snapshot.updatedAt
      } catch (error) {
        warnings.push(`读取会话 ${header.id} 标题失败：${error?.message ?? error}`)
      }
    }
    const createdAt = typeof header.createdAt === 'number' ? header.createdAt : 0
    sessions.push({
      id: header.id,
      title: title || '未命名会话',
      cwd: typeof header.cwd === 'string' ? header.cwd : '',
      createdAt,
      updatedAt: typeof summary?.updatedAt === 'number' ? summary.updatedAt : (titleUpdatedAt ?? createdAt),
      ...(typeof header.agentPreset === 'string' ? { agentPreset: header.agentPreset } : {}),
      live: record.live === true,
    })
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
  return { sessions, warnings }
}

/** Read one local session's header and complete events. */
export async function readLocalSession(ctx, sessionId, options = {}) {
  const query = get(ctx, 'sessionQuery')
  if (query && typeof query.readSession === 'function') {
    const snapshot = await query.readSession(sessionId, { signal: options.signal })
    return { header: snapshot.session, events: snapshot.events, inheritedEventCount: snapshot.inheritedEventCount }
  }
  const persistence = get(ctx, 'sessionPersistence')
  if (!persistence) throw new Error('当前 DSH 版本没有可用的会话持久化服务')
  const handle = await persistence.open(sessionId, 'read', { signal: options.signal })
  try {
    const result = await handle.read(undefined, undefined, { signal: options.signal })
    return { header: handle.header, events: result.events, inheritedEventCount: handle.inheritedEventCount }
  } finally {
    await handle.close()
  }
}

/** Produce normalized transcripts and raw logs for all publishable local sessions. */
export async function exportLocalSessions(ctx, options = {}) {
  const { sessions, warnings } = await listLocalSessions(ctx, options)
  const exported = []
  for (const session of sessions) {
    try {
      const { header, events, inheritedEventCount } = await readLocalSession(ctx, session.id, options)
      const transcript = normalizeTranscript({ header, events }, options)
      if (transcript.userMessageCount === 0) continue
      const rawLog = formatRawLog(header, events)
      exported.push({
        id: session.id,
        transcript,
        rawLog,
        summary: {
          ...transcriptSummary(transcript),
          ...(session.updatedAt ? { updatedAt: Math.max(transcript.updatedAt, session.updatedAt) } : {}),
          ...(typeof inheritedEventCount === 'number' && inheritedEventCount > 0 ? { inheritedEventCount } : {}),
        },
      })
    } catch (error) {
      warnings.push(`导出会话 ${session.id} 失败：${error?.message ?? error}`)
    }
  }
  exported.sort((a, b) => b.summary.updatedAt - a.summary.updatedAt)
  return { sessions: exported, warnings }
}

async function pathIsDirectory(target) {
  try {
    return (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Choose a directory that can host a new local session when no workspace is registered
 * (for example in DSH Go, whose embedded engine may have sessions but no workspace record).
 */
export async function fallbackWorkspacePath(ctx, options = {}) {
  const candidates = []
  if (typeof options.targetCwd === 'string') candidates.push(options.targetCwd)
  if (typeof options.workspacePath === 'string') candidates.push(options.workspacePath)
  const query = get(ctx, 'sessionQuery')
  if (query && typeof query.listSessions === 'function') {
    try {
      const records = await query.listSessions()
      const ordered = [...records].sort((a, b) => (b.header?.createdAt ?? 0) - (a.header?.createdAt ?? 0))
      for (const record of ordered) {
        if (typeof record.header?.cwd === 'string') candidates.push(record.header.cwd)
      }
    } catch { /* ignore */ }
  }
  candidates.push(process.cwd(), homedir())
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '' && await pathIsDirectory(candidate)) return path.resolve(candidate)
  }
  return undefined
}

/** Workspaces the user can move a conversation into. */
export async function listWorkspaces(ctx) {
  const registry = get(ctx, 'workspaceRegistry')
  const workspaces = registry && typeof registry.list === 'function' ? registry.list() : []
  if (workspaces.length > 0) {
    return workspaces.map(workspace => ({
      id: workspace.id,
      title: workspace.title ?? '',
      path: workspace.path ?? '',
    }))
  }
  const fallback = await fallbackWorkspacePath(ctx)
  if (!fallback) return []
  return [{ id: '__default__', title: path.basename(fallback) || fallback, path: fallback }]
}

async function removeStoredSession(ctx, sessionId) {
  const persistence = get(ctx, 'sessionPersistence')
  let location
  try { location = (await persistence?.stat?.(sessionId))?.location } catch { /* ignore */ }
  const dshHome = resolveDshHome()
  const sessionsRoot = path.join(dshHome, 'sessions') + path.sep
  if (location && typeof location.path === 'string' && location.path.startsWith(sessionsRoot)) {
    try { await rm(location.path, { recursive: true, force: true }) } catch { /* best effort */ }
  }
}

/**
 * Create a new local session from a mirrored raw log and attach it to a workspace.
 * The original session id is never reused, so an existing local session is never overwritten.
 */
export async function importSessionToLocal(ctx, input, options = {}) {
  const { header, events } = input
  validateImportableLog(header, events)
  const sessionData = get(ctx, 'sessionData')
  const persistence = get(ctx, 'sessionPersistence')
  if ((!sessionData || typeof sessionData.create !== 'function') && (!persistence || typeof persistence.create !== 'function')) {
    throw new Error('当前 DSH 版本没有可用的会话写入服务，无法导入会话')
  }
  const registry = get(ctx, 'workspaceRegistry')
  const workspaces = registry && typeof registry.list === 'function' ? registry.list() : []
  let workspace
  let targetCwd
  if (options.workspaceId && options.workspaceId !== '__default__') {
    workspace = workspaces.find(item => item.id === options.workspaceId)
    if (!workspace) throw new Error('目标工作区不存在')
    targetCwd = workspace.path
  } else if (workspaces.length > 0 && options.workspaceId !== '__default__') {
    workspace = workspaces[0]
    targetCwd = workspace.path
  } else {
    targetCwd = await fallbackWorkspacePath(ctx, options)
    if (!targetCwd) throw new Error('本机没有可用目录用于导入会话，请先在 DSH 中打开一个工作区')
  }
  if (!(await pathIsDirectory(targetCwd))) throw new Error(`目标工作区目录不存在：${targetCwd}`)
  let createdWorkspaceWarning
  if (!workspace && registry && typeof registry.create === 'function') {
    try {
      workspace = await registry.create(targetCwd, path.basename(targetCwd) || undefined)
    } catch (error) {
      createdWorkspaceWarning = `未能登记本机工作区，会话仍写入 ${targetCwd}：${error?.message ?? error}`
    }
  }
  if (workspace && typeof workspace.path === 'string' && workspace.path !== '') targetCwd = workspace.path

  const newId = randomSessionId()
  if (typeof persistence.stat === 'function') {
    const existing = await persistence.stat(newId).catch(() => undefined)
    if (existing) throw new Error('生成的会话 ID 冲突，请重试')
  }

  const copied = events.map(event => structuredClone(event))
  const sourceEvents = Array.isArray(input.events) ? input.events : []
  // Preset availability differs between devices (DSH Go may use presets the PC lacks).
  let presetId = typeof header.agentPreset === 'string' ? header.agentPreset : undefined
  const presets = get(ctx, 'agentPresets')
  if (presets && typeof presets.list === 'function') {
    try {
      const available = new Set((await presets.list()).map(preset => preset.id))
      if (available.size > 0) {
        let effective = presetId
        for (const event of sourceEvents) {
          if (event.type === 'agent-preset/selected' && typeof event.data?.agentPreset === 'string') {
            effective = event.data.agentPreset
          }
        }
        let chosen = effective !== undefined && available.has(effective) ? effective : undefined
        if (chosen === undefined && typeof presets.resolve === 'function') {
          try {
            const fallback = await presets.resolve()
            if (fallback?.id && available.has(fallback.id)) chosen = fallback.id
          } catch { /* fall through to any available preset */ }
        }
        if (chosen === undefined) chosen = [...available][0]
        if (chosen !== undefined) {
          const hasSelectionEvent = sourceEvents.some(event => event.type === 'agent-preset/selected')
          if (hasSelectionEvent && effective !== chosen) {
            copied.push({
              type: 'agent-preset/selected',
              seq: copied.length,
              time: Date.now(),
              data: { agentPreset: chosen },
            })
          }
          presetId = chosen
        } else {
          presetId = undefined
        }
      }
    } catch { /* keep source preset when presets cannot be enumerated */ }
  }
  // Some sessions moved their working root with workspace-root/change; append the new root.
  if (sourceEvents.some(event => event.type === 'workspace-root/change')) {
    copied.push({
      type: 'workspace-root/change',
      seq: copied.length,
      time: Date.now(),
      data: { cwd: targetCwd },
    })
  }
  const seeded = header.isSeeded === true
  const inheritedEventCount = Number.isFinite(options.inheritedEventCount)
    ? Math.max(0, Math.floor(options.inheritedEventCount))
    : 0
  const newHeader = {
    version: SESSION_FORMAT_VERSION,
    id: newId,
    createdAt: Date.now(),
    cwd: targetCwd,
    isSeeded: seeded,
    delegationDepth: 0,
    ...(presetId !== undefined ? { agentPreset: presetId } : {}),
  }

  let wrote = false
  if (sessionData && typeof sessionData.create === 'function') {
    let data
    try {
      data = await sessionData.create(newHeader, {
        seed: copied,
        ...(seeded ? { inheritedEventCount } : {}),
      })
      wrote = true
      await data.flush()
    } catch (error) {
      try { await data?.close?.() } catch { /* ignore */ }
      if (wrote) await removeStoredSession(ctx, newId)
      throw new Error(`写入本机会话失败：${error?.message ?? error}`)
    } finally {
      try { await data?.close?.() } catch { /* ignore */ }
    }
  } else {
    let handle
    try {
      handle = await persistence.create(newHeader)
      wrote = true
      if (copied.length > 0) await handle.append(copied)
      await handle.flush()
    } catch (error) {
      try { await handle?.close() } catch { /* ignore */ }
      if (wrote) await removeStoredSession(ctx, newId)
      throw new Error(`写入本机会话失败：${error?.message ?? error}`)
    }
    try { await handle.close() } catch { /* ignore */ }
  }

  // Replay validation: verify the new session opens with the current format before reporting success.
  const query = get(ctx, 'sessionQuery')
  if (query && typeof query.readSession === 'function') {
    try {
      await query.readSession(newId)
    } catch (error) {
      await removeStoredSession(ctx, newId)
      throw new Error(`导入的会话无法在当前 DSH 版本中重新读取：${error?.message ?? error}`)
    }
  }

  let warning = createdWorkspaceWarning
  if (workspace && typeof workspace.attachSession === 'function') {
    try {
      await workspace.attachSession(newId)
    } catch (error) {
      warning = [warning, `会话已写入，但加入工作区失败：${error?.message ?? error}`].filter(Boolean).join('；')
    }
  } else if (!warning) {
    warning = '会话已写入，但当前环境没有可挂接的工作区记录；重启 DSH 或重新打开工作区后可在会话列表中看到'
  }

  const transcript = normalizeTranscript({ header: newHeader, events }, options)
  return {
    newSessionId: newId,
    workspaceId: workspace?.id ?? '__default__',
    workspacePath: targetCwd,
    title: transcript.title,
    messageCount: transcript.messageCount,
    ...(warning ? { warning } : {}),
  }
}

/** Import a mirrored raw JSONL log (used by the API layer and tests). */
export async function importMirroredSession(ctx, rawText, options = {}) {
  const { header, events } = parseRawLog(rawText)
  return await importSessionToLocal(ctx, { header, events }, options)
}

export { readDshVersion }
