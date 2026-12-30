import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  copySkillFromMirror, exportSkillMarkdown, resolveDownloadDir, scanUserSkills, skillConflict, writeSkillsToMirror,
} from '../lib/skills.js'

test('scan, mirror, and copy user skills with conflict handling', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'hm-skills-'))
  const dshHome = path.join(root, 'dsh')
  const agentsHome = path.join(root, 'agents', 'skills')
  try {
    const skillDir = path.join(dshHome, 'skills', 'demo-skill')
    await mkdir(path.join(skillDir, 'scripts'), { recursive: true })
    await writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: demo-skill\ndescription: Demo skill\n---\n# Demo\n')
    await writeFile(path.join(skillDir, 'scripts', 'run.sh'), '#!/bin/sh\necho hi\n', { mode: 0o755 })
    await writeFile(path.join(dshHome, 'skills', 'flat-skill.md'), '---\ndescription: Flat skill\n---\n# Flat\n')
    await mkdir(agentsHome, { recursive: true })
    await writeFile(path.join(agentsHome, 'agent-skill.md'), '# Agent skill\n')
    const { skills, warnings } = await scanUserSkills({ dshHome, agentsHome })
    assert.deepEqual(warnings, [])
    assert.deepEqual(skills.map(skill => skill.name), ['agent-skill', 'demo-skill', 'flat-skill'])
    const demo = skills.find(skill => skill.name === 'demo-skill')
    assert.equal(demo.description, 'Demo skill')
    assert.equal(demo.layout, 'dir')
    const flat = skills.find(skill => skill.name === 'flat-skill')
    assert.equal(flat.layout, 'flat')

    const mirror = path.join(root, 'mirror', 'skills')
    await writeSkillsToMirror(skills, mirror)
    assert.equal(await readFile(path.join(mirror, 'flat-skill', 'SKILL.md'), 'utf8').then(text => text.includes('Flat')), true)
    const scriptMode = (await import('node:fs/promises')).stat(path.join(mirror, 'demo-skill', 'scripts', 'run.sh'))
    assert.equal(((await scriptMode).mode & 0o777), 0o755)

    const targetHome = path.join(root, 'target-dsh')
    const targetAgents = path.join(root, 'target-agents')
    const copied = await copySkillFromMirror({ mirrorSkillsDir: mirror, skill: demo, dshHome: targetHome, agentsHome: targetAgents })
    assert.equal(copied.status, 'copied')
    assert.equal(await readFile(path.join(targetHome, 'skills', 'demo-skill', 'SKILL.md'), 'utf8').then(text => text.includes('Demo')), true)
    const conflict = await copySkillFromMirror({ mirrorSkillsDir: mirror, skill: demo, dshHome: targetHome, agentsHome: targetAgents })
    assert.equal(conflict.status, 'conflict')
    const overwritten = await copySkillFromMirror({ mirrorSkillsDir: mirror, skill: demo, dshHome: targetHome, agentsHome: targetAgents, overwrite: true })
    assert.equal(overwritten.status, 'copied')
    const flatCopy = await copySkillFromMirror({ mirrorSkillsDir: mirror, skill: flat, dshHome: targetHome, agentsHome: targetAgents })
    assert.equal(flatCopy.status, 'copied')
    assert.equal(await readFile(path.join(targetHome, 'skills', 'flat-skill.md'), 'utf8').then(text => text.includes('Flat')), true)
    assert.equal(await skillConflict({ dshHome: targetHome, agentsHome: targetAgents, name: 'flat-skill' }), path.join(targetHome, 'skills', 'flat-skill.md'))
    await assert.rejects(
      () => copySkillFromMirror({
        mirrorSkillsDir: mirror,
        skill: { ...demo, files: [{ path: 'SKILL.md', size: 1, mode: 420 }, { path: '../escape', size: 1, mode: 420 }] },
        dshHome: targetHome,
        agentsHome: targetAgents,
      }),
      /路径无效/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('copied skill markdown can be exported into the download directory', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'hm-skill-export-'))
  const mirrorDir = path.join(root, 'mirror', 'skills')
  const downloadDir = path.join(root, 'Download')
  await mkdir(path.join(mirrorDir, 'export-skill'), { recursive: true })
  await writeFile(path.join(mirrorDir, 'export-skill', 'SKILL.md'), '---\nname: export-skill\ndescription: Export\n---\n# Export\n')
  await mkdir(downloadDir, { recursive: true })
  const previous = process.env.DSH_DOWNLOAD_DIR
  process.env.DSH_DOWNLOAD_DIR = downloadDir
  try {
    assert.equal(await resolveDownloadDir(), downloadDir)
    const result = await exportSkillMarkdown({
      mirrorSkillsDir: mirrorDir,
      skill: { name: 'export-skill', layout: 'dir', files: [{ path: 'SKILL.md', size: 50, mode: 420 }] },
    })
    assert.equal(result.path, path.join(downloadDir, 'export-skill.md'))
    assert.match(await readFile(result.path, 'utf8'), /name: export-skill/)
  } finally {
    if (previous === undefined) delete process.env.DSH_DOWNLOAD_DIR
    else process.env.DSH_DOWNLOAD_DIR = previous
    await rm(root, { recursive: true, force: true })
  }
})
