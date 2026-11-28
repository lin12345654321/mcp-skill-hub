/**
 * Host-half MCP tests for @local/mcp-skill-hub.
 *
 * Runs the MCP half of the plugin against a fake Cordis context and a temp
 * profile directory (DSH_PROFILE_DIR pointing at a temp tree). Covers the six
 * capabilities and the safety invariants:
 *
 *   - managed block create / enable / disable / update / remove / import
 *   - validation rejects bad serverName / command / url / control chars
 *     BEFORE any write lands
 *   - disabled rows keep their config; enable removes the flag
 *   - removal deletes the whole insert row
 *   - external (legacy / hand-written) rows are listed, adoptable and
 *     removable
 *   - tool status comes from ctx.tools.schemas() filtered by the
 *     mcp__<server>__ prefix (no remote probing)
 *   - the one-shot probe never registers tools
 *   - the patch file stays parseable by js-yaml after every write and
 *     unrelated bytes are preserved
 */

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/** Optional cross-validation with a real YAML parser; skipped when unavailable. */
let yaml
try {
  yaml = require('yaml')
} catch {
  for (const candidate of ['../../dsh-uninstall-auditor/node_modules/yaml/dist/index.js']) {
    try {
      yaml = require(fileURLToPath(new URL(candidate, import.meta.url)))
      break
    } catch {
      /* keep trying */
    }
  }
}
const yamlCheck = typeof yaml?.parse === 'function'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundle = path.join(here, '..', 'mcp.js')

const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'msh-mcp-'))
const HOME = path.join(tmpRoot, 'home')
const PROFILE = path.join(tmpRoot, 'profile')

process.env.DSH_HOME = HOME
process.env.USERPROFILE = HOME
process.env.HOME = HOME
process.env.DSH_PROFILE_DIR = PROFILE

await fsp.mkdir(PROFILE, { recursive: true })

const PATCH = path.join(PROFILE, 'cordis.patch.yml')

const BASE_PATCH = `# Your patch layer for this dsh profile, applied after every bundle layer:
- id: ui-chat
  name: "@deepseek-ai/dsh-client-ui-chat"
  config:
    transcriptView: standard
- id: ui-settings
  name: "@deepseek-ai/dsh-client-ui-settings"
  config:
    enabled: true
`

async function resetPatch(extra = '') {
  await fsp.writeFile(PATCH, BASE_PATCH + extra, 'utf8')
}

await resetPatch()

const { createMcpApi } = await import(pathToFileURL(bundle).href)

/** Fake Cordis context: captures registered tools; schemas() exposes what's live. */
function makeCtx() {
  const live = new Map()
  const registered = []
  const ctx = {
    effect: (fn) => fn(),
    logger: { error() {}, info() {}, warn() {} },
    tools: {
      register(definition) {
        registered.push(definition)
        live.set(definition.name, definition)
        return () => live.delete(definition.name)
      },
      schemas() {
        return [...live.values()].map((definition) => ({ name: definition.name, description: definition.description || '' }))
      },
    },
    connection: { requestRejection: () => undefined },
  }
  return { ctx, live, registered }
}

const { ctx, live, registered } = makeCtx()
const api = createMcpApi(ctx, { mcp: { connectGraceMs: 0 } })
const ops = api.ops

/** Simulates the official dsh-mcp-client: registers mcp__<server>__* tools. */
function mountServerTools(serverName, tools) {
  for (const tool of tools) {
    ctx.tools.register({ name: 'mcp__' + serverName + '__' + tool, description: 'tool ' + tool + ' of ' + serverName, execute: async () => ({}) })
  }
}

function unmountServerTools(serverName) {
  for (const name of [...live.keys()]) {
    if (name.startsWith('mcp__' + serverName + '__')) live.delete(name)
  }
}

after(async () => {
  await fsp.rm(tmpRoot, { recursive: true, force: true })
})

