/**
 * @local/mcp-skill-hub — Host half.
 *
 * Owns the machine-wide inventory of skills:
 *   - every DSH Workspace (project), every user-added project root, and the global
 *     user home are walked with the convention tables below;
 *   - DSH's live skill catalog marks which skills the model can call right now.
 *
 * Each operation exists exactly once as an internal function. The webServer route
 * (the Settings page) and the agent tool are two callers of that same function, so
 * both paths produce identical state changes and identical failures.
 *
 * Writes land only on skill folders inside a discovered scope. Every modified
 * file is rewritten in place; nothing is backed up. Removed skills are deleted
 * from disk, with only a history row kept in the hub's own state.
 */

import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { createMcpApi } from './mcp.js'

export const inject = ['tools', 'webServer', 'connection', 'workspaceRegistry', 'skills', 'agents']

const API_PATH = '/mcp-skill-hub/api'

/* ------------------------------------------------------------------ *
 * Conventions. Not one fixed folder: each scope below is walked with
 * these tables, and row config / the page can add more roots and files.
 * ------------------------------------------------------------------ */

const PROJECT_SKILL_DIRS = [
  { rel: '.dsh/skills', short: 'DSH 项目技能', label: 'DSH 项目技能 · .dsh/skills', client: 'DSH', dsh: true },
  { rel: '.claude/skills', short: 'Claude Code', label: 'Claude Code 项目技能 · .claude/skills', client: 'Claude Code' },
  { rel: '.agents/skills', short: 'Agents', label: '共享池技能 · .agents/skills', client: '共享池' },
  { rel: 'skills', short: '项目 skills', label: '项目技能 · skills/', client: '通用' },
]

const GLOBAL_SKILL_DIRS = [
  { rel: '.dsh/skills', short: 'DSH', label: 'DSH 用户库 · ~/.dsh/skills', client: 'DSH', dsh: true },
  { rel: '.claude/skills', short: 'Claude Code', label: 'Claude Code · ~/.claude/skills', client: 'Claude Code' },
  { rel: '.agents/skills', short: 'Agents', label: '共享池 · ~/.agents/skills', client: '共享池' },
]

const COPY_SKIP = new Set(['.git', 'node_modules', '__pycache__', 'Thumbs.db'])

function dshHome() {
  return (process.env.DSH_HOME || '').trim() || path.join(os.homedir(), '.dsh')
}

/** Stored/displayed paths are POSIX; this turns them back into native ones. */
function native(p) {
  return String(p).split('/').join(path.sep)
}

function toPosix(p) {
  return String(p).split(path.sep).join('/')
}

function hashId(text) {
  return crypto.createHash('md5').update(String(text)).digest('hex').slice(0, 10)
}

/** `qoder-cn` → `Qoder Cn`: the short name a source card shows. */
function titleCaseTool(text) {
  return String(text || '')
    .split(/[-_.\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

/** `C:/Users/x/.dsh/skills` → `~\\.dsh\\skills` when it is under the home directory. */
function displayPath(absolute, home) {
  const posix = toPosix(absolute)
  const homePosix = toPosix(home).replace(/\/+$/, '')
  const relative = posix.toLowerCase().startsWith(homePosix.toLowerCase() + '/') ? posix.slice(homePosix.length + 1) : ''
  const shown = relative ? '~/' + relative : posix
  return shown.split('/').join(path.sep === '\\' ? '\\' : '/')
}

/* ------------------------------------------------------------------ *
 * Filesystem + parsing helpers
 * ------------------------------------------------------------------ */

async function dirExists(p) {
  try {
    return (await fsp.stat(p)).isDirectory()
  } catch {
    return false
  }
}

async function fileExists(p) {
  try {
    return (await fsp.stat(p)).isFile()
  } catch {
    return false
  }
}

/** How many regular files a directory holds, recursively: reported before a delete. */
async function dirFileCount(dir) {
  let count = 0
  const walk = async (current) => {
    const entries = await fsp.readdir(current, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.isDirectory()) await walk(path.join(current, entry.name))
      else count += 1
    }
  }
  await walk(dir)
  return count
}

async function readTextCapped(file, cap) {
  const st = await fsp.stat(file)
  if (!st.isFile()) return undefined
  if (st.size > cap) {
    const fd = await fsp.open(file, 'r')
    try {
      const buf = Buffer.alloc(cap)
      await fd.read(buf, 0, cap, 0)
      return { text: buf.toString('utf8'), size: st.size, truncated: true, mtimeMs: st.mtimeMs }
    } finally {
      await fd.close()
    }
  }
  return { text: await fsp.readFile(file, 'utf8'), size: st.size, truncated: false, mtimeMs: st.mtimeMs }
}

/** Drop // and block comments, trailing commas and a BOM so JSONC parses. */
function stripJsonc(text) {
  const src = String(text)
  let out = ''
  let inString = false
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const d = src[i + 1]
    if (inString) {
      if (c === '\\') {
        out += c + (d === undefined ? '' : d)
        i += 2
        continue
      }
      if (c === '"') inString = false
      out += c
      i += 1
      continue
    }
    if (c === '"') {
      inString = true
      out += c
      i += 1
      continue
    }
    if (c === '/' && d === '/') {
      while (i < src.length && src[i] !== '\n') i += 1
      continue
    }
    if (c === '/' && d === '*') {
      i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    out += c
    i += 1
  }
  return out.replace(/^\uFEFF/, '').replace(/,(\s*[}\]])/g, '$1')
}

function parseJsonc(text) {
  return JSON.parse(stripJsonc(text))
}

function parseFrontmatter(text) {
  const meta = {}
  const body = typeof text === 'string' ? text : ''
  const m = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(body)
  if (!m) return { meta, body }
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+)[ \t]*:[ \t](.*)$/.exec(line.trim())
    if (!kv) continue
    let value = kv[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      try {
        value = JSON.parse(value)
      } catch {
        value = value.slice(1, -1)
      }
    }
    meta[kv[1]] = String(value)
  }
  return { meta, body: body.slice(m[0].length) }
}

function firstParagraph(body) {
  for (const line of String(body || '').split(/\r?\n/)) {
    const text = line.trim()
    if (!text || text.startsWith('#') || text.startsWith('---')) continue
    return text.length > 220 ? text.slice(0, 220) + '…' : text
  }
  return ''
}

function yamlScalar(value) {
  return JSON.stringify(String(value ?? ''))
}

/** Secret values never leave the machine: keys that look like credentials are masked. */
function redactSecrets(value, depth = 0) {
  if (depth > 6) return '…'
  if (Array.isArray(value)) return value.map((v) => redactSecrets(v, depth + 1))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (/token|secret|password|passwd|api[_-]?key|credential|authorization|bearer|cookie/i.test(k)) {
        out[k] = typeof v === 'string' && v ? `••••（已隐藏，${v.length} 字符）` : '[已隐藏]'
      } else {
        out[k] = redactSecrets(v, depth + 1)
      }
    }
    return out
  }
  return value
}

function skillDisplayFields(item) {
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    project: item.scopeLabel,
    scopeId: item.scopeId,
    scopeType: item.scopeType,
    sourceId: item.sourceId,
    sourceName: item.sourceName,
    sourcePath: item.sourcePath,
    dir: item.dir,
    file: item.file,
    formatLabel: item.formatLabel,
    client: item.client,
    description: item.description,
    live: item.live === true,
    inDsh: item.inDsh === true,
    isDshCopy: item.isDshCopy === true,
    dshSourceId: item.dshSourceId || '',
    readOnly: item.readOnly === true,
    bytes: item.size,
    mtimeMs: item.mtimeMs,
  }
}

/* ------------------------------------------------------------------ *
 * Factory: everything the route handler and the agent tool share
 * ------------------------------------------------------------------ */

