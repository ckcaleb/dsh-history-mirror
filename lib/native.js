/** DSH Go native panel: static v1/v2 view, JSON data model, and actions over the shared API. */

const PANEL_ID = 'history-mirror'
const DETAIL_PAGE_CHARS = 3500
const MAX_ROWS = 40
const HISTORY_GROUP_PREVIEW = 8

function localeOf(capsOrLocale) {
  const raw = typeof capsOrLocale === 'string' ? capsOrLocale : (capsOrLocale?.locale ?? '')
  return String(raw).toLowerCase().startsWith('en') ? 'en' : 'zh'
}

function text(locale, zh, en) {
  return locale === 'en' ? en : zh
}

function truncate(value, max) {
  const string = String(value ?? '')
  if (string.length <= max) return string
  return string.slice(0, Math.max(0, max - 1)) + '…'
}

function jsonBytes(value) {
  try { return Buffer.byteLength(JSON.stringify(value), 'utf8') } catch { return Number.MAX_SAFE_INTEGER }
}

function row(title, subtitle, action, trailing) {
  const item = { title: truncate(title, 120) }
  if (subtitle) item.subtitle = truncate(subtitle, 180)
  if (trailing) item.trailing = truncate(trailing, 40)
  if (action && typeof action === 'object') item.action = action
  return item
}

function actionOf(id, args) {
  return { id, args: args && typeof args === 'object' ? args : {} }
}

function formatTime(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  try { return new Date(value).toLocaleString() } catch { return String(value) }
}

function chunkText(source, size = DETAIL_PAGE_CHARS) {
  const pages = []
  let rest = String(source ?? '')
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size)
    if (cut < size * 0.5) cut = size
    pages.push(rest.slice(0, cut))
    rest = rest.slice(cut)
    if (rest.startsWith('\n')) rest = rest.slice(1)
  }
  if (rest !== '' || pages.length === 0) pages.push(rest)
  return pages
}

function formatTranscript(transcript, locale) {
  const lines = []
  const en = locale === 'en'
  for (const entry of Array.isArray(transcript?.entries) ? transcript.entries : []) {
    if (entry.role === 'user') {
      const attachments = (entry.attachments ?? []).map(item => `[${item.kind === 'image' ? (en ? 'image' : '图片') : (en ? 'file' : '文件')}${item.name ? `: ${item.name}` : ''}]`).join(' ')
      lines.push(`${en ? 'You' : '你'}: ${entry.text ?? ''}${attachments ? `\n${attachments}` : ''}`.trimEnd())
    } else if (entry.role === 'assistant') {
      const parts = [`${en ? 'Assistant' : '助手'}:`]
      if (entry.reasoning) parts.push(`${en ? '[reasoning]' : '[思考]'}\n${entry.reasoning}`)
      if (entry.text) parts.push(entry.text)
      for (const call of Array.isArray(entry.toolCalls) ? entry.toolCalls : []) {
        parts.push(`${en ? 'Tool call' : '工具调用'} ${call.name || 'tool'}: ${call.arguments || ''}`)
      }
      lines.push(parts.join('\n'))
    } else if (entry.role === 'tool') {
      lines.push(`${en ? 'Tool' : '工具'}${entry.name ? ` ${entry.name}` : ''}${entry.isError ? (en ? ' (error)' : '（错误）') : ''}:\n${entry.text ?? ''}`)
    }
  }
  return lines.join('\n\n')
}

function buildView(caps = {}) {
  const locale = localeOf(caps)
  const components = Array.isArray(caps.components) ? caps.components : null
  const v2 = components ? ['codeBlock', 'form', 'accordion', 'textField'].every(name => components.includes(name)) : false
  const sections = [
    { label: text(locale, '对话', 'Conversations'), value: 'history' },
    { label: text(locale, '用户技能', 'User skills'), value: 'skills' },
    { label: text(locale, 'MCP 配置', 'MCP configs'), value: 'mcp' },
  ]
  const actionItems = [
    { label: text(locale, '立即更新', 'Update now'), icon: 'refresh', style: 'plain', action: 'pull' },
    { label: text(locale, '发布本机', 'Publish'), icon: 'share', style: 'plain', action: 'publish' },
    { label: text(locale, '返回', 'Back'), icon: 'reply', style: 'plain', action: 'back' },
    { label: text(locale, '复制内容', 'Copy'), icon: 'copy', style: 'plain', action: 'copyDetail' },
  ]
  if (!v2) {
    return {
      v: 1,
      type: 'stack',
      title: text(locale, '历史镜像', 'History mirror'),
      children: [
        { type: 'metric', label: text(locale, '本机会话', 'Local sessions'), value: { $: 'data.counts.sessions' } },
        { type: 'stack', children: { $: 'data.statusNodes' } },
        { type: 'options', id: 'section', options: sections, selected: { $: 'data.section' } },
        { type: 'list', items: { $: 'data.rows' } },
        { type: 'stack', children: { $: 'data.detailNodesV1' } },
        { type: 'actions', items: actionItems },
        { type: 'keyValue', items: { $: 'data.summary' } },
      ],
    }
  }
  return {
    v: 2,
    type: 'stack',
    title: text(locale, '历史镜像', 'History mirror'),
    style: { gap: 'M' },
    children: [
      { type: 'text', text: text(locale, '跨设备历史与配置镜像', 'Cross-device history and config mirror'), tone: 'muted' },
      {
        type: 'row',
        children: [
          { type: 'metric', label: text(locale, '设备', 'Devices'), value: { $: 'data.counts.devices' } },
          { type: 'metric', label: text(locale, '本机会话', 'Local sessions'), value: { $: 'data.counts.sessions' } },
        ],
      },
      { type: 'stack', children: { $: 'data.statusNodes' } },
      { type: 'options', id: 'section', options: sections, selected: { $: 'data.section' } },
      { type: 'list', items: { $: 'data.rows' } },
      { type: 'stack', children: { $: 'data.detailNodes' } },
      { type: 'actions', items: actionItems },
      {
        type: 'accordion',
        items: [{
          label: text(locale, '同步设置', 'Sync settings'),
          children: [{
            type: 'form',
            label: text(locale, '同步设置', 'Sync settings'),
            submit: 'saveSettings',
            submitLabel: text(locale, '保存设置', 'Save settings'),
            children: [
              {
                type: 'textField',
                label: text(locale, '同步仓库地址', 'Sync repository URL'),
                bind: 'data.form.remote',
                maxLength: 2000,
                placeholder: 'git@github.com:you/dsh-history.git',
              },
              {
                type: 'textField',
                label: text(locale, '分支', 'Branch'),
                bind: 'data.form.branch',
                maxLength: 100,
              },
              {
                type: 'textField',
                label: text(locale, '本机显示名', 'Device display name'),
                bind: 'data.form.deviceName',
                maxLength: 80,
              },
              {
                type: 'textField',
                label: text(locale, '本机 DSH 网页地址', 'This device web URL'),
                bind: 'data.form.webUrl',
                maxLength: 2000,
                placeholder: 'http://192.168.1.10:3080',
              },
              {
                type: 'text',
                text: text(locale, '请使用私有仓库；发布的会话包含完整原始日志，可能含敏感信息。MCP 密钥值不会发布。', 'Use a private repository; published conversations include full raw logs and may contain sensitive data. MCP secret values are not published.'),
                tone: 'muted',
              },
            ],
          }],
        }],
      },
    ],
  }
}