test('create writes a managed mcp-client row and preserves unrelated bytes', async () => {
  const before = await fsp.readFile(PATCH, 'utf8')
  const result = await ops.mcpServerCreate({ server: { serverName: 'alpha', transport: 'stdio', command: 'node', args: ['server.js'], env: { A: '1' } } })
  assert.equal(result.created, 'alpha')
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(text.includes("name: '@deepseek-ai/dsh-mcp-client'"))
  assert.ok(text.includes('serverName: alpha'))
  // Unrelated rows survived byte-for-byte.
  assert.ok(text.includes('- id: ui-chat'))
  assert.ok(text.startsWith(BASE_PATCH.slice(0, BASE_PATCH.indexOf('- id: ui-chat'))))
  // The whole file remains valid YAML.
  if (yamlCheck) {
    const doc = yaml.parse(text)
    assert.ok(Array.isArray(doc))
  }
  // The managed block parses back as one row.
  const view = await ops.mcpServersView()
  assert.equal(view.servers.length, 1)
  assert.equal(view.servers[0].serverName, 'alpha')
  assert.equal(view.servers[0].transport, 'stdio')
  assert.deepEqual(view.servers[0].args, ['server.js'])
  assert.equal(view.servers[0].enabled, true)
  assert.equal(view.servers[0].managed, true)
  void before
})

test('status follows ctx.tools.schemas() with the mcp__ prefix (live)', async () => {
  mountServerTools('alpha', ['ping', 'search'])
  const view = await ops.mcpServersView()
  assert.equal(view.servers[0].status, 'connected')
  assert.equal(view.servers[0].toolCount, 2)
  assert.equal(view.servers[0].toolsSource, 'live')
  assert.equal(view.counts.connected, 1)
  const tools = await ops.mcpServerTools({ name: 'alpha' })
  assert.equal(tools.source, 'live')
  assert.equal(tools.tools.length, 2)
  assert.equal(tools.cached, false)
})

test('disable writes row-level disabled:true and unregisters nothing on disk', async () => {
  await ops.mcpServerSetDisabled({ name: 'alpha', disabled: true })
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(text.includes('disabled: true'))
  const view = await ops.mcpServersView()
  assert.equal(view.servers[0].enabled, false)
  assert.equal(view.servers[0].status, 'disabled')
  assert.equal(view.servers[0].command, 'node')
  assert.deepEqual(view.servers[0].args, ['server.js'])
  // Double-disable is rejected.
  await assert.rejects(() => ops.mcpServerSetDisabled({ name: 'alpha', disabled: true }), /已经停用/)
})

test('enable removes the disabled flag', async () => {
  await ops.mcpServerSetDisabled({ name: 'alpha', disabled: false })
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(!text.includes('disabled: true'))
  const view = await ops.mcpServersView()
  assert.equal(view.servers[0].enabled, true)
})

test('validation intercepts bad input before any file write', async () => {
  const beforeText = await fsp.readFile(PATCH, 'utf8')
  const badInputs = [
    { serverName: 'bad name!', transport: 'stdio', command: 'node' },
    { serverName: 'alpha', transport: 'stdio', command: 'node' }, // duplicate
    { serverName: 'needs-cmd', transport: 'stdio', command: '' },
    { serverName: 'needs-url', transport: 'streamable-http', url: 'ftp://x' },
    { serverName: 'needs-url', transport: 'streamable-http', url: 'not a url' },
    { serverName: 'ctl', transport: 'stdio', command: 'node', args: ['a\u0000b'] },
    { serverName: 'relative', transport: 'stdio', command: './node_modules/.bin/x' },
    { serverName: 'spaced', transport: 'stdio', command: 'two words' },
  ]
  for (const server of badInputs) {
    await assert.rejects(() => ops.mcpServerCreate({ server }), /serverName|已存在|command|url|控制字符/)
  }
  assert.equal(await fsp.readFile(PATCH, 'utf8'), beforeText)
})