function createApi(ctx, rowConfig) {
  const cfg = rowConfig && typeof rowConfig === 'object' ? rowConfig : {}
  const scanCfg = cfg.scan && typeof cfg.scan === 'object' ? cfg.scan : cfg
  const clamp = (value, fallback, min, max) => {
    const n = Number(value)
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback
  }
  const MAX_FILE = clamp(scanCfg.maxFileBytes, 4 * 1024 * 1024, 64 * 1024, 32 * 1024 * 1024)
  const MAX_COPY = clamp(scanCfg.copyMaxBytes, 32 * 1024 * 1024, 64 * 1024, 512 * 1024 * 1024)

  const mcpApi = createMcpApi(ctx, cfg)

  const HOME = os.homedir()
  const DSH = dshHome()
  const ROOT = path.join(DSH, 'mcp-skill-hub')
  const STATE_FILE = path.join(ROOT, 'state.json')
  const TRASH_DIR = path.join(ROOT, 'trash')
  const TMP_DIR = path.join(ROOT, 'tmp')

  const configExtraRoots = (Array.isArray(scanCfg.extraRoots) ? scanCfg.extraRoots : [])
    .map((item) => (typeof item === 'string' ? { path: item } : item))
    .filter((item) => item && typeof item.path === 'string')
  const extraSkillDirs = Array.isArray(scanCfg.skillDirs) ? scanCfg.skillDirs.filter((d) => d && typeof d.rel === 'string') : []

  class ApiError extends Error {
    constructor(message, status) {
      super(message)
      this.name = 'ApiError'
      this.status = status || 400
    }
  }
  const fail = (message, status) => {
    throw new ApiError(message, status)
  }

  /* ---------------- own state ---------------- */

  async function readState() {
    try {
      const data = JSON.parse(await fsp.readFile(STATE_FILE, 'utf8'))
      return {
        extraRoots: Array.isArray(data.extraRoots) ? data.extraRoots : [],
        trash: Array.isArray(data.trash) ? data.trash : [],
        marketSources: Array.isArray(data.marketSources) ? data.marketSources : [],
        customSources: Array.isArray(data.customSources) ? data.customSources : [],
        hiddenSources: Array.isArray(data.hiddenSources) ? data.hiddenSources : [],
      }
    } catch {
      return { extraRoots: [], trash: [], marketSources: [], customSources: [], hiddenSources: [] }
    }
  }

  async function writeState(state) {
    await fsp.mkdir(ROOT, { recursive: true })
    const tmp = path.join(ROOT, `state-${Date.now()}.tmp`)
    await fsp.writeFile(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8')
    await fsp.rename(tmp, STATE_FILE)
  }

  /* ---------------- backup / atomic write / move ---------------- */

  async function writeTextAtomic(abs, text) {
    await fsp.mkdir(path.dirname(abs), { recursive: true })
    const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.tmp-${Date.now()}`)
    await fsp.writeFile(tmp, text, 'utf8')
    await fsp.rename(tmp, abs)
    return { backup: undefined }
  }

  async function copyDirTree(src, dest, stats) {
    await fsp.mkdir(dest, { recursive: true })
    const entries = await fsp.readdir(src, { withFileTypes: true })
    for (const ent of entries) {
      if (COPY_SKIP.has(ent.name)) continue
      const from = path.join(src, ent.name)
      const to = path.join(dest, ent.name)
      if (ent.isDirectory()) {
        await copyDirTree(from, to, stats)
      } else if (ent.isSymbolicLink()) {
        const link = await fsp.readlink(from).catch(() => undefined)
        if (link === undefined) continue
        await fsp.symlink(link, to).catch(() => fsp.copyFile(from, to).catch(() => {}))
      } else {
        const st = await fsp.stat(from).catch(() => undefined)
        if (!st || !st.isFile()) continue
        stats.bytes += st.size
        stats.files += 1
        if (stats.bytes > MAX_COPY) fail('技能内容过大，已中止（默认上限 32MB，可用 scan.copyMaxBytes 调整）')
        await fsp.copyFile(from, to)
      }
    }
  }

  /* ---------------- scopes ---------------- */

  function workspaceList() {
    try {
      const list = typeof ctx.workspaceRegistry?.list === 'function' ? ctx.workspaceRegistry.list() : []
      return Array.isArray(list) ? list.filter((w) => w && typeof w.path === 'string') : []
    } catch {
      return []
    }
  }

  async function scopes() {
    const state = await readState()
    const out = []
    const seen = new Set()
    const push = async (id, root, label, type) => {
      let abs
      try {
        abs = path.resolve(root)
      } catch {
        return
      }
      const key = abs.toLowerCase()
      if (seen.has(key)) return
      seen.add(key)
      out.push({ id, root: abs, label, type, missing: !(await dirExists(abs)) })
    }
    for (const w of workspaceList()) {
      const abs = path.resolve(w.path)
      const base = path.basename(abs)
      const title = typeof w.title === 'string' && w.title.trim() ? w.title.trim() : ''
      await push(`project:${w.id}`, abs, title ? (title === base ? title : title + ' · ' + base) : base, 'project')
    }
    for (const e of [...state.extraRoots, ...configExtraRoots]) {
      if (!e || typeof e.path !== 'string') continue
      const abs = path.resolve(e.path)
      const base = path.basename(abs)
      const label = typeof e.label === 'string' && e.label.trim() ? e.label.trim() : base
      await push(`dir:${hashId(abs.toLowerCase())}`, abs, label + '（自定义目录）', 'project')
    }
    await push('global', HOME, '全局用户目录 ~', 'global')
    return out
  }

  /** Every `~/.<tool>/skills` directory on the machine, discovered by convention. */
  async function discoveredGlobalSkillDirs() {
    const out = []
    let entries = []
    try {
      entries = await fsp.readdir(HOME, { withFileTypes: true })
    } catch {
      return out
    }
    for (const ent of entries) {
      if (!ent.isDirectory() && !ent.isSymbolicLink()) continue
      const name = ent.name
      if (!name.startsWith('.') || name === '.dsh') continue
      if (['.git', '.cache', '.npm', '.config', '.local', '.vscode', '.dotnet', '.nuget'].includes(name)) continue
      const rel = name + '/skills'
      if (await dirExists(path.join(HOME, rel))) {
        const tool = name.replace(/^\./, '')
        out.push({ rel, short: titleCaseTool(tool), label: `执行器技能 · ~/${rel}`, client: tool })
      }
    }
    return out
  }

  async function skillSpecs(scope) {
    const base = scope.type === 'global' ? GLOBAL_SKILL_DIRS : PROJECT_SKILL_DIRS
    const extra = extraSkillDirs
      .filter((d) => (scope.type === 'global' ? d.global === true : d.project !== false))
      .map((d) => ({ rel: d.rel, label: d.label || d.rel, client: d.client || '自定义', readOnly: d.readOnly === true }))
    const found = scope.type === 'global' ? await discoveredGlobalSkillDirs() : []
    const seen = new Set()
    return [...base, ...extra, ...found].filter((d) => {
      const key = d.rel.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  /**
   * Every place the machine is read from, as one flat list of sources. The page
   * groups by source (one card each) and only lists a source's items once the
   * card is opened; `targetId` for writes is the same string as `sourceId`.
   */
  async function sources(options = {}) {
    const state = await readState()
    const hidden = new Set(state.hiddenSources.map(String))
    // 用户从未添加任何自定义扫描来源时，默认只扫 DSH 技能库：其余约定来源
    // （项目 .claude/skills、共享池、~/.<tool>/skills 等）视为停用，不出现在
    // 扫描与列表里。一旦添加过自定义来源（扫描意图明确），恢复完整约定扫描。
    const noCustomYet = state.customSources.length === 0
    // 停用校验要能看到被默认规则排除的来源，否则用户无法把它们显式停用。
    const applyDefaultRule = options.applyDefaultRule !== false
    // 恢复校验同样要能看到"已停用"的来源，否则先把 hidden 读进来就会被过滤掉。
    const includeHidden = options.includeHidden === true
    const list = await scopes()
    const out = []
    const push = async (entry) => {
      if (!includeHidden && hidden.has(entry.sourceId)) return
      // 默认（用户未添加任何自定义来源）只扫描全局用户库 ~/.dsh/skills：
      // 项目级 .dsh/skills 与其它约定来源一律不进默认扫描。
      if (applyDefaultRule && noCustomYet && !(entry.dsh && entry.scopeType === 'global')) return
      out.push(entry)
    }
    for (const scope of list) {
      for (const spec of await skillSpecs(scope)) {
        const abs = path.join(scope.root, native(spec.rel))
        await push({
          sourceId: `skill|${scope.id}|${spec.rel}`,
          kind: 'skill',
          scopeId: scope.id,
          scopeLabel: scope.label,
          scopeType: scope.type,
          scopeRoot: toPosix(scope.root),
          rel: spec.rel,
          path: toPosix(abs),
          pathDisplay: displayPath(abs, HOME),
          short: spec.short || spec.client || spec.rel,
          label: `${scope.label} · ${spec.label}`,
          client: spec.client,
          readOnly: spec.readOnly === true,
          dsh: spec.dsh === true,
          custom: false,
          exists: await dirExists(abs),
          missingScope: scope.missing,
        })
      }
    }
    for (const raw of state.customSources) {
      const source = normalizeCustomSource(raw)
      if (!source) continue
      const abs = source.path
      await push({
        sourceId: source.id,
        kind: 'skill',
        scopeId: source.scopeId,
        scopeLabel: source.label,
        scopeType: 'custom',
        scopeRoot: toPosix(path.dirname(abs)),
        rel: source.rel,
        path: toPosix(abs),
        pathDisplay: displayPath(abs, HOME),
        short: source.short,
        label: source.label + ' · ' + source.short,
        client: '自定义',
        readOnly: false,
        dsh: false,
        custom: true,
        exists: await dirExists(abs),
        missingScope: !(await dirExists(path.dirname(abs))),
      })
    }
    return out
  }

  function normalizeCustomSource(raw) {
    if (!raw || typeof raw !== 'object') return undefined
    const abs = typeof raw.path === 'string' ? path.resolve(raw.path) : ''
    if (!abs) return undefined
    const rel = path.basename(abs)
    const id = String(raw.id || `skill|custom:${hashId(abs.toLowerCase())}|${rel}`)
    // A skills folder is usually named `skills`; the interesting label is its parent.
    const meaningful = /^skills$/i.test(rel) ? path.basename(path.dirname(abs)) : rel.replace(/\.(jsonc?|json)$/i, '').replace(/^\.+/, '')
    const short = String(raw.short || raw.label || titleCaseTool(meaningful) || rel)
    return {
      id,
      kind: 'skill',
      path: abs,
      rel,
      scopeId: id.split('|')[1],
      label: String(raw.label || short),
      short,
    }
  }

  /* ---------------- reading the inventory ---------------- */

  async function liveSkillNames() {
    try {
      if (typeof ctx.skills?.list !== 'function') return { names: new Set(), total: 0 }
      const list = await ctx.skills.list({})
      const names = new Set((Array.isArray(list) ? list : []).map((s) => String(s && s.name ? s.name : '')).filter(Boolean))
      return { names, total: names.size }
    } catch {
      return { names: new Set(), total: 0 }
    }
  }

  async function readSkillItems(spec, scope, notices) {
    const dirAbs = path.join(scope.root, native(spec.rel))
    let dirents
    try {
      dirents = await fsp.readdir(dirAbs, { withFileTypes: true })
    } catch (error) {
      if (error && error.code !== 'ENOENT') notices.push({ file: toPosix(dirAbs), error: '无法读取目录：' + (error.message || error) })
      return []
    }
    const items = []
    for (const ent of dirents) {
      if (!ent.isDirectory() && !ent.isSymbolicLink()) continue
      if (COPY_SKIP.has(ent.name) || ent.name.startsWith('.')) continue
      const dir = path.join(dirAbs, ent.name)
      const mdPath = path.join(dir, 'SKILL.md')
      let read
      try {
        if (!(await fileExists(mdPath))) continue
        read = await readTextCapped(mdPath, MAX_FILE)
      } catch {
        continue
      }
      if (!read) continue
      const { meta, body } = parseFrontmatter(read.text)
      const description = meta.description && meta.description.trim() ? meta.description.trim() : firstParagraph(body)
      items.push({
        id: `skill|${scope.id}|${spec.rel}|${ent.name}`,
        kind: 'skill',
        name: meta.name || ent.name,
        dirName: ent.name,
        scopeId: scope.id,
        scopeLabel: scope.label,
        scopeType: scope.type,
        dir: toPosix(dir),
        file: toPosix(mdPath),
        rel: `${spec.rel}/${ent.name}`,
        formatLabel: spec.label,
        client: spec.client,
        readOnly: spec.readOnly === true,
        description,
        whenToUse: meta.whenToUse || '',
        meta,
        size: read.size,
        mtimeMs: read.mtimeMs,
        truncated: read.truncated,
      })
    }
    return items
  }


  async function scan() {
    const list = await scopes()
    const all = await sources()
    const notices = []
    const items = []
    const live = await liveSkillNames()
    for (const source of all) {
      const scope = { id: source.scopeId, root: native(source.scopeRoot), label: source.scopeLabel, type: source.scopeType, missing: source.missingScope }
      const spec = { rel: source.rel, label: source.label, client: source.client, readOnly: source.readOnly, short: source.short, dsh: source.dsh }
      const found = await readSkillItems(spec, scope, notices)
      for (const item of found) {
        item.sourceId = source.sourceId
        item.sourceName = source.short
        item.sourcePath = source.path
      }
      items.push(...found)
    }
    for (const item of items) if (item.kind === 'skill') item.live = live.names.has(item.name)

    // Which skill names already live in a DSH library, so the page can offer
    // “从 DSH 移除” instead of a second install of the same thing.
    const dshSkillSources = all.filter((source) => source.kind === 'skill' && source.dsh).map((source) => source.sourceId)
    const dshCopies = new Map()
    for (const item of items) {
      if (item.kind !== 'skill' || !dshSkillSources.includes(item.sourceId)) continue
      if (!dshCopies.has(item.name.toLowerCase())) dshCopies.set(item.name.toLowerCase(), item.sourceId)
    }
    for (const item of items) {
      if (item.kind !== 'skill') continue
      item.inDsh = dshCopies.has(item.name.toLowerCase())
      item.dshSourceId = dshCopies.get(item.name.toLowerCase()) || ''
      item.isDshCopy = dshSkillSources.includes(item.sourceId)
    }

    const bySource = new Map()
    for (const source of [...all]) bySource.set(source.sourceId, { ...source, count: 0, live: 0 })
    for (const item of items) {
      const bucket = bySource.get(item.sourceId)
      if (!bucket) continue
      bucket.count += 1
      if (item.live) bucket.live += 1
    }
    const sourceList = Array.from(bySource.values())
      .filter((source) => !(source.optional === true && !source.exists && source.count === 0))
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'skill' ? -1 : 1) || b.count - a.count || String(a.short).localeCompare(String(b.short)))

    const skills = items.filter((i) => i.kind === 'skill')
    return {
      generatedAt: new Date().toISOString(),
      scopes: list.map((s) => ({ id: s.id, label: s.label, root: toPosix(s.root), type: s.type, missing: s.missing })),
      sources: sourceList,
      items,
      notices,
      dshTargets: {
        skill: sourceList.filter((s) => s.kind === 'skill' && s.dsh && !s.readOnly).map((s) => s.sourceId),
      },
      counts: {
        projects: list.filter((s) => s.type === 'project').length,
        scopes: list.length,
        sources: sourceList.length,
        skillDirs: new Set(skills.map((i) => i.dir)).size,
        skills: skills.length,
        liveSkills: live.total,
        writable: items.filter((i) => !i.readOnly).length,
      },
      paths: { home: toPosix(HOME), dshHome: toPosix(DSH), hub: toPosix(ROOT), trash: toPosix(TRASH_DIR) },
    }
  }

  async function findItem(id) {
    const wanted = String(id || '')
    const snapshot = await scan()
    const item = snapshot.items.find((i) => i.id === wanted)
    if (!item) fail(`找不到条目（可能已被移动或改名，请重新扫描）：${wanted}`, 404)
    return item
  }

  /* ---------------- targets ---------------- */

  async function targets(kind) {
    const all = await sources()
    const out = []
    for (const source of all) {
      if (source.readOnly) continue
      // `secretsOnly` sources (the global Claude file) are editable entry by entry
      // — that is what makes 停用/编辑/删除 work there — but they are not offered
      // as an *install* target: pushing a brand-new server into somebody else's
      // whole config is a different, riskier act than editing a key it already has.
      if (source.secretsOnly) continue
      if (kind && source.kind !== kind) continue
      out.push({
        id: source.sourceId,
        kind: source.kind,
        scopeId: source.scopeId,
        scopeLabel: source.scopeLabel,
        scopeType: source.scopeType,
        path: source.path,
        pathDisplay: source.pathDisplay,
        fileKey: source.fileKey,
        short: source.short,
        label: source.label,
        client: source.client,
        dsh: source.dsh === true,
        custom: source.custom === true,
        exists: source.exists,
        missingScope: source.missingScope,
      })
    }
    return { targets: out }
  }

  async function resolveTarget(targetId, kind) {
    const wanted = String(targetId || '')
    const all = await targets(kind)
    const target = all.targets.find((t) => t.id === wanted)
    if (!target) fail(`写入目标不存在（只能写入扫描到的项目/全局目录，可用 list_targets 查看）：${wanted}`, 404)
    if (target.missingScope) fail(`该目录当前不存在：${target.path}`, 400)
    return target
  }

  /* ---------------- validation ---------------- */

  function safeName(name, what = '名称') {
    const value = String(name ?? '').trim()
    if (!value) fail(`${what}：不能为空`)
    if (value.length > 64) fail(`${what}：最长 64 个字符（当前 ${value.length}）`)
    if (/[\\/:*?"<>|\u0000-\u001f]/.test(value)) fail(`${what}：不能包含路径分隔符或特殊字符`)
    if (value === '.' || value === '..' || value.startsWith('.')) fail(`${what}：不能以“.”开头`)
    return value
  }

  function safeRel(rel) {
    const value = String(rel ?? '').replace(/\\/g, '/').replace(/^\/+/, '')
    const parts = value.split('/').filter((p) => p && p !== '.')
    if (!parts.length) fail('上传文件缺少相对路径')
    if (parts.some((p) => p === '..' || p.startsWith('~'))) fail('上传文件路径越界')
    if (parts.some((p) => p.startsWith('.'))) fail('上传文件里不允许隐藏文件/目录')
    return parts.join('/')
  }

  /** Paths inside an already-discovered tree: dotted names are normal there, traversal is not. */
  function safeTreeRel(rel) {
    const value = String(rel ?? '').replace(/\\/g, '/').replace(/^\/+/, '')
    const parts = value.split('/').filter((p) => p && p !== '.')
    if (!parts.length) fail('缺少文件路径')
    if (parts.some((p) => p === '..' || p.startsWith('~') || /[\u0000-\u001f:*?"<>|]/.test(p))) fail('文件路径越界或非法：' + value)
    return parts.join('/')
  }

  function expandHome(p) {
    const value = String(p || '')
    if (value === '~') return HOME
    if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(HOME, value.slice(2))
    return value
  }

  async function findSkillRoot(dir) {
  const queue = [dir]
    for (let depth = 0; depth < 3 && queue.length; depth += 1) {
      const size = queue.length
      for (let i = 0; i < size; i += 1) {
        const current = queue.shift()
        if (await fileExists(path.join(current, 'SKILL.md'))) return current
        if (depth < 2) {
          const entries = await fsp.readdir(current, { withFileTypes: true }).catch(() => [])
          for (const ent of entries) if (ent.isDirectory() && !COPY_SKIP.has(ent.name)) queue.push(path.join(current, ent.name))
        }
      }
    }
    return undefined
  }

  async function copySkillDir(fromDir, toParent, name, overwrite) {
    const dest = path.join(toParent, name)
    if (await dirExists(dest)) {
      if (!overwrite) fail(`技能「${name}」已存在于 ${toPosix(dest)}；如需覆盖请勾选“覆盖”`)
      await fsp.rm(dest, { recursive: true, force: true })
    }
    const stats = { bytes: 0, files: 0 }
    try {
      await copyDirTree(fromDir, dest, stats)
    } catch (error) {
      await fsp.rm(dest, { recursive: true, force: true }).catch(() => {})
      throw error instanceof ApiError ? error : new ApiError('复制失败：' + (error.message || error))
    }
    if (!(await fileExists(path.join(dest, 'SKILL.md')))) {
      await fsp.rm(dest, { recursive: true, force: true }).catch(() => {})
      fail('来源目录里没有 SKILL.md，已回滚')
    }
    return { ok: true, action: 'skill.copy', dir: toPosix(dest), name, files: stats.files, bytes: stats.bytes, from: toPosix(fromDir) }
  }

  async function extractZip(abs) {
    const dest = path.join(TMP_DIR, `zip-${Date.now()}-${hashId(abs)}`)
    await fsp.mkdir(dest, { recursive: true })
    const error = await new Promise((resolve) => {
      execFile('tar', ['-xf', abs, '-C', dest], { timeout: 120000, windowsHide: true }, (err) => resolve(err))
    })
    if (error) {
      await fsp.rm(dest, { recursive: true, force: true }).catch(() => {})
      fail(`解压失败（需要系统 tar 支持 zip；Windows 10+/macOS/Linux 默认可用）。请改用技能文件夹上传。原因：${error.message || error}`)
    }
    return dest
  }

  /**
   * Removal must be provably gone, not just “we deleted it”. Re-read the machine
   * after the write: report whether this exact entry disappeared, and whether the
   * same name still exists elsewhere (the usual reason a row “comes back”).
   */
  async function removalReport(kind, name, id) {
    const snapshot = await scan()
    const exact = snapshot.items.find((item) => item.id === id)
    const elsewhere = snapshot.items.filter((item) => item.kind === kind && String(item.name).toLowerCase() === String(name).toLowerCase())
    return {
      gone: !exact,
      remaining: elsewhere.map((item) => ({ id: item.id, sourceName: item.sourceName, file: item.file || item.dir })),
      note: exact
        ? '移除后重新扫描仍然存在，请把上面的备份路径发给我排查。'
        : elsewhere.length
          ? '本条已移除；同名条目仍存在于其他文件，所以列表里还会看到它们。'
          : '已确认移除：重新扫描后本机不再有这一条。',
    }
  }

  /* ---------------- market: configurable sources, sync, browse, install ---------------- */

  const MARKET_DIR = path.join(ROOT, 'market')
  const MARKET_KINDS = ['github-cdn', 'git', 'dir', 'http']
  const DEFAULT_MARKET_SOURCES = [
    {
      id: 'anthropics-skills',
      kind: 'github-cdn',
      label: 'Anthropic 官方技能库（GitHub · jsDelivr 公共 CDN）',
      repo: 'anthropics/skills',
      ref: 'main',
      options: { prefix: 'skills/', maxSkills: 60 },
      builtin: true,
    },
  ]

  const marketCfg = scanCfg.market && typeof scanCfg.market === 'object' ? scanCfg.market : {}
  const MARKET_TIMEOUT = clamp(marketCfg.timeoutMs, 20000, 2000, 120000)
  const MARKET_FILE_MAX = clamp(marketCfg.maxFileBytes, 2 * 1024 * 1024, 64 * 1024, 16 * 1024 * 1024)
  const MARKET_TOTAL_MAX = clamp(marketCfg.maxItemBytes, 12 * 1024 * 1024, 1024 * 1024, 128 * 1024 * 1024)
  const GIT_BINARY = typeof marketCfg.gitBinary === 'string' && marketCfg.gitBinary.trim() ? marketCfg.gitBinary.trim() : 'git'

  function normalizeSource(raw) {
    if (!raw || typeof raw !== 'object') return undefined
    const kind = MARKET_KINDS.includes(String(raw.kind)) ? String(raw.kind) : ''
    if (!kind) return undefined
    const id = String(raw.id || kind + '-' + hashId(String(raw.url || raw.repo || raw.path || Math.random()))).slice(0, 64)
    return {
      id,
      kind,
      label: String(raw.label || id),
      url: typeof raw.url === 'string' ? raw.url.trim() : '',
      repo: typeof raw.repo === 'string' ? raw.repo.trim() : '',
      ref: typeof raw.ref === 'string' ? raw.ref.trim() : '',
      path: typeof raw.path === 'string' ? raw.path.trim() : '',
      enabled: raw.enabled !== false,
      builtin: raw.builtin === true,
      options: raw.options && typeof raw.options === 'object' ? raw.options : {},
    }
  }

  /**
   * 市场源草稿校验：添加与编辑走同一套规则，避免两条路径对同一类型说法不一致。
   * dir 会把路径解析成绝对路径（目录必须已存在），其余类型只查必填项。
   */
  async function validateMarketDraft(draft) {
    if (!MARKET_KINDS.includes(draft.kind)) fail('市场类型不对，可选：' + MARKET_KINDS.join(' / '))
    if (draft.kind === 'dir') {
      if (!draft.path) fail('本地目录市场需要填 path')
      const abs = path.resolve(expandHome(draft.path))
      if (!(await dirExists(abs))) fail('目录不存在：' + toPosix(abs))
      draft.path = abs
    }
    if (draft.kind === 'http') {
      if (!/^https?:\/\//i.test(draft.url)) fail('该类市场需要 http(s) 地址')
    }
    if (draft.kind === 'git' && !draft.url && !draft.repo) fail('git 市场需要 url 或 repo')
    if (draft.kind === 'github-cdn' && !draft.repo && !/github\.com/.test(draft.url)) fail('github-cdn 市场需要 repo（owner/name）或 GitHub 仓库地址')
    return draft
  }

  function configMarketSources() {
    return (Array.isArray(marketCfg.sources) ? marketCfg.sources : []).map(normalizeSource).filter(Boolean)
  }

  function marketCacheDir(id) {
    return path.join(MARKET_DIR, String(id).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 48))
  }

  /** 内置是按 id 认定的事实：状态行只是覆盖它的字段，不能让它变成"非内置"。 */
  function isBuiltinMarketSource(id) {
    return DEFAULT_MARKET_SOURCES.some((s) => s.id === id)
  }

  async function marketSources() {
    const state = await readState()
    const byId = new Map()
    const configIds = new Set(configMarketSources().map((s) => s.id))
    for (const raw of [...DEFAULT_MARKET_SOURCES, ...state.marketSources, ...configMarketSources()]) {
      const source = normalizeSource(raw)
      if (source) byId.set(source.id, source)
    }
    const out = []
    for (const source of byId.values()) {
      const meta = await readMarketMeta(source.id)
      out.push({ ...source, fromConfig: configIds.has(source.id), builtin: isBuiltinMarketSource(source.id), cacheDir: toPosix(marketCacheDir(source.id)), ...meta })
    }
    return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label))
  }

  async function readMarketMeta(id) {
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(marketCacheDir(id), 'meta.json'), 'utf8'))
      return { lastSyncAt: meta.lastSyncAt || 0, status: meta.status || 'never', error: meta.error || '', counts: meta.counts || {} }
    } catch {
      return { lastSyncAt: 0, status: 'never', error: '', counts: {} }
    }
  }

  async function readMarketIndex(id) {
    try {
      const index = JSON.parse(await fsp.readFile(path.join(marketCacheDir(id), 'index.json'), 'utf8'))
      return {
        sourceId: id,
        skills: Array.isArray(index.skills) ? index.skills : [],
        generatedAt: index.generatedAt || 0,
        localDir: index.localDir || '',
        error: index.error || '',
      }
    } catch {
      return { sourceId: id, skills: [], generatedAt: 0, localDir: '', error: '' }
    }
  }

  async function writeMarketIndex(id, payload) {
    const dir = marketCacheDir(id)
    await fsp.mkdir(dir, { recursive: true })
    await fsp.writeFile(path.join(dir, 'index.json'), JSON.stringify(payload, null, 2), 'utf8')
    await fsp.writeFile(
      path.join(dir, 'meta.json'),
      JSON.stringify({ lastSyncAt: Date.now(), status: payload.error ? 'error' : 'ok', error: payload.error || '', counts: payload.counts || {} }, null, 2),
      'utf8',
    )
  }

  async function httpFetchBytes(url, cap) {
    const target = String(url || '')
    if (!/^https?:\/\//i.test(target)) fail('只允许 http(s) 市场地址：' + target)
    let lastError = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), MARKET_TIMEOUT)
      try {
        const response = await fetch(target, { signal: controller.signal, headers: { 'user-agent': 'dsh-mcp-skill-hub/1.0', accept: '*/*' } })
        if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + response.statusText)
        const buffer = Buffer.from(await response.arrayBuffer())
        if (buffer.length > (cap || MARKET_FILE_MAX)) throw new Error('内容过大（' + buffer.length + ' 字节）')
        return buffer
      } catch (error) {
        lastError = error
        const text = String((error && error.message) || error)
        const status = /HTTP (\d{3})/.exec(text)
        // 4xx（除 429）与体积超限是定论，重试只会更慢；5xx、超时、连接重置值得再试。
        if (status && Number(status[1]) < 500 && Number(status[1]) !== 429) break
        if (!status && !/abort|timeout|RESET|ECONN|ETIMEDOUT|fetch failed|socket/i.test(text)) break
        if (attempt === 2) break
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
      } finally {
        clearTimeout(timer)
      }
    }
    const cause = lastError && lastError.cause ? String(lastError.cause.code || lastError.cause.message || lastError.cause) : ''
    const detail = String((lastError && lastError.message) || lastError || '未知错误')
    if (/abort/i.test(detail)) fail('市场请求超时（' + Math.round(MARKET_TIMEOUT / 1000) + 's）：' + target)
    fail('市场请求失败：' + target + ' · ' + detail + (cause ? ' · ' + cause : ''))
    return Buffer.alloc(0)
  }

  async function httpFetchText(url, cap) {
    const buffer = await httpFetchBytes(url, cap)
    return { text: buffer.toString('utf8'), bytes: buffer.length }
  }

  async function httpFetchJson(url) {
    const { text } = await httpFetchText(url, MARKET_FILE_MAX)
    try {
      return JSON.parse(text)
    } catch (error) {
      fail('返回内容不是 JSON：' + (error && error.message))
    }
    return undefined
  }

  function execGit(args, cwd) {
    return new Promise((resolve) => {
      execFile(GIT_BINARY, args, { cwd, timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) =>
        resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }),
      )
    })
  }

  async function syncGitRepo(source) {
    const dir = marketCacheDir(source.id)
    const work = path.join(dir, 'repo')
    const url = source.url || (source.repo ? 'https://github.com/' + source.repo.replace(/^\/+|\.git$/g, '') + '.git' : '')
    if (!url) fail('git 源缺少仓库地址（url 或 repo）')
    const ref = source.ref || 'HEAD'
    if (await dirExists(path.join(work, '.git'))) {
      const fetchResult = await execGit(['fetch', '--depth', '1', 'origin', ref], work)
      if (!fetchResult.error) {
        await execGit(['reset', '--hard', 'FETCH_HEAD'], work)
        await execGit(['clean', '-fd'], work)
        return work
      }
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
    }
    await fsp.mkdir(dir, { recursive: true })
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
    const clone = await execGit(['clone', '--depth', '1', '--single-branch', ...(source.ref ? ['-b', source.ref] : []), url, work], dir)
    if (clone.error) fail('git clone 失败：' + String(clone.stderr || clone.error.message).slice(0, 400))
    return work
  }

  function sourceRepoWeb(source) {
    if (source.repo) return 'https://github.com/' + source.repo.replace(/^\/+/, '').replace(/\.git$/i, '')
    if (source.url && /github\.com/.test(source.url)) return source.url.replace(/\.git$/i, '')
    return ''
  }

  async function readSkillFileForIndex(mdPath) {
    const out = { name: '', description: '', whenToUse: '', bytes: 0 }
    try {
      const read = await readTextCapped(mdPath, MARKET_FILE_MAX)
      if (!read) return out
      out.bytes = read.size
      const { meta, body } = parseFrontmatter(read.text)
      out.name = meta.name || ''
      out.description = meta.description || firstParagraph(body)
      out.whenToUse = meta.whenToUse || ''
    } catch {
      /* keep defaults */
    }
    return out
  }

  /** Walk a real folder (git cache or dir source) for skills. */
  async function indexLocalTree(root, source) {
    const skills = []
    const prefix = String(source.options.prefix || '').replace(/^\/+|\/+$/g, '')
    const base = prefix ? path.join(root, native(prefix)) : root
    if (!(await dirExists(base))) return { skills }
    const stack = [{ dir: base, rel: '', depth: 0 }]
    const maxSkills = clamp(source.options.maxSkills, 120, 1, 500)
    let visited = 0
    while (stack.length && visited < 4000) {
      const current = stack.shift()
      visited += 1
      const entries = await fsp.readdir(current.dir, { withFileTypes: true }).catch(() => [])
      const dirs = []
      let skillMd = undefined
      for (const ent of entries) {
        if (COPY_SKIP.has(ent.name)) continue
        if (ent.isDirectory()) dirs.push(ent.name)
        else if (!skillMd && /^skill\.md$/i.test(ent.name)) skillMd = ent.name
      }
      if (skillMd && skills.length < maxSkills) {
        const info = await readSkillFileForIndex(path.join(current.dir, skillMd))
        skills.push({
          name: info.name || path.basename(current.dir),
          dirName: path.basename(current.dir),
          description: info.description,
          whenToUse: info.whenToUse,
          homepage: sourceRepoWeb(source),
          dir: toPosix(current.dir),
          files: (await listDirTree(current.dir, 2, 80)).map((f) => ({ path: f.path, dir: f.dir, bytes: f.bytes })),
          bytes: info.bytes,
        })
      }
      for (const name of dirs) {
        if (current.depth < 5) stack.push({ dir: path.join(current.dir, name), rel: current.rel ? current.rel + '/' + name : name, depth: current.depth + 1 })
      }
    }
    return { skills }
  }

  /* ---- github-cdn: GitHub through the jsDelivr public CDN (works without raw access) ---- */

  async function jsDelivrFlat(repo, ref) {
    const url =
      'https://data.jsdelivr.com/v1/packages/gh/' + encodeURIComponent(repo).replace(/%2F/gi, '/') + '@' + encodeURIComponent(ref || 'main') + '?structure=flat'
    const doc = await httpFetchJson(url)
    const files = Array.isArray(doc.files) ? doc.files : Array.isArray(doc.default) ? doc.default : []
    return files.map((f) => String(f.name || '').replace(/^\/+/, '')).filter(Boolean)
  }

  /**
   * GitHub file mirrors, tried in order. This machine cannot resolve
   * raw.githubusercontent.com, so a CDN whose edge cache missed fails with a
   * DNS error while another edge may still serve the same file.
   */
  function cdnFileUrls(repo, ref, rel) {
    const clean = String(repo).replace(/^\/+/, '').replace(/\.git$/i, '')
    const branch = ref || 'main'
    const parts = String(rel).split('/').filter(Boolean).map(encodeURIComponent).join('/')
    return [
      'https://cdn.jsdelivr.net/gh/' + clean + '@' + branch + '/' + parts,
      'https://gcore.jsdelivr.net/gh/' + clean + '@' + branch + '/' + parts,
      'https://fastly.jsdelivr.net/gh/' + clean + '@' + branch + '/' + parts,
      'https://cdn.statically.io/gh/' + clean + '/' + branch + '/' + parts,
    ]
  }

  async function cdnFetch(repo, ref, rel, cap) {
    const urls = cdnFileUrls(repo, ref, rel)
    let last = null
    for (const url of urls) {
      try {
        return { buffer: await httpFetchBytes(url, cap), url }
      } catch (error) {
        last = error
      }
    }
    const detail = String((last && last.message) || last || '未知错误')
    fail('CDN 各镜像都取不到这个文件（多为上游 raw.githubusercontent.com 不可达）：' + rel + ' · ' + detail.slice(0, 220))
    return { buffer: Buffer.alloc(0), url: '' }
  }

  function cdnFileUrl(repo, ref, rel) {
    return cdnFileUrls(repo, ref, rel)[0]
  }

  async function indexGithubCdn(source) {
    const repo = source.repo || String(source.url || '').replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '')
    if (!repo || !repo.includes('/')) fail('github-cdn 源需要 repo（owner/name）或 GitHub 仓库 URL')
    const ref = source.ref || 'main'
    const all = await jsDelivrFlat(repo, ref)
    const prefix = String(source.options.prefix || '').replace(/^\/+|\/+$/g, '')
    const paths = prefix ? all.filter((p) => p === prefix || p.startsWith(prefix + '/')) : all
    const skills = []
    const maxSkills = clamp(source.options.maxSkills, 60, 1, 300)
    const skillMdPaths = paths.filter((p) => /(^|\/)SKILL\.md$/i.test(p))
    const isDirPath = (candidate) => paths.some((other) => other !== candidate && other.startsWith(candidate + '/'))
    for (const md of skillMdPaths.slice(0, maxSkills)) {
      const dir = md.split('/').slice(0, -1).join('/')
      const dirName = dir.split('/').pop() || 'skill'
      const files = paths
        .filter((p) => p.startsWith(dir + '/'))
        .map((p) => ({ path: p.slice(dir.length + 1), dir: isDirPath(p) }))
      let displayName = dirName
      let description = ''
      let whenToUse = ''
      let bytes = 0
      try {
        const fetched = await cdnFetch(repo, ref, md, 512 * 1024)
        const text = fetched.buffer.toString('utf8')
        bytes = fetched.buffer.length
        const parsed = parseFrontmatter(text)
        displayName = parsed.meta.name || dirName
        description = parsed.meta.description || firstParagraph(parsed.body)
        whenToUse = parsed.meta.whenToUse || ''
        const cacheTo = path.join(marketCacheDir(source.id), 'files', native(dir))
        await fsp.mkdir(cacheTo, { recursive: true })
        await fsp.writeFile(path.join(cacheTo, 'SKILL.md'), text, 'utf8')
      } catch (error) {
        description = '（读取 SKILL.md 失败：' + String((error && error.message) || error).slice(0, 140) + '）'
      }
      skills.push({
        name: displayName,
        dirName,
        description,
        whenToUse,
        homepage: 'https://github.com/' + repo + '/blob/' + ref + '/' + md,
        remote: { repo, ref, dir },
        files,
        bytes,
      })
    }
    return { skills, fileCount: paths.length }
  }

  /* ---- http JSON index in the hub's own market format ---- */

  function normalizeHttpIndex(doc, source) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) fail('市场索引必须是 JSON 对象')
    const skills = []
    for (const raw of Array.isArray(doc.skills) ? doc.skills : []) {
      if (!raw || typeof raw !== 'object' || !raw.name) continue
      const files = (Array.isArray(raw.files) ? raw.files : []).map((f) => {
        const path = typeof f === 'string' ? f : String((f && f.path) || '')
        return {
          path: safeTreeRel(path),
          inline: f && typeof f === 'object' && typeof f.content === 'string' && f.encoding !== 'base64' ? f.content : undefined,
          base64: f && typeof f === 'object' && typeof f.content === 'string' && f.encoding === 'base64' ? f.content : undefined,
          url: f && typeof f === 'object' && typeof f.url === 'string' ? f.url : undefined,
        }
      })
      if (!files.some((f) => /(^|\/)SKILL\.md$/i.test(f.path))) continue
      skills.push({
        name: safeName(raw.name, '技能名称'),
        dirName: safeName(raw.dirName || raw.name, '技能名称'),
        description: String(raw.description || ''),
        whenToUse: String(raw.whenToUse || ''),
        homepage: String(raw.homepage || source.url || ''),
        remote: { index: true, files },
        files: files.map((f) => ({ path: f.path, dir: false })),
      })
    }
    return { skills }
  }

  async function buildMarketIndex(source) {
    const payload = { sourceId: source.id, kind: source.kind, label: source.label, generatedAt: Date.now(), skills: [], error: '', counts: {} }
    try {
      if (source.kind === 'git') {
        const work = await syncGitRepo(source)
        const built = await indexLocalTree(work, source)
        payload.skills = built.skills
        payload.localDir = toPosix(work)
      } else if (source.kind === 'dir') {
        if (!source.path) fail('dir 源缺少本地路径')
        const work = path.resolve(expandHome(source.path))
        if (!(await dirExists(work))) fail('本地市场目录不存在：' + toPosix(work))
        const built = await indexLocalTree(work, source)
        payload.skills = built.skills
        payload.localDir = toPosix(work)
      } else if (source.kind === 'github-cdn') {
        const built = await indexGithubCdn(source)
        payload.skills = built.skills
        payload.fileCount = built.fileCount
      } else if (source.kind === 'http') {
        const doc = await httpFetchJson(source.url)
        const built = normalizeHttpIndex(doc, source)
        payload.skills = built.skills
      }
      payload.counts = { skills: payload.skills.length }
    } catch (error) {
      payload.error = String((error && error.message) || error).slice(0, 800)
    }
    payload.generatedAt = Date.now()
    await writeMarketIndex(source.id, payload)
    return payload
  }

  function marketIdOf(sourceId, kind, name) {
    return 'mkt|' + sourceId + '|' + kind + '|' + name
  }

  async function findMarketItem(id) {
    const parts = String(id || '').split('|')
    if (parts.length < 4 || parts[0] !== 'mkt') fail('市场条目 id 不对（应来自 market_browse）：' + id, 400)
    const sourceId = parts[1]
    const kind = parts[2]
    const name = parts.slice(3).join('|')
    const source = (await marketSources()).find((s) => s.id === sourceId)
    if (!source) fail('找不到市场源：' + sourceId, 404)
    const index = await readMarketIndex(sourceId)
    const list = kind === 'skill' ? index.skills : []
    const item = list.find((row) => row.name === name)
    if (!item) fail('市场里找不到「' + name + '」（源 ' + sourceId + ' 未同步或名称已变）', 404)
    return { source, index, kind, item }
  }

  function marketFilesOf(found) {
    return (found.item.files || []).map((f) => ({ path: f.path, dir: f.dir === true, bytes: f.bytes }))
  }

  function marketDefaultFile(files) {
    const plain = files.filter((f) => !f.dir)
    const skill = plain.find((f) => /(^|\/)SKILL\.md$/i.test(f.path))
    const readme = plain.find((f) => /(^|\/)readme\.md$/i.test(f.path))
    return (skill || readme || plain[0] || { path: '' }).path
  }

  async function marketFileBytes(found, wanted) {
    const files = marketFilesOf(found)
    const item = found.item
    const node = files.find((f) => f.path === wanted)
    if (!node) fail('这个市场条目里没有这个文件：' + wanted, 400)
    if (node.dir) return { path: wanted, kind: 'dir', buffer: Buffer.alloc(0), note: '这是一个目录，请展开后选择里面的文件' }
    const kind = fileKindOf(wanted)
    if (item.remote && item.remote.index) {
      const raw = (item.remote.files || []).find((f) => f.path === wanted)
      if (!raw) fail('索引里没有这个文件的内容：' + wanted, 404)
      if (typeof raw.inline === 'string') return { path: wanted, kind, buffer: Buffer.from(raw.inline, 'utf8') }
      if (typeof raw.base64 === 'string') return { path: wanted, kind, buffer: Buffer.from(raw.base64, 'base64') }
      if (raw.url) return { path: wanted, kind, buffer: await httpFetchBytes(raw.url, MARKET_FILE_MAX) }
      fail('索引里的这个文件既没有内容也没有下载地址：' + wanted, 400)
    }
    if (item.remote && item.remote.repo) {
      const rel2 = item.remote.dir ? item.remote.dir + '/' + wanted : wanted
      const cached = path.join(marketCacheDir(found.source.id), 'files', native(rel2))
      if (await fileExists(cached)) {
        const st = await fsp.stat(cached).catch(() => undefined)
        if (st && st.size <= MARKET_FILE_MAX) return { path: wanted, kind, buffer: await fsp.readFile(cached), fromCache: true }
      }
      const fetched = await cdnFetch(item.remote.repo, item.remote.ref, rel2, MARKET_FILE_MAX)
      await fsp.mkdir(path.dirname(cached), { recursive: true })
      await fsp.writeFile(cached, fetched.buffer).catch(() => {})
      return { path: wanted, kind, buffer: fetched.buffer, via: fetched.url.split('/')[2] }
    }
    if (item.dir) {
      const root = path.resolve(native(item.dir))
      const abs = path.resolve(root, native(wanted))
      if (!abs.startsWith(root)) fail('路径越界', 400)
      const st = await fsp.stat(abs).catch(() => undefined)
      if (!st || !st.isFile()) fail('读不到文件：' + wanted, 404)
      if (st.size > MARKET_FILE_MAX) fail('文件过大：' + wanted, 400)
      return { path: wanted, kind, buffer: await fsp.readFile(abs) }
    }
    fail('这个市场条目没有可读的文件来源', 400)
  }

  async function marketFileContent(found, rel) {
    const files = marketFilesOf(found)
    const wanted = rel ? safeTreeRel(rel) : marketDefaultFile(files)
    const got = await marketFileBytes(found, wanted)
    const kind = refineKind(got.kind, got.buffer)
    const text = kind === 'binary' || kind === 'dir' ? '' : got.buffer.toString('utf8')
    return {
      path: got.path,
      kind,
      text,
      bytes: got.buffer.length,
      note: got.note || (kind === 'binary' ? '二进制文件（字体、图片等）：预览不显示内容，安装时会原样复制' : undefined),
    }
  }

  function fileKindOf(rel) {
    const value = String(rel || '')
    if (/(^|\/)skill\.md$/i.test(value) || /\.(md|markdown|mdx)$/i.test(value)) return 'markdown'
    if (/\.jsonc?$/i.test(value)) return 'json'
    if (/\.(ya?ml|toml|ini|txt|log|js|mjs|cjs|ts|tsx|jsx|py|sh|ps1|bat|cmd|css|scss|html|xml|csv|tsv|go|rs|java|rb|php|sql|dockerfile)$/i.test(value)) return 'text'
    if (/\.(png|jpe?g|gif|webp|ico|bmp|tiff?|avif|svgz|zip|gz|tgz|bz2|xz|7z|rar|jar|war|woff2?|ttf|otf|eot|pdf|epub|exe|msi|dll|dylib|so|a|o|pyc|class|wasm|bin|node|lockb)$/i.test(value)) return 'binary'
    return 'text'
  }

  /** A NUL byte means the payload is not text, whatever the extension claims. */
  function refineKind(kind, buffer) {
    if (kind === 'binary' || kind === 'dir' || !buffer || buffer.length === 0) return kind
    if (buffer.includes(0)) return 'binary'
    return kind
  }

  async function installMarketSkill(found, targetId, name, overwrite) {
    const target = await resolveTarget(String(targetId || ''), 'skill')
    const finalName = safeName(name || found.item.dirName || found.item.name, '技能名称')
    const toParent = native(target.path)
    if (found.item.dir) {
      const result = await copySkillDir(native(found.item.dir), toParent, finalName, !!overwrite)
      return { ...result, action: 'market.install', kind: 'skill', source: found.source.label, via: found.index.localDir ? 'local-tree' : 'cache' }
    }
    if (found.item.remote && found.item.remote.repo) {
      const files = marketFilesOf(found).filter((f) => !f.dir).slice(0, 200)
      if (!files.length) fail('市场条目里没有文件清单')
      const stage = path.join(TMP_DIR, 'mkt-' + Date.now() + '-' + hashId(finalName), finalName)
      await fsp.mkdir(stage, { recursive: true })
      let bytes = 0
      let skipped = []
      try {
        let wroteSkillMd = false
        for (const file of files) {
          const isSkillMd = /(^|\/)SKILL\.md$/i.test(file.path)
          let got
          try {
            got = await marketFileBytes(found, file.path)
          } catch (error) {
            const reason = String((error && error.message) || error).slice(0, 200)
            if (isSkillMd) fail('取不到这个技能的 SKILL.md，已中止：' + reason)
            skipped.push({ path: file.path, reason })
            continue
          }
          if (got.kind === 'dir') continue
          bytes += got.buffer.length
          if (bytes > MARKET_TOTAL_MAX) fail('技能内容过大（>' + Math.round(MARKET_TOTAL_MAX / 1024 / 1024) + 'MB），已中止')
          const dest = path.join(stage, native(file.path))
          await fsp.mkdir(path.dirname(dest), { recursive: true })
          await fsp.writeFile(dest, got.buffer)
          if (isSkillMd) wroteSkillMd = true
        }
        if (!wroteSkillMd) fail('这个市场条目没有可写入的 SKILL.md')
        // CDN 上游被墙时，缺的文件不一定真的不存在：用一次浅克隆补齐，别把半个技能装出去。
        let recovered = []
        let fallbackError = ''
        if (skipped.length && marketCfg.gitFallback !== false) {
          try {
            const work = await syncGitRepo({
              id: found.source.id + '-fetch',
              kind: 'git',
              url: 'https://github.com/' + found.item.remote.repo + '.git',
              ref: found.item.remote.ref || 'main',
              options: {},
            })
            const srcRoot = path.join(work, native(found.item.remote.dir))
            for (const row of skipped.slice()) {
              const from = path.join(srcRoot, native(row.path))
              if (!(await fileExists(from))) continue
              const dest = path.join(stage, native(row.path))
              await fsp.mkdir(path.dirname(dest), { recursive: true })
              await fsp.copyFile(from, dest)
              bytes += (await fsp.stat(from)).size
              recovered.push(row.path)
            }
            skipped = skipped.filter((row) => !recovered.includes(row.path))
          } catch (error) {
            fallbackError = String((error && error.message) || error).slice(0, 200)
          }
        }
        const result = await copySkillDir(stage, toParent, finalName, !!overwrite)
        return {
          ...result,
          action: 'market.install',
          kind: 'skill',
          source: found.source.label,
          via: recovered.length ? 'cdn+git' : 'cdn',
          recovered,
          skipped,
          note: recovered.length && !skipped.length
            ? 'CDN 取不到的 ' + recovered.length + ' 个文件已用 git 浅克隆补齐'
            : recovered.length
              ? '已用 git 补齐 ' + recovered.length + ' 个文件，仍有 ' + skipped.length + ' 个取不到' + (fallbackError ? '（' + fallbackError + '）' : '')
              : skipped.length
                ? '技能本体已装好；' + skipped.length + ' 个附属文件市场与 git 补齐都取不到' + (fallbackError ? '（' + fallbackError + '）' : '')
                : undefined,
        }
      } finally {
        await fsp.rm(path.dirname(stage), { recursive: true, force: true }).catch(() => {})
      }
    }
    if (found.item.remote && found.item.remote.index) {
      const dir = path.join(toParent, finalName)
      if (await dirExists(dir)) {
        if (!overwrite) fail('技能「' + finalName + '」已存在；要覆盖请勾选“覆盖”')
        await fsp.rm(dir, { recursive: true, force: true })
      }
      await fsp.mkdir(dir, { recursive: true })
      let bytes = 0
      const skipped = []
      let wroteSkillMd = false
      for (const file of (found.item.remote.files || []).slice(0, 200)) {
        const isSkillMd = /(^|\/)SKILL\.md$/i.test(file.path)
        let got
        try {
          got = await marketFileBytes(found, file.path)
        } catch (error) {
          const reason = String((error && error.message) || error).slice(0, 200)
          if (isSkillMd) {
            await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
            fail('取不到这个技能的 SKILL.md，已回滚：' + reason)
          }
          skipped.push({ path: file.path, reason })
          continue
        }
        if (got.kind === 'dir') continue
        bytes += got.buffer.length
        if (bytes > MARKET_TOTAL_MAX) {
          await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
          fail('技能内容过大，已回滚')
        }
        const dest = path.join(dir, native(file.path))
        await fsp.mkdir(path.dirname(dest), { recursive: true })
        await fsp.writeFile(dest, got.buffer)
        if (isSkillMd) wroteSkillMd = true
      }
      if (!wroteSkillMd) {
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
        fail('这个市场条目没有可写入的 SKILL.md')
      }
      return {
        ok: true,
        action: 'market.install',
        kind: 'skill',
        dir: toPosix(dir),
        name: finalName,
        bytes,
        source: found.source.label,
        via: 'index',
        skipped,
        note: skipped.length ? '技能本体已装好；' + skipped.length + ' 个附属文件取不到，已跳过' : undefined,
      }
    }
    fail('这个市场技能没有可用的文件来源')
  }

  /* ---------------- detail file tree (page left pane) ---------------- */

  async function treeFor(item) {
    const nodes = await listDirTree(native(item.dir), 1, 300)
    return {
      root: item.dir,
      rootLabel: item.name,
      scopeId: item.scopeId,
      nodes: [{ rel: '', name: item.dirName || item.name, dir: true, exists: true }, ...nodes.map((n) => ({ rel: n.path, name: n.path.split('/').pop(), dir: n.dir, exists: true, bytes: n.bytes }))],
      selected: marketDefaultFile(nodes.map((n) => ({ path: n.path, dir: n.dir }))),
      expandable: true,
    }
  }

  async function itemRootOf(item) {
    return path.resolve(native(item.dir))
  }

  async function expandTreeNode(item, rel) {
    const wanted = String(rel || '').replace(/^\/+|\/+$/g, '')
    const root = await itemRootOf(item)
    const abs = path.resolve(root, native(wanted))
    if (!abs.startsWith(root)) fail('路径越界', 400)
    const entries = await fsp.readdir(abs, { withFileTypes: true }).catch(() => [])
    const nodes = []
    for (const ent of entries) {
      if (COPY_SKIP.has(ent.name)) continue
      nodes.push({ rel: (wanted ? wanted + '/' : '') + ent.name, name: ent.name, dir: ent.isDirectory(), exists: true })
      if (nodes.length >= 400) break
    }
    return { rel: wanted, nodes: nodes.sort((a, b) => (b.dir === true) - (a.dir === true) || String(a.name).localeCompare(String(b.name))) }
  }

  async function readTreeFile(item, rel) {
    const wanted = safeTreeRel(rel)
    const root = await itemRootOf(item)
    const abs = path.resolve(root, native(wanted))
    if (!abs.startsWith(root)) fail('路径越界', 400)
    const st = await fsp.stat(abs).catch(() => undefined)
    if (!st || !st.isFile()) return { path: wanted, kind: fileKindOf(wanted), text: '', bytes: 0, note: '这不是可读文件' }
    const cap = Math.min(MARKET_FILE_MAX, MAX_FILE)
    if (st.size > cap) {
      const fd = await fsp.open(abs, 'r')
      try {
        const buffer = Buffer.alloc(cap)
        await fd.read(buffer, 0, cap, 0)
        return { path: wanted, kind: fileKindOf(wanted), text: buffer.toString('utf8'), bytes: st.size, truncated: true }
      } finally {
        await fd.close()
      }
    }
    const text = await fsp.readFile(abs, 'utf8')
    return { path: wanted, kind: fileKindOf(wanted), text, bytes: st.size, mtimeMs: st.mtimeMs }
  }

  function jsonPreview(text) {
    if (typeof text !== 'string' || !text.trim()) return undefined
    try {
      return JSON.stringify(JSON.parse(stripJsonc(text)), null, 2)
    } catch {
      return undefined
    }
  }

  async function listDirTree(dir, maxDepth, limit) {
    const out = []
    const walk = async (current, prefix, depth) => {
      if (depth > maxDepth || out.length >= limit) return
      const entries = await fsp.readdir(current, { withFileTypes: true }).catch(() => [])
      for (const ent of entries) {
        if (out.length >= limit || COPY_SKIP.has(ent.name)) continue
        const rel = prefix ? `${prefix}/${ent.name}` : ent.name
        const abs = path.join(current, ent.name)
        if (ent.isDirectory()) {
          out.push({ path: rel, dir: true })
          await walk(abs, rel, depth + 1)
        } else {
          const st = await fsp.stat(abs).catch(() => undefined)
          out.push({ path: rel, dir: false, bytes: st ? st.size : undefined })
        }
      }
    }
    await walk(dir, '', 0)
    return out
  }

  function decodeUploadFile(file) {
    if (!file || typeof file !== 'object') fail('上传文件项格式不对')
    const name = String(file.path || file.name || 'file')
    if (file.encoding === 'base64') {
      const buffer = Buffer.from(String(file.content ?? ''), 'base64')
      if (buffer.length > MAX_COPY) fail(`文件过大：${name}（上限 ${Math.round(MAX_COPY / 1024 / 1024)}MB）`)
      return buffer
    }
    const buffer = Buffer.from(String(file.content ?? file.text ?? ''), 'utf8')
    if (buffer.length > MAX_COPY) fail(`文件过大：${name}（上限 ${Math.round(MAX_COPY / 1024 / 1024)}MB）`)
    return buffer
  }

  /* ---------------- operations ---------------- */

  const ops = {
    async scanView() {
      return await scan()
    },

    async listTargets({ kind } = {}) {
      return await targets(kind === 'skill' ? kind : undefined)
    },

    async detail({ id } = {}) {
      const item = await findItem(String(id || ''))
      const out = { item: skillDisplayFields(item) }
      out.tree = await treeFor(item)
      try {
        const read = await readTextCapped(native(item.file), MAX_FILE)
        out.markdown = read ? read.text.slice(0, 400 * 1024) : ''
        out.truncated = read ? read.truncated : false
      } catch (error) {
        out.markdown = ''
        out.error = '读取 SKILL.md 失败：' + (error.message || error)
      }
      out.files = await listDirTree(native(item.dir), 2, 300)
      out.summary = {
        kind: 'skill',
        name: item.name,
        description: item.description,
        whenToUse: item.whenToUse,
        dir: item.dir,
        file: item.file,
        formatLabel: item.formatLabel,
        project: item.scopeLabel,
        client: item.client,
        live: item.live === true,
        readOnly: item.readOnly === true,
        bytes: item.size,
        mtimeMs: item.mtimeMs,
        approxTokens: Math.ceil(Number(item.size || 0) / 4),
        meta: item.meta || {},
      }
      return out
    },

    async skillCreate(input = {}) {
      const target = await resolveTarget(String(input.targetId || ''), 'skill')
      const name = safeName(input.name, '技能名称')
      const dir = path.join(native(target.path), name)
      const md = path.join(dir, 'SKILL.md')
      if (await dirExists(dir)) {
        if (!input.overwrite) fail(`技能「${name}」已存在：${toPosix(dir)}；要覆盖请勾选“覆盖”`)
        await fsp.rm(dir, { recursive: true, force: true })
      }
      const body = String(input.body || '').replace(/^\uFEFF/, '')
      const description = String(input.description || '').trim() || firstParagraph(body)
      const whenToUse = String(input.whenToUse || '').trim()
      if (!description) fail('请至少填写技能描述（它会进入模型的技能目录）')
      const front = ['---', `name: ${yamlScalar(name)}`, `description: ${yamlScalar(description)}`]
      if (whenToUse) front.push(`whenToUse: ${yamlScalar(whenToUse)}`)
      front.push('---', '')
      const text = front.join('\n') + (body.trim() ? body.trim() + '\n' : `# ${name}\n\n${description}\n`)
      await fsp.mkdir(dir, { recursive: true })
      await fsp.writeFile(md, text, 'utf8')
      return { ok: true, action: 'skill.create', dir: toPosix(dir), file: toPosix(md), name, bytes: Buffer.byteLength(text) }
    },

    async skillCopy(input = {}) {
      const item = await findItem(String(input.id || ''))
      if (item.kind !== 'skill') fail('这不是技能条目')
      if (item.readOnly) fail('只读来源的技能不从这里复制')
      const target = await resolveTarget(String(input.targetId || ''), 'skill')
      const name = safeName(input.name || item.dirName, '技能名称')
      return await copySkillDir(native(item.dir), native(target.path), name, !!input.overwrite)
    },

    async skillImport(input = {}) {
      const target = await resolveTarget(String(input.targetId || ''), 'skill')
      const source = String(input.source || '').trim()
      if (!source) fail('请填写本机上的技能路径（技能目录 / SKILL.md / .zip）')
      const abs = path.resolve(expandHome(source))
      const st = await fsp.stat(abs).catch(() => undefined)
      if (!st) fail(`路径不存在：${toPosix(abs)}`)
      const toParent = native(target.path)

      if (st.isDirectory()) {
        const root = await findSkillRoot(abs)
        if (!root) fail(`该目录下没有找到 SKILL.md：${toPosix(abs)}`)
        const name = safeName(input.name || path.basename(root), '技能名称')
        const result = await copySkillDir(root, toParent, name, !!input.overwrite)
        return { ...result, via: 'directory', action: 'skill.import' }
      }

      if (/\.zip$/i.test(abs)) {
        const extracted = await extractZip(abs)
        try {
          const root = await findSkillRoot(extracted)
          if (!root) fail('压缩包里没有找到包含 SKILL.md 的技能目录')
          const name = safeName(input.name || path.basename(root), '技能名称')
          const result = await copySkillDir(root, toParent, name, !!input.overwrite)
          return { ...result, via: 'zip', action: 'skill.import' }
        } finally {
          await fsp.rm(extracted, { recursive: true, force: true }).catch(() => {})
        }
      }

      if (/\.(md|markdown|mdx)$/i.test(abs)) {
        const name = safeName(input.name || path.basename(abs).replace(/\.[a-z]+$/i, ''), '技能名称')
        const text = await fsp.readFile(abs, 'utf8')
        const dir = path.join(toParent, name)
        if (await dirExists(dir)) {
          if (!input.overwrite) fail(`技能「${name}」已存在；要覆盖请勾选“覆盖”`)
          await fsp.rm(dir, { recursive: true, force: true })
        }
        await fsp.mkdir(dir, { recursive: true })
        const { meta, body } = parseFrontmatter(text)
        let final = text
        if (!meta.name || !meta.description) {
          const description = String(input.description || '').trim() || meta.description || firstParagraph(body)
          const rebuilt = ['---', `name: ${yamlScalar(name)}`, `description: ${yamlScalar(description)}`]
          if (meta.whenToUse) rebuilt.push(`whenToUse: ${yamlScalar(meta.whenToUse)}`)
          rebuilt.push('---', '', body.trim(), '')
          final = rebuilt.join('\n')
        }
        await fsp.writeFile(path.join(dir, 'SKILL.md'), final, 'utf8')
        return { ok: true, action: 'skill.import', via: 'markdown', dir: toPosix(dir), name }
      }
      fail('技能来源需要是技能目录、SKILL.md（或任意 .md），或包含技能的 .zip 压缩包')
    },

    /**
     * Remove a skill from disk for good: the folder is deleted, not moved aside,
     * so nothing is left in the library and the model's skill catalog stops loading
     * it. A trash *row* is still recorded and shown in the panel, but it carries no
     * restorable copy — restore is deliberately not offered for a deleted skill.
     */
    async skillRemove(input = {}) {
      const item = await findItem(String(input.id || ''))
      if (item.kind !== 'skill') fail('这不是技能条目')
      if (item.readOnly) fail('只读来源的技能不会由本管理器删除')
      const target = path.resolve(native(item.dir))
      // Refuse anything that is not a skill folder: deleting the wrong path is
      // unrecoverable, so the guard is stricter than the scan's.
      const inside = await fsp.stat(path.join(target, 'SKILL.md')).catch(() => undefined)
      if (!inside || !inside.isFile()) fail('目标目录里没有 SKILL.md，为安全起见不删除：' + toPosix(target), 400)
      const before = await dirFileCount(target)
      await fsp.rm(target, { recursive: true, force: true })
      const stillThere = await dirExists(target)
      const report = await removalReport('skill', item.dirName, item.id)
      const state = await readState()
      const id = `trash-${Date.now()}-${hashId(item.dir)}`
      // Keep the history row so the panel still shows what was removed and when;
      // there is no stored copy, and `deleted: true` says so.
      state.trash.unshift({
        id,
        name: item.dirName,
        skillName: item.name,
        kind: 'skill',
        from: item.dir,
        scopeLabel: item.scopeLabel,
        storedAt: '',
        deleted: true,
        files: before,
        at: Date.now(),
      })
      state.trash = state.trash.slice(0, 400)
      await writeState(state)
      if (stillThere || report.gone === false) {
        fail('删除后目录仍然存在，未生效：' + toPosix(target), 500)
      }
      return {
        ...report,
        ok: true,
        action: 'skill.remove',
        deleted: true,
        trashId: id,
        name: item.dirName,
        from: item.dir,
        filesRemoved: before,
        note: '技能目录已从磁盘删除（不可恢复）；回收站只保留一条移除记录。',
      }
    },

    /** Read-only history of what this manager removed; nothing here can be undone. */
    async trashList() {
      const state = await readState()
      const trash = []
      for (const row of state.trash) {
        trash.push({
          ...row,
          // A deleted row has no stored copy by design; only legacy rows could.
          exists: row.storedAt ? await dirExists(native(row.storedAt)) : false,
          restorable: false,
        })
      }
      return { trash, trashDir: toPosix(TRASH_DIR), readOnly: true }
    },

    async upload(input = {}) {
      const files = Array.isArray(input.files) ? input.files : []
      if (!files.length) fail('没有收到上传的文件')
      const target = await resolveTarget(String(input.targetId || ''), 'skill')
      const prepared = files.map((file) => ({ rel: safeRel(file.path || file.name), buffer: decodeUploadFile(file) }))
      let total = 0
      for (const file of prepared) {
        total += file.buffer.length
        if (total > MAX_COPY) fail('上传内容总大小超限（默认 32MB）')
      }
      const skillMd = prepared.find((p) => /(^|\/)SKILL\.md$/i.test(p.rel))
      let name = input.name ? safeName(input.name, '技能名称') : ''
      if (!name) {
        if (!skillMd) fail('上传内容里必须包含 SKILL.md（单个 .md 文件请手动填写技能名称）')
        const head = parseFrontmatter(skillMd.buffer.toString('utf8'))
        const parent = path.posix.dirname(skillMd.rel)
        name = safeName(head.meta.name || (parent && parent !== '.' ? parent.split('/').pop() : 'uploaded-skill'), '技能名称')
      }
      const dir = path.join(native(target.path), name)
      if (await dirExists(dir)) {
        if (!input.overwrite) fail(`技能「${name}」已存在；要覆盖请勾选“覆盖”`)
        await fsp.rm(dir, { recursive: true, force: true })
      }
      await fsp.mkdir(dir, { recursive: true })
      let strip = ''
      if (skillMd) {
        const parts = skillMd.rel.split('/')
        strip = parts.length > 1 ? parts.slice(0, -1).join('/') + '/' : ''
      }
      for (const file of prepared) {
        const rel = strip && file.rel.startsWith(strip) ? file.rel.slice(strip.length) : file.rel
        if (!rel) continue
        const dest = path.join(dir, native(rel))
        await fsp.mkdir(path.dirname(dest), { recursive: true })
        await fsp.writeFile(dest, file.buffer)
      }
      if (!skillMd) {
        const head = parseFrontmatter(prepared[0].buffer.toString('utf8'))
        const description = String(input.description || '').trim() || head.meta.description || firstParagraph(head.body)
        if (!description) fail('请为上传的技能填写描述')
        const text = ['---', `name: ${yamlScalar(name)}`, `description: ${yamlScalar(description)}`, '---', '', prepared[0].buffer.toString('utf8').trim(), ''].join('\n')
        await fsp.writeFile(path.join(dir, 'SKILL.md'), text, 'utf8')
      }
      return { ok: true, action: 'upload.skill', dir: toPosix(dir), name, files: prepared.length, bytes: total }
    },

    async rootsAdd(input = {}) {
      const raw = String(input.path || '').trim()
      if (!raw) fail('请填写要纳入扫描的项目目录')
      const abs = path.resolve(expandHome(raw))
      if (!(await dirExists(abs))) fail(`目录不存在：${toPosix(abs)}`)
      const state = await readState()
      if (state.extraRoots.some((row) => row && path.resolve(String(row.path || '')).toLowerCase() === abs.toLowerCase())) {
        return { ok: true, existed: true, path: toPosix(abs) }
      }
      state.extraRoots.push({ path: abs, label: String(input.label || '').trim() || path.basename(abs), addedAt: Date.now() })
      await writeState(state)
      return { ok: true, action: 'roots.add', path: toPosix(abs) }
    },

    async rootsRemove(input = {}) {
      const abs = path.resolve(String(input.path || ''))
      const state = await readState()
      const before = state.extraRoots.length
      state.extraRoots = state.extraRoots.filter((row) => row && path.resolve(String(row.path || '')).toLowerCase() !== abs.toLowerCase())
      if (state.extraRoots.length === before) fail('这个自定义扫描目录不在列表里（配置行里的 scan.extraRoots 需改 cordis.patch.yml）')
      await writeState(state)
      return { ok: true, action: 'roots.remove', path: toPosix(abs) }
    },

    async rootsList() {
      const state = await readState()
      return {
        extraRoots: state.extraRoots.map((row) => ({ ...row, path: toPosix(row.path) })),
        configRoots: configExtraRoots.map((row) => ({ ...row, path: toPosix(row.path) })),
      }
    },

    /* -------- market -------- */

    async marketSourcesList() {
      const sources = await marketSources()
      return {
        sources,
        kinds: MARKET_KINDS,
        dir: toPosix(MARKET_DIR),
        defaults: DEFAULT_MARKET_SOURCES.map((s) => s.id),
        git: { binary: GIT_BINARY, timeoutMs: MARKET_TIMEOUT },
      }
    },

    async marketSourceAdd(input = {}) {
      const draft = await validateMarketDraft({
        id: String(input.id || '').trim() || undefined,
        kind: String(input.kind || '').trim(),
        label: String(input.label || '').trim(),
        url: String(input.url || '').trim(),
        repo: String(input.repo || '').trim(),
        ref: String(input.ref || '').trim(),
        path: String(input.path || '').trim(),
        options: input.options && typeof input.options === 'object' ? input.options : {},
        enabled: input.enabled !== false,
      })
      const source = normalizeSource({
        ...draft,
        id: draft.id || draft.kind + '-' + hashId(draft.url + draft.repo + draft.path + draft.label),
        label: draft.label || draft.repo || draft.url || draft.path || draft.id,
      })
      if (!source) fail('市场源无法解析')
      const state = await readState()
      state.marketSources = state.marketSources.filter((row) => normalizeSource(row)?.id !== source.id)
      state.marketSources.push(source)
      await writeState(state)
      return { ok: true, action: 'market.source.add', source: { ...source, builtin: isBuiltinMarketSource(source.id) } }
    },

    /**
     * 编辑已有源：id 保持不变，写回状态行。状态行在合并顺序里排在内置源之后，
     * 所以内置源可以被就地改写；而配置行排在最后、优先级最高，页面改了也会被
     * 配置盖回，因此明确拒绝，避免用户以为生效了。
     */
    async marketSourceUpdate(input = {}) {
      const id = String(input.id || '').trim()
      if (!id) fail('缺少市场源 id')
      const state = await readState()
      const existing = state.marketSources.map(normalizeSource).find((row) => row && row.id === id)
      const builtin = DEFAULT_MARKET_SOURCES.find((s) => s.id === id)
      if (configMarketSources().some((row) => row.id === id)) {
        fail('该源由配置行 scan.market.sources 提供，请改 cordis.patch.yml：配置行的值优先于本页的修改')
      }
      if (!existing && !builtin) fail('找不到这个市场源：' + id, 404)
      const draft = await validateMarketDraft({
        id,
        kind: String(input.kind || (existing || builtin).kind).trim(),
        label: String(input.label || '').trim() || (existing || builtin).label,
        url: String(input.url || '').trim(),
        repo: String(input.repo || '').trim(),
        ref: String(input.ref || '').trim(),
        path: String(input.path || '').trim(),
        options: input.options && typeof input.options === 'object' ? input.options : (existing || builtin).options,
        // 启停状态不是编辑字段：改了地址也不该顺手把源启用回来。
        enabled: (existing || builtin).enabled,
      })
      const source = normalizeSource({ ...draft, id, label: draft.label || draft.repo || draft.url || draft.path || id })
      if (!source) fail('市场源无法解析')
      state.marketSources = state.marketSources.filter((row) => normalizeSource(row)?.id !== id)
      state.marketSources.push(source)
      await writeState(state)
      // 地址/仓库/前缀都可能变了，旧索引不能再被当成当前源的内容。
      await fsp.rm(marketCacheDir(id), { recursive: true, force: true }).catch(() => {})
      return { ok: true, action: 'market.source.update', id, source: { ...source, builtin: isBuiltinMarketSource(id) } }
    },

    async marketSourceRemove(input = {}) {
      const id = String(input.id || '')
      const state = await readState()
      const before = state.marketSources.length
      state.marketSources = state.marketSources.filter((row) => normalizeSource(row)?.id !== id)
      const removedState = state.marketSources.length !== before
      const builtin = DEFAULT_MARKET_SOURCES.find((s) => s.id === id)
      if (builtin) {
        const kept = normalizeSource({ ...builtin, enabled: false })
        if (kept) state.marketSources.push(kept)
        await writeState(state)
        await fsp.rm(marketCacheDir(id), { recursive: true, force: true }).catch(() => {})
        return { ok: true, action: 'market.source.remove', id, note: '内置源不能删除，已停用并清掉缓存；要恢复请把它重新启用' }
      }
      if (!removedState) fail('这个市场源不在列表里：' + id)
      await writeState(state)
      await fsp.rm(marketCacheDir(id), { recursive: true, force: true }).catch(() => {})
      return { ok: true, action: 'market.source.remove', id }
    },

    async marketSourceSetEnabled(input = {}) {
      const id = String(input.id || '')
      const source = (await marketSources()).find((s) => s.id === id)
      if (!source) fail('找不到市场源：' + id, 404)
      const state = await readState()
      state.marketSources = state.marketSources.filter((row) => normalizeSource(row)?.id !== id)
      const next = normalizeSource({ ...source, enabled: input.enabled !== false })
      state.marketSources.push(next)
      await writeState(state)
      return { ok: true, action: 'market.source.enabled', id, enabled: next.enabled }
    },

    async marketSync(input = {}) {
      const sources = await marketSources()
      const wanted = input.id ? sources.filter((s) => s.id === String(input.id)) : sources.filter((s) => s.enabled)
      if (input.id && !wanted.length) fail('找不到市场源：' + input.id, 404)
      const results = []
      for (const source of wanted) {
        const payload = await buildMarketIndex(source)
        results.push({ id: source.id, label: source.label, counts: payload.counts, error: payload.error || '' })
      }
      return { ok: true, action: 'market.sync', synced: results.length, results }
    },

    async marketBrowse(input = {}) {
      const sources = (await marketSources()).filter((s) => s.enabled !== false)
      const wanted = input.id ? sources.filter((s) => s.id === String(input.id)) : sources
      const snapshot = await scan()
      const installedByName = new Map()
      for (const item of snapshot.items) {
        const key = item.kind + '|' + String(item.name).toLowerCase()
        const list = installedByName.get(key) || []
        list.push(item.id)
        installedByName.set(key, list)
      }
      const rows = []
      for (const source of wanted) {
        let index = await readMarketIndex(source.id)
        // 默认不同步（首次进入市场由页面显式触发同步，避免一次浏览卡住几十秒）；
        // 配置 scan.market.autoSync=true 才在浏览时自动拉取。
        if (marketCfg.autoSync === true && !index.skills.length) {
          const payload = await buildMarketIndex(source)
          index = { sourceId: source.id, skills: payload.skills, generatedAt: payload.generatedAt, localDir: payload.localDir, error: payload.error }
        }
        if (index.error && !index.skills.length) {
          rows.push({ marketId: '', kind: 'error', sourceId: source.id, source: source.label, description: index.error })
          continue
        }
        for (const skill of index.skills) {
          rows.push({
            marketId: marketIdOf(source.id, 'skill', skill.name),
            kind: 'skill',
            name: skill.name,
            title: skill.name,
            description: skill.description || '',
            whenToUse: skill.whenToUse || '',
            sourceId: source.id,
            source: source.label,
            sourceKind: source.kind,
            homepage: skill.homepage || '',
            version: '',
            files: (skill.files || []).filter((f) => f && !f.dir).length,
            bytes: skill.bytes || 0,
            installed: installedByName.get('skill|' + String(skill.name).toLowerCase()) || [],
            cached: !!skill.dir,
          })
        }
      }
      const needle = String(input.q || '').trim().toLowerCase()
      const filtered = needle
        ? rows.filter((row) => [row.name, row.title, row.description, row.summary, row.source, (row.keywords || []).join(' ')].filter(Boolean).join(' ').toLowerCase().includes(needle))
        : rows
      const limit = clamp(input.limit, 400, 1, 2000)
      return {
        generatedAt: new Date().toISOString(),
        sources: sources.map((s) => ({ id: s.id, label: s.label, kind: s.kind, enabled: s.enabled, status: s.status, counts: s.counts, lastSyncAt: s.lastSyncAt, error: s.error })),
        total: filtered.length,
        omitted: Math.max(0, filtered.length - limit),
        items: filtered.slice(0, limit).map((row) => ({ ...row, installedIds: row.installed || [], installed: (row.installed || []).length > 0 })),
      }
    },

    async marketPreview(input = {}) {
      const found = await findMarketItem(String(input.id || ''))
      const files = marketFilesOf(found)
      const first = input.path ? safeTreeRel(String(input.path)) : marketDefaultFile(files)
      let content
      try {
        content = await marketFileContent(found, first)
      } catch (error) {
        content = { path: first, kind: fileKindOf(first), text: '', bytes: 0, note: String((error && error.message) || error) }
      }
      return {
        marketId: String(input.id || ''),
        item: {
          name: found.item.name,
          title: found.item.title || found.item.name,
          description: found.item.description || '',
          whenToUse: found.item.whenToUse || '',
          homepage: found.item.homepage || '',
          version: found.item.version || '',
          keywords: found.item.keywords || [],
          source: found.source.label,
          sourceKind: found.source.kind,
          kind: found.kind,
        },
        files,
        content,
      }
    },

    async marketInstall(input = {}) {
      const found = await findMarketItem(String(input.id || ''))
      return await installMarketSkill(found, input.targetId, input.name, !!input.overwrite)
    },

    /* -------- detail: file tree + readable content (page left/right panes) -------- */

    async tree(input = {}) {
      const item = await findItem(String(input.id || ''))
      const tree = await treeFor(item)
      const rel = input.path ? safeTreeRel(String(input.path)) : tree.selected
      const file = rel ? await readTreeFile(item, rel) : { path: '', kind: 'text', text: '', bytes: 0, note: '没有选中文件' }
      return { tree, file }
    },

    async treeExpand(input = {}) {
      const item = await findItem(String(input.id || ''))
      return await expandTreeNode(item, String(input.rel || ''))
    },

    /* -------- sources: grouping and scan-path configuration -------- */

    async sourcesView() {
      const snapshot = await scan()
      const state = await readState()
      // noCustomYet 时约定来源被默认收起（只扫 DSH）：面板需要把它们列出来
      // （带 dormant 标记），否则用户没有任何入口把某个来源重新打开。
      const noCustomYet = state.customSources.length === 0
      const dormant = []
      if (noCustomYet) {
        const live0 = new Set(snapshot.sources.map((s) => s.sourceId))
        const hidden0 = new Set(state.hiddenSources.map(String))
        const list0 = await scopes()
        for (const scope of list0) {
          for (const spec of await skillSpecs(scope)) {
            const sourceId = `skill|${scope.id}|${spec.rel}`
            if (live0.has(sourceId) || hidden0.has(sourceId)) continue
            // 默认已扫描的全局用户库不进 dormant 清单。
            if (spec.dsh && scope.type === 'global') continue
            const abs = path.join(scope.root, native(spec.rel))
            dormant.push({
              sourceId,
              kind: 'skill',
              scopeId: scope.id,
              scopeLabel: scope.label,
              scopeType: scope.type,
              scopeRoot: toPosix(scope.root),
              rel: spec.rel,
              path: toPosix(abs),
              pathDisplay: displayPath(abs, HOME),
              short: spec.short || spec.client || spec.rel,
              label: `${scope.label} · ${spec.label}`,
              client: spec.client,
              readOnly: spec.readOnly === true,
              dsh: spec.dsh === true,
              custom: false,
              exists: await dirExists(abs),
              missingScope: scope.missing,
              count: 0,
              dormant: true,
            })
          }
        }
      }
      return {
        sources: snapshot.sources,
        dshTargets: snapshot.dshTargets,
        hidden: state.hiddenSources,
        custom: state.customSources.map((row) => normalizeCustomSource(row)).filter(Boolean),
        extraRoots: state.extraRoots.map((row) => ({ ...row, path: toPosix(row.path) })),
        dormant,
        paths: snapshot.paths,
        counts: snapshot.counts,
      }
    },

    async sourceAdd(input = {}) {
      const raw = String(input.path || '').trim()
      if (!raw) fail('请填写要扫描的技能目录路径')
      const abs = path.resolve(expandHome(raw))
      if (!(await dirExists(abs))) fail(`技能目录不存在：${toPosix(abs)}`)
      const source = normalizeCustomSource({
        path: abs,
        label: String(input.label || '').trim(),
        short: String(input.short || '').trim() || undefined,
      })
      const state = await readState()
      if (state.customSources.some((row) => normalizeCustomSource(row)?.path.toLowerCase() === abs.toLowerCase())) {
        return { ok: true, existed: true, source, path: toPosix(abs) }
      }
      state.customSources.push(source)
      state.hiddenSources = state.hiddenSources.filter((id) => id !== source.id)
      await writeState(state)
      return { ok: true, action: 'source.add', source, path: toPosix(abs) }
    },

    async sourceRemove(input = {}) {
      const id = String(input.sourceId || input.id || '')
      const state = await readState()
      const before = state.customSources.length
      state.customSources = state.customSources.filter((row) => normalizeCustomSource(row)?.id !== id)
      state.hiddenSources = state.hiddenSources.filter((row) => row !== id)
      if (state.customSources.length === before) {
        const known = (await sources()).find((s) => s.sourceId === id)
        if (known && !known.custom) fail('内置约定来源不能删除，只能停用（hidden）：' + id)
        fail('这个来源不在自定义列表里：' + id)
      }
      await writeState(state)
      return { ok: true, action: 'source.remove', id }
    },

    async sourceSetHidden(input = {}) {
      const id = String(input.sourceId || input.id || '')
      const hidden = input.hidden !== false
      const state = await readState()
      const effective = await sources()
      // 校验与"恢复"都要看完整清单：含已停用项、含被默认规则排除的项。
      const full = await sources({ applyDefaultRule: false, includeHidden: true })
      const known = full.find((s) => s.sourceId === id)
      if (!known) {
        const custom = state.customSources.find((row) => normalizeCustomSource(row)?.id === id)
        if (!custom) fail('找不到这个来源：' + id, 404)
      }
      if (hidden && known && known.dsh && known.scopeType === 'global') fail('全局 DSH 技能库不能停用：安装/移除 DSH 技能要用到它')
      // 改动前它是否真的在扫描：停用清单和"默认只扫 DSH"规则都会把它排除。
      const wasScanned = effective.some((s) => s.sourceId === id)
      state.hiddenSources = hidden ? Array.from(new Set([...state.hiddenSources, id])) : state.hiddenSources.filter((row) => row !== id)
      // 恢复一个被排除的来源 = 明确的扫描意图：登记为自定义来源，
      // 这样"默认只扫 DSH"规则解除，它才会真的重新进入扫描。
      if (!hidden && !wasScanned && state.customSources.length === 0 && known && !known.custom) {
        const source = normalizeCustomSource({ path: known.path, label: known.scopeLabel || '', short: known.short })
        if (source) state.customSources.push(source)
      }
      await writeState(state)
      return { ok: true, action: 'source.hidden', id, hidden }
    },

    /* -------- install / remove against DSH -------- */

    async installToDsh(input = {}) {
      const item = await findItem(String(input.id || ''))
      if (item.kind !== 'skill') fail('这不是技能条目')
      const snapshot = await scan()
      const candidates = snapshot.sources.filter((s) => s.kind === 'skill' && s.dsh && !s.readOnly)
      if (!candidates.length) fail('没有找到可写的 DSH 技能库（~/.dsh/skills 或项目的 .dsh/skills）')
      const targetId = String(input.targetId || '') || candidates.find((s) => s.scopeId === 'global')?.sourceId || candidates[0].sourceId
      if (item.sourceId === targetId && !input.name) fail('这个技能已经在 DSH 技能库里了')
      const result = await ops.skillCopy({ id: item.id, targetId, name: input.name, overwrite: !!input.overwrite })
      return {
        ...result,
        action: 'install.to.dsh',
        target: targetId,
        dsh: true,
        note: 'DSH 会直接加载技能库里的目录；新会话即可调用，当前会话的技能目录要重开会话才刷新。',
      }
    },

    async uninstallFromDsh(input = {}) {
      const item = await findItem(String(input.id || ''))
      if (item.kind !== 'skill') fail('这不是技能条目')
      const snapshot = await scan()
      const dshIds = snapshot.sources.filter((s) => s.kind === 'skill' && s.dsh).map((s) => s.sourceId)
      if (!dshIds.includes(item.sourceId)) {
        fail(`「${item.name}」不在 DSH 技能库里（它在 ${item.sourceName || item.sourceId}）；这里只能移除 DSH 里的副本`)
      }
      const result = await ops.skillRemove({ id: item.id })
      return { ...result, action: 'remove.from.dsh', dsh: true, from: item.sourceId }
    },

    /** One click “安装到…” for a skill, from any local library. */
    async installItem(input = {}) {
      const id = String(input.id || '')
      return await ops.skillCopy({ id, targetId: input.targetId, name: input.name, overwrite: !!input.overwrite })
    },

    /**
     * 在系统文件管理器里打开一个目录（「打开文件夹」小按钮用）。
     * 只接受已扫描到的技能库/项目根（targets 里的 path）或 skill 条目自身的
     * dir —— 不接受任意路径，避免变成任意目录 explorer 入口。
     */
    async revealPath(input = {}) {
      const wanted = String(input.path || '').trim()
      if (!wanted) fail('缺少 path')
      const all = await sources()
      const known = new Set()
      for (const source of all) {
        if (source.path) known.add(path.resolve(native(source.path)))
        if (source.scopeRoot) known.add(path.resolve(native(source.scopeRoot)))
      }
      // 支持 ~ 前缀（displayPath 反向）：先在已知集合里做 ~ 展开匹配。
      const homePosix = toPosix(HOME).replace(/\/+$/, '')
      const expanded = wanted.startsWith('~/') || wanted.startsWith('~\\')
        ? path.join(HOME, native(wanted.slice(2)))
        : path.resolve(native(wanted))
      const resolved = path.resolve(expanded)
      // 允许：已知目录本身，或已知目录的直接子目录（技能库/<技能名>）。
      const allowed = [...known].some(
        (base) => resolved === base || (resolved.toLowerCase().startsWith(base.toLowerCase() + path.sep) && resolved.slice(base.length + 1).split(path.sep).length === 1),
      )
      if (!allowed) fail('只允许打开已扫描的技能库目录或其中的一级技能目录；拒绝任意路径', 403)
      void homePosix
      let stat
      try {
        stat = await fsp.stat(resolved)
      } catch {
        fail('目录不存在：' + resolved, 404)
      }
      if (!stat.isDirectory()) fail('这不是一个目录：' + resolved, 400)
      await new Promise((resolve, reject) => {
        const command = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open'
        execFile(command, [resolved], { windowsHide: true, timeout: 15000 }, (error) => {
          // explorer 在已打开的窗口上会返回码 1，视为成功。
          if (error && process.platform === 'win32' && /explorer/i.test(String(error.message || ''))) resolve()
          else if (error) reject(error)
          else resolve()
        })
      })
      return { opened: resolved, note: '已在系统文件管理器中打开' }
    },

    async help() {
      const list = await scopes()
      return {
        package: '@local/mcp-skill-hub',
        api: API_PATH,
        actions: Object.keys(ops).filter((name) => name !== 'help'),
        scopes: list.map((s) => ({ id: s.id, label: s.label, root: toPosix(s.root), type: s.type, missing: s.missing })),
      }
    },

    /* ---------------- MCP 管理（配置写层 + 状态浏览层） ---------------- */

    async mcp_servers() {
      return await mcpApi.ops.mcpServersView()
    },

    async mcp_tools({ name } = {}) {
      return await mcpApi.ops.mcpServerTools({ name })
    },

    async mcp_create(body = {}) {
      return await mcpApi.ops.mcpServerCreate(body)
    },

    async mcp_import(body = {}) {
      return await mcpApi.ops.mcpServersImport(body)
    },

    async mcp_update(body = {}) {
      return await mcpApi.ops.mcpServerUpdate(body)
    },

    async mcp_enable({ name } = {}) {
      return await mcpApi.ops.mcpServerSetDisabled({ name, disabled: false })
    },

    async mcp_disable({ name } = {}) {
      return await mcpApi.ops.mcpServerSetDisabled({ name, disabled: true })
    },

    async mcp_remove({ name } = {}) {
      return await mcpApi.ops.mcpServerRemove({ name })
    },

    async mcp_adopt({ name } = {}) {
      return await mcpApi.ops.mcpServerAdopt({ name })
    },

    async mcp_test(body = {}) {
      return await mcpApi.ops.mcpServerTest(body)
    },

    async mcp_help() {
      return await mcpApi.ops.mcpHelp()
    },
  }

  /* ---------------- HTTP dispatch ---------------- */

  const GET_ROUTES = {
    '/scan': async () => {
      const snapshot = await ops.scanView()
      return {
        generatedAt: snapshot.generatedAt,
        counts: snapshot.counts,
        scopes: snapshot.scopes,
        sources: snapshot.sources,
        dshTargets: snapshot.dshTargets,
        notices: snapshot.notices,
        paths: snapshot.paths,
        items: snapshot.items.map((item) => skillDisplayFields(item)),
      }
    },
    '/targets': (query) => ops.listTargets({ kind: query.get('kind') || undefined }),
    '/sources': () => ops.sourcesView(),
    '/detail': (query) => ops.detail({ id: query.get('id') || '' }),
    '/tree': (query) => ops.tree({ id: query.get('id') || '', path: query.get('path') || undefined }),
    '/trash': () => ops.trashList(),
    '/roots': () => ops.rootsList(),
    '/market/sources': () => ops.marketSourcesList(),
    '/market/browse': (query) =>
      ops.marketBrowse({
        kind: query.get('kind') || undefined,
        q: query.get('q') || '',
        id: query.get('id') || undefined,
        limit: Number(query.get('limit')) || undefined,
      }),
    '/market/preview': (query) => ops.marketPreview({ id: query.get('id') || '', path: query.get('path') || undefined }),
    '/mcp/servers': () => ops.mcp_servers(),
    '/mcp/tools': (query) => ops.mcp_tools({ name: query.get('name') || '' }),
    '/mcp/help': () => ops.mcp_help(),
    '/help': () => ops.help(),
  }

  const POST_ROUTES = {
    '/skill/create': (body) => ops.skillCreate(body),
    '/skill/copy': (body) => ops.skillCopy(body),
    '/skill/import': (body) => ops.skillImport(body),
    '/skill/remove': (body) => ops.skillRemove(body),
    '/upload': (body) => ops.upload(body),
    '/trash/restore': () => fail('回收站的恢复功能已移除：技能删除后不再保留可恢复副本', 410),
    '/trash/purge': () => fail('回收站的清空功能已移除：这里只保留移除记录', 410),
    '/roots/add': (body) => ops.rootsAdd(body),
    '/roots/remove': (body) => ops.rootsRemove(body),
    '/source/add': (body) => ops.sourceAdd(body),
    '/source/remove': (body) => ops.sourceRemove(body),
    '/source/hidden': (body) => ops.sourceSetHidden(body),
    '/install/dsh': (body) => ops.installToDsh(body),
    '/uninstall/dsh': (body) => ops.uninstallFromDsh(body),
    '/install': (body) => ops.installItem(body),
    '/reveal': (body) => ops.revealPath(body),
    '/tree/expand': (body) => ops.treeExpand(body),
    '/market/source/add': (body) => ops.marketSourceAdd(body),
    '/market/source/update': (body) => ops.marketSourceUpdate(body),
    '/market/source/remove': (body) => ops.marketSourceRemove(body),
    '/market/source/enabled': (body) => ops.marketSourceSetEnabled(body),
    '/market/sync': (body) => ops.marketSync(body),
    '/market/install': (body) => ops.marketInstall(body),
    '/mcp/create': (body) => ops.mcp_create(body),
    '/mcp/import': (body) => ops.mcp_import(body),
    '/mcp/update': (body) => ops.mcp_update(body),
    '/mcp/enable': (body) => ops.mcp_enable(body),
    '/mcp/disable': (body) => ops.mcp_disable(body),
    '/mcp/remove': (body) => ops.mcp_remove(body),
    '/mcp/adopt': (body) => ops.mcp_adopt(body),
    '/mcp/test': (body) => ops.mcp_test(body),
  }

  function send(res, status, payload) {
    const text = JSON.stringify(payload)
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(Buffer.byteLength(text)),
      'cache-control': 'no-store',
    })
    res.end(text)
  }

  async function readJsonBody(req) {
    const limit = 96 * 1024 * 1024
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > limit) throw new ApiError('请求体过大（>96MB）；请改用本机路径导入', 413)
      chunks.push(chunk)
    }
    if (!size) return {}
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      throw new ApiError('请求体不是合法 JSON', 400)
    }
  }

  async function handler(req, res) {
    const rejection = ctx.connection.requestRejection(req)
    if (rejection !== undefined) {
      res.writeHead(rejection)
      res.end()
      return
    }
    let url
    try {
      url = new URL(req.url || '/', 'http://dsh.local')
    } catch {
      send(res, 400, { ok: false, error: 'bad request url' })
      return
    }
    const rest = url.pathname.slice(API_PATH.length).replace(/\/+$/, '') || '/'
    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        const run = GET_ROUTES[rest]
        if (!run) return send(res, 404, { ok: false, error: `未知接口 ${rest}` })
        return send(res, 200, { ok: true, data: await run(url.searchParams) })
      }
      if (req.method === 'POST') {
        const run = POST_ROUTES[rest]
        if (!run) return send(res, 404, { ok: false, error: `未知接口 ${rest}` })
        return send(res, 200, { ok: true, data: await run(await readJsonBody(req)) })
      }
      return send(res, 405, { ok: false, error: 'method not allowed' })
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500
      const message = error && error.message ? String(error.message) : String(error)
      if (status >= 500 && ctx.logger) ctx.logger.error('mcp-skill-hub ' + rest + ': ' + message + '\n' + ((error && error.stack) || ''))
      return send(res, status, { ok: false, error: message })
    }
  }

  return { handler, ops }
}

