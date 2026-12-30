import assert from 'node:assert/strict'
import test from 'node:test'
import { buildView, registerNative } from '../lib/native.js'

const capsV2 = {
  protocol: 1,
  app: '2.3.3',
  locale: 'zh-CN',
  surfaces: ['session.tab', 'chat.panel', 'features'],
  components: ['stack', 'row', 'text', 'metric', 'list', 'codeBlock', 'actions', 'options', 'accordion', 'form', 'textField', 'keyValue'],
}

test('buildView renders v2 and falls back to v1', () => {
  const v2 = buildView(capsV2)
  assert.equal(v2.v, 2)
  assert.equal(v2.type, 'stack')
  assert.ok(JSON.stringify(v2).length < 32 * 1024)
  const v2en = buildView({ ...capsV2, locale: 'en-US' })
  assert.deepEqual(v2en.children[0].text, 'Cross-device history and config mirror')
  const v1 = buildView({ protocol: 1, app: '2.3.3', locale: 'zh-CN', components: ['stack', 'row', 'text', 'metric', 'list', 'actions', 'options', 'keyValue'] })
  assert.equal(v1.v, 1)
  assert.ok(JSON.stringify(v1).length < 32 * 1024)
  assert.equal(v1.children.some(node => node.type === 'codeBlock'), false)
})

function fakePanel() {
  let captured
  const ctx = { dshGo: { panel(id, definition) { captured = { id, definition } } } }
  const calls = []
  const state = {
    settings: { remote: 'git@example.com:me/mirror.git', branch: 'main', deviceName: 'PC', webUrl: 'https://pc.example', deviceId: 'device-self', lastPublishAt: 1, lastPullAt: 2 },
    capabilities: { git: true },
    workspaces: [{ id: 'ws-1', title: 'proj', path: '/tmp/proj' }],
    devices: [
      {
        deviceId: 'device-self', deviceName: 'PC', isSelf: true, updatedAt: 100,
        sessions: [{ id: 's-local', title: '本地会话', updatedAt: 100, messageCount: 2 }],
        skills: [], mcpServers: [],
      },
      {
        deviceId: 'device-other', deviceName: 'Phone', isSelf: false, updatedAt: 200, webUrl: 'https://phone.example',
        sessions: [{ id: 's-other', title: '远端会话', updatedAt: 200, messageCount: 3 }],
        skills: [{ name: 'other-skill', description: 'from phone', layout: 'dir', files: [{ path: 'SKILL.md', size: 10, mode: 420 }] }],
        mcpServers: [{ name: 'other-mcp', transport: 'stdio', command: 'npx', env: {}, redacted: { env: ['TOKEN'], headers: [], urlParams: [], urlUserinfo: false, dynamic: [] } }],
      },
    ],
    warnings: [],
  }
  const transcript = {
    sessionId: 's-other', title: '远端会话', cwd: '/src', messageCount: 3,
    entries: [
      { role: 'user', time: 1, text: '你好' },
      { role: 'assistant', time: 2, text: '回答', reasoning: '思考', toolCalls: [] },
      { role: 'tool', time: 3, name: 'bash', text: 'ok', isError: false },
    ],
  }
  const api = {
    async dispatch(action, payload = {}) {
      calls.push([action, payload])
      switch (action) {
        case 'state': return structuredClone(state)
        case 'localSkills': return { skills: [{ name: 'local-skill', description: 'local', layout: 'dir', files: [] }], warnings: [] }
        case 'localMcp': return { servers: [{ name: 'local-mcp', transport: 'stdio', command: 'x' }], warnings: [] }
        case 'transcript': return structuredClone(transcript)
        case 'copySkill': return payload.overwrite ? { status: 'copied', path: '/tmp/skills/other-skill' } : { status: 'conflict', path: '/tmp/skills/other-skill' }
        case 'copyMcp': return payload.overwrite ? { status: 'copied', name: payload.name, needsFill: [] } : { status: 'conflict', name: payload.name }
        case 'importSession': return { newSessionId: 'session-new', workspaceId: payload.workspaceId }
        case 'updateSettings': return { settings: { ...state.settings, ...payload.patch }, changed: Object.keys(payload.patch) }
        case 'publish': return { counts: { sessions: 1, skills: 0, mcpServers: 0 } }
        case 'pull': return {}
        case 'sync': return { counts: { sessions: 1, skills: 1, mcpServers: 0 } }
        default: return {}
      }
    },
  }
  registerNative(ctx, api)
  assert.equal(captured.id, 'history-mirror')
  return { definition: captured.definition, calls, state }
}

