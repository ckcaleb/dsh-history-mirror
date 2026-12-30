import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  defaultSettings, isValidBranch, isValidRemote, isValidWebUrl, loadSettings,
  resolveDataDir, updateSettings,
} from '../lib/settings.js'

test('settings defaults and validation', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'hm-settings-'))
  try {
    assert.equal(isValidBranch('main'), true)
    assert.equal(isValidBranch('../evil'), false)
    assert.equal(isValidBranch('feat/x'), true)
    assert.equal(isValidRemote('git@example.com:me/repo.git'), true)
    assert.equal(isValidRemote('-u'), false)
    assert.equal(isValidWebUrl('https://example.com:3080'), true)
    assert.equal(isValidWebUrl('javascript:alert(1)'), false)
    const defaults = defaultSettings({ remote: 'https://example.com/repo.git', branch: 'main', deviceName: 'PC' })
    assert.equal(defaults.deviceName, 'PC')
    assert.equal(defaults.remote, 'https://example.com/repo.git')
    assert.match(defaults.deviceId, /^device-/)
    const loaded = await loadSettings(dir, { deviceName: 'PC' })
    assert.equal(loaded.deviceName, 'PC')
    const saved = JSON.parse(await readFile(path.join(dir, 'settings.json'), 'utf8'))
    assert.equal(saved.deviceId, loaded.deviceId)
    const { settings } = await updateSettings(dir, loaded, { deviceName: 'Phone', branch: 'dev' })
    assert.equal(settings.deviceName, 'Phone')
    assert.equal(settings.branch, 'dev')
    await assert.rejects(() => updateSettings(dir, settings, { branch: 'bad..branch' }), /分支名无效/)
    assert.equal(resolveDataDir({ DSH_HOME: '/tmp/dsh' }), '/tmp/dsh/history-mirror')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
