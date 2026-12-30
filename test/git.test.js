import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pullMirror, publishMirror, readMirrorDevices, runGit } from '../lib/git.js'

async function makeEnv() {
  const root = await mkdtemp(path.join(tmpdir(), 'hm-git-'))
  const remote = path.join(root, 'remote.git')
  await runGit(root, ['init', '--bare', remote])
  return { root, remote }
}

function generator(deviceId, payload) {
  return async namespaceDir => {
    await writeFile(path.join(namespaceDir, 'manifest.json'), JSON.stringify({
      schema: 1, deviceId, deviceName: deviceId, updatedAt: payload.updatedAt ?? 1000, sessions: payload.sessions ?? [],
    }))
    await writeFile(path.join(namespaceDir, 'sessions.txt'), payload.sessions?.map(item => item.id).join(',') ?? '')
    return { message: `mirror(${deviceId})` }
  }
}

test('three devices publish namespaces into one remote and pull each other', async () => {
  const { root, remote } = await makeEnv()
  try {
    const repoA = path.join(root, 'repoA')
    const repoB = path.join(root, 'repoB')
    const repoC = path.join(root, 'repoC')
    const branch = 'main'
    const a = await publishMirror({
      repoDir: repoA, remote, branch, deviceId: 'device-aaa', deviceName: 'PC',
      generate: generator('device-aaa', { sessions: [{ id: 's-a1', title: 'A' }] }),
    })
    assert.equal(a.pushed, true)
    const b = await publishMirror({
      repoDir: repoB, remote, branch, deviceId: 'device-bbb', deviceName: 'Phone',
      generate: generator('device-bbb', { sessions: [{ id: 's-b1', title: 'B' }] }),
    })
    assert.equal(b.pushed, true)
    // Update A after B published; publish must start from the remote state and keep B's namespace.
    await publishMirror({
      repoDir: repoA, remote, branch, deviceId: 'device-aaa', deviceName: 'PC',
      generate: generator('device-aaa', { sessions: [{ id: 's-a2', title: 'A2' }] }),
    })
    const pullC = await pullMirror({ repoDir: repoC, remote, branch })
    assert.match(pullC.commit, /^[0-9a-f]{7,}$/)
    const { devices } = await readMirrorDevices(repoC)
    assert.deepEqual(devices.map(device => device.deviceId).sort(), ['device-aaa', 'device-bbb'])
    const aManifest = devices.find(device => device.deviceId === 'device-aaa')
    assert.deepEqual(aManifest.sessions, [{ id: 's-a2', title: 'A2' }])
    const aText = await readFile(path.join(repoC, 'devices', 'device-aaa', 'sessions.txt'), 'utf8')
    assert.equal(aText, 's-a2')
    // Publishing the same content again must not create an extra commit or fail.
    const before = (await runGit(repoA, ['rev-parse', 'HEAD'])).stdout.trim()
    await publishMirror({
      repoDir: repoA, remote, branch, deviceId: 'device-aaa', deviceName: 'PC',
      generate: generator('device-aaa', { sessions: [{ id: 's-a2', title: 'A2' }] }),
    })
    const after = (await runGit(repoA, ['rev-parse', 'HEAD'])).stdout.trim()
    assert.equal(after, before)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('pull without remote branch returns a clear message', async () => {
  const { root, remote } = await makeEnv()
  try {
    const repo = path.join(root, 'repo')
    await assert.rejects(
      () => pullMirror({ repoDir: repo, remote, branch: 'main' }),
      /远端还没有同步数据/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('local repo mode works without a remote', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'hm-local-'))
  try {
    const repo = path.join(root, 'repo')
    const result = await publishMirror({
      repoDir: repo, remote: '', branch: 'main', deviceId: 'device-aaa', deviceName: 'PC',
      generate: generator('device-aaa', { sessions: [] }),
    })
    assert.equal(result.pushed, false)
    const { devices } = await readMirrorDevices(repo)
    assert.equal(devices.length, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('incremental publish keeps other files in the device namespace', async () => {
  const { root, remote } = await makeEnv()
  try {
    const repo = path.join(root, 'repo')
    await publishMirror({
      repoDir: repo, remote, branch: 'main', deviceId: 'device-aaa', deviceName: 'PC',
      generate: async namespaceDir => {
        await writeFile(path.join(namespaceDir, 'manifest.json'), JSON.stringify({ schema: 1, deviceId: 'device-aaa', deviceName: 'PC', updatedAt: 1, sessions: [] }))
        await writeFile(path.join(namespaceDir, 'keep.txt'), 'keep')
        return { message: 'initial' }
      },
    })
    await publishMirror({
      repoDir: repo, remote, branch: 'main', deviceId: 'device-aaa', deviceName: 'PC',
      resetNamespace: false,
      generate: async namespaceDir => {
        await writeFile(path.join(namespaceDir, 'added.txt'), 'added')
        return { message: 'incremental' }
      },
    })
    const check = path.join(root, 'check')
    await runGit(root, ['clone', '-q', '-b', 'main', remote, check])
    assert.equal(await readFile(path.join(check, 'devices', 'device-aaa', 'keep.txt'), 'utf8'), 'keep')
    assert.equal(await readFile(path.join(check, 'devices', 'device-aaa', 'added.txt'), 'utf8'), 'added')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