/* ------------------------------------------------------------------ *
 * Agent tool: the same operations, callable from a session
 * ------------------------------------------------------------------ */

const TOOL_NAME = 'mcp_skill_hub'

const TOOL_ACTIONS = [
  'scan',
  'detail',
  'tree',
  'tree_expand',
  'list_targets',
  'add_skill',
  'copy_skill',
  'import_skill',
  'remove_skill',
  'list_trash',
  'add_root',
  'remove_root',
  'sources',
  'add_source',
  'remove_source',
  'hide_source',
  'install_to_dsh',
  'uninstall_from_dsh',
  'install_item',
  'reveal_path',
  'market_sources',
  'market_add_source',
  'market_update_source',
  'market_remove_source',
  'market_sync',
  'market_browse',
  'market_preview',
  'market_install',
  'mcp_servers',
  'mcp_tools',
  'mcp_create',
  'mcp_import',
  'mcp_update',
  'mcp_enable',
  'mcp_disable',
  'mcp_remove',
  'mcp_adopt',
  'mcp_test',
  'mcp_help',
]

function buildTool(api) {
  return {
    name: TOOL_NAME,
    description:
      '统一管理本机所有项目（DSH Workspace + 自定义目录 + 全局用户目录 ~）里的技能；与扩展的设置页共用同一套 Host 操作，返回同样的结果与失败原因。' +
      '\nscan=列出全部条目（含所在项目、路径、技能在 DSH 里能否被模型调用）；list_targets=列出可写入目标；' +
      '\n手动添加：add_skill（targetId+name+description+body，生成 SKILL.md）；' +
      '\n本地上传/导入：import_skill（source=技能目录 / SKILL.md / .zip）；' +
      '\n管理：detail、copy_skill（推广到别的项目）、remove_skill（把技能目录从磁盘删除，不可恢复）、list_trash 只读查看移除记录；' +
      '\n范围：add_root/remove_root 增删额外项目目录；sources 列出本机所有来源（分组卡片用：来源名、路径、条目数、是否 DSH 技能库）；add_source/remove_source/hide_source 配置扫描路径（技能目录，内置约定来源只能停用）。' +
      '\n安装/移除：install_to_dsh 把扫描到的技能装进 DSH 技能库（默认 ~/.dsh/skills，可指定项目 .dsh/skills），uninstall_from_dsh 把 DSH 里的技能从磁盘删除，install_item 把任意技能复制到指定目标。' +
      '\n详情视图：tree 返回左侧文件树 + 右侧所选文件内容（path 选文件），tree_expand 展开某个目录。' +
      '\n市场：market_sources 看已配置的市场源（内置 GitHub CDN 技能库），market_add_source / market_update_source / market_remove_source 配置源（kind=git|dir|http|github-cdn；update 按 id 就地改，内置源可改，配置行 scan.market.sources 提供的源不可改），market_sync 拉取索引，market_browse 浏览可获取的 skill（含本机是否已装），market_preview 看条目文件清单与内容，market_install 把选中的 skill 装进目标技能库。' +
      '\nMCP 管理（配置写层 + 状态浏览层；连接生命周期由官方 @deepseek-ai/dsh-mcp-client 负责，本工具不改协议、不接管连接）：' +
      '\n· mcp_servers=卡片列表（profile cordis.patch.yml 托管区块里的 mcp-client 行 + 状态 + 工具数摘要；区块外的遗留行单独列出，可 mcp_adopt 收编或 mcp_remove 删除）；' +
      '\n· mcp_tools=某服务器的可用功能列表（宿主 ctx.tools.schemas 按 mcp__<server>__ 前缀过滤；未连接时回缓存并标注非实时）；' +
      '\n· mcp_create=新增一台服务器（stdio：command/args/env/cwd；streamable-http：url/headers；serverName 必须 [A-Za-z0-9_-]{1,32} 且唯一）；' +
      '\n· mcp_import=粘贴 mcpServers 风格 JSON 批量导入（json=配置文本，overwrite=true 同名覆盖）；' +
      '\n· mcp_update=编辑托管服务器（name + server 配置）；mcp_enable / mcp_disable=启停（停用=行级 disabled:true，配置保留，工具从模型目录消失）；' +
      '\n· mcp_remove=移除（删除整条 insert 行并卸载实例，破坏性，需用户明确要求）；mcp_test=一次性探针（initialize+tools/list，探完即弃不影响官方连接）。' +
      '\n所有写入直接落盘，不保留备份副本。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: TOOL_ACTIONS },
        id: {
          type: 'string',
          description: '条目 id（scan/detail/copy/remove 用），形如 skill|global|.dsh/skills|my-skill',
        },
        targetId: { type: 'string', description: '写入目标 id，来自 list_targets' },
        kind: { type: 'string', enum: ['skill'], description: 'list_targets/market_browse 用；省略=全部' },
        name: { type: 'string' },
        source: { type: 'string', description: 'import_skill 的本机路径' },
        description: { type: 'string' },
        whenToUse: { type: 'string' },
        body: { type: 'string', description: 'add_skill 的 SKILL.md 正文' },
        path: { type: 'string', description: 'add_root/remove_root 的目录；tree/market_preview 里也可用作所选文件的相对路径；reveal_path 用作要打开的技能库/技能目录（必须来自扫描范围）' },
        label: { type: 'string' },
        short: { type: 'string', description: 'add_source 用的分组显示名（卡片标题），如 Qoder Cn' },
        hidden: { type: 'boolean', description: 'hide_source 用；false = 恢复扫描该来源' },
        overwrite: { type: 'boolean' },
        rel: { type: 'string', description: 'tree_expand 要展开的目录相对路径' },
        q: { type: 'string', description: 'market_browse 的关键词' },
        url: { type: 'string', description: '市场源地址（http/git）' },
        repo: { type: 'string', description: '市场源仓库 owner/name（github-cdn/git）' },
        ref: { type: 'string', description: '市场源分支或标签，默认 main' },
        options: { type: 'object', description: '市场源选项：prefix、maxSkills、limit、homepage' },
        enabled: { type: 'boolean', description: 'market_add_source / market_remove_source 用来启用或停用某个源' },
        limit: { type: 'number', description: 'scan 把 items 截断到前 N 条；market_browse 同理' },
        serverName: { type: 'string', description: 'MCP 服务器名（mcp_create/mcp_update/mcp_* 的 name），[A-Za-z0-9_-]{1,32}' },
        transport: { type: 'string', enum: ['stdio', 'streamable-http'], description: 'MCP 传输方式；stdio 或 streamable-http' },
        command: { type: 'string', description: 'stdio 启动命令：单个词（PATH 可达）或绝对路径' },
        args: { type: 'string', description: 'stdio 参数，每行一个' },
        env: { type: 'string', description: 'stdio 环境变量，每行 KEY=VALUE' },
        cwd: { type: 'string', description: 'stdio 工作目录（可选）' },
        headers: { type: 'string', description: 'streamable-http 请求头，每行 KEY: VALUE' },
        server: { type: 'object', description: 'mcp_create/mcp_update 的完整服务器配置（也可用平铺字段）' },
        json: { type: 'string', description: 'mcp_import 的 mcpServers 风格 JSON 文本' },
        timeoutMs: { type: 'number', description: 'mcp_test 探针超时（毫秒，2000-60000）' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          action: { type: 'string' },
          data: { type: 'object', additionalProperties: true },
        },
        required: ['action'],
        additionalProperties: true,
      },
      render(args, value) {
        const payload = value && typeof value === 'object' && 'data' in value ? value.data : value
        let text
        try {
          text = JSON.stringify(payload, null, 1)
        } catch {
          text = String(payload)
        }
        if (text && text.length > 200000) text = text.slice(0, 200000) + '\n…（结果过长已截断，请用 limit 或 detail 细分）'
        return [{ type: 'text', text }]
      },
    },
    async execute(args, execution) {
      if (execution && execution.signal) execution.signal.throwIfAborted()
      const a = args && typeof args === 'object' ? args : {}
      const o = api.ops
      // 工具 schema 对 MCP 服务器名只暴露了 serverName，但分发器一直在读 a.name，
      // 于是 mcp_update/enable/disable/remove/adopt/test 从 agent 侧调用全部撞在
      // 「缺少 name」。两种拼法都收下，schema 保持单一入口名不变。
      const mcpName = a.serverName || a.name || undefined
      switch (a.action) {
        case 'scan': {
          const snapshot = await o.scanView()
          const limit = Number(a.limit) || 0
          const items = (limit > 0 ? snapshot.items.slice(0, limit) : snapshot.items).map((item) =>
            skillDisplayFields(item),
          )
          return {
            action: 'scan',
            data: {
              generatedAt: snapshot.generatedAt,
              counts: snapshot.counts,
              notices: snapshot.notices,
              scopes: snapshot.scopes,
              items,
              omitted: limit > 0 ? Math.max(0, snapshot.items.length - limit) : 0,
            },
          }
        }
        case 'detail':
          return { action: 'detail', data: await o.detail({ id: a.id }) }
        case 'tree':
          return { action: 'tree', data: await o.tree({ id: a.id, path: a.path }) }
        case 'tree_expand':
          return { action: 'tree_expand', data: await o.treeExpand({ id: a.id, rel: a.rel }) }
        case 'list_targets':
          return { action: 'list_targets', data: await o.listTargets({ kind: a.kind }) }
        case 'add_skill':
          return {
            action: 'add_skill',
            data: await o.skillCreate({
              targetId: a.targetId,
              name: a.name,
              description: a.description,
              whenToUse: a.whenToUse,
              body: a.body,
              overwrite: !!a.overwrite,
            }),
          }
        case 'copy_skill':
          return { action: 'copy_skill', data: await o.skillCopy({ id: a.id, targetId: a.targetId, name: a.name, overwrite: !!a.overwrite }) }
        case 'import_skill':
          return { action: 'import_skill', data: await o.skillImport({ targetId: a.targetId, source: a.source, name: a.name, overwrite: !!a.overwrite }) }
        case 'remove_skill':
          return { action: 'remove_skill', data: await o.skillRemove({ id: a.id }) }
        case 'list_trash':
          return { action: 'list_trash', data: await o.trashList() }
        case 'add_root':
          return { action: 'add_root', data: await o.rootsAdd({ path: a.path, label: a.label }) }
        case 'remove_root':
          return { action: 'remove_root', data: await o.rootsRemove({ path: a.path }) }
        case 'sources':
          return { action: 'sources', data: await o.sourcesView() }
        case 'add_source':
          return { action: 'add_source', data: await o.sourceAdd({ path: a.path, label: a.label, short: a.short }) }
        case 'remove_source':
          return { action: 'remove_source', data: await o.sourceRemove({ sourceId: a.id }) }
        case 'hide_source':
          return { action: 'hide_source', data: await o.sourceSetHidden({ sourceId: a.id, hidden: a.hidden !== false }) }
        case 'install_to_dsh':
          return { action: 'install_to_dsh', data: await o.installToDsh({ id: a.id, targetId: a.targetId, name: a.name, overwrite: !!a.overwrite }) }
        case 'uninstall_from_dsh':
          return { action: 'uninstall_from_dsh', data: await o.uninstallFromDsh({ id: a.id }) }
        case 'install_item':
          return { action: 'install_item', data: await o.installItem({ id: a.id, targetId: a.targetId, name: a.name, overwrite: !!a.overwrite }) }
        case 'reveal_path':
          return { action: 'reveal_path', data: await o.revealPath({ path: a.path }) }
        case 'market_sources':
          return { action: 'market_sources', data: await o.marketSourcesList() }
        case 'market_add_source':
          return { action: 'market_add_source', data: await o.marketSourceAdd(a) }
        case 'market_update_source':
          return { action: 'market_update_source', data: await o.marketSourceUpdate(a) }
        case 'market_remove_source':
          return a.enabled === undefined
            ? { action: 'market_remove_source', data: await o.marketSourceRemove({ id: a.id }) }
            : { action: 'market_remove_source', data: await o.marketSourceSetEnabled({ id: a.id, enabled: a.enabled }) }
        case 'market_sync':
          return { action: 'market_sync', data: await o.marketSync({ id: a.id }) }
        case 'market_browse':
          return { action: 'market_browse', data: await o.marketBrowse({ kind: a.kind, q: a.q, id: a.id, limit: a.limit }) }
        case 'market_preview':
          return { action: 'market_preview', data: await o.marketPreview({ id: a.id, path: a.path }) }
        case 'market_install':
          return { action: 'market_install', data: await o.marketInstall({ id: a.id, targetId: a.targetId, name: a.name, overwrite: !!a.overwrite }) }
        case 'mcp_servers':
          return { action: 'mcp_servers', data: await o.mcp_servers() }
        case 'mcp_tools':
          return { action: 'mcp_tools', data: await o.mcp_tools({ name: mcpName }) }
        case 'mcp_create':
          return {
            action: 'mcp_create',
            data: await o.mcp_create({
              server: a.server || {
                serverName: mcpName,
                transport: a.transport,
                command: a.command,
                args: a.args,
                env: a.env,
                cwd: a.cwd,
                url: a.url,
                headers: a.headers,
                overwrite: a.overwrite,
              },
            }),
          }
        case 'mcp_import':
          return { action: 'mcp_import', data: await o.mcp_import({ json: a.json, overwrite: !!a.overwrite }) }
        case 'mcp_update':
          return { action: 'mcp_update', data: await o.mcp_update({ name: mcpName, server: a.server }) }
        case 'mcp_enable':
          return { action: 'mcp_enable', data: await o.mcp_enable({ name: mcpName }) }
        case 'mcp_disable':
          return { action: 'mcp_disable', data: await o.mcp_disable({ name: mcpName }) }
        case 'mcp_remove':
          return { action: 'mcp_remove', data: await o.mcp_remove({ name: mcpName }) }
        case 'mcp_adopt':
          return { action: 'mcp_adopt', data: await o.mcp_adopt({ name: mcpName }) }
        case 'mcp_test':
          return { action: 'mcp_test', data: await o.mcp_test({ name: mcpName, timeoutMs: a.timeoutMs }) }
        case 'mcp_help':
          return { action: 'mcp_help', data: await o.mcp_help() }
        default:
          throw new Error(`未知 action：${String(a.action)}；可用：${TOOL_ACTIONS.join(', ')}`)
      }
    },
  }
}

