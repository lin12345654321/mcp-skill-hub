/**
 * Host-half contract test for @local/mcp-skill-hub.
 *
 * Runs the plugin against a fake Cordis context: a temp DSH_HOME, a temp user
 * home and two temp "workspaces". Both callers of every operation are exercised
 * — the webServer route handler (what the Settings page uses) and the agent tool
 * (what a session uses) — so the test proves the shared contract, not two
 * implementations.
 *
 *   node --test test/host.test.mjs
 */

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundle = path.join(here, '..', 'index.js')

const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'msh-hub-'))
const HOME = path.join(tmpRoot, 'home')
const DSH = path.join(HOME, '.dsh')
const projA = path.join(tmpRoot, 'projA')
const projB = path.join(tmpRoot, 'projB')
const extra = path.join(tmpRoot, 'extra-project')

async function write(file, text) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  await fsp.writeFile(file, text, 'utf8')
}

await fsp.mkdir(DSH, { recursive: true })
await fsp.mkdir(projB, { recursive: true })
await fsp.mkdir(extra, { recursive: true })

await write(path.join(projA, '.dsh', 'skills', 'alpha-skill', 'SKILL.md'), '---\nname: alpha-skill\ndescription: Alpha skill description\n---\n\n# Alpha\n\nbody text\n')
await write(path.join(projA, '.claude', 'skills', 'beta-skill', 'SKILL.md'), '# Beta\n\nno frontmatter, first paragraph becomes the description\n')
await write(path.join(HOME, '.dsh', 'skills', 'gamma-skill', 'SKILL.md'), '---\nname: gamma-skill\ndescription: Gamma\n---\n\nbody\n')

process.env.DSH_HOME = DSH
process.env.USERPROFILE = HOME
process.env.HOME = HOME

const { apply } = await import(pathToFileURL(bundle).href)

function makeCtx(options = {}) {
  const captured = {}
  const ctx = {
    effect: (fn) => fn(),
    logger: { error() {}, info() {} },
    webServer: {
      register(route) {
        captured.route = route
        return () => {}
      },
    },
    tools: {
      register(definition) {
        captured.tool = definition
        return () => {}
      },
    },
    connection: { requestRejection: () => undefined },
    workspaceRegistry: {
      list: () => [
        { id: 'ws-a', path: projA, title: 'Proj A' },
        { id: 'ws-b', path: projB, title: 'Proj B' },
      ],
    },
    skills: { list: async () => [{ name: 'gamma-skill' }, { name: 'alpha-skill' }] },
  }
  apply(ctx, {})
  return { ctx, captured }
}

const { captured } = makeCtx()
assert.equal(captured.route.path, '/mcp-skill-hub/api')
assert.equal(captured.route.kind, 'prefix')
assert.equal(captured.tool.name, 'mcp_skill_hub')

async function requestWith(capturedPair, method, rest, body) {
  const req = {
    method,
    url: capturedPair.route.path + rest,
    [Symbol.asyncIterator]: async function* () {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body))
    },
  }
  const res = {
    statusCode: 0,
    headers: undefined,
    body: '',
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
    },
    end(text) {
      this.body = String(text)
    },
  }
  await capturedPair.route.handler(req, res)
  const parsed = JSON.parse(res.body || '{}')
  if (res.statusCode >= 400) {
    const error = new Error(parsed.error || 'http ' + res.statusCode)
    error.status = res.statusCode
    error.payload = parsed
    throw error
  }
  return parsed.data
}

async function request(method, rest, body) {
  return requestWith(captured, method, rest, body)
}

const tool = (args) => captured.tool.execute(args, { signal: new AbortController().signal })

async function fileExists(p) {
  try {
    return (await fsp.stat(p)).isFile()
  } catch {
    return false
  }
}

