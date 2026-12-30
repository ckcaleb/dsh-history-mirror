/** User-level skill discovery, mirroring, and copying. */
import { chmod, copyFile, lstat, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

const MAX_FILES = 500
const MAX_TOTAL_BYTES = 10 * 1024 * 1024
const MAX_SKILL_MD_BYTES = 128 * 1024
const SKILL_FILE = 'SKILL.md'

/** Validate a skill directory/file name used as a path segment. */
export function isValidSkillName(name) {
  if (typeof name !== 'string') return false
  if (name.length === 0 || name.length > 100) return false
  if (name === '.' || name === '..' || name.startsWith('.')) return false
  if (/[\\/\u0000-\u001f\u007f]/.test(name)) return false
  return true
}

function safeRelativePath(relative) {
  if (typeof relative !== 'string' || relative === '' || relative.includes('\\') || relative.includes('\u0000')) return null
  const normalized = relative.replace(/^\.\//, '')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return null
  const parts = normalized.split('/')
  if (parts.some(part => part === '' || part === '.' || part === '..')) return null
  return normalized
}

function parseFrontmatter(content) {
  const meta = {}
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)
  if (!match) return meta
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (!pair) continue
    let value = pair[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (value === '>' || value === '|' || value === '>-' || value === '|-') continue
    meta[pair[1]] = value
  }
  return meta
}

async function listFiles(rootDir) {
  const files = []
  let total = 0
  const walk = async (dir, prefix) => {
    const items = await readdir(dir, { withFileTypes: true })
    items.sort((a, b) => a.name.localeCompare(b.name))
    for (const item of items) {
      if (item.name === '.git') continue
      if (item.name.startsWith('.')) continue
      const relative = prefix === '' ? item.name : `${prefix}/${item.name}`
      const full = path.join(dir, item.name)
      const info = await lstat(full)
      if (info.isSymbolicLink()) continue
      if (info.isDirectory()) {
        await walk(full, relative)
        continue
      }
      if (!info.isFile()) continue
      if (files.length >= MAX_FILES) throw new Error('技能文件数超过上限')
      total += info.size
      if (total > MAX_TOTAL_BYTES) throw new Error('技能总体积超过 10 MB 上限')
      files.push({ path: relative, size: info.size, mode: info.mode & 0o777 })
    }
  }
  await walk(rootDir, '')
  return { files, totalBytes: total }
}

async function readSkillMeta(text) {
  const meta = parseFrontmatter(text)
  return {
    name: typeof meta.name === 'string' ? meta.name : undefined,
    description: typeof meta.description === 'string' ? meta.description : undefined,
  }
}

async function scanOneRoot(rootDir, source, warnings) {
  const found = []
  let items
  try {
    items = await readdir(rootDir, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return found
    throw error
  }
  items.sort((a, b) => a.name.localeCompare(b.name))
  for (const item of items) {
    if (item.name.startsWith('.')) continue
    const full = path.join(rootDir, item.name)
    if (item.isSymbolicLink()) continue
    if (item.isFile() && item.name.toLowerCase().endsWith('.md')) {
      const name = item.name.slice(0, -3)
      if (!isValidSkillName(name)) continue
      try {
        const info = await stat(full)
        if (info.size > MAX_SKILL_MD_BYTES + MAX_TOTAL_BYTES) throw new Error('技能文件过大')
        const content = await readFile(full, 'utf8')
        const meta = await readSkillMeta(content)
        found.push({
          name,
          description: meta.description ?? '',
          layout: 'flat',
          source,
          root: full,
          files: [{ path: SKILL_FILE, size: info.size, mode: info.mode & 0o777 }],
          totalBytes: info.size,
        })
      } catch (error) {
        warnings.push(`跳过技能 ${name}：${error?.message ?? error}`)
      }
      continue
    }
    if (!item.isDirectory()) continue
    if (!isValidSkillName(item.name)) continue
    const skillPath = path.join(full, SKILL_FILE)
    try {
      const info = await lstat(skillPath)
      if (!info.isFile() || info.isSymbolicLink()) continue
      if (info.size > MAX_SKILL_MD_BYTES) throw new Error('SKILL.md 过大')
      const { files, totalBytes } = await listFiles(full)
      if (!files.some(file => file.path === SKILL_FILE)) continue
      const content = await readFile(skillPath, 'utf8')
      const meta = await readSkillMeta(content)
      found.push({
        name: item.name,
        description: meta.description ?? '',
        layout: 'dir',
        source,
        root: full,
        files,
        totalBytes,
      })
    } catch (error) {
      if (error?.code === 'ENOENT') continue
      warnings.push(`跳过技能 ${item.name}：${error?.message ?? error}`)
    }
  }
  return found
}

/**
 * Scan user-level skills from $DSH_HOME/skills and ~/.agents/skills.
 * Duplicate names keep the first source (user-dsh wins).
 */
export async function scanUserSkills({ dshHome, agentsHome } = {}) {
  const home = dshHome ?? (process.env.DSH_HOME ? path.resolve(process.env.DSH_HOME) : path.join(homedir(), '.dsh'))
  const agentsSkills = agentsHome ?? path.join(homedir(), '.agents', 'skills')
  const warnings = []
  const byName = new Map()
  const roots = [
    { dir: path.join(home, 'skills'), source: 'user-dsh' },
    { dir: agentsSkills, source: 'user-agents' },
  ]
  for (const root of roots) {
    const found = await scanOneRoot(root.dir, root.source, warnings)
    for (const skill of found) {
      if (byName.has(skill.name)) {
        warnings.push(`用户技能 ${skill.name} 同时存在于多个用户目录，已采用 ${byName.get(skill.name).source}`)
        continue
      }
      byName.set(skill.name, skill)
    }
  }
  const skills = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
  return { skills, warnings }
}

/** Public summary of a scanned skill for the mirror manifest. */
export function skillSummary(skill) {
  return {
    name: skill.name,
    description: skill.description ?? '',
    layout: skill.layout,
    source: skill.source,
    files: skill.files.map(file => ({ path: file.path, size: file.size, mode: file.mode })),
    totalBytes: skill.totalBytes,
  }
}

/** Write scanned skills into the mirror directory (<mirrorSkillsDir>/<name>/...). */
export async function writeSkillsToMirror(skills, mirrorSkillsDir) {
  await mkdir(mirrorSkillsDir, { recursive: true })
  for (const skill of skills) {
    const target = path.join(mirrorSkillsDir, skill.name)
    await rm(target, { recursive: true, force: true })
    await mkdir(target, { recursive: true })
    if (skill.layout === 'flat') {
      await copyFile(skill.root, path.join(target, SKILL_FILE))
      await chmod(path.join(target, SKILL_FILE), skill.files[0]?.mode ?? 0o644)
      continue
    }
    for (const file of skill.files) {
      const rel = safeRelativePath(file.path)
      if (!rel) continue
      const destination = path.join(target, ...rel.split('/'))
      const parent = path.dirname(destination)
      if (parent !== target && !parent.startsWith(target + path.sep)) continue
      await mkdir(parent, { recursive: true })
      const source = path.join(skill.root, ...rel.split('/'))
      await copyFile(source, destination)
      await chmod(destination, file.mode ?? 0o644)
    }
  }
}

async function exists(target) {
  try {
    await lstat(target)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

function userSkillCandidates(dshHome, agentsHome, name) {
  const candidates = []
  const dshSkills = path.join(dshHome, 'skills')
  candidates.push({ path: path.join(dshSkills, name), layout: 'dir', root: dshSkills })
  candidates.push({ path: path.join(dshSkills, `${name}.md`), layout: 'flat', root: dshSkills })
  if (agentsHome) {
    candidates.push({ path: path.join(agentsHome, name), layout: 'dir', root: agentsHome })
    candidates.push({ path: path.join(agentsHome, `${name}.md`), layout: 'flat', root: agentsHome })
  }
  return candidates
}

/**
 * Check whether a mirror skill conflicts with an existing user skill on this device.
 */
export async function skillConflict({ dshHome, agentsHome, name }) {
  for (const candidate of userSkillCandidates(dshHome, agentsHome, name)) {
    if (await exists(candidate.path)) return candidate.path
  }
  return null
}

/**
 * Copy one skill from the mirror directory into the local user-level skills directory.
 * @param {{mirrorSkillsDir: string, skill: object, dshHome: string, agentsHome?: string, overwrite?: boolean}} options
 */
export async function copySkillFromMirror(options) {
  const { mirrorSkillsDir, skill, dshHome, agentsHome, overwrite = false } = options
  if (!skill || typeof skill !== 'object') throw new Error('技能信息无效')
  if (!isValidSkillName(skill.name)) throw new Error('技能名称无效')
  const layout = skill.layout === 'flat' ? 'flat' : 'dir'
  const files = Array.isArray(skill.files) ? skill.files : []
  if (layout === 'flat' && !files.some(file => file.path === SKILL_FILE)) {
    throw new Error('扁平技能缺少 SKILL.md')
  }
  if (layout === 'dir' && !files.some(file => file.path === SKILL_FILE)) {
    throw new Error('技能目录缺少 SKILL.md')
  }
  const sourceDir = path.join(mirrorSkillsDir, skill.name)
  let total = 0
  for (const file of files) {
    const rel = safeRelativePath(file.path)
    if (!rel) throw new Error('技能文件路径无效')
    const info = await stat(path.join(sourceDir, ...rel.split('/'))).catch(() => null)
    if (!info || !info.isFile()) throw new Error(`镜像中缺少技能文件 ${rel}`)
    total += info.size
    if (total > MAX_TOTAL_BYTES) throw new Error('技能总体积超过 10 MB 上限')
  }
  const conflict = await skillConflict({ dshHome, agentsHome, name: skill.name })
  if (conflict && !overwrite) return { status: 'conflict', path: conflict }
  if (conflict && overwrite) {
    for (const candidate of userSkillCandidates(dshHome, agentsHome, skill.name)) {
      await rm(candidate.path, { recursive: true, force: true })
    }
  }
  const dshSkills = path.join(dshHome, 'skills')
  await mkdir(dshSkills, { recursive: true })
  const target = layout === 'flat'
    ? path.join(dshSkills, `${skill.name}.md`)
    : path.join(dshSkills, skill.name)
  if (layout === 'flat') {
    await copyFile(path.join(sourceDir, SKILL_FILE), target)
    const mode = files.find(file => file.path === SKILL_FILE)?.mode ?? 0o644
    await chmod(target, mode)
  } else {
    await mkdir(target, { recursive: true })
    for (const file of files) {
      const rel = safeRelativePath(file.path)
      if (!rel) throw new Error('技能文件路径无效')
      const destination = path.join(target, ...rel.split('/'))
      if (!destination.startsWith(target + path.sep)) throw new Error('技能文件路径越界')
      await mkdir(path.dirname(destination), { recursive: true })
      await copyFile(path.join(sourceDir, ...rel.split('/')), destination)
      await chmod(destination, file.mode ?? 0o644)
    }
  }
  return { status: 'copied', path: target, fileCount: files.length }
}

/**
 * Locate the user-visible Downloads directory for this device.
 * DSH Go exposes the phone's Download at /sdcard/Download only after
 * "访问手机文件" is enabled; desktop uses XDG Downloads or ~/Downloads.
 */
export async function resolveDownloadDir() {
  const candidates = []
  if (typeof process.env.DSH_DOWNLOAD_DIR === 'string' && process.env.DSH_DOWNLOAD_DIR !== '') {
    candidates.push(process.env.DSH_DOWNLOAD_DIR)
  }
  candidates.push('/sdcard/Download', '/storage/emulated/0/Download')
  const home = homedir()
  if (home !== '/root') {
    try {
      const config = await readFile(path.join(home, '.config', 'user-dirs.dirs'), 'utf8')
      const match = /^XDG_DOWNLOAD_DIR="?([^"\n]+)"?/m.exec(config)
      if (match) candidates.push(match[1].replace(/^\$HOME/, home).replace(/^~/, home))
    } catch { /* optional XDG config */ }
    candidates.push(path.join(home, 'Downloads'))
    if (process.env.USERPROFILE) candidates.push(path.join(process.env.USERPROFILE, 'Downloads'))
  }
  for (const candidate of candidates) {
    try {
      const info = await stat(candidate)
      if (info.isDirectory()) return path.resolve(candidate)
    } catch { /* try next */ }
  }
  if (home !== '/root') {
    const fallback = path.join(home, 'Downloads')
    try {
      await mkdir(fallback, { recursive: true })
      return fallback
    } catch { /* ignore */ }
  }
  return undefined
}

/**
 * Whether a mirrored skill is a DSH Go phone-control skill.
 * Such skills carry phone-skill frontmatter (`apps`, plus `display`/`state` or
 * the disabled invocation flags) and must go through the App's own phone-skill
 * import / review flow instead of being dropped into ~/.dsh/skills.
 */
export async function isPhoneControlSkill({ mirrorSkillsDir, skill }) {
  if (!skill || !isValidSkillName(skill.name)) return false
  let content
  try {
    content = await readFile(path.join(mirrorSkillsDir, skill.name, SKILL_FILE), 'utf8')
  } catch {
    return false
  }
  const meta = parseFrontmatter(content)
  const has = key => Object.prototype.hasOwnProperty.call(meta, key)
  if (has('apps')) return true
  if (has('display') && has('state')) return true
  return meta['disable-model-invocation'] === 'true' && meta['user-invocable'] === 'false'
}

/** Export a copied skill's SKILL.md into Downloads as <name>.md for App phone-skill import. */
export async function exportSkillMarkdown({ mirrorSkillsDir, skill, downloadDir }) {
  if (!skill || !isValidSkillName(skill.name)) throw new Error('技能信息无效')
  const directory = downloadDir ?? await resolveDownloadDir()
  if (!directory) throw new Error('找不到下载目录；Android DSH Go 请在“设置”中打开“访问手机文件”')
  const sourceDir = path.join(mirrorSkillsDir, skill.name)
  const content = await readFile(path.join(sourceDir, SKILL_FILE))
  await mkdir(directory, { recursive: true })
  const target = path.join(directory, `${skill.name}.md`)
  await writeFile(target, content, { mode: 0o644 })
  return { path: target, dir: directory }
}

/** Write a single file atomically into a directory (used by tests/tools). */
export async function writeFileEnsured(file, content) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, content)
}

export { SKILL_FILE, safeRelativePath }
