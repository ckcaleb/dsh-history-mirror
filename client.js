/**
 * Browser half of dsh-history-mirror.
 * Registers a sidebar panel icon and its main page. All operations go through
 * the Host HTTP route; the browser never touches sessions or the mirror repo.
 */
window.__ModuleLoader__.load({
  id: 'dsh-history-mirror',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const API_PATH = '/api/history-mirror'
    const NS = 'historyMirror'
    const PANEL_ID = 'history-mirror'

    const zh = {
      panel: '历史镜像',
      title: '跨设备历史镜像',
      subtitle: '通过私有 Git 仓库在设备之间共享对话、用户级技能和 MCP 配置。',
      syncNow: '立即更新',
      publishNow: '发布本机',
      back: '返回',
      refresh: '刷新',
      syncing: '正在更新…',
      publishing: '正在发布…',
      settings: '同步设置',
      hideSettings: '收起设置',
      remote: '同步仓库地址',
      remoteHint: '私有 Git 仓库地址，例如 git@github.com:you/dsh-history.git 或 https://github.com/you/dsh-history.git',
      branch: '分支',
      deviceName: '本机显示名',
      webUrl: '本机 DSH 网页地址（可选）',
      webUrlHint: '其他设备打开时可“远程继续”到本机，例如 http://192.168.1.10:3080。留空则只显示为不可远程继续。',
      save: '保存设置',
      saved: '设置已保存',
      savedThenPublish: '设置已保存。下一步：点“发布本机”建立本机镜像。',
      deviceId: '本机设备 ID',
      gitMissing: '当前环境找不到 git，无法同步。请在 DSH 终端安装 git 后重试。',
      remoteMissing: '尚未配置同步仓库。请先在“同步设置”中填写私有仓库地址。',
      privacy: '请在私有仓库中使用。发布的会话包含完整原始日志，可能含敏感信息；MCP 的密钥值不会发布，但技能文件会原样复制。',
      privacyShort: '请使用私有仓库：发布本机会话会包含完整原始日志，可能含敏感信息；MCP 密钥值不会发布。',
      publishConfirm: '将把本机会话（含完整原始日志）、用户技能和 MCP 配置发布到私有仓库 {remote}。敏感内容可能进入仓库，确定发布？',
      lastPublish: '上次发布：{time}',
      lastPull: '上次更新：{time}',
      never: '从未',
      tabHistory: '对话',
      tabSkills: '用户技能',
      tabMcp: 'MCP 配置',
      local: '本机',
      publishedAt: '已发布：{time}',
      notPublished: '尚未发布',
      sessions: '{count} 条会话',
      noSessions: '暂无会话',
      messages: '{count} 条消息',
      noMessages: '没有可显示的消息',
      noDevices: '还没有其他设备的镜像。配置同步仓库，并让其他设备发布后，点“立即更新”。',
      selectSession: '从左侧选择一条会话查看。',
      readonlyBadge: '只读快照',
      readonlyNotice: '只读快照，内容来自其他设备；这里没有输入框，不能在本机接着提问。需要继续对话时请“搬家到本机”，或打开源设备远程继续。',
      remoteOpen: '远程继续',
      migrate: '搬家到本机',
      migrateWorkspace: '搬到工作区',
      migrateHint: '会复制为新的本机会话，源设备会话保留。',
      noWorkspace: '本机没有可用工作区，请先创建或打开一个工作区',
      migrating: '正在搬家…',
      migrated: '已搬到本机，可在本机会话列表中继续（侧栏首次可能显示“未命名”，打开一次后显示标题）。',
      openSession: '打开本机会话',
      openSource: '打开源设备',
      user: '你',
      assistant: '助手',
      tool: '工具',
      thinking: '思考过程',
      toolArgs: '参数',
      toolResult: '工具结果',
      expand: '展开全文',
      collapse: '收起',
      publishSession: '发布此对话',
      publishSkill: '发布此技能',
      publishMcp: '发布此配置',
      publishShort: '发布',
      synced: '已同步',
      singlePublished: '已发布：{label}',
      zoomIn: '放大字体',
      zoomOut: '缩小字体',
      error: '错误',
      image: '图片',
      file: '文件',
      truncated: '（内容已截断）',
      skillsTitle: '用户级技能（~/.dsh/skills、~/.agents/skills）',
      skillsLocal: '本机用户技能',
      skillsOther: '来自 {device} 的镜像',
      noSkills: '没有用户技能',
      copy: '复制到本机',
      copying: '正在复制…',
      copied: '已复制到本机：{path}',
      exportedTo: '已导出到下载目录：{path}',
      phoneSkillExported: '已识别为手机操控技能，仅导出到下载目录：{path}',
      phoneSkillHint: '请在 DSH Go 的“设置 → 手机操控 → 手机技能 → 导入手机技能”中选择该文件并确认。',
      conflict: '本机已有同名技能：{path}',
      sameNameLocal: '本机已有同名项（复制时需确认覆盖）',
      overwrite: '覆盖并复制',
      skillMeta: '{layout} · {count} 个文件 · {source}',
      sourceDsh: '~/.dsh/skills',
      sourceAgents: '~/.agents/skills',
      layoutDir: '目录包',
      layoutFlat: '单文件',
      mcpTitle: 'MCP 服务器配置（当前 profile）',
      mcpLocal: '本机 MCP 服务器',
      mcpOther: '来自 {device} 的镜像',
      noMcp: '没有 MCP 服务器',
      mcpCopy: '复制配置',
      mcpCopied: '已写入 MCP 配置：{name}',
      mcpConflict: '本机已有同名 MCP 服务器：{name}',
      mcpOverwrite: '覆盖并复制',
      mcpNeedsFill: '需要在本机补填：',
      mcpRedacted: '已隐藏 {count} 项，复制后需补填',
      mcpSecretLocal: '含 {count} 项密钥（不显示）',
      mcpTransport: '传输方式：{transport}',
      mcpCommand: '命令：{command}',
      mcpUrl: '地址：{url}',
      source: '来源',
      syncDone: '同步完成：本机 {sessions} 条会话 / {skills} 个技能 / {mcp} 个 MCP 服务器',
      publishDone: '发布完成：本机 {sessions} 条会话 / {skills} 个技能 / {mcp} 个 MCP 服务器',
      pullDone: '已获取最新镜像',
      operationFailed: '操作失败：{message}',
      loading: '正在加载…',
      selectWorkspace: '选择工作区',
      sessionWorkspace: '会话目录',
      unknownDevice: '未知设备',
      copyFailed: '复制失败：{message}',
      migrateFailed: '搬家失败：{message}',
      overwriteHint: '覆盖会删除本机同名项并替换。',
      mcpOverwriteHint: '覆盖会先删除本机同名 MCP 行，写入的是脱敏配置（敏感值为空，需重新填写）。',
      updatedAt: '更新于：{time}',
      openSessionUnavailable: '当前无法跳转到会话，请在侧边栏会话列表手动打开。',
      dateLocale: 'zh-CN',
      rawLogNote: '源设备原始日志会随发布上传，用于对话搬家；只读查看使用规范化快照。',
      repoNotSet: '未配置同步仓库',
    }

    const en = {
      panel: 'History mirror',
      title: 'Cross-device history mirror',
      subtitle: 'Share conversations, user skills and MCP configs across devices through a private Git repository.',
      syncNow: 'Update now',
      publishNow: 'Publish this device',
      back: 'Back',
      refresh: 'Refresh',
      syncing: 'Updating…',
      publishing: 'Publishing…',
      settings: 'Sync settings',
      hideSettings: 'Hide settings',
      remote: 'Sync repository URL',
      remoteHint: 'Private Git repository URL, for example git@github.com:you/dsh-history.git or https://github.com/you/dsh-history.git',
      branch: 'Branch',
      deviceName: 'Device display name',
      webUrl: 'This device’s DSH web address (optional)',
      webUrlHint: 'Other devices can open this address to continue remotely, for example http://192.168.1.10:3080. Leave empty to disable remote continue.',
      save: 'Save settings',
      saved: 'Settings saved',
      savedThenPublish: 'Settings saved. Next: choose Publish this device.',
      deviceId: 'Device ID',
      gitMissing: 'git is not available in this environment. Install git in the DSH terminal and try again.',
      remoteMissing: 'No sync repository is configured. Enter a private repository URL in Sync settings.',
      privacy: 'Use a private repository. Published conversations include full raw logs and may contain sensitive data. MCP secret values are not published; skill files are copied as-is.',
      privacyShort: 'Use a private repository: publishing includes full raw logs that may contain sensitive data; MCP secret values are not published.',
      publishConfirm: 'This will publish this device’s conversations (including full raw logs), user skills and MCP configs to the private repository {remote}. Sensitive content may enter the repository. Publish now?',
      lastPublish: 'Last publish: {time}',
      lastPull: 'Last update: {time}',
      never: 'Never',
      tabHistory: 'Conversations',
      tabSkills: 'User skills',
      tabMcp: 'MCP configs',
      local: 'This device',
      publishedAt: 'Published: {time}',
      notPublished: 'Not published yet',
      sessions: '{count} sessions',
      noSessions: 'No sessions',
      messages: '{count} messages',
      noMessages: 'No messages to show',
      noDevices: 'No other device mirrors yet. Configure the sync repository, publish on another device, then choose Update now.',
      selectSession: 'Select a conversation on the left.',
      readonlyBadge: 'Read-only snapshot',
      readonlyNotice: 'Read-only snapshot from another device. There is no input box here, so you cannot continue on this device. Use Move to this device, or open the source device to continue remotely.',
      remoteOpen: 'Continue remotely',
      migrate: 'Move to this device',
      migrateWorkspace: 'Target workspace',
      migrateHint: 'Copies into a new local session; the source session stays on its device.',
      noWorkspace: 'No local workspace. Create or open a workspace first.',
      migrating: 'Moving…',
      migrated: 'Moved to this device. Continue from the local session list (the sidebar may show Untitled until the session is opened once).',
      openSession: 'Open local session',
      openSource: 'Open source device',
      user: 'You',
      assistant: 'Assistant',
      tool: 'Tool',
      thinking: 'Reasoning',
      toolArgs: 'Arguments',
      toolResult: 'Tool result',
      expand: 'Show full text',
      collapse: 'Collapse',
      publishSession: 'Publish conversation',
      publishSkill: 'Publish skill',
      publishMcp: 'Publish MCP',
      publishShort: 'Publish',
      synced: 'Synced',
      singlePublished: 'Published: {label}',
      zoomIn: 'Increase text size',
      zoomOut: 'Decrease text size',
      error: 'Error',
      image: 'Image',
      file: 'File',
      truncated: ' (truncated)',
      skillsTitle: 'User skills (~/.dsh/skills, ~/.agents/skills)',
      skillsLocal: 'Local user skills',
      skillsOther: 'Mirror from {device}',
      noSkills: 'No user skills',
      copy: 'Copy to this device',
      copying: 'Copying…',
      copied: 'Copied to this device: {path}',
      exportedTo: 'Exported to downloads: {path}',
      phoneSkillExported: 'Phone-control skill detected; exported to downloads only: {path}',
      phoneSkillHint: 'Import and confirm it in DSH Go under Settings → Phone control → Phone skills.',
      conflict: 'A skill with this name already exists: {path}',
      sameNameLocal: 'Same name exists locally (copy asks to confirm overwrite)',
      overwrite: 'Overwrite and copy',
      skillMeta: '{layout} · {count} files · {source}',
      sourceDsh: '~/.dsh/skills',
      sourceAgents: '~/.agents/skills',
      layoutDir: 'Directory',
      layoutFlat: 'Single file',
      mcpTitle: 'MCP server configs (current profile)',
      mcpLocal: 'Local MCP servers',
      mcpOther: 'Mirror from {device}',
      noMcp: 'No MCP servers',
      mcpCopy: 'Copy config',
      mcpCopied: 'MCP config written: {name}',
      mcpConflict: 'An MCP server with this name already exists: {name}',
      mcpOverwrite: 'Overwrite and copy',
      mcpNeedsFill: 'Fill in on this device:',
      mcpRedacted: 'Hidden: {count} (fill in after copy)',
      mcpSecretLocal: '{count} secret items (not shown)',
      mcpTransport: 'Transport: {transport}',
      mcpCommand: 'Command: {command}',
      mcpUrl: 'URL: {url}',
      source: 'Source',
      syncDone: 'Synced: {sessions} sessions / {skills} skills / {mcp} MCP servers on this device',
      publishDone: 'Published: {sessions} sessions / {skills} skills / {mcp} MCP servers on this device',
      pullDone: 'Fetched the latest mirror',
      operationFailed: 'Operation failed: {message}',
      loading: 'Loading…',
      selectWorkspace: 'Select a workspace',
      sessionWorkspace: 'Session directory',
      unknownDevice: 'Unknown device',
      copyFailed: 'Copy failed: {message}',
      migrateFailed: 'Move failed: {message}',
      overwriteHint: 'Overwriting deletes the local item with the same name and replaces it.',
      mcpOverwriteHint: 'Overwriting removes the local MCP row first and writes a redacted config (secret values are empty and must be filled in).',
      updatedAt: 'Updated: {time}',
      openSessionUnavailable: 'Navigation is unavailable now. Open the session from the sidebar list.',
      dateLocale: 'en-US',
      rawLogNote: 'The source device raw log is uploaded on publish for conversation migration; read-only viewing uses the normalized snapshot.',
      repoNotSet: 'No sync repository',
    }

    const CSS = `
      .hm-page { position: absolute; inset: 0; display: flex; flex-direction: column; min-height: 0;
        padding: 24px; gap: 16px; overflow: auto; color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-base); font-size: 13px; line-height: 1.5; box-sizing: border-box; }
      .hm-page *, .hm-page *::before, .hm-page *::after { box-sizing: border-box; }
      .hm-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .hm-title { margin: 0; font-size: 22px; line-height: 1.3; letter-spacing: -.02em; }
      .hm-sub { margin: 6px 0 0; color: var(--dsw-alias-label-secondary); }
      .hm-meta { margin-top: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
      .hm-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .hm-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 32px; padding: 0 12px;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-card-fill);
        color: var(--dsw-alias-label-primary); font: inherit; cursor: pointer; text-decoration: none; white-space: nowrap; }
      .hm-btn:not(.primary):not(.danger):hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
      .hm-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .hm-btn:disabled { opacity: .55; cursor: default; }
      .hm-btn.primary { border-color: var(--dsw-alias-button-primary-fill); background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
      .hm-btn.primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); border-color: var(--dsw-alias-button-primary-hover); }
      .hm-btn.danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .hm-btn.danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger); }
      .hm-btn.small { min-height: 26px; padding: 0 8px; font-size: 12px; }
      .hm-btn.link { border-color: transparent; background: transparent; padding: 0; min-height: auto; }
      .hm-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 99px;
        border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 11px; white-space: nowrap; }
      .hm-badge.primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
      .hm-badge.warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-label-primary); }
      .hm-badge.error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-primary); }
      .hm-badge.success { border-color: var(--dsw-alias-state-success-primary); color: var(--dsw-alias-label-primary); }
      .hm-banner { padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px;
        background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .hm-banner.ok { border-color: var(--dsw-alias-state-success-primary); color: var(--dsw-alias-label-primary); }
      .hm-banner.error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-primary); }
      .hm-banner.warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-label-primary); }
      .hm-card { border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; padding: 14px;
        background: var(--dsw-alias-card-fill); }
      .hm-settings { display: grid; gap: 10px; }
      .hm-field { display: grid; gap: 4px; max-width: 720px; }
      .hm-field label { font-weight: 600; }
      .hm-field input { font: inherit; min-height: 32px; padding: 5px 9px; border-radius: 8px;
        border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
      .hm-field input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .hm-hint { color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
      .hm-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .hm-tab { border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary);
        font: inherit; padding: 8px 12px; cursor: pointer; }
      .hm-tab[aria-selected="true"] { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); font-weight: 600; }
      .hm-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
      .hm-split { display: grid; grid-template-columns: minmax(240px, 320px) minmax(0, 1fr); gap: 14px; min-height: 420px; align-items: start; }
      .hm-device { border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; overflow: hidden; background: var(--dsw-alias-card-fill); margin-bottom: 10px; }
      .hm-device-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 9px 10px; background: var(--dsw-alias-card-fill-hover); }
      button.hm-device-head { width: 100%; border: 0; text-align: left; font: inherit; color: inherit; cursor: pointer; }
      button.hm-device-head:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
      .hm-chevron { flex: none; width: 10px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1; }
      .hm-device-name { font-weight: 600; }
      .hm-session-row { display: flex; align-items: stretch; border-top: 1px solid var(--dsw-alias-border-l1); }
      .hm-session { display: block; width: 100%; text-align: left; border: 0;
        background: transparent; color: inherit; font: inherit; padding: 8px 10px; cursor: pointer; }
      .hm-session-row .hm-session { flex: 1 1 auto; min-width: 0; }
      .hm-session-publish { flex: none; align-self: center; margin: 0 8px; }
      .hm-session:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .hm-session[aria-current="true"] { background: var(--dsw-alias-card-fill-hover); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
      .hm-session:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
      .hm-session-title { display: block; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .hm-session-meta { display: block; color: var(--dsw-alias-label-secondary); font-size: 11px; margin-top: 2px; }
      .hm-reader { border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-card-fill);
        min-height: 420px; max-height: 72vh; overflow: auto; }
      .hm-reader-head { position: sticky; top: 0; z-index: 1; padding: 10px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1);
        background: var(--dsw-alias-card-fill); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
      .hm-reader-title { font-weight: 600; overflow-wrap: anywhere; }
      .hm-reader-body { padding: 12px 14px; display: grid; gap: 12px; }
      .hm-msg { border-left: 2px solid var(--dsw-alias-border-l2); padding-left: 10px; overflow-wrap: anywhere; }
      .hm-msg.user { border-left-color: var(--dsw-alias-brand-primary); }
      .hm-msg.assistant { border-left-color: var(--dsw-alias-state-success-primary); }
      .hm-msg.tool { border-left-color: var(--dsw-alias-border-l2); }
      .hm-msg.error { border-left-color: var(--dsw-alias-state-error-primary); }
      .hm-msg-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin-bottom: 4px; }
      .hm-role { font-weight: 600; }
      .hm-time { color: var(--dsw-alias-label-secondary); font-size: 11px; }
      .hm-text { white-space: pre-wrap; word-break: break-word; }
      .hm-text-fold { cursor: pointer; }
      .hm-text-toggle { border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit;
        font-size: 12px; padding: 2px 0 0; cursor: pointer; }
      .hm-text-toggle:hover { color: var(--dsw-alias-label-primary); }
      .hm-text-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .hm-pre { margin: 6px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-base);
        border: 1px solid var(--dsw-alias-border-l1); overflow: auto; max-height: 260px; font-size: 12px; }
      .hm-details { margin-top: 6px; }
      .hm-details summary { cursor: pointer; color: var(--dsw-alias-label-secondary); }
      .hm-attachment { display: inline-flex; margin: 4px 6px 0 0; }
      .hm-list { display: grid; gap: 8px; }
      .hm-row { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; padding: 10px 12px; background: var(--dsw-alias-card-fill); }
      .hm-row-main { min-width: 0; flex: 1 1 240px; display: grid; gap: 2px; }
      .hm-row-main > .hm-badge, .hm-row-main > .hm-hint { justify-self: start; }
      .hm-row-title { font-weight: 600; overflow-wrap: anywhere; }
      .hm-row-sub { color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
      .hm-row-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .hm-group-title { margin: 14px 0 6px; font-size: 13px; font-weight: 600; }
      .hm-group-toggle { display: flex; align-items: center; gap: 6px; width: 100%; border: 0; background: transparent;
        color: inherit; font: inherit; margin: 14px 0 6px; padding: 0; font-size: 13px; font-weight: 600;
        cursor: pointer; text-align: left; }
      .hm-group-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .hm-empty { color: var(--dsw-alias-label-secondary); padding: 16px; }
      .hm-inline { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .hm-select { font: inherit; min-height: 30px; padding: 2px 6px; border-radius: 7px;
        border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
        max-width: 100%; }
      @media (max-width: 860px) {
        .hm-page { position: static; padding: 14px; }
        .hm-split { grid-template-columns: 1fr; }
        .hm-reader { max-height: none; }
      }
    `

    async function call(action, payload) {
      let response
      try {
        response = await fetch(API_PATH, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action, payload: payload ?? {} }),
        })
      } catch (error) {
        throw new Error(error?.message ?? String(error))
      }
      let data
      try { data = await response.json() } catch { throw new Error(`HTTP ${response.status}`) }
      if (!response.ok) throw new Error(data?.error?.message ?? `HTTP ${response.status}`)
      if (!data || data.ok !== true) throw new Error(data?.error?.message ?? '操作失败')
      return data.data
    }

    function formatTime(value, locale) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
      try { return new Date(value).toLocaleString(locale || undefined) } catch { return String(value) }
    }

    function deviceLabel(device, t) {
      return device.deviceName || device.deviceId || t('unknownDevice')
    }

    function Attachments({ items, t }) {
      if (!Array.isArray(items) || items.length === 0) return null
      return h('div', { className: 'hm-inline' }, items.map((item, index) => h('span', {
        key: index, className: 'hm-badge',
      }, item.kind === 'image' ? `${t('image')}${item.name ? `: ${item.name}` : ''}` : `${t('file')}${item.name ? `: ${item.name}` : ''}`)))
    }

    function CollapsibleText({ text, t }) {
      const [open, setOpen] = useState(false)
      const value = String(text ?? '')
      const maxChars = 520
      const lineCount = value.split(/\r?\n/).length
      if (value.length <= maxChars && lineCount <= 12) {
        return h('div', { className: 'hm-text' }, value)
      }
      const preview = value.length > maxChars
        ? `${value.slice(0, maxChars).replace(/\s+$/, '')}…`
        : value.split(/\r?\n/).slice(0, 12).join('\n') + '\n…'
      return h('div', { className: 'hm-collapsible' }, [
        h('div', {
          key: 'text',
          className: `hm-text${open ? '' : ' hm-text-fold'}`,
          onClick: open ? undefined : () => setOpen(true),
        }, open ? value : preview),
        h('button', {
          key: 'toggle', type: 'button', className: 'hm-text-toggle',
          'aria-expanded': open,
          onClick: () => setOpen(value => !value),
        }, open ? t('collapse') : t('expand')),
      ])
    }

    function MessageEntry({ entry, t, locale }) {
      const time = formatTime(entry.time, locale)
      const head = (role, extra) => h('div', { className: 'hm-msg-head' }, [
        h('span', { key: 'role', className: 'hm-role' }, role),
        extra ? h('span', { key: 'extra', className: 'hm-badge' }, extra) : null,
        time ? h('span', { key: 'time', className: 'hm-time' }, time) : null,
      ])
      if (entry.role === 'user') {
        return h('div', { className: 'hm-msg user' }, [
          head(t('user')),
          entry.text ? h(CollapsibleText, { key: 'text', text: entry.text, t }) : null,
          h(Attachments, { key: 'attachments', items: entry.attachments, t }),
        ])
      }
      if (entry.role === 'assistant') {
        const toolCalls = Array.isArray(entry.toolCalls) ? entry.toolCalls : []
        return h('div', { className: 'hm-msg assistant' }, [
          head(t('assistant'), entry.interrupted ? t('error') : undefined),
          entry.reasoning ? h('details', { key: 'reasoning', className: 'hm-details' }, [
            h('summary', { key: 'summary' }, t('thinking')),
            h('pre', { key: 'body', className: 'hm-pre' }, entry.reasoning),
          ]) : null,
          entry.text ? h(CollapsibleText, { key: 'text', text: entry.text, t }) : null,
          toolCalls.map((call, index) => h('details', { key: `tool-${index}`, className: 'hm-details' }, [
            h('summary', { key: 'summary' }, `${t('tool')}: ${call.name || 'tool'}`),
            h('pre', { key: 'args', className: 'hm-pre' }, `${t('toolArgs')}\n${call.arguments || ''}`),
          ])),
          h(Attachments, { key: 'attachments', items: entry.attachments, t }),
        ])
      }
      if (entry.role === 'tool') {
        return h('div', { className: `hm-msg tool${entry.isError ? ' error' : ''}` }, [
          head(`${t('tool')}${entry.name ? ` · ${entry.name}` : ''}`, entry.isError ? t('error') : undefined),
          h('details', { key: 'result', className: 'hm-details' }, [
            h('summary', { key: 'summary' }, t('toolResult')),
            h('pre', { key: 'body', className: 'hm-pre' }, entry.text || ''),
          ]),
          h(Attachments, { key: 'attachments', items: entry.attachments, t }),
        ])
      }
      return null
    }

    function TranscriptReader({
      t, locale, transcript, device, devices, loading, error, workspaceId, setWorkspaceId,
      workspaces, onMigrate, migrating, onOpenSession, lastImport, canOpenSession, onPublishSession,
      fontScale, onZoomIn, onZoomOut,
    }) {
      if (loading) return h('div', { className: 'hm-reader' }, h('div', { className: 'hm-empty' }, t('loading')))
      if (error) return h('div', { className: 'hm-reader' }, h('div', { className: 'hm-empty' }, error))
      if (!transcript) return h('div', { className: 'hm-reader' }, h('div', { className: 'hm-empty' }, t('selectSession')))
      const isSelf = device?.isSelf === true
      const localEntry = isSelf ? (device?.sessions ?? []).find(item => item.id === transcript.sessionId) : null
      const synced = localEntry?.published === true
      const entries = Array.isArray(transcript.entries) ? transcript.entries : []
      return h('div', { className: 'hm-reader', style: { fontSize: `${Math.round(13 * (fontScale ?? 1))}px` } }, [
        h('div', { key: 'head', className: 'hm-reader-head' }, [
          h('div', { key: 'title-wrap' }, [
            h('div', { key: 'title', className: 'hm-reader-title' }, transcript.title || ''),
            h('div', { key: 'meta', className: 'hm-meta' }, [
              device ? deviceLabel(device, t) : '',
              transcript.cwd ? ` · ${transcript.cwd}` : '',
              transcript.messageCount ? ` · ${t('messages', { count: transcript.messageCount })}` : '',
            ].join('')),
          ]),
          h('div', { key: 'actions', className: 'hm-row-actions' }, [
            h('span', { key: 'badge', className: 'hm-badge primary' }, isSelf ? t('local') : t('readonlyBadge')),
            isSelf && onOpenSession ? h('button', {
              key: 'open', type: 'button', className: 'hm-btn small',
              disabled: canOpenSession === false,
              title: canOpenSession === false ? t('openSessionUnavailable') : undefined,
              onClick: () => onOpenSession(transcript.sessionId),
            }, t('openSession')) : null,
            isSelf && onPublishSession ? h('button', {
              key: 'publish-session', type: 'button', className: 'hm-btn small',
              disabled: synced,
              onClick: () => onPublishSession(transcript.sessionId, transcript.title || transcript.sessionId),
            }, synced ? t('synced') : t('publishSession')) : null,
            h('button', {
              key: 'zoom-out', type: 'button', className: 'hm-btn small',
              title: t('zoomOut'), 'aria-label': t('zoomOut'),
              disabled: (fontScale ?? 1) <= 0.8,
              onClick: () => onZoomOut?.(),
            }, 'A−'),
            h('button', {
              key: 'zoom-in', type: 'button', className: 'hm-btn small',
              title: t('zoomIn'), 'aria-label': t('zoomIn'),
              disabled: (fontScale ?? 1) >= 1.5,
              onClick: () => onZoomIn?.(),
            }, 'A+'),
            !isSelf && device?.webUrl ? h('a', {
              key: 'remote', className: 'hm-btn small', href: device.webUrl, target: '_blank', rel: 'noreferrer',
            }, t('remoteOpen')) : null,
          ]),
        ]),
        !isSelf ? h('div', { key: 'notice', style: { padding: '10px 14px 0' } }, [
          h('div', { className: 'hm-banner' }, t('readonlyNotice')),
        ]) : null,
        !isSelf ? h('div', { key: 'migrate', style: { padding: '10px 14px 0' } }, [
          h('div', { key: 'row', className: 'hm-inline' }, [
            workspaces.length > 0 ? h('label', { key: 'label', className: 'hm-hint', htmlFor: 'hm-workspace' }, t('migrateWorkspace')) : null,
            workspaces.length > 0 ? h('select', {
              key: 'ws', id: 'hm-workspace', className: 'hm-select', value: workspaceId,
              onChange: event => setWorkspaceId(event.target.value),
            }, workspaces.map(ws => h('option', { key: ws.id, value: ws.id, title: ws.path }, ws.title || ws.path))) : h('span', { key: 'nows', className: 'hm-hint' }, t('noWorkspace')),
            h('button', {
              key: 'go', type: 'button', className: 'hm-btn primary',
              disabled: migrating || workspaces.length === 0 || !workspaceId,
              onClick: () => onMigrate(device.deviceId, transcript.sessionId),
            }, migrating ? t('migrating') : t('migrate')),
          ]),
          h('div', { key: 'hint', className: 'hm-hint', style: { marginTop: 4 } }, t('migrateHint')),
        ]) : null,
        lastImport ? h('div', { key: 'imported', style: { padding: '10px 14px 0' } }, h('div', { className: 'hm-inline' }, [
          h('span', { key: 'msg', style: { fontWeight: 600 } }, t('migrated')),
          h('button', {
            key: 'open', type: 'button', className: 'hm-btn small',
            disabled: canOpenSession === false,
            title: canOpenSession === false ? t('openSessionUnavailable') : undefined,
            onClick: () => onOpenSession(lastImport.newSessionId),
          }, t('openSession')),
        ])) : null,
        h('div', { key: 'body', className: 'hm-reader-body' },
          entries.length === 0
            ? h('div', { className: 'hm-empty' }, t('noMessages'))
            : entries.map((entry, index) => h(MessageEntry, { key: index, entry, t, locale }))),
      ])
    }

    function HistoryMirrorPage({ t, openSession, canOpenSession, onBack, canGoBack }) {
      const [state, setState] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState(null)
      const [busy, setBusy] = useState('')
      const [tab, setTab] = useState('history')
      const [showSettings, setShowSettings] = useState(false)
      const [form, setForm] = useState({ remote: '', branch: 'main', deviceName: '', webUrl: '' })
      const [selectedSession, setSelectedSession] = useState(null)
      const [transcript, setTranscript] = useState(null)
      const [transcriptError, setTranscriptError] = useState('')
      const [transcriptLoading, setTranscriptLoading] = useState(false)
      const [workspaceId, setWorkspaceId] = useState('')
      const [migrating, setMigrating] = useState(false)
      const [localSkills, setLocalSkills] = useState(null)
      const [localMcp, setLocalMcp] = useState(null)
      const [localError, setLocalError] = useState('')
      const [localLoading, setLocalLoading] = useState(false)
      const [copying, setCopying] = useState('')
      const [conflict, setConflict] = useState(null)
      const [lastImport, setLastImport] = useState(null)
      const [fontScale, setFontScale] = useState(1)
      const [collapsedGroups, setCollapsedGroups] = useState(() => new Set())
      const transcriptRequest = useRef(0)
      const locale = t('dateLocale')

      const reload = useCallback(async () => {
        try {
          const next = await call('state')
          setState(next)
          setForm({
            remote: next.settings.remote,
            branch: next.settings.branch,
            deviceName: next.settings.deviceName,
            webUrl: next.settings.webUrl,
          })
          setError('')
          if (!next.settings.remote) setShowSettings(true)
          if (!workspaceId && Array.isArray(next.workspaces) && next.workspaces.length > 0) {
            setWorkspaceId(next.workspaces[0].id)
          }
          return next
        } catch (err) {
          const message = err?.message ?? String(err)
          setError(message)
          setNotice({ kind: 'error', text: t('operationFailed', { message }) })
          return null
        }
      }, [t, workspaceId])

      useEffect(() => { reload() }, [])

      const devices = state?.devices ?? []
      const workspaces = state?.workspaces ?? []
      const selectedDevice = selectedSession
        ? devices.find(device => device.deviceId === selectedSession.deviceId)
        : null

      const loadTranscript = useCallback(async (deviceId, sessionId) => {
        const requestId = transcriptRequest.current + 1
        transcriptRequest.current = requestId
        setSelectedSession({ deviceId, sessionId })
        setTranscript(null)
        setTranscriptError('')
        setLastImport(null)
        setTranscriptLoading(true)
        try {
          const data = await call('transcript', { deviceId, sessionId })
          if (transcriptRequest.current !== requestId) return
          setTranscript(data)
        } catch (err) {
          if (transcriptRequest.current !== requestId) return
          setTranscriptError(err?.message ?? String(err))
        } finally {
          if (transcriptRequest.current !== requestId) return
          setTranscriptLoading(false)
        }
      }, [])

      const refreshLocalList = useCallback(async (which) => {
        setLocalError('')
        if (which === 'skills' || which === 'mcp') setLocalLoading(true)
        try {
          if (which === 'skills') setLocalSkills(await call('localSkills'))
          if (which === 'mcp') setLocalMcp(await call('localMcp'))
        } catch (err) {
          setLocalError(err?.message ?? String(err))
        } finally {
          if (which === 'skills' || which === 'mcp') setLocalLoading(false)
        }
      }, [])

      const runSync = useCallback(async (kind) => {
        if (kind === 'publish') {
          const remote = state?.settings?.remote ?? ''
          if (typeof window !== 'undefined' && typeof window.confirm === 'function'
            && !window.confirm(t('publishConfirm', { remote }))) return
        }
        setBusy(kind)
        setNotice(null)
        try {
          const result = await call(kind === 'publish' ? 'publish' : 'pull')
          if (kind === 'publish') {
            const counts = result.counts ?? { sessions: 0, skills: 0, mcpServers: 0 }
            setNotice({
              kind: 'ok',
              text: t('publishDone', { sessions: counts.sessions, skills: counts.skills, mcp: counts.mcpServers }),
              details: result.warnings ?? [],
            })
            await refreshLocalList(tab)
          } else {
            setNotice({ kind: 'ok', text: t('pullDone') })
          }
          await reload()
        } catch (err) {
          setNotice({ kind: 'error', text: t('operationFailed', { message: err?.message ?? String(err) }) })
        } finally {
          setBusy('')
        }
      }, [refreshLocalList, reload, state?.settings?.remote, t, tab])

      const saveSettings = useCallback(async () => {
        const wasRemoteEmpty = !state?.settings?.remote
        setBusy('settings')
        setNotice(null)
        try {
          await call('updateSettings', { patch: form })
          await reload()
          if (wasRemoteEmpty) setShowSettings(false)
          setNotice({ kind: 'ok', text: wasRemoteEmpty ? t('savedThenPublish') : t('saved') })
        } catch (err) {
          setNotice({ kind: 'error', text: t('operationFailed', { message: err?.message ?? String(err) }) })
        } finally {
          setBusy('')
        }
      }, [form, reload, state?.settings?.remote, t])

      const loadLocal = useCallback(async () => {
        setLocalError('')
        setLocalLoading(true)
        try {
          if (tab === 'skills') setLocalSkills(await call('localSkills'))
          if (tab === 'mcp') setLocalMcp(await call('localMcp'))
        } catch (err) {
          setLocalError(err?.message ?? String(err))
        } finally {
          setLocalLoading(false)
        }
      }, [tab])

      useEffect(() => {
        if (tab === 'skills' || tab === 'mcp') loadLocal()
      }, [tab, loadLocal])

      const migrate = useCallback(async (deviceId, sessionId) => {
        setMigrating(true)
        setNotice(null)
        try {
          const result = await call('importSession', { deviceId, sessionId, workspaceId })
          setLastImport(result)
          setNotice({ kind: 'ok', text: result.warning ? `${t('migrated')} ${result.warning}` : t('migrated') })
          await reload()
        } catch (err) {
          setNotice({ kind: 'error', text: t('migrateFailed', { message: err?.message ?? String(err) }) })
        } finally {
          setMigrating(false)
        }
      }, [reload, t, workspaceId])

      const copySkill = useCallback(async (deviceId, name, overwrite) => {
        const key = `${deviceId}:${name}`
        setCopying(key)
        setNotice(null)
        try {
          const result = await call('copySkill', { deviceId, name, overwrite })
          if (result.status === 'conflict') {
            setConflict({ type: 'skill', key, path: result.path })
            setNotice({ kind: 'warn', text: t('conflict', { path: result.path }) })
          } else if (result.phoneSkill) {
            setConflict(null)
            setLastImport(null)
            setNotice({
              kind: 'ok',
              text: t('phoneSkillExported', { path: result.path ?? '' }),
              details: [t('phoneSkillHint')],
            })
          } else {
            setConflict(null)
            setLastImport(null)
            const details = []
            if (result.exportedTo) details.push(t('exportedTo', { path: result.exportedTo }))
            if (result.exportWarning) details.push(result.exportWarning)
            setNotice({
              kind: result.exportWarning ? 'warn' : 'ok',
              text: t('copied', { path: result.path ?? '' }),
              details,
            })
            await refreshLocalList('skills')
          }
        } catch (err) {
          setNotice({ kind: 'error', text: t('copyFailed', { message: err?.message ?? String(err) }) })
        } finally {
          setCopying('')
        }
      }, [refreshLocalList, t])

      const copyMcp = useCallback(async (deviceId, name, overwrite) => {
        const key = `${deviceId}:${name}`
        setCopying(key)
        setNotice(null)
        try {
          const result = await call('copyMcp', { deviceId, name, overwrite })
          if (result.status === 'conflict') {
            setConflict({ type: 'mcp', key, name })
            setNotice({ kind: 'warn', text: t('mcpConflict', { name }) })
          } else {
            setConflict(null)
            await refreshLocalList('mcp')
            setNotice({
              kind: 'ok',
              text: t('mcpCopied', { name }),
              details: Array.isArray(result.needsFill) && result.needsFill.length > 0
                ? [`${t('mcpNeedsFill')} ${result.needsFill.join(locale.startsWith('zh') ? '、' : ', ')}`]
                : [],
            })
          }
        } catch (err) {
          setNotice({ kind: 'error', text: t('copyFailed', { message: err?.message ?? String(err) }) })
        } finally {
          setCopying('')
        }
      }, [locale, refreshLocalList, t])

      const publishSingle = useCallback(async (action, payload, label) => {
        const key = `publish:${action}:${String(payload?.name ?? payload?.sessionId ?? '')}`
        setBusy(key)
        setNotice(null)
        try {
          const result = await call(action, payload)
          setNotice({ kind: 'ok', text: t('singlePublished', { label: label ?? '' }), details: result?.warnings ?? [] })
          await reload()
          if (action === 'publishSkill') await refreshLocalList('skills')
          if (action === 'publishMcp') await refreshLocalList('mcp')
        } catch (err) {
          setNotice({ kind: 'error', text: t('operationFailed', { message: err?.message ?? String(err) }) })
        } finally {
          setBusy('')
        }
      }, [refreshLocalList, reload, t])

      const openLocalSession = useCallback(id => {
        if (typeof openSession === 'function') openSession(id)
      }, [openSession])

      const toggleGroup = useCallback(key => {
        setCollapsedGroups(previous => {
          const next = new Set(previous)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          return next
        })
      }, [])

      if (!state && !error) {
        return h('div', { className: 'hm-page' }, h('style', null, CSS), h('div', { className: 'hm-banner' }, t('loading')))
      }
      if (!state) {
        return h('div', { className: 'hm-page' }, h('style', null, CSS), h('div', { className: 'hm-banner error' }, error))
      }

      const remoteMissing = !state.settings.remote
      const gitMissing = state.capabilities?.git === false
      const busySync = busy === 'pull' || busy === 'publish'

      const header = h('div', { key: 'header', className: 'hm-header' }, [
        h('div', { key: 'heading' }, [
          h('h1', { key: 'title', className: 'hm-title' }, t('title')),
          h('p', { key: 'sub', className: 'hm-sub' }, t('subtitle')),
          h('div', { key: 'meta', className: 'hm-meta' }, [
            state.settings.deviceName,
            ` · ${state.settings.remote || t('repoNotSet')}`,
            ` · ${state.settings.branch}`,
            ` · ${t('lastPublish', { time: formatTime(state.settings.lastPublishAt, locale) ?? t('never') })}`,
            ` · ${t('lastPull', { time: formatTime(state.settings.lastPullAt, locale) ?? t('never') })}`,
          ]),
          h('div', { key: 'privacy-short', className: 'hm-hint', style: { marginTop: 4 } }, t('privacyShort')),
        ]),
        h('div', { key: 'actions', className: 'hm-actions' }, [
          h('button', {
            key: 'back', type: 'button', className: 'hm-btn',
            disabled: canGoBack === false,
            onClick: () => { if (typeof onBack === 'function') onBack() },
          }, `← ${t('back')}`),
          h('button', {
            key: 'pull', type: 'button', className: 'hm-btn primary',
            disabled: busySync || remoteMissing || gitMissing,
            onClick: () => runSync('pull'),
          }, busy === 'pull' ? t('syncing') : t('syncNow')),
          h('button', {
            key: 'publish', type: 'button', className: 'hm-btn',
            disabled: busySync || remoteMissing || gitMissing,
            onClick: () => runSync('publish'),
          }, busy === 'publish' ? t('publishing') : t('publishNow')),
          h('button', {
            key: 'refresh', type: 'button', className: 'hm-btn',
            disabled: busy === 'refresh' || busySync,
            onClick: async () => { setBusy('refresh'); await reload(); setBusy('') },
          }, t('refresh')),
          h('button', {
            key: 'settings', type: 'button', className: 'hm-btn',
            'aria-expanded': showSettings,
            'aria-controls': 'hm-settings',
            onClick: () => setShowSettings(value => !value),
          }, showSettings ? t('hideSettings') : t('settings')),
        ]),
      ])

      const banners = []
      if (gitMissing) banners.push(h('div', { key: 'git', className: 'hm-banner warn' }, t('gitMissing')))
      if (remoteMissing) banners.push(h('div', { key: 'remote', className: 'hm-banner warn' }, t('remoteMissing')))
      if (Array.isArray(state.warnings) && state.warnings.length > 0) {
        banners.push(h('div', { key: 'warnings', className: 'hm-hint' }, state.warnings.slice(0, 3).join(' / ')))
      }
      if (notice) banners.push(h('div', {
        key: 'notice', role: 'status', 'aria-live': 'polite',
        className: `hm-banner ${notice.kind === 'warn' ? 'warn' : notice.kind === 'error' ? 'error' : 'ok'}`,
      }, [
        h('div', { key: 'text' }, notice.text),
        ...(Array.isArray(notice.details) ? notice.details.slice(0, 12).map((line, index) => h('div', { key: `d${index}`, className: 'hm-hint' }, line)) : []),
      ]))

      const settingsPanel = showSettings ? h('div', { key: 'settings', id: 'hm-settings', className: 'hm-card hm-settings' }, [
        h('div', { key: 'remote', className: 'hm-field' }, [
          h('label', { key: 'label', htmlFor: 'hm-remote' }, t('remote')),
          h('input', { key: 'input', id: 'hm-remote', type: 'text', value: form.remote, spellCheck: false,
            placeholder: 'git@github.com:you/dsh-history.git', onChange: event => setForm({ ...form, remote: event.target.value }) }),
          h('span', { key: 'hint', className: 'hm-hint' }, t('remoteHint')),
        ]),
        h('div', { key: 'branch', className: 'hm-field' }, [
          h('label', { key: 'label', htmlFor: 'hm-branch' }, t('branch')),
          h('input', { key: 'input', id: 'hm-branch', type: 'text', value: form.branch, spellCheck: false,
            onChange: event => setForm({ ...form, branch: event.target.value }) }),
        ]),
        h('div', { key: 'name', className: 'hm-field' }, [
          h('label', { key: 'label', htmlFor: 'hm-name' }, t('deviceName')),
          h('input', { key: 'input', id: 'hm-name', type: 'text', value: form.deviceName, maxLength: 80,
            onChange: event => setForm({ ...form, deviceName: event.target.value }) }),
        ]),
        h('div', { key: 'weburl', className: 'hm-field' }, [
          h('label', { key: 'label', htmlFor: 'hm-weburl' }, t('webUrl')),
          h('input', { key: 'input', id: 'hm-weburl', type: 'url', value: form.webUrl, spellCheck: false,
            placeholder: 'http://192.168.1.10:3080', onChange: event => setForm({ ...form, webUrl: event.target.value }) }),
          h('span', { key: 'hint', className: 'hm-hint' }, t('webUrlHint')),
        ]),
        h('div', { key: 'actions', className: 'hm-inline' }, [
          h('button', { key: 'save', type: 'button', className: 'hm-btn primary', disabled: busy === 'settings', onClick: saveSettings },
            busy === 'settings' ? t('loading') : t('save')),
          h('span', { key: 'id', className: 'hm-hint' }, `${t('deviceId')}: ${state.settings.deviceId}`),
        ]),
        h('div', { key: 'privacy', className: 'hm-hint' }, t('privacy')),
        h('div', { key: 'raw', className: 'hm-hint' }, t('rawLogNote')),
      ]) : null

      const tabs = h('div', { key: 'tabs', className: 'hm-tabs', role: 'tablist' }, [
        ['history', t('tabHistory')],
        ['skills', t('tabSkills')],
        ['mcp', t('tabMcp')],
      ].map(([id, label]) => h('button', {
        key: id, type: 'button', role: 'tab', className: 'hm-tab',
        id: `hm-tab-${id}`,
        'aria-controls': 'hm-panel',
        'aria-selected': tab === id,
        tabIndex: tab === id ? 0 : -1,
        onClick: () => setTab(id),
      }, label)))

      let body
      if (tab === 'history') {
        const leftDevices = devices.filter(device => !device.isSelf || (device.sessions?.length ?? 0) > 0 || devices.length === 1)
        const others = devices.filter(device => !device.isSelf)
        body = h('div', { key: 'history', className: 'hm-split' }, [
          h('div', { key: 'left' }, [
            ...leftDevices.map(device => {
              const collapseKey = `device:${device.deviceId}`
              const collapsed = collapsedGroups.has(collapseKey)
              return h('div', { key: device.deviceId, className: 'hm-device' }, [
              h('button', {
                key: 'head', type: 'button', className: 'hm-device-head',
                'aria-expanded': !collapsed,
                onClick: () => toggleGroup(collapseKey),
              }, [
                h('span', { key: 'chev', className: 'hm-chevron', 'aria-hidden': true }, collapsed ? '▸' : '▾'),
                h('span', { key: 'name', className: 'hm-device-name' }, deviceLabel(device, t)),
                device.isSelf
                  ? h('span', { key: 'badge', className: 'hm-badge primary' }, t('local'))
                  : (device.platform ? h('span', { key: 'platform', className: 'hm-badge' }, device.platform) : null),
                h('span', { key: 'count', className: 'hm-badge' }, t('sessions', { count: device.sessions?.length ?? 0 })),
                device.isSelf
                  ? h('span', { key: 'pub', className: 'hm-hint' }, device.publishedAt ? t('publishedAt', { time: formatTime(device.updatedAt, locale) ?? '' }) : t('notPublished'))
                  : h('span', { key: 'pub', className: 'hm-hint' }, device.updatedAt ? t('updatedAt', { time: formatTime(device.updatedAt, locale) ?? '' }) : ''),
              ]),
              collapsed ? null : (device.sessions ?? []).length === 0
                ? h('div', { key: 'empty', className: 'hm-empty' }, t('noSessions'))
                : (device.sessions ?? []).map(session => h('div', { key: session.id, className: 'hm-session-row' }, [
                  h('button', {
                    key: 'open', type: 'button', className: 'hm-session',
                    'aria-current': selectedSession?.deviceId === device.deviceId && selectedSession?.sessionId === session.id ? 'true' : undefined,
                    onClick: () => loadTranscript(device.deviceId, session.id),
                  }, [
                    h('span', { key: 'title', className: 'hm-session-title' }, session.title || session.id),
                    h('span', { key: 'meta', className: 'hm-session-meta' }, [
                      formatTime(session.updatedAt, locale) ?? '',
                      session.messageCount ? ` · ${t('messages', { count: session.messageCount })}` : '',
                    ].join('')),
                  ]),
                  device.isSelf ? h('button', {
                    key: 'publish', type: 'button', className: 'hm-btn small hm-session-publish',
                    disabled: busy === `publish:publishSession:${session.id}` || session.published === true,
                    onClick: () => publishSingle('publishSession', { sessionId: session.id }, session.title || session.id),
                  }, session.published === true ? t('synced') : t('publishShort')) : null,
                ])),
            ])
            }),
            others.length === 0 ? h('div', { key: 'nodevices', className: 'hm-empty' }, t('noDevices')) : null,
          ]),
          h(TranscriptReader, {
            key: 'reader', t, locale, transcript, devices, loading: transcriptLoading,
            error: transcriptError, device: selectedDevice,
            workspaceId, setWorkspaceId, workspaces, onMigrate: migrate, migrating,
            onOpenSession: openLocalSession, lastImport, canOpenSession,
            onPublishSession: (sessionId, title) => publishSingle('publishSession', { sessionId }, title),
            fontScale,
            onZoomIn: () => setFontScale(value => Math.min(1.5, Math.round((value + 0.1) * 10) / 10)),
            onZoomOut: () => setFontScale(value => Math.max(0.8, Math.round((value - 0.1) * 10) / 10)),
          }),
        ])
      } else if (tab === 'skills') {
        const localSkillNames = new Set((localSkills?.skills ?? []).map(skill => skill.name))
        const groups = []
        groups.push({
          key: state.settings.deviceId,
          title: t('skillsLocal'),
          skills: localSkills?.skills ?? [],
          isSelf: true,
        })
        for (const device of devices) {
          if (device.isSelf) continue
          groups.push({
            key: device.deviceId,
            title: t('skillsOther', { device: deviceLabel(device, t) }),
            skills: device.skills ?? [],
            isSelf: false,
            device,
          })
        }
        body = h('div', { key: 'skills' }, [
          h('div', { key: 'title', className: 'hm-group-title' }, t('skillsTitle')),
          localError ? h('div', { key: 'err', className: 'hm-banner error' }, localError) : null,
          ...groups.map(group => {
            const collapseKey = `skills:${group.key}`
            const collapsed = collapsedGroups.has(collapseKey)
            return h('div', { key: group.key }, [
            h('button', {
              key: 'title', type: 'button', className: 'hm-group-toggle', 'aria-expanded': !collapsed,
              onClick: () => toggleGroup(collapseKey),
            }, [
              h('span', { key: 'chev', className: 'hm-chevron', 'aria-hidden': true }, collapsed ? '▸' : '▾'),
              h('span', { key: 'label' }, group.title),
            ]),
            collapsed ? null : (group.isSelf && localLoading && localSkills === null
              ? h('div', { key: 'loading', className: 'hm-empty' }, t('loading'))
              : (group.skills ?? []).length === 0
              ? (group.isSelf && localError ? null : h('div', { key: 'empty', className: 'hm-empty' }, t('noSkills')))
              : h('div', { key: 'list', className: 'hm-list' }, group.skills.map(skill => {
                const key = `${group.device?.deviceId ?? state.settings.deviceId}:${skill.name}`
                const isConflict = conflict?.type === 'skill' && conflict.key === key
                const existingLocal = !group.isSelf && localSkillNames.has(skill.name)
                return h('div', { key: skill.name, className: 'hm-row' }, [
                  h('div', { key: 'main', className: 'hm-row-main' }, [
                    h('div', { key: 'name', className: 'hm-row-title' }, skill.name),
                    skill.description ? h('div', { key: 'desc', className: 'hm-row-sub' }, skill.description) : null,
                    h('div', { key: 'meta', className: 'hm-hint' }, t('skillMeta', {
                      layout: skill.layout === 'flat' ? t('layoutFlat') : t('layoutDir'),
                      count: Array.isArray(skill.files) ? skill.files.length : 0,
                      source: skill.source === 'user-agents' ? t('sourceAgents') : (skill.source === 'user-dsh' ? t('sourceDsh') : skill.source || ''),
                    })),
                    existingLocal && !isConflict ? h('span', { key: 'same-name', className: 'hm-badge warn' }, t('sameNameLocal')) : null,
                    isConflict ? h('div', { key: 'overwrite-hint', className: 'hm-hint' }, t('overwriteHint')) : null,
                  ]),
                  h('div', { key: 'actions', className: 'hm-row-actions' }, [
                    group.isSelf
                      ? h('button', {
                        key: 'publish', type: 'button', className: 'hm-btn small',
                        disabled: busy === `publish:publishSkill:${skill.name}` || skill.published === true,
                        onClick: () => publishSingle('publishSkill', { name: skill.name }, skill.name),
                      }, skill.published === true ? t('synced') : t('publishSkill'))
                      : h('button', {
                        key: 'copy', type: 'button', className: 'hm-btn small',
                        disabled: copying === key,
                        onClick: () => copySkill(group.device.deviceId, skill.name, false),
                      }, copying === key ? t('copying') : t('copy')),
                    isConflict ? h('button', {
                      key: 'overwrite', type: 'button', className: 'hm-btn small danger',
                      disabled: copying === key,
                      title: t('overwriteHint'),
                      onClick: () => copySkill(group.device.deviceId, skill.name, true),
                    }, t('overwrite')) : null,
                  ]),
                ])
              }))),
          ])
          }),
        ])
      } else {
        const localMcpNames = new Set((localMcp?.servers ?? []).map(server => server.name))
        const groups = []
        groups.push({
          key: state.settings.deviceId,
          title: t('mcpLocal'),
          servers: localMcp?.servers ?? [],
          isSelf: true,
        })
        for (const device of devices) {
          if (device.isSelf) continue
          groups.push({
            key: device.deviceId,
            title: t('mcpOther', { device: deviceLabel(device, t) }),
            servers: device.mcpServers ?? [],
            isSelf: false,
            device,
          })
        }
        body = h('div', { key: 'mcp' }, [
          h('div', { key: 'title', className: 'hm-group-title' }, t('mcpTitle')),
          localError ? h('div', { key: 'err', className: 'hm-banner error' }, localError) : null,
          ...groups.map(group => {
            const collapseKey = `mcp:${group.key}`
            const collapsed = collapsedGroups.has(collapseKey)
            return h('div', { key: group.key }, [
            h('button', {
              key: 'title', type: 'button', className: 'hm-group-toggle', 'aria-expanded': !collapsed,
              onClick: () => toggleGroup(collapseKey),
            }, [
              h('span', { key: 'chev', className: 'hm-chevron', 'aria-hidden': true }, collapsed ? '▸' : '▾'),
              h('span', { key: 'label' }, group.title),
            ]),
            collapsed ? null : (group.isSelf && localLoading && localMcp === null
              ? h('div', { key: 'loading', className: 'hm-empty' }, t('loading'))
              : (group.servers ?? []).length === 0
              ? (group.isSelf && localError ? null : h('div', { key: 'empty', className: 'hm-empty' }, t('noMcp')))
              : h('div', { key: 'list', className: 'hm-list' }, group.servers.map(server => {
                const key = `${group.device?.deviceId ?? state.settings.deviceId}:${server.name}`
                const isConflict = conflict?.type === 'mcp' && conflict.key === key
                const existingLocal = !group.isSelf && localMcpNames.has(server.name)
                const redactedCount = (server.redacted?.env?.length ?? 0) + (server.redacted?.headers?.length ?? 0)
                  + (server.redacted?.urlParams?.length ?? 0) + (server.redacted?.urlUserinfo ? 1 : 0)
                const sep = locale.startsWith('zh') ? '、' : ', '
                const redactedKeys = [
                  ...(server.redacted?.env ?? []).map(item => `env ${item}`),
                  ...(server.redacted?.headers ?? []).map(item => `header ${item}`),
                  ...(server.redacted?.urlParams ?? []).map(item => `URL ${item}`),
                  ...(server.redacted?.urlUserinfo ? ['URL userinfo'] : []),
                  ...(server.redacted?.dynamic ?? []),
                  ...(server.credentialRefs ?? []),
                ]
                return h('div', { key: server.name, className: 'hm-row' }, [
                  h('div', { key: 'main', className: 'hm-row-main' }, [
                    h('div', { key: 'name', className: 'hm-row-title' }, server.name),
                    h('div', { key: 'meta', className: 'hm-row-sub' }, t('mcpTransport', { transport: server.transport })),
                    server.transport === 'stdio' && server.command
                      ? h('div', { key: 'cmd', className: 'hm-hint' }, t('mcpCommand', { command: server.command }))
                      : null,
                    server.url ? h('div', { key: 'url', className: 'hm-hint' }, t('mcpUrl', { url: server.url })) : null,
                    redactedCount > 0 ? h('span', { key: 'red', className: 'hm-badge warn' }, group.isSelf
                      ? t('mcpSecretLocal', { count: redactedCount })
                      : t('mcpRedacted', { count: redactedCount })) : null,
                    !group.isSelf && redactedKeys.length > 0 ? h('div', { key: 'fill', className: 'hm-hint' }, `${t('mcpNeedsFill')} ${redactedKeys.join(sep)}`) : null,
                    existingLocal && !isConflict ? h('span', { key: 'same-name', className: 'hm-badge warn' }, t('sameNameLocal')) : null,
                    isConflict ? h('div', { key: 'overwrite-hint', className: 'hm-hint' }, t('mcpOverwriteHint')) : null,
                  ]),
                  h('div', { key: 'actions', className: 'hm-row-actions' }, [
                    group.isSelf ? h('button', {
                      key: 'publish', type: 'button', className: 'hm-btn small',
                      disabled: busy === `publish:publishMcp:${server.name}` || server.published === true,
                      onClick: () => publishSingle('publishMcp', { name: server.name }, server.name),
                    }, server.published === true ? t('synced') : t('publishMcp')) : null,
                    !group.isSelf ? h('button', {
                      key: 'copy', type: 'button', className: 'hm-btn small',
                      disabled: copying === key,
                      onClick: () => copyMcp(group.device.deviceId, server.name, false),
                    }, copying === key ? t('copying') : t('mcpCopy')) : null,
                    isConflict ? h('button', {
                      key: 'overwrite', type: 'button', className: 'hm-btn small danger',
                      disabled: copying === key,
                      title: t('overwriteHint'),
                      onClick: () => copyMcp(group.device.deviceId, server.name, true),
                    }, t('mcpOverwrite')) : null,
                  ]),
                ])
              }))),
          ])
          }),
        ])
      }

      return h('div', { className: 'hm-page' }, [
        h('style', { key: 'css' }, CSS),
        header,
        settingsPanel,
        tabs,
        ...banners,
        h('div', { key: 'panel', id: 'hm-panel', role: 'tabpanel', 'aria-labelledby': `hm-tab-${tab}` }, body),
      ])
    }

    function HistoryMirrorIcon({ size = 20, active } = {}) {
      const dimension = typeof size === 'number' ? size : 20
      return h('svg', {
        width: dimension, height: dimension, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, style: { display: 'block', opacity: active === false ? 0.72 : 1 },
      }, [
        h('rect', { key: 'a', x: 3, y: 5, width: 9, height: 7, rx: 1.6 }),
        h('rect', { key: 'b', x: 12, y: 12, width: 9, height: 7, rx: 1.6 }),
        h('path', { key: 'c', d: 'M8 16h6M11 13l3 3-3 3' }),
        h('path', { key: 'd', d: 'M16 8h-6M13 5l-3 3 3 3' }),
      ])
    }

    const dictionaries = { zh, en }
    const name = 'dsh-history-mirror-client'
    const inject = ['slots', 'locale']

    function apply(ctx) {
      let t
      try {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'history-mirror: locale')
        t = ctx.locale.bind(NS)
      } catch {
        t = (key, params) => {
          const template = zh[key] ?? key
          const map = params && typeof params === 'object' ? params : {}
          return String(template).replace(/\{(\w+)\}/g, (_match, name) => map[name] ?? `{${name}}`)
        }
      }
      let navigateToSession = () => {}
      let canOpenSession = false
      let goBack = () => {}
      let canGoBack = false
      try {
        ctx.inject(['uiWorkspace'], child => {
          if (child.uiWorkspace && typeof child.uiWorkspace.openSession === 'function') {
            canOpenSession = true
            navigateToSession = id => {
              try { child.uiWorkspace.openSession(id) } catch { /* navigation is best effort */ }
            }
          }
        })
      } catch { /* navigation is best effort */ }
      try {
        ctx.inject(['layout'], child => {
          if (child.layout && typeof child.layout.selectPanel === 'function') {
            canGoBack = true
            goBack = () => {
              try { child.layout.selectPanel(null) } catch { /* navigation is best effort */ }
            }
          }
        })
      } catch { /* navigation is best effort */ }
      const openSession = id => navigateToSession(id)
      const Page = props => h(HistoryMirrorPage, { ...props, openSession, canOpenSession, onBack: goBack, canGoBack })
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, Page))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 31,
        locale: NS,
        label: () => (typeof t === 'function' ? t('panel') : '历史镜像'),
      }, HistoryMirrorIcon))
    }

    exports.name = name
    exports.inject = inject
    exports.apply = apply
    return module.exports
  },
})