/**
 * Tool results are committed into the Session log, and the log rejects a value
 * that is not lossless JSON — an optional stat that came back `undefined` (an
 * absent file size, a missing mtime) would fail the whole call. Drop those keys
 * instead, mirroring what JSON.stringify already does on the HTTP path, so both
 * callers see the same object.
 */
function toLossless(value, depth = 0) {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value === 'function' || typeof value === 'symbol') return undefined
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'bigint') return value.toString()
  if (typeof value !== 'object') return value
  if (Buffer.isBuffer(value)) return { bufferBytes: value.length }
  if (depth > 14) return '…'
  if (Array.isArray(value)) return value.map((item) => {
    const next = toLossless(item, depth + 1)
    return next === undefined ? null : next
  })
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    const next = toLossless(item, depth + 1)
    if (next === undefined) continue
    out[key] = next
  }
  return out
}

/** Wrap a tool definition so every returned value is log-safe. */
function withLossless(definition) {
  const execute = definition.execute
  return {
    ...definition,
    async execute(args, execution) {
      return toLossless(await execute(args, execution)) ?? null
    },
  }
}

export function apply(ctx, config) {
  const api = createApi(ctx, config)
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: API_PATH, handler: api.handler }), 'mcp-skill-hub: management api')
  ctx.effect(() => ctx.tools.register(withLossless(buildTool(api))), 'mcp-skill-hub: agent tool')
}