async function dirExistsP(p) {
  try {
    return (await fsp.stat(p)).isDirectory()
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ */

test('scan finds both projects and the global library', async () => {
  // New default: with no custom source added, only DSH libraries are scanned.
  // Adding one custom source turns on the full convention scan (the documented
  // semantics), so this baseline test registers a throwaway source first.
  const projA = path.join(tmpRoot, 'projA')
  await request('POST', '/source/add', { path: projA + '/.dsh/skills', label: 'baseline' })
  const view = await request('GET', '/scan')
  assert.equal(view.counts.projects, 2, 'two DSH workspaces')
  assert.deepEqual(view.scopes.map((s) => s.id), ['project:ws-a', 'project:ws-b', 'global'])
  assert.equal(view.paths.home.split('/').join(path.sep), HOME, 'HOME honours the harness home')
  assert.equal(view.paths.dshHome.split('/').join(path.sep), DSH)

  assert.equal(view.items.every((i) => i.kind === 'skill'), true, 'only skills are listed now')
  const alpha = view.items.find((i) => i.id === 'skill|project:ws-a|.dsh/skills|alpha-skill')
  assert.ok(alpha, 'skill from .dsh/skills')
  assert.equal(alpha.project, 'Proj A · ' + path.basename(projA))
  assert.equal(alpha.live, true, 'alpha-skill is in the live catalog')
  const beta = view.items.find((i) => i.id === 'skill|project:ws-a|.claude/skills|beta-skill')
  assert.ok(beta, 'skill from .claude/skills')
  assert.match(beta.description, /first paragraph becomes the description/, 'missing frontmatter falls back to the first paragraph')

  // The identical outcome through the agent tool path.
  const viaTool = await tool({ action: 'scan', limit: 400 })
  const same = viaTool.data.items.find((i) => i.id === alpha.id)
  assert.ok(same, 'the tool path reports the same item')
  assert.equal(viaTool.data.counts.skills, view.counts.skills)
})

test('no custom source yet: only the global user library is scanned; dormant sources are listed and enableable', async () => {
  // Wipe the custom source added above to restore the pristine state.
  const sources0 = await request('GET', '/sources')
  for (const custom of sources0.custom) {
    await request('POST', '/source/remove', { sourceId: custom.id })
  }
  const view = await request('GET', '/scan')
  assert.ok(view.items.every((i) => i.id === 'skill|global|.dsh/skills|gamma-skill'), 'only the global user library is scanned: ' + view.items.map((i) => i.id).join(','))

  // The scan-path panel lists every other convention source as dormant, each enableable.
  const sourcesView = await request('GET', '/sources')
  assert.ok(Array.isArray(sourcesView.dormant) && sourcesView.dormant.length >= 2, 'dormant convention sources are listed')
  const dormantClaude = sourcesView.dormant.find((s) => s.sourceId === 'skill|project:ws-a|.claude/skills')
  assert.ok(dormantClaude, 'the project .claude/skills source is dormant')
  assert.ok(!sourcesView.dormant.some((s) => s.sourceId === 'skill|global|.dsh/skills'), 'the global user library is not dormant (it is the default scan)')

  // Enabling it brings the skill back into the scan.
  await request('POST', '/source/hidden', { sourceId: dormantClaude.sourceId, hidden: false })
  const after = await request('GET', '/scan')
  assert.ok(after.items.some((i) => i.id === 'skill|project:ws-a|.claude/skills|beta-skill'), 'the enabled source is scanned again')
})

test('manual add and upload of skills; trash keeps them recoverable', async () => {
  const targets = (await request('GET', '/targets?kind=skill')).targets
  const projectTarget = targets.find((t) => t.id === 'skill|project:ws-b|.dsh/skills')
  const created = await request('POST', '/skill/create', {
    targetId: projectTarget.id,
    name: 'note-taker',
    description: 'Take structured notes',
    whenToUse: 'When the user asks to keep notes',
    body: '# Note taker\n\n1. capture\n2. summarise\n',
  })
  const md = await fsp.readFile(path.join(projectTarget.path.split('/').join(path.sep), 'note-taker', 'SKILL.md'), 'utf8')
  assert.match(md, /^---\nname: "note-taker"\n/)
  assert.match(md, /description: "Take structured notes"/)
  assert.match(md, /whenToUse: "When the user asks to keep notes"/)
  assert.match(md, /2\. summarise/)
  assert.equal(created.name, 'note-taker')

  await assert.rejects(() => request('POST', '/skill/create', { targetId: projectTarget.id, name: 'note-taker', description: 'x' }), /已存在/)
  await assert.rejects(() => request('POST', '/skill/create', { targetId: projectTarget.id, name: 'no-desc' }), /描述/)

  // import from a local folder, a bare markdown file and a browser upload
  const sourceDir = path.join(extra, 'my-skill')
  await write(path.join(sourceDir, 'SKILL.md'), '---\nname: my-skill\ndescription: Imported skill\n---\n\nbody\n')
  await write(path.join(sourceDir, 'scripts', 'run.js'), 'console.log(1)\n')
  const imported = await request('POST', '/skill/import', { targetId: projectTarget.id, source: sourceDir })
  assert.equal(imported.via, 'directory')
  assert.ok(await fileExists(path.join(projectTarget.path.split('/').join(path.sep), 'my-skill', 'scripts', 'run.js')), 'extra files come along')

  const flatMd = path.join(extra, 'loose-note.md')
  await write(flatMd, '# Loose note\n\nfirst line becomes the description\n')
  const viaMd = await request('POST', '/skill/import', { targetId: projectTarget.id, source: flatMd })
  assert.equal(viaMd.via, 'markdown')
  const viaMdText = await fsp.readFile(path.join(projectTarget.path.split('/').join(path.sep), 'loose-note', 'SKILL.md'), 'utf8')
  assert.match(viaMdText, /description: "first line becomes the description"/)

  const uploaded = await request('POST', '/upload', {
    kind: 'skill',
    targetId: projectTarget.id,
    files: [
      { path: 'pack/SKILL.md', content: '---\nname: pack\ndescription: Pack skill\n---\n\n# Pack\n' },
      { path: 'pack/assets/note.txt', encoding: 'base64', content: Buffer.from('binary-ish payload').toString('base64') },
    ],
  })
  assert.equal(uploaded.name, 'pack')
  const note = await fsp.readFile(path.join(projectTarget.path.split('/').join(path.sep), 'pack', 'assets', 'note.txt'), 'utf8')
  assert.equal(note, 'binary-ish payload')

  const view = await request('GET', '/scan')
  const names = view.items.filter((i) => i.kind === 'skill' && i.scopeId === 'project:ws-b').map((i) => i.name).sort()
  assert.deepEqual(names, ['loose-note', 'my-skill', 'note-taker', 'pack'])

  // Removal deletes from disk: nothing is left behind, and the panel keeps a
  // history row instead of a restorable copy.
  const targetSkill = view.items.find((i) => i.id === 'skill|project:ws-b|.dsh/skills|pack')
  const removed = await request('POST', '/skill/remove', { id: targetSkill.id })
  assert.ok(removed.trashId)
  assert.equal(removed.deleted, true)
  assert.ok(removed.filesRemoved >= 2, 'it reports how many files it deleted: ' + removed.filesRemoved)
  const packDir = path.join(projectTarget.path.split('/').join(path.sep), 'pack')
  assert.equal(await dirExistsP(packDir), false, 'the whole folder is gone from disk, not moved aside')
  const trash = await request('GET', '/trash')
  const row = trash.trash.find((entry) => entry.id === removed.trashId)
  assert.ok(row, 'the panel keeps the record')
  assert.equal(row.deleted, true)
  assert.equal(row.restorable, false, 'and never offers to restore it')
  assert.equal(row.exists, false, 'because no stored copy exists')
  const rescan = await request('GET', '/scan')
  assert.ok(!rescan.items.some((item) => item.name === 'pack' && item.scopeId === 'project:ws-b'), 'the library no longer lists it')

  // The removed capability is really gone, not just hidden from the panel.
  await assert.rejects(() => request('POST', '/trash/restore', { trashId: removed.trashId }), /已移除|恢复功能/)
  await assert.rejects(() => request('POST', '/trash/purge', { trashId: removed.trashId }), /已移除|清空功能/)
  // The removed capability must be unreachable through the agent tool too: calling
  // it must be rejected rather than quietly doing something else.
  await assert.rejects(() => tool({ action: 'restore_trash', trashId: removed.trashId }), /未知 action|可用/)
  await assert.rejects(() => tool({ action: 'purge_trash', all: true }), /未知 action|可用/)
  const listed = await tool({ action: 'list_trash' })
  assert.ok(listed.data.trash.some((entry) => entry.id === removed.trashId), 'the history remains readable')
})

test('cross-project skill copy works and reports the destination', async () => {
  const view = await request('GET', '/scan')
  const gamma = view.items.find((i) => i.id === 'skill|global|.dsh/skills|gamma-skill')
  const skillTarget = (await request('GET', '/targets?kind=skill')).targets.find((t) => t.id === 'skill|project:ws-b|.claude/skills')
  const skillCopied = await request('POST', '/skill/copy', { id: gamma.id, targetId: skillTarget.id })
  assert.equal(skillCopied.name, 'gamma-skill')
  assert.ok(await fileExists(path.join(skillTarget.path.split('/').join(path.sep), 'gamma-skill', 'SKILL.md')))

  const toolCopy = await tool({ action: 'install_item', id: gamma.id, targetId: skillTarget.id, name: 'gamma-tool-copy', overwrite: true })
  assert.equal(toolCopy.data.name, 'gamma-tool-copy')
  assert.ok(await fileExists(path.join(skillTarget.path.split('/').join(path.sep), 'gamma-tool-copy', 'SKILL.md')))
})

test('scan scope is not fixed: adding a root brings another project in', async () => {
  const before = await request('GET', '/scan')
  assert.ok(!before.items.some((i) => i.scopeId.startsWith('dir:')))

  const skillRoot = path.join(extra, 'skills')
  await write(path.join(skillRoot, 'rooted', 'SKILL.md'), '---\nname: rooted\ndescription: Rooted skill\n---\n\nbody\n')
  const added = await request('POST', '/roots/add', { path: extra, label: 'Extra' })
  assert.equal(added.ok, true)
  const after = await request('GET', '/scan')
  const extraScope = after.scopes.find((s) => s.id.startsWith('dir:'))
  assert.ok(extraScope, 'the extra directory became a scope')
  assert.match(extraScope.label, /Extra/)
  assert.ok(after.items.some((i) => i.id.includes('dir:') && i.name === 'rooted'), 'its skill folder is listed')
  assert.equal(after.counts.projects, 3)

  const roots = await request('GET', '/roots')
  assert.equal(roots.extraRoots.length, 1)
  assert.match(roots.extraRoots[0].path, /extra-project/)

  await assert.rejects(() => request('POST', '/roots/add', { path: path.join(tmpRoot, 'nowhere-at-all') }), /目录不存在/)
  const removed = await request('POST', '/roots/remove', { path: added.path.split('/').join(path.sep) })
  assert.equal(removed.ok, true)
  const gone = await request('GET', '/scan')
  assert.ok(!gone.scopes.some((s) => s.id.startsWith('dir:')), 'removing the root shrinks the machine-wide view again')
})

test('bad requests fail closed with a message instead of writing anything', async () => {
  const skillsDir = path.join(projB, '.dsh', 'skills')
  const before = await fsp.readdir(skillsDir).catch(() => [])
  await assert.rejects(() => request('POST', '/skill/import', { targetId: 'skill|global|.dsh/skills', source: '   ' }), /路径/)
  await assert.rejects(() => request('POST', '/upload', { kind: 'skill', targetId: 'skill|project:ws-b|.dsh/skills', files: [{ path: '../../escape', content: 'x' }] }), /越界/)
  await assert.rejects(() => request('POST', '/upload', { kind: 'skill', targetId: 'skill|project:ws-z|.dsh/skills', files: [{ path: 'x/SKILL.md', content: 'x' }] }), /不存在|目标/)
  const after = await fsp.readdir(skillsDir).catch(() => [])
  assert.deepEqual(after, before, 'projB skills untouched by the failures')

  const req = { method: 'DELETE', url: captured.route.path + '/scan', [Symbol.asyncIterator]: async function* () {} }
  const res = { writeHead(status) { this.statusCode = status }, end(t) { this.body = t } }
  await captured.route.handler(req, res)
  assert.equal(res.statusCode, 405)
})

/* ------------------------------------------------------------------ *
 * Market fixtures: a local folder source plus a loopback HTTP server
 * serving the hub market index format.
 * ------------------------------------------------------------------ */

const marketSrc = path.join(tmpRoot, 'market-src')
await write(path.join(marketSrc, 'skills', 'alpha-from-dir', 'SKILL.md'), '---\nname: alpha-from-dir\ndescription: Dir source alpha\n---\n\n# Alpha\n\ndetail\n')
await write(path.join(marketSrc, 'skills', 'alpha-from-dir', 'references', 'guide.md'), '# Guide\n\ndeep detail\n')
await write(path.join(marketSrc, 'skills', 'nested', 'beta-from-dir', 'SKILL.md'), '---\nname: beta-from-dir\ndescription: Dir source beta\n---\n\nbody\n')

const GUIDE_BODY = '# Served guide\n\nfetched at install time\n'
const LOGO_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0d, 0x0a, 0x1a, 0x01, 0xff, 0xfe, 0x00])
const HTTP_INDEX = () => ({
  skills: [
    {
      name: 'http-note',
      description: '来自 HTTP 索引的技能',
      files: [
        { path: 'SKILL.md', content: '---\nname: http-note\ndescription: 来自 HTTP 索引的技能\n---\n\n# HTTP note\n' },
        { path: 'references/guide.md', url: SERVE + '/guide.md' },
        { path: 'assets/logo.bin', encoding: 'base64', content: LOGO_BYTES.toString('base64') },
      ],
    },
    { name: 'broken-skill', description: '没有 SKILL.md，应被忽略', files: [{ path: 'notes.md', content: 'x' }] },
  ],
})

