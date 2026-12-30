import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildRowConfig, collectLocalMcpServers, copyMcpServer, mcpNeedsFill, sanitizeMcpServer,
} from '../lib/mcp.js'

test('sanitizeMcpServer keeps definitions and redacts secrets', () => {
  const { server, warnings } = sanitizeMcpServer({
    serverName: 'github',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    env: {
      GITHUB_TOKEN: 'ghp_abcdefghijklmnopqrstuvwxyz1234567890',
      PATH: '/usr/bin',
      SAFE_REF: '${credential:MY_SECRET}',
    },
    cwd: '/home/me',
  })
  assert.equal(warnings.length, 0)
  assert.equal(server.name, 'github')
  assert.equal(server.env.GITHUB_TOKEN, '')
  assert.equal(server.env.PATH, '/usr/bin')
  assert.equal(server.env.SAFE_REF, '${credential:MY_SECRET}')
  assert.deepEqual(server.redacted.env, ['GITHUB_TOKEN'])
  assert.ok(server.credentialRefs.includes('${credential:MY_SECRET}'))
  const needs = mcpNeedsFill(server)
  assert.ok(needs.includes('env GITHUB_TOKEN'))
  assert.ok(needs.includes('凭据 ${credential:MY_SECRET}'))
  const config = buildRowConfig(server)
  assert.equal('name' in config, false)
  assert.equal(config.serverName, 'github')
  assert.equal(config.transport, 'stdio')
  assert.equal(config.env.GITHUB_TOKEN, '')
  assert.equal('enabled' in config, false)
})

test('url and header secrets are redacted', () => {
  const { server } = sanitizeMcpServer({
    serverName: 'remote',
    transport: 'streamable-http',
    url: 'https://user:pass@mcp.example.com/mcp?token=abc&mode=1',
    headers: { Authorization: 'Bearer abc', 'X-Trace': 'ok' },
    oauth: { clientId: 'x' },
  })
  assert.equal(server.url.includes('user'), false)
  assert.equal(server.url.includes('pass'), false)
  assert.equal(server.url.includes('token'), false)
  assert.equal(server.url.includes('mode=1'), true)
  assert.deepEqual(server.redacted.urlParams, ['token'])
  assert.equal(server.redacted.urlUserinfo, true)
  assert.equal(server.headers.Authorization, '')
  assert.equal(server.headers['X-Trace'], 'ok')
  assert.deepEqual(server.redacted.headers, ['Authorization'])
})

test('collectLocalMcpServers reads rows and manager servers without duplicating', async () => {
  const rows = [
    {
      entry: { options: { id: 'mcp-server-a', name: '@deepseek-ai/dsh-mcp-manager/server', config: { serverName: 'a', transport: 'stdio', command: 'a' } } },
      inherited: {}, override: { serverName: 'a', transport: 'stdio', command: 'a' }, inserted: true,
    },
    {
      entry: { options: { id: 'mcp', name: '@deepseek-ai/dsh-mcp-manager', config: { servers: { b: { transport: 'streamable-http', url: 'https://b.example/mcp' } } } } },
      inherited: { servers: { c: { transport: 'stdio', command: 'c' } } },
      override: { servers: { b: { transport: 'streamable-http', url: 'https://b.example/mcp' } } },
      inserted: false,
    },
    {
      entry: { options: { id: 'mcp-server-inherited', name: '@deepseek-ai/dsh-mcp-manager/server', config: { serverName: 'inh', transport: 'stdio', command: 'x' } } },
      inherited: { serverName: 'inh', transport: 'stdio', command: 'x' }, override: {}, inserted: false,
    },
  ]
  const ctx = {
    get(name) {
      if (name === 'configEditor') return { configuration: () => rows }
      if (name === 'connectors') return { async *watchServers() { yield { available: true, servers: [{ name: 'a', inherited: false, raw: { serverName: 'a', transport: 'stdio', command: 'a' } }] } } }
      return undefined
    },
  }
  const { servers, warnings } = await collectLocalMcpServers(ctx)
  assert.deepEqual(servers.map(server => server.name), ['a', 'b'])
  assert.deepEqual(warnings, [])
})

test('copyMcpServer inserts a row and handles conflict/overwrite', async () => {
  const inserted = []
  const removed = []
  let rows = []
  const editor = {
    configuration: () => rows,
    insert: async row => { inserted.push(row); rows = [{ entry: { options: row }, inserted: true, override: row.config, inherited: {} }] },
    remove: async entry => { removed.push(entry); rows = [] },
  }
  const ctx = { get(name) { return name === 'configEditor' ? editor : undefined } }
  const { server } = sanitizeMcpServer({ serverName: 'demo', transport: 'stdio', command: 'node', env: { API_TOKEN: 'secret' } })
  const first = await copyMcpServer({ ctx, server })
  assert.equal(first.status, 'copied')
  assert.equal(first.id, 'mcp-server-demo')
  assert.deepEqual(inserted[0], {
    id: 'mcp-server-demo',
    name: '@deepseek-ai/dsh-mcp-manager/server',
    config: { serverName: 'demo', transport: 'stdio', command: 'node', env: { API_TOKEN: '' } },
  })
  assert.ok(first.needsFill.includes('env API_TOKEN'))
  const conflict = await copyMcpServer({ ctx, server })
  assert.equal(conflict.status, 'conflict')
  const overwrite = await copyMcpServer({ ctx, server, overwrite: true })
  assert.equal(overwrite.status, 'copied')
  assert.equal(removed.length, 1)
  await assert.rejects(() => copyMcpServer({ ctx, server: { ...server, name: 'bad name' } }), /名称/)
})
