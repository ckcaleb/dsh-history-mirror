import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { importSessionToLocal, listWorkspaces } from '../lib/sessions.js'
import { formatRawLog, parseRawLog } from '../lib/transcript.js'

const sourceHeader = {
  version: 4,
  id: 'session-import-source',
  createdAt: 1000,
  cwd: '/old/device/project',
  isSeeded: false,
  parentSession: 'session-parent',
  origin: 'side',
  delegationDepth: 2,
  agentPreset: 'missing-preset',
}

function fixtureEvents() {
  return [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 0 } },
    { type: 'user/message', seq: 1, time: 2, surfaceOp: 'append', data: { content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' }, role: 'user', id: 'm1' } },
    { type: 'agent-preset/selected', seq: 2, time: 3, data: { agentPreset: 'missing-preset' } },
    { type: 'workspace-root/change', seq: 3, time: 4, data: { cwd: '/old/other' } },
  ]
}

test('importSessionToLocal rewrites header, maps preset, appends workspace root, and attaches', async () => {
  const workspacePath = await mkdtemp(path.join(tmpdir(), 'hm-ws-'))
  try {
    const created = []
    const attached = []
    const data = {
      async flush() {},
      async close() {},
    }
    const ctx = {
      get(name) {
        if (name === 'sessionData') {
          return {
            async create(header, options) {
              created.push({ header, options })
              return data
            },
          }
        }
        if (name === 'sessionPersistence') return { async stat() { return undefined } }
        if (name === 'sessionQuery') return { async readSession(id) { return { session: { id }, events: [] } } }
        if (name === 'agentPresets') return {
          async list() { return [{ id: 'standard' }, { id: 'cordis' }] },
          async resolve() { return { id: 'standard' } },
        }
        if (name === 'workspaceRegistry') return {
          list() {
            return [{
              id: 'ws-1',
              path: workspacePath,
              title: 'ws',
              async attachSession(id) { attached.push(id) },
            }]
          },
        }
        return undefined
      },
    }
    const result = await importSessionToLocal(ctx, { header: sourceHeader, events: fixtureEvents() }, { workspaceId: 'ws-1' })
    assert.equal(created.length, 1)
    const { header, options } = created[0]
    assert.equal(header.version, 4)
    assert.match(header.id, /^session-/)
    assert.equal(header.id, result.newSessionId)
    assert.equal(header.cwd, workspacePath)
    assert.equal(header.isSeeded, false)
    assert.equal(header.delegationDepth, 0)
    assert.equal('parentSession' in header, false)
    assert.equal('origin' in header, false)
    assert.equal(header.agentPreset, 'standard')
    assert.equal(options.seed.length, 6)
    // The last preset selection overrides the historical one; the workspace root changes to the target.
    assert.deepEqual(options.seed.at(-2), { type: 'agent-preset/selected', seq: 4, time: options.seed.at(-2).time, data: { agentPreset: 'standard' } })
    assert.deepEqual(options.seed.at(-1), { type: 'workspace-root/change', seq: 5, time: options.seed.at(-1).time, data: { cwd: workspacePath } })
    assert.deepEqual(attached, [result.newSessionId])
    assert.equal(result.workspaceId, 'ws-1')
  } finally {
    await rm(workspacePath, { recursive: true, force: true })
  }
})

test('importSessionToLocal keeps an available source preset and passes inheritedEventCount for seeded logs', async () => {
  const workspacePath = await mkdtemp(path.join(tmpdir(), 'hm-ws-'))
  try {
    let created
    const ctx = {
      get(name) {
        if (name === 'sessionData') {
          return {
            async create(header, options) {
              created = { header, options }
              return { async flush() {}, async close() {} }
            },
          }
        }
        if (name === 'sessionPersistence') return { async stat() { return undefined } }
        if (name === 'sessionQuery') return { async readSession() { return { events: [] } } }
        if (name === 'agentPresets') return {
          async list() { return [{ id: 'standard' }, { id: 'cordis' }] },
          async resolve() { return { id: 'standard' } },
        }
        if (name === 'workspaceRegistry') return {
          list() { return [{ id: 'ws-1', path: workspacePath, title: 'ws', async attachSession() {} }] },
        }
        return undefined
      },
    }
    const header = { ...sourceHeader, agentPreset: 'cordis', isSeeded: true }
    const events = [{ type: 'turn/start', seq: 0, time: 1, data: { turn: 0 } }]
    await importSessionToLocal(ctx, { header, events }, { workspaceId: 'ws-1', inheritedEventCount: 1 })
    assert.equal(created.header.agentPreset, 'cordis')
    assert.equal(created.header.isSeeded, true)
    assert.equal(created.options.inheritedEventCount, 1)
    assert.equal(created.options.seed.length, 1)
  } finally {
    await rm(workspacePath, { recursive: true, force: true })
  }
})

test('raw log round trip keeps seq validation for import', async () => {
  const text = formatRawLog(sourceHeader, fixtureEvents())
  const parsed = parseRawLog(text)
  assert.equal(parsed.header.id, 'session-import-source')
  assert.equal(parsed.events.length, 4)
  const workspaces = await listWorkspaces({ get() { return undefined } })
  assert.equal(workspaces.length, 1)
  assert.equal(workspaces[0].id, '__default__')
  assert.ok(workspaces[0].path.length > 0)
})

test('importSessionToLocal falls back to a usable directory when no workspace is registered', async () => {
  let created
  const ctx = {
    get(name) {
      if (name === 'sessionData') {
        return {
          async create(header, options) {
            created = { header, options }
            return { async flush() {}, async close() {} }
          },
        }
      }
      if (name === 'sessionPersistence') return { async stat() { return undefined } }
      if (name === 'sessionQuery') return { async readSession() { return { events: [] } } }
      if (name === 'agentPresets') return { async list() { return [] } }
      if (name === 'workspaceRegistry') return { list() { return [] }, async create() { throw new Error('not available') } }
      return undefined
    },
  }
  const result = await importSessionToLocal(ctx, { header: sourceHeader, events: fixtureEvents() }, { workspaceId: '__default__' })
  assert.ok(created)
  assert.equal(created.header.cwd, result.workspacePath)
  assert.equal(result.workspaceId, '__default__')
  assert.match(result.warning ?? '', /未能登记本机工作区|没有可挂接的工作区记录/)
})