test('update replaces config fields and supports rename', async () => {
  const result = await ops.mcpServerUpdate({ name: 'alpha', server: { serverName: 'alpha', transport: 'stdio', command: 'bun', args: ['run', 'x'] } })
  assert.equal(result.updated, 'alpha')
  const view = await ops.mcpServersView()
  assert.equal(view.servers[0].command, 'bun')
  assert.deepEqual(view.servers[0].args, ['run', 'x'])
  const renamed = await ops.mcpServerUpdate({ name: 'alpha', server: { serverName: 'alpha2', transport: 'stdio', command: 'bun' } })
  assert.equal(renamed.renamedTo, 'alpha2')
  const view2 = await ops.mcpServersView()
  assert.equal(view2.servers[0].serverName, 'alpha2')
  await ops.mcpServerUpdate({ name: 'alpha2', server: { serverName: 'alpha', transport: 'stdio', command: 'bun' } })
})

test('import parses mcpServers JSON, skips duplicates without overwrite', async () => {
  const json = JSON.stringify({
    mcpServers: {
      beta: { command: 'python', args: ['-m', 'srv'], env: { K: 'V' } },
      gamma: { url: 'https://mcp.example.com/stream', headers: { Authorization: 'Bearer X' } },
      alpha: { command: 'node', args: ['dup.js'] },
    },
  })
  const result = await ops.mcpServersImport({ json })
  assert.deepEqual(result.created.sort(), ['beta', 'gamma'])
  const skipped = result.results.find((row) => row.name === 'alpha')
  assert.equal(skipped.ok, false)
  assert.match(skipped.error, /已存在/)
  const view = await ops.mcpServersView()
  assert.equal(view.servers.length, 3)
  const gamma = view.servers.find((server) => server.serverName === 'gamma')
  assert.equal(gamma.transport, 'streamable-http')
  assert.equal(gamma.url, 'https://mcp.example.com/stream')
  // overwrite replaces the managed row
  const again = await ops.mcpServersImport({ json, overwrite: true })
  assert.ok(again.created.includes('alpha'))
  const view2 = await ops.mcpServersView()
  assert.equal(view2.servers.length, 3)
  const alpha = view2.servers.find((server) => server.serverName === 'alpha')
  assert.deepEqual(alpha.args, ['dup.js'])
})

test('import rejects invalid entries but keeps valid ones', async () => {
  const json = JSON.stringify({
    mcpServers: {
      'bad name': { command: 'node' },
      okone: { url: 'https://ok.example/mcp' },
    },
  })
  const result = await ops.mcpServersImport({ json })
  assert.deepEqual(result.created, ['okone'])
  assert.equal(result.results[0].ok, false)
})

test('remove deletes the whole insert row', async () => {
  const result = await ops.mcpServerRemove({ name: 'beta' })
  assert.equal(result.removed, 'beta')
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(!text.includes('serverName: beta'))
  assert.ok(text.includes('serverName: alpha'))
  const view = await ops.mcpServersView()
  assert.equal(view.servers.length, 3) // alpha, gamma, okone（测试 8 留下的）
  await assert.rejects(() => ops.mcpServerRemove({ name: 'beta' }), /找不到/)
})

test('external legacy rows are listed, adoptable and removable', async () => {
  await resetPatch(BASE_PATCH + `
# >>> mcp-skill-hub:dsh-connector BEGIN（旧版遗留）
# 启用的 DSH 连接器连接（由连接器存储物化而来）：
- insert:
    - id: mcp-connector-legacy1
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: "legacy1"
        transport: "stdio"
        command: "node"
        args: [ "old.js" ]
        env: {}
        cwd: ""
# <<< mcp-skill-hub:dsh-connector END
`)
  let view = await ops.mcpServersView()
  assert.equal(view.external.length, 1)
  assert.equal(view.external[0].serverName, 'legacy1')
  assert.equal(view.external[0].legacy, true)
  assert.equal(view.external[0].managed, false)
  // adopt: moves the row into the managed block and deletes the old lines
  const result = await ops.mcpServerAdopt({ name: 'legacy1' })
  assert.equal(result.adopted, 'legacy1')
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(!text.includes('mcp-connector-legacy1'))
  assert.ok(!text.includes('dsh-connector BEGIN'))
  assert.ok(text.includes('serverName: legacy1'))
  view = await ops.mcpServersView()
  assert.equal(view.external.length, 0)
  assert.equal(view.servers.length, 1) // resetPatch 清掉了托管区块，收编后只有 legacy1
  const legacy = view.servers.find((server) => server.serverName === 'legacy1')
  assert.equal(legacy.managed, true)
  assert.deepEqual(legacy.args, ['old.js'])
})