/**
 * Register the native panel inside a context that already provides `dshGo`.
 */
export function registerNative(ctx, api) {
  const panelState = {
    section: 'history',
    deviceId: null,
    sessionId: null,
    page: 0,
    conflict: null,
    busy: null,
    message: '',
    sessionFromTop: false,
    collapsedGroups: {},
  }
  const listeners = new Set()
  let snapshotCache = null
  let localSkillsCache = null
  let localMcpCache = null
  const transcriptCache = new Map()

  function invalidateRemote() {
    snapshotCache = null
    transcriptCache.clear()
  }
  function invalidateLocalSkills() { localSkillsCache = null }
  function invalidateLocalMcp() { localMcpCache = null }
  function invalidateAll() {
    invalidateRemote()
    invalidateLocalSkills()
    invalidateLocalMcp()
  }
  async function ensureSnapshot() {
    if (!snapshotCache) snapshotCache = await api.dispatch('state')
    return snapshotCache
  }
  async function ensureLocalSkills() {
    if (!localSkillsCache) localSkillsCache = await api.dispatch('localSkills')
    return localSkillsCache
  }
  async function ensureLocalMcp() {
    if (!localMcpCache) localMcpCache = await api.dispatch('localMcp')
    return localMcpCache
  }
  async function notify() {
    const current = [...listeners]
    await Promise.allSettled(current.map(push => push()))
  }

  function emptyData(locale, message) {
    const note = truncate(message, 600)
    const detailShort = truncate(note, 1500)
    return {
      section: panelState.section,
      rows: [],
      detailNodes: note ? [{ type: 'codeBlock', language: 'text', code: note }] : [],
      detailNodesV1: detailShort ? [{ type: 'text', text: detailShort }] : [],
      statusNodes: [{ type: 'text', text: note, tone: 'muted' }],
      counts: { devices: 0, sessions: 0 },
      summary: [],
      form: { remote: '', branch: 'main', deviceName: '', webUrl: '' },
    }
  }

  function fitData(data) {
    if (jsonBytes(data) <= 30000) return data
    const shrink = (rowsMax, detailMax, v1Max) => {
      const codeText = data.detailNodes?.[0]?.code ?? ''
      const shortened = truncate(codeText, detailMax)
      return {
        ...data,
        rows: data.rows.slice(0, rowsMax),
        detailNodes: shortened ? [{ type: 'codeBlock', language: 'text', code: shortened }] : [],
        detailNodesV1: shortened ? [{ type: 'text', text: truncate(shortened, v1Max) }] : [],
        statusNodes: (data.statusNodes ?? []).map(node => ({ ...node, text: truncate(node.text, 400) })),
      }
    }
    let next = shrink(24, 3000, 1000)
    if (jsonBytes(next) <= 30000) return next
    next = shrink(12, 1500, 600)
    if (jsonBytes(next) <= 30000) return next
    return {
      ...shrink(0, 500, 300),
      form: {
        remote: truncate(data.form?.remote ?? '', 500),
        branch: truncate(data.form?.branch ?? '', 100),
        deviceName: truncate(data.form?.deviceName ?? '', 80),
        webUrl: truncate(data.form?.webUrl ?? '', 500),
      },
      statusNodes: (data.statusNodes ?? []).map(node => ({ ...node, text: truncate(node.text, 200) })),
    }
  }

  function deviceName(device, locale) {
    return device?.deviceName || device?.deviceId || text(locale, '未知设备', 'Unknown device')
  }

  function groupCollapsed(key) {
    return panelState.collapsedGroups?.[key] === true
  }

  async function transcriptData(deviceId, sessionId) {
    const key = `${deviceId}:${sessionId}`
    if (!transcriptCache.has(key)) {
      transcriptCache.set(key, await api.dispatch('transcript', { deviceId, sessionId }))
    }
    return transcriptCache.get(key)
  }

  async function buildPanelData(scope, caps) {
    const locale = localeOf(caps)
    let snap
    try {
      snap = await ensureSnapshot()
    } catch (error) {
      return emptyData(locale, `${text(locale, '读取状态失败：', 'Failed to read state: ')}${error?.message ?? error}`)
    }
    const devices = Array.isArray(snap.devices) ? snap.devices : []
    const self = devices.find(device => device.isSelf === true)
    const settings = snap.settings ?? {}
    const counts = {
      devices: devices.length,
      sessions: Array.isArray(self?.sessions) ? self.sessions.length : 0,
    }
    const form = {
      remote: String(settings.remote ?? ''),
      branch: String(settings.branch ?? 'main'),
      deviceName: String(settings.deviceName ?? ''),
      webUrl: String(settings.webUrl ?? ''),
    }
    const summary = [
      [text(locale, '同步仓库', 'Repository'), truncate(settings.remote || text(locale, '未配置', 'Not set'), 180)],
      [text(locale, '分支', 'Branch'), truncate(settings.branch ?? '', 180)],
      [text(locale, '本机显示名', 'Device name'), truncate(settings.deviceName ?? '', 180)],
      [text(locale, '设备 ID', 'Device ID'), truncate(settings.deviceId ?? '', 180)],
    ]
    let status = ''
    if (panelState.busy === 'sync') status = text(locale, '正在同步…', 'Syncing…')
    else if (panelState.busy === 'pull') status = text(locale, '正在更新…', 'Updating…')
    else if (panelState.busy) status = text(locale, '正在发布…', 'Publishing…')
    else status = truncate(panelState.message, 500)
    if (status === '') status = text(locale, '就绪', 'Ready')

    let rows = []
    let detail = ''
    let currentDevice = null
    let currentSession = null

    if (panelState.section === 'skills') {
      let local = null
      try { local = await ensureLocalSkills() } catch (error) {
        detail = `${text(locale, '读取本机技能失败：', 'Failed to read local skills: ')}${error?.message ?? error}`
      }
      if (panelState.conflict?.kind === 'skill') {
        const c = panelState.conflict
        rows.push(row(
          `${text(locale, '覆盖并复制：', 'Overwrite and copy: ')}${c.name}`,
          text(locale, '会删除本机同名技能后写入', 'Removes the local skill with the same name first'),
          actionOf('overwriteSkill', { deviceId: c.deviceId, name: c.name }),
        ))
        rows.push(row(text(locale, '取消覆盖', 'Cancel overwrite'), '', actionOf('cancelConflict')))
      }
      const localSkills = local?.skills ?? []
      const localKey = 'skills:local'
      if (rows.length < MAX_ROWS) {
        rows.push(row(
          `${groupCollapsed(localKey) ? '▸' : '▾'} ${text(locale, `本机用户技能（${localSkills.length}）`, `Local skills (${localSkills.length})`)}`,
          text(locale, '点按展开/收起', 'Tap to expand/collapse'),
          actionOf('toggleGroup', { key: localKey }),
        ))
      }
      if (!groupCollapsed(localKey)) {
        for (const skill of localSkills) {
          if (rows.length >= MAX_ROWS) break
          const published = skill.published === true
          rows.push(row(
            skill.name,
            skill.description || '',
            published ? undefined : actionOf('publishSkill', { name: skill.name }),
            published ? text(locale, '已同步', 'synced') : text(locale, '发布', 'publish'),
          ))
        }
      }
      for (const device of devices) {
        if (device.isSelf) continue
        const skills = device.skills ?? []
        if (skills.length === 0) continue
        if (rows.length >= MAX_ROWS) break
        const key = `skills:${device.deviceId}`
        rows.push(row(
          `${groupCollapsed(key) ? '▸' : '▾'} ${text(locale, `来自 ${deviceName(device, locale)} 的技能（${skills.length}）`, `Skills from ${deviceName(device, locale)} (${skills.length})`)}`,
          text(locale, '点按展开/收起', 'Tap to expand/collapse'),
          actionOf('toggleGroup', { key }),
        ))
        if (groupCollapsed(key)) continue
        for (const skill of skills) {
          if (rows.length >= MAX_ROWS) break
          rows.push(row(
            skill.name,
            skill.description || '',
            actionOf('copySkill', { deviceId: device.deviceId, name: skill.name }),
            text(locale, '复制', 'copy'),
          ))
        }
      }
      detail = [
        text(locale, '用户级技能会复制到本机 ~/.dsh/skills/；同名技能需要显式覆盖。', 'User skills are copied to ~/.dsh/skills/; a skill with the same name needs an explicit overwrite.'),
        text(locale, '技能文件会原样复制，可能依赖源设备的环境。项目技能不会被搬。', 'Skill files are copied as-is and may depend on the source device environment. Project skills are not copied.'),
      ].join('\n')
    } else if (panelState.section === 'mcp') {
      let local = null
      try { local = await ensureLocalMcp() } catch (error) {
        detail = `${text(locale, '读取本机 MCP 失败：', 'Failed to read local MCP: ')}${error?.message ?? error}`
      }
      if (panelState.conflict?.kind === 'mcp') {
        const c = panelState.conflict
        rows.push(row(
          `${text(locale, '覆盖并复制：', 'Overwrite and copy: ')}${c.name}`,
          text(locale, '会删除本机同名 MCP 行后写入', 'Replaces the local MCP row with the same name'),
          actionOf('overwriteMcp', { deviceId: c.deviceId, name: c.name }),
        ))
        rows.push(row(text(locale, '取消覆盖', 'Cancel overwrite'), '', actionOf('cancelConflict')))
      }
      const localServers = local?.servers ?? []
      const localKey = 'mcp:local'
      if (rows.length < MAX_ROWS) {
        rows.push(row(
          `${groupCollapsed(localKey) ? '▸' : '▾'} ${text(locale, `本机 MCP 服务器（${localServers.length}）`, `Local MCP servers (${localServers.length})`)}`,
          text(locale, '点按展开/收起', 'Tap to expand/collapse'),
          actionOf('toggleGroup', { key: localKey }),
        ))
      }
      if (!groupCollapsed(localKey)) {
        for (const server of localServers) {
          if (rows.length >= MAX_ROWS) break
          const published = server.published === true
          rows.push(row(
            server.name,
            `${server.transport ?? ''}${server.command ? ` · ${server.command}` : ''}${server.url ? ` · ${server.url}` : ''}`,
            published ? undefined : actionOf('publishMcp', { name: server.name }),
            published ? text(locale, '已同步', 'synced') : text(locale, '发布', 'publish'),
          ))
        }
      }
      for (const device of devices) {
        if (device.isSelf) continue
        const servers = device.mcpServers ?? []
        if (servers.length === 0) continue
        if (rows.length >= MAX_ROWS) break
        const key = `mcp:${device.deviceId}`
        rows.push(row(
          `${groupCollapsed(key) ? '▸' : '▾'} ${text(locale, `来自 ${deviceName(device, locale)} 的 MCP（${servers.length}）`, `MCP from ${deviceName(device, locale)} (${servers.length})`)}`,
          text(locale, '点按展开/收起', 'Tap to expand/collapse'),
          actionOf('toggleGroup', { key }),
        ))
        if (groupCollapsed(key)) continue
        for (const server of servers) {
          if (rows.length >= MAX_ROWS) break
          const redacted = (server.redacted?.env?.length ?? 0) + (server.redacted?.headers?.length ?? 0)
            + (server.redacted?.urlParams?.length ?? 0) + (server.redacted?.urlUserinfo ? 1 : 0)
          rows.push(row(
            server.name,
            `${server.transport ?? ''}${server.command ? ` · ${server.command}` : ''}${server.url ? ` · ${server.url}` : ''}${redacted > 0 ? ` · ${text(locale, `密钥已隐藏 ${redacted} 项`, `${redacted} secrets hidden`)}` : ''}`,
            actionOf('copyMcp', { deviceId: device.deviceId, name: server.name }),
            text(locale, '复制', 'copy'),
          ))
        }
      }
      detail = text(locale, 'MCP 只复制服务器定义，写进当前 profile 的 mcp-server-<name> 行；密钥值不会发布，复制后请在本机补填。OAuth 配置不会复制，需要在目标设备重新授权。', 'MCP copy writes the server definition into a mcp-server-<name> row of this profile; secret values are not published and must be filled in locally. OAuth configs are not copied and need re-authorization on the target device.')
    } else if (panelState.deviceId && panelState.sessionId) {
      currentDevice = devices.find(device => device.deviceId === panelState.deviceId)
      if (!currentDevice) {
        panelState.deviceId = null
        panelState.sessionId = null
        panelState.page = 0
      } else {
        currentSession = { id: panelState.sessionId }
        try {
          const transcript = await transcriptData(panelState.deviceId, panelState.sessionId)
          const body = formatTranscript(transcript, locale)
          const pages = chunkText(body)
          const page = Math.min(Math.max(0, Math.floor(panelState.page || 0)), pages.length - 1)
          panelState.page = page
          const isSelf = currentDevice.isSelf === true
          const header = [
            text(locale, '标题：', 'Title: ') + truncate(transcript.title || panelState.sessionId, 120),
            text(locale, '设备：', 'Device: ') + deviceName(currentDevice, locale),
            text(locale, '目录：', 'Directory: ') + truncate(transcript.cwd || '', 200),
            text(locale, `消息：${transcript.messageCount ?? 0} · 第 ${page + 1}/${pages.length} 页`, `Messages: ${transcript.messageCount ?? 0} · page ${page + 1}/${pages.length}`),
            isSelf ? text(locale, '本机会话（可在会话列表打开）', 'Local session (open it in the session list)') : text(locale, '只读快照：不能在本机续聊；需要继续请搬家或打开源设备。', 'Read-only snapshot: cannot continue here; move it or open the source device to continue.'),
          ].join('\n')
          detail = `${header}\n\n${pages[page] ?? ''}`
          rows.push(row(text(locale, '← 返回会话列表', '← Back to sessions'), '', actionOf('backToSessions')))
          if (page > 0) rows.push(row(text(locale, '↑ 上一页', '↑ Previous page'), '', actionOf('prevPage')))
          if (page < pages.length - 1) rows.push(row(text(locale, '↓ 下一页', '↓ Next page'), '', actionOf('nextPage')))
          if (!isSelf) {
            const workspaces = Array.isArray(snap.workspaces) ? snap.workspaces : []
            for (const workspace of workspaces.slice(0, 4)) {
              rows.push(row(
                `${text(locale, '搬家到本机 → ', 'Move to this device → ')}${workspace.title || workspace.path}`,
                workspace.path,
                actionOf('importSession', { deviceId: currentDevice.deviceId, sessionId: panelState.sessionId, workspaceId: workspace.id }),
              ))
            }
            if (workspaces.length === 0) {
              rows.push(row(text(locale, '本机还没有工作区，无法搬家', 'No local workspace to move into'), ''))
            }
            if (currentDevice.webUrl) {
              rows.push(row(
                text(locale, '复制源设备地址（远程继续用）', 'Copy source device URL (for remote continue)'),
                currentDevice.webUrl,
                actionOf('copySourceUrl', { url: currentDevice.webUrl }),
              ))
            }
          }
          else {
            const localEntry = (currentDevice.sessions ?? []).find(session => session.id === panelState.sessionId)
            if (localEntry?.published === true) {
              rows.push(row(
                text(locale, '已同步', 'Synced'),
                text(locale, '此对话已发布到仓库', 'This conversation is published'),
              ))
            } else {
              rows.push(row(
                text(locale, '发布此对话到仓库', 'Publish this conversation'),
                text(locale, '只推送当前会话，不发布其他本机内容', 'Pushes only this conversation, leaving other local items alone'),
                actionOf('publishSession', { sessionId: panelState.sessionId }),
              ))
            }
          }
        } catch (error) {
          detail = `${text(locale, '读取会话失败：', 'Failed to read session: ')}${error?.message ?? error}`
          rows.push(row(text(locale, '← 返回会话列表', '← Back to sessions'), '', actionOf('backToSessions')))
        }
      }
    }

    if (panelState.section === 'history' && !currentDevice) {
      if (panelState.deviceId) {
        currentDevice = devices.find(device => device.deviceId === panelState.deviceId)
        if (currentDevice) {
          rows.push(row(text(locale, '← 返回设备列表', '← Back to devices'), '', actionOf('backToDevices')))
          for (const session of currentDevice.sessions ?? []) {
            if (rows.length >= MAX_ROWS) break
            rows.push(row(
              session.title || session.id,
              `${formatTime(session.updatedAt)}${session.messageCount ? ` · ${session.messageCount}` : ''}`,
              actionOf('openSession', { deviceId: currentDevice.deviceId, sessionId: session.id }),
            ))
          }
          detail = [
            text(locale, '设备：', 'Device: ') + deviceName(currentDevice, locale),
            text(locale, `会话数：${currentDevice.sessions?.length ?? 0}`, `Sessions: ${currentDevice.sessions?.length ?? 0}`),
            currentDevice.isSelf
              ? text(locale, '这些是本机会话。点一条可只读查看。', 'These are local sessions. Open one to view it read-only.')
              : text(locale, '点一条会话查看只读快照；在会话页可搬家或复制源设备地址。', 'Open a session to view its read-only snapshot; move it or copy the source device URL there.'),
            currentDevice.webUrl ? text(locale, '源设备地址：', 'Source URL: ') + currentDevice.webUrl : '',
          ].filter(Boolean).join('\n')
        }
      } else {
        for (const device of devices) {
          if (rows.length >= MAX_ROWS) break
          const sessions = device.sessions ?? []
          const key = `history:${device.deviceId}`
          const collapsed = groupCollapsed(key)
          rows.push(row(
            `${collapsed ? '▸' : '▾'} ${deviceName(device, locale)}${device.isSelf ? ` · ${text(locale, '本机', 'local')}` : ''} · ${text(locale, `${sessions.length} 条会话`, `${sessions.length} sessions`)}`,
            text(locale, '点按展开/收起', 'Tap to expand/collapse'),
            actionOf('toggleGroup', { key }),
          ))
          if (collapsed) continue
          const shown = sessions.slice(0, HISTORY_GROUP_PREVIEW)
          for (const session of shown) {
            if (rows.length >= MAX_ROWS) break
            rows.push(row(
              session.title || session.id,
              `${formatTime(session.updatedAt)}${session.messageCount ? ` · ${session.messageCount}` : ''}`,
              actionOf('openSession', { deviceId: device.deviceId, sessionId: session.id, fromTop: true }),
            ))
          }
          if (sessions.length > shown.length && rows.length < MAX_ROWS) {
            rows.push(row(
              text(locale, `查看全部 ${sessions.length} 条会话 →`, `Show all ${sessions.length} sessions →`),
              '',
              actionOf('openDevice', { deviceId: device.deviceId }),
            ))
          }
        }
        detail = [
          text(locale, '跨设备历史与配置镜像。', 'Cross-device history and config mirror.'),
          text(locale, '先在上方“同步设置”填写私有 Git 仓库地址并保存，再点“发布本机”或“立即更新”。', 'Fill in a private Git repository URL in Sync settings and save it, then choose Publish or Update now.'),
          text(locale, '点设备分组标题可展开/收起会话；对话只读查看，需要继续时搬家到本机（新建会话），或打开源设备。', 'Tap a device group header to expand/collapse its conversations; conversations are read-only here, continue by moving one to this device or opening the source device.'),
        ].join('\n')
      }
    }

    if (panelState.section === 'history' && panelState.deviceId && !panelState.sessionId && !rows.length) {
      detail = text(locale, '该设备没有可查看的会话。', 'This device has no conversations to show.')
    }

    const detailShort = truncate(detail, 1500)
    const data = {
      section: panelState.section,
      rows: rows.slice(0, MAX_ROWS),
      detailNodes: detail ? [{ type: 'codeBlock', language: 'text', code: truncate(detail, 7800) }] : [],
      detailNodesV1: detailShort ? [{ type: 'text', text: detailShort }] : [],
      statusNodes: status ? [{ type: 'text', text: truncate(status, 2000), tone: 'muted' }] : [],
      counts,
      summary,
      form,
    }
    return fitData(data)
  }

  function eventValue(event) {
    const value = event?.value
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
    return {}
  }
  function argOf(event, key) {
    const value = eventValue(event)
    if (value[key] !== undefined) return value[key]
    if (value.args && typeof value.args === 'object') return value.args[key]
    return undefined
  }
  function optionValue(event) {
    const value = eventValue(event)
    return value.value !== undefined ? value.value : value.selected
  }
  function toast(locale, zh, en) {
    return truncate(text(locale, zh, en), 40)
  }
  function failToast(locale, error) {
    return truncate(`${text(locale, '失败：', 'Failed: ')}${error?.message ?? error}`, 40)
  }
  function exportNote(locale, result) {
    if (result?.exportedTo) return `；${text(locale, '已导出到下载目录：', 'Exported to downloads: ')}${result.exportedTo}`
    if (result?.exportWarning) return `；${result.exportWarning}`
    return ''
  }

  async function runInBackground(kind, locale) {
    if (panelState.busy) return
    panelState.busy = kind
    panelState.message = ''
    await notify()
    try {
      const result = kind === 'publish'
        ? await api.dispatch('publish')
        : kind === 'pull'
          ? await api.dispatch('pull')
          : await api.dispatch('sync')
      const counts = result.counts ?? { sessions: 0, skills: 0, mcpServers: 0 }
      panelState.message = kind === 'publish'
        ? text(locale, `发布完成：${counts.sessions} 会话 / ${counts.skills} 技能 / ${counts.mcpServers} MCP`, `Published: ${counts.sessions} sessions / ${counts.skills} skills / ${counts.mcpServers} MCP`)
        : kind === 'pull'
          ? text(locale, '已获取最新镜像', 'Fetched the latest mirror')
          : text(locale, `同步完成：${counts.sessions} 会话 / ${counts.skills} 技能 / ${counts.mcpServers} MCP`, `Synced: ${counts.sessions} sessions / ${counts.skills} skills / ${counts.mcpServers} MCP`)
      invalidateAll()
    } catch (error) {
      panelState.message = `${text(locale, '同步失败：', 'Sync failed: ')}${error?.message ?? error}`
    } finally {
      panelState.busy = null
      await notify()
    }
  }

  async function runSinglePublish(kind, payload, label, locale) {
    if (panelState.busy) return
    panelState.busy = kind
    panelState.message = ''
    await notify()
    try {
      await api.dispatch(kind, payload)
      panelState.message = text(locale, `已发布：${label}`, `Published: ${label}`)
      invalidateAll()
    } catch (error) {
      panelState.message = `${text(locale, '发布失败：', 'Publish failed: ')}${error?.message ?? error}`
    } finally {
      panelState.busy = null
      await notify()
    }
  }

  const actions = {
    section: async (_scope, event) => {
      const value = optionValue(event)
      if (value === 'history' || value === 'skills' || value === 'mcp') {
        panelState.section = value
        panelState.page = 0
        panelState.conflict = null
      }
      await notify()
    },
    openDevice: async (_scope, event) => {
      const deviceId = argOf(event, 'deviceId')
      if (typeof deviceId !== 'string' || deviceId === '') return
      panelState.deviceId = deviceId
      panelState.sessionId = null
      panelState.sessionFromTop = false
      panelState.page = 0
      panelState.conflict = null
      await notify()
    },
    openSession: async (_scope, event) => {
      const deviceId = argOf(event, 'deviceId')
      const sessionId = argOf(event, 'sessionId')
      if (typeof deviceId !== 'string' || typeof sessionId !== 'string') return
      panelState.sessionFromTop = argOf(event, 'fromTop') === true
      panelState.deviceId = deviceId
      panelState.sessionId = sessionId
      panelState.page = 0
      panelState.conflict = null
      await notify()
    },
    backToSessions: async () => {
      if (panelState.sessionFromTop) {
        panelState.deviceId = null
        panelState.sessionFromTop = false
      }
      panelState.sessionId = null
      panelState.page = 0
      await notify()
    },
    backToDevices: async () => {
      panelState.deviceId = null
      panelState.sessionId = null
      panelState.sessionFromTop = false
      panelState.page = 0
      await notify()
    },
    prevPage: async () => {
      panelState.page = Math.max(0, panelState.page - 1)
      await notify()
    },
    nextPage: async () => {
      panelState.page = panelState.page + 1
      await notify()
    },
    back: async () => {
      if (panelState.sessionId) {
        if (panelState.sessionFromTop) { panelState.deviceId = null; panelState.sessionFromTop = false }
        panelState.sessionId = null
        panelState.page = 0
      } else if (panelState.deviceId) {
        panelState.deviceId = null
        panelState.sessionFromTop = false
        panelState.page = 0
      }
      else { panelState.section = 'history'; panelState.page = 0 }
      panelState.conflict = null
      await notify()
    },
    toggleGroup: async (_scope, event) => {
      const key = argOf(event, 'key')
      if (typeof key !== 'string' || key === '') return
      if (panelState.collapsedGroups[key]) delete panelState.collapsedGroups[key]
      else panelState.collapsedGroups[key] = true
      await notify()
    },
    cancelConflict: async () => {
      panelState.conflict = null
      await notify()
    },
    importSession: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      const deviceId = argOf(event, 'deviceId')
      const sessionId = argOf(event, 'sessionId')
      const workspaceId = argOf(event, 'workspaceId')
      try {
        const result = await api.dispatch('importSession', { deviceId, sessionId, workspaceId })
        panelState.message = text(locale, `已搬到本机：${result.newSessionId}`, `Moved to this device: ${result.newSessionId}`)
        invalidateRemote()
        await notify()
        return { toast: toast(locale, '已搬到本机', 'Moved to this device') }
      } catch (error) {
        panelState.message = `${text(locale, '搬家失败：', 'Move failed: ')}${error?.message ?? error}`
        await notify()
        return { toast: failToast(locale, error) }
      }
    },
    copySkill: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      const deviceId = argOf(event, 'deviceId')
      const name = argOf(event, 'name')
      try {
        const result = await api.dispatch('copySkill', { deviceId, name, overwrite: false })
        if (result?.status === 'conflict') {
          panelState.conflict = { kind: 'skill', deviceId, name }
          panelState.message = `${text(locale, '同名技能已存在：', 'Skill already exists: ')}${result.path ?? name}`
          await notify()
          return { toast: toast(locale, '同名技能已存在', 'Skill already exists') }
        }
        if (result?.phoneSkill) {
          panelState.conflict = null
          panelState.message = `${text(locale, '已识别为手机操控技能，仅导出到下载目录：', 'Phone-control skill detected; exported to downloads only: ')}${result.path ?? name}${text(locale, '（请在 设置→手机操控→手机技能 导入确认）', ' (import it in Settings → Phone control → Phone skills)')}`
          invalidateLocalSkills()
          await notify()
          return { toast: toast(locale, '手机技能已导出到下载', 'Phone skill exported') }
        }
        panelState.conflict = null
        panelState.message = `${text(locale, '技能已复制：', 'Skill copied: ')}${result?.path ?? name}${exportNote(locale, result)}`
        invalidateLocalSkills()
        await notify()
        return { toast: toast(locale, '技能已复制', 'Skill copied') }
      } catch (error) {
        panelState.message = `${text(locale, '复制技能失败：', 'Skill copy failed: ')}${error?.message ?? error}`
        await notify()
        return { toast: failToast(locale, error) }
      }
    },
    overwriteSkill: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      const deviceId = argOf(event, 'deviceId') ?? panelState.conflict?.deviceId
      const name = argOf(event, 'name') ?? panelState.conflict?.name
      try {
        const result = await api.dispatch('copySkill', { deviceId, name, overwrite: true })
        panelState.conflict = null
        panelState.message = `${text(locale, '技能已覆盖：', 'Skill overwritten: ')}${result?.path ?? name}${exportNote(locale, result)}`
        invalidateLocalSkills()
        await notify()
        return { toast: toast(locale, '技能已覆盖', 'Skill overwritten') }
      } catch (error) {
        panelState.message = `${text(locale, '复制技能失败：', 'Skill copy failed: ')}${error?.message ?? error}`
        await notify()
        return { toast: failToast(locale, error) }
      }
    },
    copyMcp: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      const deviceId = argOf(event, 'deviceId')
      const name = argOf(event, 'name')
      try {
        const result = await api.dispatch('copyMcp', { deviceId, name, overwrite: false })
        if (result?.status === 'conflict') {
          panelState.conflict = { kind: 'mcp', deviceId, name }
          panelState.message = `${text(locale, '同名 MCP 服务器已存在：', 'MCP server already exists: ')}${name}`
          await notify()
          return { toast: toast(locale, '同名 MCP 已存在', 'MCP already exists') }
        }
        panelState.conflict = null
        const needsFill = Array.isArray(result?.needsFill) && result.needsFill.length > 0
          ? ` · ${text(locale, '需补填：', 'Fill in: ')}${result.needsFill.join(', ')}`
          : ''
        panelState.message = `${text(locale, 'MCP 已写入：', 'MCP written: ')}${name}${needsFill}`
        invalidateLocalMcp()
        await notify()
        return { toast: toast(locale, 'MCP 配置已写入', 'MCP config written') }
      } catch (error) {
        panelState.message = `${text(locale, '复制 MCP 失败：', 'MCP copy failed: ')}${error?.message ?? error}`
        await notify()
        return { toast: failToast(locale, error) }
      }
    },
    overwriteMcp: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      const deviceId = argOf(event, 'deviceId') ?? panelState.conflict?.deviceId
      const name = argOf(event, 'name') ?? panelState.conflict?.name
      try {
        const result = await api.dispatch('copyMcp', { deviceId, name, overwrite: true })
        panelState.conflict = null
        const needsFill = Array.isArray(result?.needsFill) && result.needsFill.length > 0
          ? ` · ${text(locale, '需补填：', 'Fill in: ')}${result.needsFill.join(', ')}`
          : ''
        panelState.message = `${text(locale, 'MCP 已覆盖：', 'MCP overwritten: ')}${name}${needsFill}`
        invalidateLocalMcp()
        await notify()
        return { toast: toast(locale, 'MCP 已覆盖', 'MCP overwritten') }
      } catch (error) {
        panelState.message = `${text(locale, '复制 MCP 失败：', 'MCP copy failed: ')}${error?.message ?? error}`
        await notify()
        return { toast: failToast(locale, error) }
      }
    },
    copySourceUrl: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      const url = argOf(event, 'url')
      if (typeof url !== 'string' || url === '') return { toast: toast(locale, '没有源设备地址', 'No source URL') }
      return { copy: truncate(url, 8000), toast: toast(locale, '已复制源设备地址', 'Source URL copied') }
    },
    sync: (_scope, event) => {
      const locale = localeOf(event?.locale)
      if (panelState.busy) return { toast: toast(locale, '已有任务进行中', 'A task is already running') }
      void runInBackground('sync', locale)
      return { toast: toast(locale, '已开始同步', 'Sync started') }
    },
    pull: (_scope, event) => {
      const locale = localeOf(event?.locale)
      if (panelState.busy) return { toast: toast(locale, '已有任务进行中', 'A task is already running') }
      void runInBackground('pull', locale)
      return { toast: toast(locale, '已开始更新', 'Update started') }
    },
    publish: (_scope, event) => {
      const locale = localeOf(event?.locale)
      if (panelState.busy) return { toast: toast(locale, '已有任务进行中', 'A task is already running') }
      void runInBackground('publish', locale)
      return { toast: toast(locale, '已开始发布', 'Publish started') }
    },
    publishSession: (_scope, event) => {
      const locale = localeOf(event?.locale)
      const sessionId = argOf(event, 'sessionId')
      if (panelState.busy) return { toast: toast(locale, '已有任务进行中', 'A task is already running') }
      if (typeof sessionId !== 'string' || sessionId === '') return { toast: toast(locale, '缺少会话', 'Missing session') }
      void runSinglePublish('publishSession', { sessionId }, text(locale, '此对话', 'conversation'), locale)
      return { toast: toast(locale, '已开始发布', 'Publish started') }
    },
    publishSkill: (_scope, event) => {
      const locale = localeOf(event?.locale)
      const name = argOf(event, 'name')
      if (panelState.busy) return { toast: toast(locale, '已有任务进行中', 'A task is already running') }
      if (typeof name !== 'string' || name === '') return { toast: toast(locale, '缺少技能', 'Missing skill') }
      void runSinglePublish('publishSkill', { name }, text(locale, `技能 ${name}`, `skill ${name}`), locale)
      return { toast: toast(locale, '已开始发布', 'Publish started') }
    },
    publishMcp: (_scope, event) => {
      const locale = localeOf(event?.locale)
      const name = argOf(event, 'name')
      if (panelState.busy) return { toast: toast(locale, '已有任务进行中', 'A task is already running') }
      if (typeof name !== 'string' || name === '') return { toast: toast(locale, '缺少 MCP', 'Missing MCP') }
      void runSinglePublish('publishMcp', { name }, text(locale, `MCP ${name}`, `MCP ${name}`), locale)
      return { toast: toast(locale, '已开始发布', 'Publish started') }
    },
    copyDetail: async (scope, event) => {
      const locale = localeOf(event?.locale)
      try {
        const data = await buildPanelData(scope, { locale })
        const content = data.detailNodes?.[0]?.code ?? data.detailNodesV1?.[0]?.text ?? ''
        if (!content) return { toast: toast(locale, '没有可复制内容', 'Nothing to copy') }
        return { copy: truncate(content, 8000), toast: toast(locale, '已复制', 'Copied') }
      } catch {
        return { toast: toast(locale, '复制失败', 'Copy failed') }
      }
    },
    saveSettings: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      try {
        const snap = await ensureSnapshot()
        const settings = snap.settings ?? {}
        const values = eventValue(event).values ?? {}
        const patch = {
          remote: values['data.form.remote'] ?? settings.remote ?? '',
          branch: values['data.form.branch'] ?? settings.branch ?? 'main',
          deviceName: values['data.form.deviceName'] ?? settings.deviceName ?? '',
          webUrl: values['data.form.webUrl'] ?? settings.webUrl ?? '',
        }
        await api.dispatch('updateSettings', { patch })
        panelState.message = text(locale, '设置已保存', 'Settings saved')
        invalidateAll()
        await notify()
        return { toast: toast(locale, '设置已保存', 'Settings saved') }
      } catch (error) {
        panelState.message = `${text(locale, '保存设置失败：', 'Save settings failed: ')}${error?.message ?? error}`
        await notify()
        return { toast: failToast(locale, error) }
      }
    },
    refresh: async (_scope, event) => {
      const locale = localeOf(event?.locale)
      invalidateAll()
      await notify()
      return { toast: toast(locale, '已刷新', 'Refreshed') }
    },
  }

  ctx.dshGo.panel(PANEL_ID, {
    view: (_scope, caps) => buildView(caps),
    data: (scope, emit, caps) => {
      let active = true
      const push = async () => {
        let data
        try {
          data = await buildPanelData(scope, caps)
        } catch (error) {
          data = emptyData(localeOf(caps), `${text(localeOf(caps), '面板出错：', 'Panel error: ')}${error?.message ?? error}`)
        }
        if (active) {
          try { emit(data) } catch { /* ignore invalid emit; next push replaces */ }
        }
      }
      listeners.add(push)
      void push()
      return () => {
        active = false
        listeners.delete(push)
      }
    },
    actions,
  })
}

export { buildView, PANEL_ID }