test('native data follows navigation and stays within the data budget', async () => {
  const { definition } = fakePanel()
  let data = null
  const stop = definition.data({ sessionId: 's1' }, value => { data = value }, { locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.ok(data)
  assert.equal(data.section, 'history')
  assert.ok(data.rows.some(row => row.title.includes('Phone')))
  assert.ok(data.rows.some(row => row.action?.id === 'toggleGroup' && row.title.includes('Phone')))
  assert.ok(data.rows.some(row => row.action?.id === 'openSession' && row.title === '本地会话'))
  assert.ok(data.rows.some(row => row.action?.id === 'openSession' && row.title === '远端会话'))
  const phoneGroup = data.rows.find(row => row.action?.id === 'toggleGroup' && row.title.includes('Phone'))
  await definition.actions.toggleGroup({}, { value: phoneGroup.action.args, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(data.rows.some(row => row.action?.id === 'toggleGroup' && row.title.includes('Phone') && row.title.startsWith('▸')))
  assert.ok(!data.rows.some(row => row.action?.id === 'openSession' && row.title === '远端会话'))
  await definition.actions.toggleGroup({}, { value: phoneGroup.action.args, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(data.rows.some(row => row.action?.id === 'openSession' && row.title === '远端会话'))
  assert.ok(Buffer.byteLength(JSON.stringify(data), 'utf8') <= 32 * 1024)
  assert.ok(Array.isArray(data.detailNodes) && data.detailNodes[0].type === 'codeBlock')
  assert.equal(data.form.remote, 'git@example.com:me/mirror.git')

  await definition.actions.openDevice({}, { value: { deviceId: 'device-other' }, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.ok(data.rows.some(row => row.action?.id === 'openSession'))
  await definition.actions.openSession({}, { value: { deviceId: 'device-other', sessionId: 's-other' }, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.ok(data.detailNodes[0].code.includes('远端会话'))
  const importRow = data.rows.find(row => row.action?.id === 'importSession')
  assert.ok(importRow)
  const imported = await definition.actions.importSession({}, { value: importRow.action.args, locale: 'zh-CN' })
  assert.equal(imported.toast, '已搬到本机')
  stop()
})

test('native actions cover skills, mcp, settings and background sync', async () => {
  const { definition, calls } = fakePanel()
  let data = null
  const stop = definition.data({}, value => { data = value }, { locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 50))
  await definition.actions.section({}, { value: { value: 'skills' }, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(data.section, 'skills')
  const skillGroup = data.rows.find(row => row.action?.id === 'toggleGroup' && row.title.includes('本机用户技能'))
  assert.ok(skillGroup)
  await definition.actions.toggleGroup({}, { value: skillGroup.action.args, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(!data.rows.some(row => row.action?.id === 'publishSkill'))
  assert.ok(data.rows.some(row => row.action?.id === 'toggleGroup' && row.title.includes('本机用户技能') && row.title.startsWith('▸')))
  await definition.actions.toggleGroup({}, { value: skillGroup.action.args, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(data.rows.some(row => row.action?.id === 'publishSkill'))
  const rowWithAction = data.rows.find(row => row.action?.id === 'copySkill')
  assert.ok(rowWithAction)
  const conflict = await definition.actions.copySkill({}, { value: rowWithAction.action.args, locale: 'zh-CN' })
  assert.equal(conflict.toast, '同名技能已存在')
  await new Promise(resolve => setTimeout(resolve, 20))
  const overwriteRow = data.rows.find(row => row.action?.id === 'overwriteSkill')
  assert.ok(overwriteRow)
  const copied = await definition.actions.overwriteSkill({}, { value: overwriteRow.action.args, locale: 'zh-CN' })
  assert.equal(copied.toast, '技能已覆盖')

  await definition.actions.section({}, { value: { value: 'mcp' }, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(data.section, 'mcp')
  const mcpGroup = data.rows.find(row => row.action?.id === 'toggleGroup' && row.title.includes('本机 MCP 服务器'))
  assert.ok(mcpGroup)
  await definition.actions.toggleGroup({}, { value: mcpGroup.action.args, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(!data.rows.some(row => row.action?.id === 'publishMcp'))
  await definition.actions.toggleGroup({}, { value: mcpGroup.action.args, locale: 'zh-CN' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.ok(data.rows.some(row => row.action?.id === 'publishMcp'))
  assert.ok(data.rows.some(row => row.action?.id === 'copyMcp'))

  const saved = await definition.actions.saveSettings({}, { locale: 'zh-CN', value: { values: { 'data.form.remote': 'https://example.com/r.git', 'data.form.branch': 'dev', 'data.form.deviceName': 'X', 'data.form.webUrl': '' } } })
  assert.equal(saved.toast, '设置已保存')
  const sync = await definition.actions.sync({}, { locale: 'zh-CN' })
  assert.equal(sync.toast, '已开始同步')
  const pull = await definition.actions.pull({}, { locale: 'zh-CN' })
  assert.equal(pull.toast, '已有任务进行中')
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.ok(calls.some(([action]) => action === 'sync'))
  stop()
})