test('hand-written external rows (outside any block) are adoptable', async () => {
  await resetPatch(BASE_PATCH + `
- insert:
    - id: mcp-connector-handmade
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: "handmade"
        transport: "streamable-http"
        url: "https://handmade.example/mcp"
        headers: {}
`)
  const view = await ops.mcpServersView()
  assert.equal(view.external.length, 1)
  assert.equal(view.external[0].serverName, 'handmade')
  assert.equal(view.external[0].legacy, false)
  await ops.mcpServerAdopt({ name: 'handmade' })
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(!text.includes('mcp-connector-handmade'))
  const view2 = await ops.mcpServersView()
  assert.ok(view2.servers.some((server) => server.serverName === 'handmade'))
})

test('external rows can be removed directly (whole lines deleted)', async () => {
  await resetPatch(BASE_PATCH + `
- insert:
    - id: mcp-connector-doomed
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: "doomed"
        transport: "stdio"
        command: "node"
        args: [ "x.js" ]
        env: {}
        cwd: ""
`)
  const result = await ops.mcpServerRemove({ name: 'doomed' })
  assert.equal(result.removed, 'doomed')
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(!text.includes('doomed'))
  // Unrelated bytes intact
  assert.ok(text.includes('- id: ui-chat'))
  if (yamlCheck) {
    const doc = yaml.parse(text)
    assert.ok(Array.isArray(doc))
  }
})

test('multi-line flow env in the managed block survives read + rewrite', async () => {
  // 回归：env 写成跨行 flow 字典（括号另起一行）时，迷你 YAML 曾把整段解析成 {}，
  // 于是 UI 的「编辑」表单看不到 env；用户一旦保存，真实 env 就被抹成 {}。
  await resetPatch()
  const handWritten = `
# >>> mcp-skill-hub:dsh-mcp BEGIN
- insert:
    - id: mcp-hub-prodflow
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: prodflow
        transport: stdio
        command: 'python'
        args: [ 'wlog_mcp.py' ]
        env:
          {
            WLOG_BASE: 'http://wlog.example',
            WLOG_ALLOWED_SYSTEMS: claims,
            WLOG_USER: linjiang,
            WLOG_PASS: l123456
          }
        cwd: ''
        failOnStartupError: false
# <<< mcp-skill-hub:dsh-mcp END
`
  await fsp.writeFile(PATCH, BASE_PATCH + handWritten, 'utf8')

  const view = await ops.mcpServersView()
  const server = view.servers.find((item) => item.serverName === 'prodflow')
  assert.ok(server, 'managed row should be visible')
  assert.equal(server.parseError || '', '', 'flow env must parse without error')
  assert.deepEqual(server.env, {
    WLOG_BASE: 'http://wlog.example',
    WLOG_ALLOWED_SYSTEMS: 'claims',
    WLOG_USER: 'linjiang',
    WLOG_PASS: 'l123456',
  })

  // 模拟 UI「编辑 → 保存」：表单回填的就是读到的 env，重写后必须原样保留。
  await ops.mcpServerUpdate({
    name: 'prodflow',
    server: { serverName: 'prodflow', transport: 'stdio', command: 'python', args: ['wlog_mcp.py'], env: server.env, failOnStartupError: false },
  })
  const after = await ops.mcpServersView()
  const kept = after.servers.find((item) => item.serverName === 'prodflow')
  assert.deepEqual(kept.env, server.env, 'rewrite must not drop env')
  const text = await fsp.readFile(PATCH, 'utf8')
  assert.ok(text.includes('WLOG_BASE'), 'env keys must still be on disk')
})