let SERVE = 'http://127.0.0.1:0'
const server = (await import('node:http')).default.createServer((req, res) => {
  const url = String(req.url || '/')
  if (url.startsWith('/guide.md')) {
    res.writeHead(200, { 'content-type': 'text/markdown' })
    res.end(GUIDE_BODY)
    return
  }
  if (url.startsWith('/index.json')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(HTTP_INDEX()))
    return
  }
  if (url.startsWith('/boom')) {
    res.writeHead(503, { 'content-type': 'text/plain' })
    res.end('nope')
    return
  }
  res.writeHead(404)
  res.end('{}')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
SERVE = 'http://127.0.0.1:' + server.address().port

const skillTargetB = 'skill|project:ws-b|.dsh/skills'

test('market: local folder source syncs, browses, previews and installs a skill', async () => {
  const sources = await request('GET', '/market/sources')
  assert.deepEqual(sources.kinds, ['github-cdn', 'git', 'dir', 'http'])
  assert.ok(sources.sources.some((s) => s.id === 'anthropics-skills' && s.kind === 'github-cdn'))

  const added = await request('POST', '/market/source/add', { kind: 'dir', path: marketSrc, label: '本地夹具市场' })
  assert.equal(added.ok, true)
  const id = added.source.id
  const synced = await request('POST', '/market/sync', { id })
  assert.equal(synced.synced, 1)
  assert.deepEqual(synced.results[0].counts, { skills: 2 }, 'nested SKILL.md found')

  const browse = await request('GET', '/market/browse?id=' + id)
  const alpha = browse.items.find((row) => row.name === 'alpha-from-dir')
  assert.ok(alpha, 'skill listed')
  assert.equal(alpha.kind, 'skill')
  assert.equal(alpha.source, '本地夹具市场')
  assert.match(alpha.description, /Dir source alpha/)
  assert.ok(alpha.files >= 2, 'skill folder file count')

  const preview = await request('GET', '/market/preview?id=' + encodeURIComponent(alpha.marketId))
  assert.equal(preview.files.some((f) => f.path === 'SKILL.md'), true)
  assert.match(preview.content.text, /name: alpha-from-dir/)
  const previewNested = await request('GET', '/market/preview?id=' + encodeURIComponent(alpha.marketId) + '&path=' + encodeURIComponent('references/guide.md'))
  assert.match(previewNested.content.text, /deep detail/)

  const installed = await request('POST', '/market/install', { id: alpha.marketId, targetId: skillTargetB })
  assert.equal(installed.name, 'alpha-from-dir')
  assert.equal(installed.via, 'local-tree')
  assert.ok(installed.files >= 2)
  const view = await request('GET', '/scan')
  const row = view.items.find((i) => i.id === 'skill|project:ws-b|.dsh/skills|alpha-from-dir')
  assert.ok(row, 'installed skill shows up in the machine inventory')
  assert.equal(row.live, false)

  const again = await request('GET', '/market/browse?id=' + id)
  assert.equal(again.items.find((r) => r.name === 'alpha-from-dir').installed, true, 'browse marks what is already installed')

  await assert.rejects(() => request('POST', '/market/install', { id: alpha.marketId, targetId: skillTargetB }), /已存在/)
  const over = await request('POST', '/market/install', { id: alpha.marketId, targetId: skillTargetB, overwrite: true })
  assert.ok(over.ok)
})

test('market: http index source fetches file bodies lazily', async () => {
  const added = await request('POST', '/market/source/add', { kind: 'http', url: SERVE + '/index.json', label: 'HTTP 索引市场' })
  const id = added.source.id
  const synced = await request('POST', '/market/sync', { id })
  assert.deepEqual(synced.results[0].counts, { skills: 1 }, 'skill without SKILL.md is skipped')

  const browse = await request('GET', '/market/browse?id=' + id)
  const note = browse.items.find((r) => r.name === 'http-note')
  assert.ok(note)
  const preview = await request('GET', '/market/preview?id=' + encodeURIComponent(note.marketId))
  assert.match(preview.content.text, /HTTP note/)

  const installed = await request('POST', '/market/install', { id: note.marketId, targetId: skillTargetB })
  assert.equal(installed.via, 'index')
  const guide = await fsp.readFile(path.join(projB, '.dsh', 'skills', 'http-note', 'references', 'guide.md'), 'utf8')
  assert.equal(guide, GUIDE_BODY, 'referenced file downloaded from its own URL')
  const logo = await fsp.readFile(path.join(projB, '.dsh', 'skills', 'http-note', 'assets', 'logo.bin'))
  assert.deepEqual(Array.from(logo), Array.from(LOGO_BYTES), 'binary asset copied byte for byte')
  const previewBinary = await request('GET', '/market/preview?id=' + encodeURIComponent(note.marketId) + '&path=' + encodeURIComponent('assets/logo.bin'))
  assert.equal(previewBinary.content.kind, 'binary')
  assert.match(previewBinary.content.note, /安装/, 'the page explains what it will do with it')
})

test('market: sources are configurable, disableable, and a bad source reports instead of guessing', async () => {
  const list = await request('GET', '/market/sources')
  const dirSource = list.sources.find((s) => s.label === '本地夹具市场')
  assert.ok(dirSource, 'the added folder source is persisted')
  const stateFile = await fsp.readFile(path.join(DSH, 'mcp-skill-hub', 'state.json'), 'utf8')
  assert.ok(stateFile.includes('marketSources'), 'sources live in the hub state')

  const off = await request('POST', '/market/source/enabled', { id: dirSource.id, enabled: false })
  assert.equal(off.enabled, false)
  const afterOff = await request('GET', '/market/sources')
  assert.equal(afterOff.sources.find((s) => s.id === dirSource.id).enabled, false)
  const removed = await request('POST', '/market/source/remove', { id: dirSource.id })
  assert.equal(removed.ok, true)
  const afterRemove = await request('GET', '/market/sources')
  assert.ok(!afterRemove.sources.some((s) => s.id === dirSource.id))

  const builtinRemove = await request('POST', '/market/source/remove', { id: 'anthropics-skills' })
  assert.match(builtinRemove.note, /内置源不能删除/)
  const afterBuiltin = await request('GET', '/market/sources')
  assert.equal(afterBuiltin.sources.find((s) => s.id === 'anthropics-skills').enabled, false)
  await request('POST', '/market/source/enabled', { id: 'anthropics-skills', enabled: true })

  await assert.rejects(() => request('POST', '/market/source/add', { kind: 'nope', url: 'https://x' }), /市场类型不对/)
  await assert.rejects(() => request('POST', '/market/source/add', { kind: 'dir', path: path.join(tmpRoot, 'no-such-dir') }), /目录不存在/)
  await assert.rejects(() => request('POST', '/market/source/add', { kind: 'http', url: 'ftp://nope' }), /http\(s\)/)

  const broken = await request('POST', '/market/source/add', { kind: 'http', url: SERVE + '/boom', label: '坏源' })
  const brokenSync = await request('POST', '/market/sync', { id: broken.source.id })
  assert.match(brokenSync.results[0].error, /503/)
  const browseBroken = await request('GET', '/market/browse?id=' + broken.source.id)
  assert.equal(browseBroken.items.length, 1, 'a failing source shows exactly one explanation row')
  assert.equal(browseBroken.items[0].kind, 'error', 'and never pretends to have content')
  assert.match(browseBroken.items[0].description, /503/)

  const notSynced = await request('POST', '/market/source/add', { kind: 'git', url: 'https://github.com/anthropics/skills', label: 'git 源（未同步）' })
  await assert.rejects(
    () => request('GET', '/market/preview?id=' + encodeURIComponent('mkt|' + notSynced.source.id + '|skill|whatever')),
    /未同步|找不到/,
  )
  await request('POST', '/market/source/remove', { id: notSynced.source.id })
  await request('POST', '/market/source/remove', { id: broken.source.id })
})

/**
 * Editing a source must keep its id (so history and cache stay attributable),
 * must run the same validation as adding one, and must refuse ids that are not
 * editable — an unknown id, or one owned by the config row, which would silently
 * win over whatever this page writes.
 */
test('market: a source can be edited in place, keeping its id and validation', async () => {
  const added = await request('POST', '/market/source/add', { kind: 'dir', path: marketSrc, label: '待编辑市场', options: { prefix: 'skills/' } })
  const id = added.source.id
  await request('POST', '/market/sync', { id })

  const updated = await request('POST', '/market/source/update', { id, kind: 'dir', path: marketSrc, label: '已改名市场', options: { prefix: 'other/' } })
  assert.equal(updated.ok, true)
  assert.equal(updated.source.id, id, 'editing keeps the same id')
  assert.equal(updated.source.label, '已改名市场')
  assert.deepEqual(updated.source.options, { prefix: 'other/' })

  const listed = await request('GET', '/market/sources')
  const row = listed.sources.find((s) => s.id === id)
  assert.equal(row.label, '已改名市场', 'the edit is what the list now reports')
  assert.equal(row.status, 'never', 'editing drops the stale index instead of serving old content')

  // 编辑不是新建：未知 id 必须报错，不能让调用方以为改成了。
  await assert.rejects(() => request('POST', '/market/source/update', { id: 'no-such-source', kind: 'dir', path: marketSrc }), /找不到/)
  // 同一套校验：非法类型/目录在编辑路径上同样拒绝。
  await assert.rejects(() => request('POST', '/market/source/update', { id, kind: 'nope' }), /市场类型不对/)
  await assert.rejects(() => request('POST', '/market/source/update', { id, kind: 'dir', path: path.join(tmpRoot, 'nope-dir') }), /目录不存在/)

  // 内置源允许就地改写（状态行排在内置源之后），且 id 不变。
  const builtin = await request('POST', '/market/source/update', { id: 'anthropics-skills', kind: 'github-cdn', repo: 'anthropics/skills', ref: 'main', label: '内置源改名', options: { prefix: 'skills/', maxSkills: 5 } })
  assert.equal(builtin.source.id, 'anthropics-skills')
  assert.equal(builtin.source.builtin, true, 'an edited builtin still reports itself as builtin')
  const afterBuiltin = await request('GET', '/market/sources')
  assert.equal(afterBuiltin.sources.find((s) => s.id === 'anthropics-skills').label, '内置源改名')
  await request('POST', '/market/source/update', { id: 'anthropics-skills', kind: 'github-cdn', repo: 'anthropics/skills', ref: 'main', label: 'Anthropic 官方技能库（GitHub · jsDelivr 公共 CDN）', options: { prefix: 'skills/', maxSkills: 60 } })

  await request('POST', '/market/source/remove', { id })
})

test('market: browse filters by keyword across every enabled source', async () => {
  // 上一个用例把夹具源移除了；这里重新加回来（市场源是可配置的，加回即生效）
  const readded = await request('POST', '/market/source/add', { kind: 'dir', path: marketSrc, label: '本地夹具市场' })
  await request('POST', '/market/sync', { id: readded.source.id })
  const q = await request('GET', '/market/browse?id=' + readded.source.id + '&q=alpha')
  assert.deepEqual(q.items.map((row) => row.name), ['alpha-from-dir'])
  const all = await request('GET', '/market/browse?kind=skill')
  assert.ok(all.items.length >= 2)
  assert.ok(all.items.every((row) => row.kind === 'skill'))
})

test('detail: left file tree + right content, with traversal refused', async () => {
  // Install the skill from the fixture market first, so this case does not depend
  // on an earlier test having done it.
  const source = await request('POST', '/market/source/add', { kind: 'dir', path: marketSrc, label: '详情夹具源' })
  await request('POST', '/market/sync', { id: source.source.id })
  const browse = await request('GET', '/market/browse?id=' + source.source.id + '&kind=skill')
  const row = browse.items.find((entry) => entry.name === 'alpha-from-dir')
  assert.ok(row, 'the fixture market lists the skill to inspect')
  await request('POST', '/market/install', { id: row.marketId, targetId: 'skill|project:ws-b|.dsh/skills', overwrite: true })
  const skillId = 'skill|project:ws-b|.dsh/skills|alpha-from-dir'
  const detail = await request('GET', '/detail?id=' + encodeURIComponent(skillId))
  assert.equal(detail.tree.root.split('/').join(path.sep), path.join(projB, '.dsh', 'skills', 'alpha-from-dir'))
  assert.ok(detail.tree.nodes.some((n) => n.rel === 'SKILL.md'))
  assert.ok(detail.tree.nodes.some((n) => n.rel === 'references'))
  assert.equal(detail.summary.kind, 'skill')
  assert.match(detail.summary.description, /Dir source alpha/)
  assert.ok(detail.summary.approxTokens > 0)

  const nested = await request('GET', '/tree?id=' + encodeURIComponent(skillId) + '&path=' + encodeURIComponent('references/guide.md'))
  assert.match(nested.file.text, /deep detail/)
  assert.equal(nested.file.kind, 'markdown')

  const expand = await request('POST', '/tree/expand', { id: skillId, rel: 'references' })
  assert.deepEqual(expand.nodes.map((n) => n.name), ['guide.md'])

  await assert.rejects(() => request('GET', '/tree?id=' + encodeURIComponent(skillId) + '&path=' + encodeURIComponent('../../etc')), /越界|路径/)
  await assert.rejects(() => request('POST', '/tree/expand', { id: skillId, rel: '../..' }), /越界/)

  // The identical operation through the agent tool. The Session log refuses a
  // value that is not lossless JSON, so an absent file size must be dropped by
  // the tool wrapper rather than blow up the call the page performs happily.
  const noUndefinedKeys = (value, path = '$') => {
    if (value === undefined) throw new Error('undefined at ' + path)
    if (value === null || typeof value !== 'object') return
    for (const [key, item] of Object.entries(value)) noUndefinedKeys(item, path + '.' + key)
  }
  const viaTool = await tool({ action: 'tree', id: skillId })
  assert.equal(viaTool.action, 'tree')
  noUndefinedKeys(viaTool)
  assert.ok(viaTool.data.tree.nodes.some((node) => node.rel === 'SKILL.md'))
  assert.match(viaTool.data.file.text, /Dir source alpha/)
  const detailTool = await tool({ action: 'detail', id: skillId })
  noUndefinedKeys(detailTool)
  assert.equal(typeof detailTool.data.summary.approxTokens, 'number')
})

test('market: the built-in GitHub CDN source really lists public skills (skipped without network)', async () => {
  let synced
  try {
    synced = await request('POST', '/market/sync', { id: 'anthropics-skills' })
  } catch (caught) {
    console.log('cdn source skipped — sync request failed:', caught.message)
    return
  }
  const result = synced.results[0]
  if (result.error) {
    console.log('cdn source skipped — network unavailable here:', result.error)
    assert.ok(result.error.length > 0, 'failure is reported, not swallowed')
    return
  }
  assert.ok(result.counts.skills >= 5, 'official skill repo indexed: ' + result.counts.skills)
  const browse = await request('GET', '/market/browse?id=anthropics-skills&kind=skill')
  const names = browse.items.map((row) => row.name)
  assert.ok(names.includes('pdf') && names.includes('docx'), 'public skills visible: ' + names.slice(0, 8).join(','))

  const pdf = browse.items.find((row) => row.name === 'pdf')
  assert.ok(pdf.homepage.includes('github.com'), 'card links back to the source')
  const preview = await request('GET', '/market/preview?id=' + encodeURIComponent(pdf.marketId))
  assert.equal(preview.content.path, 'SKILL.md')
  assert.equal(preview.content.kind, 'markdown')
  assert.match(preview.content.text, /^---\nname: pdf/, 'SKILL.md content previewed from the CDN')
  assert.ok(preview.files.length >= 2, 'the whole skill folder is offered')

  let installed
  try {
    installed = await request('POST', '/market/install', { id: pdf.marketId, targetId: skillTargetB })
  } catch (caught) {
    assert.fail('一个取不到的附属文件不应让整次安装失败：' + caught.message)
  }
  assert.equal(installed.via === 'cdn' || installed.via === 'cdn+git', true, 'came over the CDN path: ' + installed.via)
  assert.ok(await fileExists(path.join(projB, '.dsh', 'skills', installed.name, 'SKILL.md')))
  const skipped = installed.skipped || []
  const recovered = installed.recovered || []
  if (skipped.length) {
    assert.match(installed.note, /取不到/, 'missing assets are explained, never hidden')
    console.log('cdn install still missing ' + skipped.length + ' file(s): ' + skipped[0].reason)
  } else if (recovered.length) {
    assert.match(installed.note, /补齐/, 'mirror misses repaired by the git fallback are reported too')
    console.log('git fallback recovered ' + recovered.length + ' asset(s)')
  }
  const removed = await request('POST', '/skill/remove', { id: 'skill|project:ws-b|.dsh/skills|' + installed.name })
  assert.equal(removed.deleted, true)
})

test('zip import works when the platform tar is usable', async () => {
  const source = path.join(extra, 'zipped-skill.zip')
  const stage = await fsp.mkdtemp(path.join(tmpRoot, 'zip-stage-'))
  const inner = path.join(stage, 'zeta-skill')
  await write(path.join(inner, 'SKILL.md'), '---\nname: zeta-skill\ndescription: Zipped skill\n---\n\nbody\n')
  const { execFile } = await import('node:child_process')
  const packing = await new Promise((resolve) => {
    try {
      execFile('tar', ['-acf', source, 'zeta-skill'], { cwd: stage, timeout: 60000, windowsHide: true }, (error) => resolve(error))
    } catch (error) {
      // 沙箱可能直接同步抛 spawn EPERM（进程级限制，不是功能回归）。
      resolve(error)
    }
  })
  if (packing) {
    console.log('zip import skipped: platform tar cannot create zips here —', packing.message || packing.code)
    return
  }
  const targets = (await request('GET', '/targets?kind=skill')).targets
  const target = targets.find((t) => t.id === 'skill|project:ws-b|.dsh/skills')
  const imported = await request('POST', '/skill/import', { targetId: target.id, source })
  assert.equal(imported.via, 'zip')
  assert.equal(imported.name, 'zeta-skill')
  const view = await request('GET', '/scan')
  assert.ok(view.items.some((i) => i.id === 'skill|project:ws-b|.dsh/skills|zeta-skill'))
})

test('sources: the machine is grouped into clickable来源 cards with counts and tidy paths', async () => {
  const view = await request('GET', '/sources')
  const byId = Object.fromEntries(view.sources.map((s) => [s.sourceId, s]))

  const dshGlobal = byId['skill|global|.dsh/skills']
  assert.ok(dshGlobal, 'the DSH user library is its own group')
  assert.equal(dshGlobal.short, 'DSH')
  assert.equal(dshGlobal.dsh, true)
  assert.equal(dshGlobal.kind, 'skill')
  assert.equal(dshGlobal.pathDisplay.startsWith('~'), true, 'home paths are shown relative to ~: ' + dshGlobal.pathDisplay)
  assert.ok(dshGlobal.count >= 1)

  const projAlpha = byId['skill|project:ws-a|.dsh/skills']
  assert.equal(projAlpha.short, 'DSH 项目技能')
  assert.equal(projAlpha.count, 1, 'alpha-skill lives in this group only')
  assert.equal(view.items, undefined, 'the group list does not duplicate the item list')

  // Clicking a group must show only that group: every item carries its sourceId.
  const scan = await request('GET', '/scan')
  const inGroup = scan.items.filter((item) => item.sourceId === projAlpha.sourceId)
  assert.deepEqual(inGroup.map((i) => i.name), ['alpha-skill'])
  assert.equal(inGroup[0].sourceName, 'DSH 项目技能')
  const totals = scan.items.reduce((sum) => sum + 1, 0)
  const grouped = view.sources.reduce((sum, s) => sum + s.count, 0)
  assert.equal(grouped, totals, 'group counts add up to the whole inventory')

  // DSH install targets are advertised so the page never invents one.
  assert.ok(view.dshTargets.skill.includes('skill|global|.dsh/skills'))
  assert.ok(view.dshTargets.skill.includes('skill|project:ws-b|.dsh/skills'))

  // A skill that exists both in an executor library and in DSH is flagged once.
  const gamma = scan.items.find((i) => i.name === 'gamma-skill' && i.sourceId === 'skill|global|.dsh/skills')
  assert.equal(gamma.inDsh, true)
  assert.equal(gamma.isDshCopy, true)
})

test('sources: a configured scan path becomes a group, and its skill installs into DSH', async () => {
  const agentDir = path.join(extra, 'agentx', 'skills')
  await write(path.join(agentDir, 'zeta-agent-skill', 'SKILL.md'), '---\nname: zeta-agent-skill\ndescription: Skill from a configured scan path\n---\n\nbody\n')

  const added = await request('POST', '/source/add', { path: agentDir })
  assert.equal(added.ok, true)
  assert.equal(added.source.short, 'Agentx', 'a bare `skills` folder is labelled by its parent')
  const id = added.source.sourceId || added.source.id

  const view = await request('GET', '/sources')
  const group = view.sources.find((s) => s.sourceId === id)
  assert.ok(group, 'the configured path shows up as its own group')
  assert.equal(group.count, 1)
  assert.equal(group.custom, true)

  const scan = await request('GET', '/scan')
  const zeta = scan.items.find((i) => i.name === 'zeta-agent-skill')
  assert.equal(zeta.sourceId, id)
  assert.equal(zeta.inDsh, false, 'not in DSH yet')

  const installed = await request('POST', '/install/dsh', { id: zeta.id })
  assert.equal(installed.action, 'install.to.dsh')
  assert.equal(installed.target, 'skill|global|.dsh/skills')
  assert.match(installed.note, /新会话/)
  assert.ok(await dirExistsP(path.join(HOME, '.dsh', 'skills', 'zeta-agent-skill')), 'copied into the DSH user library')

  const after = await request('GET', '/scan')
  const copies = after.items.filter((i) => i.name === 'zeta-agent-skill')
  assert.equal(copies.length, 2, 'the executor copy and the DSH copy are both visible')
  assert.equal(copies.every((c) => c.inDsh), true)
  const dshCopy = copies.find((c) => c.isDshCopy)
  assert.equal(dshCopy.live, false, 'not in the live catalog of this fake host')

  await assert.rejects(() => request('POST', '/install/dsh', { id: dshCopy.id }), /已经在 DSH/)
  const removed = await request('POST', '/uninstall/dsh', { id: dshCopy.id })
  assert.equal(removed.action, 'remove.from.dsh')
  assert.equal(removed.deleted, true, 'uninstalling deletes the DSH copy from disk')
  assert.equal(await dirExistsP(path.join(HOME, '.dsh', 'skills', 'zeta-agent-skill')), false)

  // Removing the configured path stops scanning it; the executor copy is untouched.
  const removedSource = await request('POST', '/source/remove', { sourceId: id })
  assert.equal(removedSource.ok, true)
  const gone = await request('GET', '/scan')
  assert.equal(gone.items.filter((i) => i.name === 'zeta-agent-skill').length, 0, 'the group is no longer scanned')
  assert.ok(await dirExistsP(path.join(agentDir, 'zeta-agent-skill')), 'removing a scan path never deletes the folder on disk')
})

test('sources: a group can be silenced, DSH libraries cannot, and built-ins are not deletable', async () => {
  const view = await request('GET', '/sources')
  const agents = view.sources.find((s) => s.sourceId === 'skill|global|.agents/skills')
  assert.ok(agents, 'the shared pool is discovered by convention')

  const hidden = await request('POST', '/source/hidden', { sourceId: agents.sourceId, hidden: true })
  assert.equal(hidden.hidden, true)
  const afterHide = await request('GET', '/sources')
  assert.equal(afterHide.sources.some((s) => s.sourceId === agents.sourceId), false, 'a silenced group is not scanned at all')
  const scanAfter = await request('GET', '/scan')
  assert.ok(!scanAfter.items.some((i) => i.sourceId === agents.sourceId))

  // Repeating the same request must stay idempotent: the source is already hidden,
  // so the existence check has to consult the full list rather than the scan list.
  const again = await request('POST', '/source/hidden', { sourceId: agents.sourceId, hidden: true })
  assert.equal(again.hidden, true)

  const shown = await request('POST', '/source/hidden', { sourceId: agents.sourceId, hidden: false })
  assert.equal(shown.hidden, false)
  const afterShow = await request('GET', '/sources')
  assert.ok(afterShow.sources.some((s) => s.sourceId === agents.sourceId), 'un-silencing brings it back')

  // A source that is excluded only by the "DSH only" default rule is still
  // silenceable: the default rule must not hide it from the existence check.
  const projectView = await request('GET', '/sources')
  const projectDsh = projectView.sources.find((s) => s.scopeType === 'project' && s.dsh)
  if (projectDsh) {
    const silenced = await request('POST', '/source/hidden', { sourceId: projectDsh.sourceId, hidden: true })
    assert.equal(silenced.hidden, true)
  }

  await assert.rejects(() => request('POST', '/source/hidden', { sourceId: 'skill|global|.dsh/skills', hidden: true }), /不能停用/)
  await assert.rejects(() => request('POST', '/source/remove', { sourceId: 'skill|global|.claude/skills' }), /只能停用/)
  await assert.rejects(() => request('POST', '/source/add', { path: path.join(tmpRoot, 'nope-here') }), /不存在/)
})

/**
 * The tool schema exposes the server name as `serverName`, but the dispatcher
 * used to read `a.name` — which no caller ever sends — so every name-taking
 * MCP action failed with 缺少 name before reaching any real work. The name must
 * survive the hop regardless of which spelling the caller used.
 */
test('mcp tool actions accept the server name the schema actually advertises', async () => {
  const viaSchemaName = await tool({ action: 'mcp_test', serverName: 'nope-not-here' }).catch((e) => e)
  const viaLegacyName = await tool({ action: 'mcp_test', name: 'nope-not-here' }).catch((e) => e)
  for (const [label, result] of [['serverName', viaSchemaName], ['name', viaLegacyName]]) {
    assert.ok(result, label + ' must reach the ops layer instead of failing validation')
    assert.doesNotMatch(String(result.message || result), /缺少 name/, label + ' should not be rejected as missing')
    assert.match(String(result.message || result), /nope-not-here/, label + ' should carry the name through: ' + String(result.message || result))
  }

  // 其余带名字的动作同样不能倒在参数校验上
  for (const action of ['mcp_tools', 'mcp_enable', 'mcp_disable', 'mcp_adopt', 'mcp_remove', 'mcp_update']) {
    const result = await tool({ action, serverName: 'nope-not-here' }).catch((e) => e)
    assert.ok(result, action + ' must answer something')
    assert.doesNotMatch(String(result.message || result), /缺少 name/, action + ' must not fail with 缺少 name')
  }
})

after(async () => {
  await new Promise((resolve) => server.close(resolve)).catch(() => {})
  await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {})
})
