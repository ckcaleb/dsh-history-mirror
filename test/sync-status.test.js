import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { MirrorEngine } from '../lib/engine.js'

async function makeEngine() {
  const root = await mkdtemp(path.join(tmpdir(), 'hm-sync-'))
  const home = path.join(root, 'home')
  const remote = path.join(root, 'remote.git')
  execFileSync('git', ['init', '--bare', remote], { stdio: 'ignore' })
  await mkdir(path.join(home, 'skills', 'sync-skill'), { recursive: true })
  const skillFile = path.join(home, 'skills', 'sync-skill', 'SKILL.md')
  await writeFile(skillFile, '---\nname: sync-skill\ndescription: test\n---\n# Test\n')
  await mkdir(path.join(home, 'history-mirror'), { recursive: true })
  await writeFile(path.join(home, 'history-mirror', 'settings.json'), JSON.stringify({
    schema: 1, remote, branch: 'main', deviceName: 'TestPC', webUrl: '', deviceId: 'device-sync',
    lastPublishAt: null, lastPullAt: null,
  }))
  const state = {
    createdAt: 1000,
    command: '/bin/true',
  }
  const sessionHeader = () => ({ version: 4, id: 'session-sync', createdAt: state.createdAt, cwd: '/tmp', isSeeded: false, agentPreset: 'standard' })
  const events = [
    { type: 'user/message', seq: 0, time: 1001, data: { content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' }, role: 'user', id: 'm1' }, surfaceOp: 'append' },
    { type: 'session/title', seq: 1, time: 1002, data: { title: '测试会话' } },
  ]
  const rows = () => [{
    entry: { options: { id: 'mcp-server-demo', name: '@deepseek-ai/dsh-mcp-manager/server', config: { serverName: 'demo', transport: 'stdio', command: state.command, env: {} } } },
    inherited: {}, override: {}, inserted: true,
  }]
  const ctx = {
    get(name) {
      if (name === 'sessionQuery') {
        return {
          listSessions: async () => [{ header: sessionHeader() }],
          readSession: async () => ({ session: sessionHeader(), events, inheritedEventCount: 0 }),
        }
      }
      if (name === 'configEditor') return { configuration: () => rows() }
      return undefined
    },
  }
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const engine = new MirrorEngine(ctx, {})
  await engine.ready()
  return {
    engine, state, skillFile,
    async cleanup() {
      if (previousHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousHome
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('local items report published only while matching the mirror', async () => {
  const { engine, state, skillFile, cleanup } = await makeEngine()
  try {
    await engine.publishSkill('sync-skill')
    await engine.publishSession('session-sync')
    await engine.publishMcp('demo')

    let stateData = await engine.state()
    assert.equal(stateData.devices.find(device => device.isSelf)?.sessions[0]?.published, true)
    assert.equal((await engine.localSkills()).skills[0]?.published, true)
    assert.equal((await engine.localMcp()).servers[0]?.published, true)

    state.createdAt = 2000
    await writeFile(skillFile, '---\nname: sync-skill\ndescription: changed\n---\n# Test\n')
    state.command = '/bin/false'

    stateData = await engine.state()
    assert.equal(stateData.devices.find(device => device.isSelf)?.sessions[0]?.published, false)
    assert.equal((await engine.localSkills()).skills[0]?.published, false)
    assert.equal((await engine.localMcp()).servers[0]?.published, false)
  } finally {
    await cleanup()
  }
})

test('mirrored phone-control skills are exported to Downloads only', async () => {
  const { engine, cleanup } = await makeEngine()
  const previousDownload = process.env.DSH_DOWNLOAD_DIR
  try {
    const home = process.env.DSH_HOME
    const downloadDir = path.join(path.dirname(home), 'Download')
    await mkdir(downloadDir, { recursive: true })
    process.env.DSH_DOWNLOAD_DIR = downloadDir
    await engine.publishSkill('sync-skill')
    const skillContent = '---\nname: phone-skill\ndescription: phone\napps: ["com.example.app"]\nstate: trial\ndisplay: Demo\n---\n# Phone\n'
    const remoteSkillsDir = path.join(engine.repoDir, 'devices', 'device-remote', 'skills', 'phone-skill')
    await mkdir(remoteSkillsDir, { recursive: true })
    await writeFile(path.join(remoteSkillsDir, 'SKILL.md'), skillContent)
    const manifest = {
      schema: 1, deviceId: 'device-remote', deviceName: 'Phone', platform: 'android', dshVersion: '', webUrl: '',
      updatedAt: Date.now(), sessions: [], mcpServers: [], warnings: [],
      skills: [{ name: 'phone-skill', description: 'phone', layout: 'dir', source: 'user-dsh',
        files: [{ path: 'SKILL.md', size: Buffer.byteLength(skillContent), mode: 420 }], totalBytes: Buffer.byteLength(skillContent) }],
    }
    const manifestFile = path.join(engine.repoDir, 'devices', 'device-remote', 'manifest.json')
    await mkdir(path.dirname(manifestFile), { recursive: true })
    await writeFile(manifestFile, JSON.stringify(manifest))

    const result = await engine.copySkill({ deviceId: 'device-remote', name: 'phone-skill' })
    assert.equal(result.status, 'exported')
    assert.equal(result.phoneSkill, true)
    assert.match(await readFile(path.join(downloadDir, 'phone-skill.md'), 'utf8'), /apps:/)
    await assert.rejects(readFile(path.join(home, 'skills', 'phone-skill', 'SKILL.md'), 'utf8'))
  } finally {
    if (previousDownload === undefined) delete process.env.DSH_DOWNLOAD_DIR
    else process.env.DSH_DOWNLOAD_DIR = previousDownload
    await cleanup()
  }
})