test('multi-line flow with the bracket on the key line also parses', async () => {
  await resetPatch()
  await fsp.writeFile(PATCH, BASE_PATCH + `
# >>> mcp-skill-hub:dsh-mcp BEGIN
- insert:
    - id: mcp-hub-inlineflow
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: inlineflow
        transport: stdio
        command: 'node'
        args: []
        env: { A: '1',
               B: '2' }
        cwd: ''
        failOnStartupError: false
# <<< mcp-skill-hub:dsh-mcp END
`, 'utf8')
  const view = await ops.mcpServersView()
  const server = view.servers.find((item) => item.serverName === 'inlineflow')
  assert.ok(server, 'managed row should be visible')
  assert.equal(server.parseError || '', '')
  assert.deepEqual(server.env, { A: '1', B: '2' })
})

test('unbalanced flow reports a parse error instead of swallowing later rows', async () => {
  await resetPatch()
  await fsp.writeFile(PATCH, BASE_PATCH + `
# >>> mcp-skill-hub:dsh-mcp BEGIN
- insert:
    - id: mcp-hub-broken
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: broken
        transport: stdio
        command: 'node'
        args: []
        env: { A: '1',
        cwd: ''
        failOnStartupError: false
    - id: mcp-hub-following
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: following
        transport: stdio
        command: 'node'
        args: []
        env: {}
        cwd: ''
        failOnStartupError: false
# <<< mcp-skill-hub:dsh-mcp END
`, 'utf8')
  const view = await ops.mcpServersView()
  const broken = view.servers.find((item) => item.serverName === 'broken')
  const following = view.servers.find((item) => item.serverName === 'following')
  assert.ok(following, 'the row after a broken flow must still be parsed')
  assert.ok(broken, 'the broken row itself must still be listed')
  assert.match(broken.parseError || '', /没有闭合/)
})

test('tool cache marks non-live snapshots; unmounted servers show failed', async () => {
  // 重建一份受控状态：resetPatch 会清掉托管区块，所以先放两台服务器。
  await resetPatch()
  await ops.mcpServerCreate({ server: { serverName: 'alpha', transport: 'stdio', command: 'node' } })
  await ops.mcpServerCreate({ server: { serverName: 'gamma', transport: 'streamable-http', url: 'https://gamma.example/mcp' } })
  mountServerTools('alpha', ['ping'])
  unmountServerTools('gamma')
  const tools = await ops.mcpServerTools({ name: 'gamma' })
  assert.equal(tools.source, 'none')
  unmountServerTools('alpha')
  const view = await ops.mcpServersView()
  const alpha = view.servers.find((server) => server.serverName === 'alpha')
  assert.equal(alpha.status, 'failed')
})

test('one-shot probe runs initialize+tools/list without registering any tool', async (t) => {
  // 沙箱边界：本测试进程可能禁止管道 stdio 子进程（spawn EPERM）。此时显式
  // 跳过探针的「真握手」部分；探针逻辑在 DSH 宿主进程内照常工作，运行时验证
  // 由 mcp_test 在宿主里完成。
  const { spawn } = await import('node:child_process')
  let spawnAllowed = true
  try {
    const probe = spawn(process.execPath, ['-e', ''], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    await new Promise((resolve) => {
      probe.on('error', () => {
        spawnAllowed = false
        resolve()
      })
      probe.on('exit', () => resolve())
    })
  } catch {
    spawnAllowed = false
  }
  if (!spawnAllowed) {
    t.skip('当前沙箱禁止管道 stdio 子进程（spawn EPERM）：探针真握手改为在 DSH 宿主内运行时验证')
    return
  }
  // A tiny in-repo stdio MCP-ish server: responds to initialize + tools/list
  // over plain JSON-RPC lines (enough for the probe, not the official client).
  const serverJs = path.join(tmpRoot, 'mini-mcp.mjs')
  await fsp.writeFile(
    serverJs,
    [
      "import readline from 'node:readline'",
      "const rl = readline.createInterface({ input: process.stdin })",
      "rl.on('line', (line) => {",
      '  let msg',
      '  try { msg = JSON.parse(line) } catch { return }',
      "  if (msg.id === 1) {",
      "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mini', version: '1.0' } } }) + '\\n')",
      "  } else if (msg.id === 2) {",
      "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'echo' }, { name: 'reverse' }] } }) + '\\n')",
      '  }',
      '})',
    ].join('\n'),
    'utf8',
  )
  const before = registered.length
  // alpha 来自测试 13（command 'node' 无参数）；先把它指到 mini server 再探测。
  await ops.mcpServerUpdate({ name: 'alpha', server: { serverName: 'alpha', transport: 'stdio', command: process.execPath, args: [serverJs] } })
  const result = await ops.mcpServerTest({ name: 'alpha', timeoutMs: 8000 })
  assert.equal(result.ok, true, 'probe should succeed: ' + (result.error || ''))
  assert.equal(result.toolCount, 2)
  assert.deepEqual(result.tools, ['echo', 'reverse'])
  assert.ok(typeof result.latencyMs === 'number')
  assert.equal(registered.length, before, 'probe must not register tools')
  // A failing probe surfaces a readable error
  await ops.mcpServerUpdate({ name: 'alpha', server: { serverName: 'alpha', transport: 'stdio', command: process.execPath, args: ['definitely-missing-file.mjs'] } })
  const bad = await ops.mcpServerTest({ name: 'alpha', timeoutMs: 8000 })
  assert.equal(bad.ok, false)
  assert.ok(String(bad.error).length > 0)
  // secrets in env never leak into probe errors
  await ops.mcpServerUpdate({ name: 'alpha', server: { serverName: 'alpha', transport: 'stdio', command: process.execPath, args: ['definitely-missing-file.mjs'], env: { SECRET_TOKEN: 'supersecretvalue123' } } })
  const redacted = await ops.mcpServerTest({ name: 'alpha', timeoutMs: 8000 })
  assert.equal(redacted.ok, false)
  assert.ok(!String(redacted.error).includes('supersecretvalue123'))
})

test('patch file permissions are 0600 after writes', async () => {
  // Windows ACLs don't map 1:1 to POSIX modes; on win32 just assert the file
  // is still readable and the write path did not throw.
  const st = await fsp.stat(PATCH)
  assert.ok(st.isFile())
  if (process.platform !== 'win32') {
    assert.equal(st.mode & 0o777, 0o600)
  }
})

test('mcp_help documents every endpoint', async () => {
  const help = await ops.mcpHelp()
  const keys = Object.keys(help.endpoints)
  assert.ok(keys.length >= 10)
  assert.ok(help.invariants.length >= 4)
})

test('writes stay serialised: concurrent creates all land', async () => {
  await Promise.all([
    ops.mcpServerCreate({ server: { serverName: 'conc1', transport: 'stdio', command: 'node' } }),
    ops.mcpServerCreate({ server: { serverName: 'conc2', transport: 'stdio', command: 'node' } }),
    ops.mcpServerCreate({ server: { serverName: 'conc3', transport: 'stdio', command: 'node' } }),
  ])
  const view = await ops.mcpServersView()
  for (const name of ['conc1', 'conc2', 'conc3']) {
    assert.ok(view.servers.some((server) => server.serverName === name), name + ' should exist')
  }
  if (yamlCheck) {
    const doc = yaml.parse(await fsp.readFile(PATCH, 'utf8'))
    assert.ok(Array.isArray(doc))
  }
})
