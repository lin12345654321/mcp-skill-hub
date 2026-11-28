/**
 * Client interaction tests: the clicks the user reported as broken.
 *
 * The page is mounted through the react-lite stand-in with a fake Host route, so
 * “click 移除”, “click another file in the tree” and “add a skill” are executed
 * rather than reasoned about. Labels are asserted through the `[key]` placeholders
 * the test translator returns, so a missing translation also fails here.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRuntime, nodeText } from '../tools/react-lite.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

const SKILL = {
  id: 'skill|global|.dsh/skills|demo-skill',
  kind: 'skill',
  name: 'demo-skill',
  project: 'DSH-LIB',
  scopeId: 'global',
  sourceId: 'skill|global|.dsh/skills',
  sourceName: 'DSH',
  dir: 'C:/Users/admin/.dsh/skills/demo-skill',
  file: 'C:/Users/admin/.dsh/skills/demo-skill/SKILL.md',
  description: 'A demo skill',
  live: true,
  inDsh: true,
  isDshCopy: true,
  readOnly: false,
  bytes: 120,
}

const OTHER_SKILL = {
  ...SKILL,
  id: 'skill|global|.claude/skills|other-skill',
  name: 'other-skill',
  project: 'CLAUDE',
  sourceId: 'skill|global|.claude/skills',
  sourceName: 'CLAUDE-G',
  dir: 'C:/Users/admin/.claude/skills/other-skill',
  file: 'C:/Users/admin/.claude/skills/other-skill/SKILL.md',
  inDsh: false,
  isDshCopy: false,
}

const SCAN = {
  generatedAt: new Date().toISOString(),
  counts: {
    projects: 3, scopes: 4, sources: 2, skillDirs: 2, skills: 2,
    liveSkills: 1, writable: 2,
  },
  scopes: [{ id: 'global', label: 'HOME', root: 'C:/Users/admin', type: 'global', missing: false }],
  sources: [
    { sourceId: 'skill|global|.dsh/skills', kind: 'skill', short: 'DSHLIB', label: 'DSH 用户库', scopeLabel: 'HOME', scopeType: 'global', pathDisplay: '~\\.dsh\\skills', path: 'C:/Users/admin/.dsh/skills', count: 1, live: 1, dsh: true, readOnly: false, custom: false, exists: true },
    { sourceId: 'skill|global|.claude/skills', kind: 'skill', short: 'CLAUDE-G', label: 'Claude Code', scopeLabel: 'HOME', scopeType: 'global', pathDisplay: '~\\.claude\\skills', path: 'C:/Users/admin/.claude/skills', count: 1, live: 0, dsh: false, readOnly: false, custom: false, exists: true },
  ],
  items: [SKILL, OTHER_SKILL],
  notices: [],
  dshTargets: { skill: ['skill|global|.dsh/skills'] },
  paths: { home: 'C:/Users/admin', dshHome: 'C:/Users/admin/.dsh', hub: 'C:/Users/admin/.dsh/mcp-skill-hub' },
}

const TARGETS = {
  targets: [
    { id: 'skill|global|.dsh/skills', kind: 'skill', scopeId: 'global', scopeLabel: 'HOME', scopeType: 'global', path: 'C:/Users/admin/.dsh/skills', pathDisplay: '~\\.dsh\\skills', label: 'HOME · DSH 用户库', client: 'DSH', dsh: true, exists: true, missingScope: false },
    { id: 'skill|project:ws-a|.claude/skills', kind: 'skill', scopeId: 'project:ws-a', scopeLabel: 'PROJA', scopeType: 'project', path: 'E:/repo/.claude/skills', label: 'PROJA · Claude Code', client: 'Claude Code', dsh: false, exists: true, missingScope: false },
  ],
}

const SKILL_TREE = {
  root: SKILL.dir,
  rootLabel: 'demo-skill',
  scopeId: 'global',
  expandable: true,
  selected: 'SKILL.md',
  nodes: [
    { rel: '', name: 'demo-skill', dir: true, exists: true },
    { rel: 'SKILL.md', name: 'SKILL.md', dir: false, exists: true, bytes: 120 },
    { rel: 'scripts', name: 'scripts', dir: true, exists: true },
    { rel: 'scripts/run.py', name: 'run.py', dir: false, exists: true, bytes: 40 },
  ],
}

const DETAIL_SKILL = {
  item: { ...SKILL, rel: '.dsh/skills/demo-skill' },
  markdown: '---\nname: demo-skill\n---\n\n# Demo\n',
  files: [{ path: 'SKILL.md', dir: false, bytes: 120 }],
  tree: SKILL_TREE,
  summary: { kind: 'skill', name: 'demo-skill', description: 'A demo skill', project: 'HOME', live: true, bytes: 120, approxTokens: 30 },
}

function makeFetch(log) {
  return async (url, options) => {
    const parsed = new URL(url, 'http://dsh.local')
    const route = parsed.pathname.replace('/mcp-skill-hub/api', '')
    const body = options && options.body ? JSON.parse(options.body) : undefined
    log.push({ route, method: (options && options.method) || 'GET', body, query: Object.fromEntries(parsed.searchParams) })

    let data
    if (route === '/scan') data = SCAN
    else if (route === '/sources')
      data = {
        sources: SCAN.sources,
        hidden: ['skill|global|.dsh/skills'],
        custom: [{ id: 'skill|custom:abc|skills', kind: 'skill', path: 'C:/Users/admin/extra/skills' }],
        extraRoots: [],
        dormant: [
          { sourceId: 'skill|global|.agents/skills', kind: 'skill', short: 'Agents', label: 'Agents', scopeLabel: 'HOME', pathDisplay: '~\\.agents\\skills', path: 'C:/Users/admin/.agents/skills', count: 0, live: 0, dsh: false, readOnly: false, custom: false, exists: false },
        ],
        paths: SCAN.paths,
        counts: SCAN.counts,
      }
    else if (route === '/mcp/servers')
      data = {
        servers: [
          { serverName: 'dbx', transport: 'stdio', command: 'dbx-mcp-server', args: [], url: '', enabled: true, status: 'failed', toolCount: 16, toolsCached: true, external: false, managed: true, legacy: false, parseError: '' },
        ],
        external: [],
        counts: { managed: 1, connected: 0, tools: 0 },
        patchFile: 'C:/Users/admin/.dsh/profiles/desktop/cordis.patch.yml',
      }
    else if (route === '/targets') data = TARGETS
    else if (route === '/detail') data = DETAIL_SKILL
    else if (route === '/market/sources')
      data = {
        sources: [
          { id: 'anthropics-skills', kind: 'github-cdn', label: 'Anthropic 官方技能库', url: '', repo: 'anthropics/skills', ref: 'main', path: '', enabled: true, builtin: true, fromConfig: false, options: { prefix: 'skills/', maxSkills: 60 }, status: 'ok', counts: { skills: 16 }, lastSyncAt: 1794000000000 },
          { id: 'cfg-src', kind: 'http', label: '配置行源', url: 'https://example.com/market.json', repo: '', ref: '', path: '', enabled: true, builtin: false, fromConfig: true, options: {}, status: 'never' },
        ],
        kinds: ['github-cdn', 'git', 'dir', 'http'],
        defaults: ['anthropics-skills'],
        dir: 'C:/Users/admin/.dsh/mcp-skill-hub/market',
      }
    else if (route === '/tree') {
      const rel = parsed.searchParams.get('path') || 'SKILL.md'
      data = {
        tree: SKILL_TREE,
        file: {
          path: rel,
          kind: rel.endsWith('.md') ? 'markdown' : 'text',
          text: rel === 'scripts/run.py' ? 'NESTED-FILE-BODY' : DETAIL_SKILL.markdown,
          bytes: 40,
        },
      }
    } else if (route === '/skill/remove') {
      data = { ok: true, action: 'skill.remove', deleted: true, trashId: 'trash-1', name: 'demo-skill', filesRemoved: 3 }
    } else if (route === '/trash') {
      data = {
        readOnly: true,
        trash: [
          { id: 'trash-1', name: 'demo-skill', skillName: 'demo-skill', kind: 'skill', from: 'C:/Users/admin/.dsh/skills/demo-skill', scopeLabel: 'HOME', deleted: true, restorable: false, exists: false, files: 3, at: 1794111629948 },
        ],
        backups: [],
      }
    } else if (route === '/skill/create') data = { ok: true, action: 'skill.create', dir: 'C:/Users/admin/.dsh/skills/demo', name: body.name }
    else data = { ok: true }

    return { ok: true, status: 200, json: async () => ({ ok: true, data }) }
  }
}

const t = (key, vars) => {
  let text = '[' + key + ']'
  if (vars) for (const entry of Object.entries(vars)) text = text.replace('{' + entry[0] + '}', String(entry[1]))
  return text
}

async function boot() {
  const runtime = createRuntime()
  const log = []
  const listeners = new Map()
  const documentStub = {
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type) => listeners.delete(type),
    // Chromium exposes webkitdirectory on a file input; the folder picker uses
    // that as its fallback when the host offers no native chooser.
    createElement: () => ({ webkitdirectory: false }),
  }
  const storageStub = { getItem: () => 'cards', setItem: () => {} }
  const navigatorStub = { clipboard: { writeText: async () => {} } }

  let internals = null
  const windowStub = {
    __ModuleLoader__: {
      load(module) {
        internals = module.factory((name) => {
          if (name === 'react') return runtime.React
          if (name === 'react-dom') return { createPortal: (element) => element }
          throw new Error('client.js must not require ' + name)
        })
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    innerWidth: 1280,
    innerHeight: 800,
  }
  new Function('require', 'window', 'document', 'location', 'localStorage', 'fetch', 'navigator', 'btoa', 'FileReader', 'URL', source)(
    () => {
      throw new Error('client.js must not require anything while loading')
    },
    windowStub,
    documentStub,
    { href: 'http://dsh.local/' },
    storageStub,
    makeFetch(log),
    navigatorStub,
    (text) => Buffer.from(text, 'binary').toString('base64'),
    function FileReaderStub() {},
    URL,
  )

  const components = internals.apply.moduleInternals
  assert.ok(components && components.HubPage, 'the client exposed its components for testing')
  runtime.mount(runtime.React.createElement(components.HubPage, { t }))
  await flush(runtime, 10)
  return { runtime, log, components }
}

/** Let the queued Host fetches resolve, then re-render like React would. */
async function flush(runtime, rounds = 8) {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setImmediate(resolve))
  return runtime.settle()
}

const buttons = (runtime, label) => runtime.findAll((node) => node.host === 'button' && nodeText(node).includes(label))
const button = (runtime, label) => buttons(runtime, label)[0] || null
/** Buttons inside one component subtree, e.g. a single card. */
function withinButtons(node, label) {
  const out = []
  const visit = (current) => {
    if (!current) return
    if (current.host === 'button' && nodeText(current).includes(label)) out.push(current)
    for (const child of current.children || []) visit(child)
  }
  visit(node)
  return out
}
const within = (node, label) => withinButtons(node, label)[0] || null
/**
 * Any "结果" banner, wherever it is placed. The user asked for no success
 * announcement at all, so the audit covers both the removed corner popup and
 * any inline banner that could take its place.
 */
const resultBanners = (runtime) =>
  runtime.findAll((node) => node.component && node.name === 'Banner' && node.props && node.props.title === '[result]')

test('the machine tab opens on source groups, not a mixed item list', async () => {
  const { runtime } = await boot()
  assert.ok(runtime.components('SourceCard').length >= 2, 'each source with content is a card')
  assert.ok(nodeText(runtime.tree()).includes('DSHLIB'), 'the DSH library card is named by its source')
  assert.equal(runtime.components('ItemCard').length, 0, 'nothing is listed before a group is opened')
  assert.equal(runtime.errors().length, 0, 'no component threw: ' + runtime.errors().map((e) => e.message).join('; '))
})

test('opening one group lists only that group’s items', async () => {
  const { runtime } = await boot()
  runtime.fire(button(runtime, 'CLAUDE-G'), 'onClick')
  const rows = runtime.components('ItemCard')
  assert.equal(rows.length, 1, 'only the Claude group’s one entry is listed')
  assert.ok(nodeText(rows[0]).includes('other-skill'))
  assert.ok(!nodeText(runtime.tree()).includes('demo-skill'), 'the DSH skill stays hidden while another group is open')
  assert.equal(runtime.errors().length, 0)
})

test('remove: confirming posts the removal, closes the dialog and reports it', async () => {
  const { runtime, log } = await boot()
  runtime.fire(button(runtime, 'DSHLIB'), 'onClick')
  await flush(runtime, 2)
  const card = runtime.components('ItemCard')[0]
  assert.ok(card, 'the skill card is listed inside its group')

  runtime.fire(within(card, '[remove]'), 'onClick')
  assert.ok(runtime.components('RemoveConfirm').length, 'the confirm dialog opened')
  const small = runtime.find((node) => typeof node.props.className === 'string' && node.props.className.includes('msh-modal-panel-sm'))
  assert.ok(small, 'the confirm dialog is the compact panel size, not the wide content panel')
  assert.ok(nodeText(small).includes('[removeConfirmTitle]'))

  const confirm = buttons(runtime, '[remove]').pop()
  runtime.fire(confirm, 'onClick')
  await flush(runtime)

  const call = log.find((entry) => entry.route === '/skill/remove')
  assert.ok(call, 'the removal actually reached the Host')
  assert.equal(call.body.id, SKILL.id, 'for the right item')
  // Success is never announced: the refreshed list is the evidence, and no
  // result banner (corner or inline) may appear anywhere on the page.
  assert.equal(resultBanners(runtime).length, 0, 'no success banner after a successful operation')
  assert.ok(nodeText(runtime.tree()).includes('[removedSkillOk]') === false, 'the page stays quiet on success')
  assert.equal(runtime.components('RemoveConfirm').length, 0, 'the dialog closed after success')
  assert.equal(runtime.errors().length, 0)
})

test('skill tree: folders start closed, and opening one reveals its files', async () => {
  const { runtime, log } = await boot()
  runtime.fire(button(runtime, 'DSHLIB'), 'onClick')
  await flush(runtime, 2)
  runtime.fire(within(runtime.components('ItemCard')[0], '[detail]'), 'onClick')
  await flush(runtime)

  assert.ok(runtime.components('DetailPanel').length, 'the detail dialog opened')
  // Only the selected skill itself and the top level are listed; a nested file
  // stays hidden until its folder is opened.
  assert.ok(nodeText(runtime.tree()).includes('demo-skill'), 'the skill folder is a node')
  assert.ok(nodeText(runtime.tree()).includes('SKILL.md'), 'its own files are visible')
  assert.ok(nodeText(runtime.tree()).includes('scripts'), 'sibling folders are listed')
  assert.ok(!nodeText(runtime.tree()).includes('run.py'), 'a nested file is not shown while its folder is closed')
  const folderRows = runtime.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('msh-node'))
  const closed = folderRows.find((node) => nodeText(node).includes('scripts'))
  assert.equal(closed.props['aria-expanded'], false, 'the folder advertises itself as closed')

  // Opening it exposes what sits directly inside, and clicking a file loads it.
  runtime.fire(closed, 'onClick')
  await flush(runtime, 2)
  const opened = runtime.find((node) => typeof node.props.className === 'string' && node.props.className.includes('msh-node') && nodeText(node).includes('run.py'))
  assert.ok(opened, 'the folder\'s own file appears once opened')
  runtime.fire(opened, 'onClick')
  await flush(runtime)
  const call = log.filter((entry) => entry.route === '/tree').pop()
  assert.ok(call, 'the click asked the Host for that file')
  assert.equal(call.query.path, 'scripts/run.py')
  assert.ok(nodeText(runtime.tree()).includes('NESTED-FILE-BODY'), 'the right pane now shows that file')
  assert.equal(runtime.errors().length, 0, 'switching files threw nothing')

  // Closing it again hides the child and keeps the selection above intact.
  const again = runtime.find((node) => typeof node.props.className === 'string' && node.props.className.includes('msh-node') && nodeText(node).includes('scripts'))
  assert.ok(again, 'the folder row is still there to close')
  runtime.fire(again, 'onClick')
  // Look at the tree rows only: the content pane legitimately keeps showing the
  // path of the file that is selected.
  const treeRows = () => runtime.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('msh-node'))
  assert.ok(!treeRows().some((node) => nodeText(node).includes('run.py')), 'closing the folder removes its child row')
})

test('trash panel: the history stays visible, the restore/purge controls do not', async () => {
  const { runtime, log } = await boot()
  runtime.fire(button(runtime, '[trash]'), 'onClick')
  await flush(runtime)

  const panel = runtime.components('TrashPanel')[0]
  assert.ok(panel, 'the panel still opens')
  const text = nodeText(panel)
  assert.ok(text.includes('demo-skill'), 'and still lists what was removed: ' + text.slice(0, 160))
  assert.ok(text.includes('[flagDeleted]'), 'marked as deleted from disk')
  assert.ok(text.includes('[trashHistoryOnly]'), 'with a note that it is history only')
  assert.ok(text.includes('C:/Users/admin/.dsh/skills/demo-skill'), 'and where it came from')

  // The capability is gone, not merely unlabelled: no control sends those calls.
  assert.equal(within(panel, '[restore]'), null, 'no restore button')
  assert.equal(within(panel, '[purge]'), null, 'no purge button')
  assert.equal(within(panel, '[purgeAll]'), null, 'no empty-trash button')
  runtime.fire(button(runtime, '[refresh]'), 'onClick')
  await flush(runtime)
  assert.equal(log.filter((entry) => entry.route.startsWith('/trash/')).length, 0, 'nothing POSTs to the removed trash endpoints')
  assert.ok(log.some((entry) => entry.route === '/trash'), 'it only re-reads the list')
  assert.equal(log.some((entry) => entry.route === '/trash/restore' || entry.route === '/trash/purge'), false, 'nothing calls the removed endpoints')
})

test('add skill by form: validation blocks an empty write and passes a valid one', async () => {
  const { runtime, log } = await boot()
  runtime.fire(button(runtime, '[addSkill]'), 'onClick')
  assert.ok(runtime.components('SkillForm').length, 'the add dialog opened')

  assert.equal(button(runtime, '[submit]').props.disabled, true, 'an empty form cannot be submitted at all')
  assert.equal(log.filter((entry) => entry.route === '/skill/create').length, 0, 'nothing reached the Host')

  const nameInput = runtime.find((node) => node.host === 'input' && node.props.placeholder === 'my-skill')
  runtime.fire(nameInput, 'onChange', { target: { value: 'demo' } })
  const descInput = runtime.find((node) => node.host === 'input' && node.props.placeholder === '[descriptionPlaceholder]')
  runtime.fire(descInput, 'onChange', { target: { value: 'A demo skill description' } })
  const select = runtime.find((node) => node.host === 'select')
  assert.ok(select, 'the write target is a select')
  runtime.fire(select, 'onChange', { target: { value: 'skill|global|.dsh/skills' } })
  await flush(runtime, 3)

  const submit = button(runtime, '[submit]')
  assert.ok(!submit.props.disabled, 'the form becomes submittable once valid')
  runtime.fire(submit, 'onClick')
  await flush(runtime)

  const call = log.find((entry) => entry.route === '/skill/create')
  assert.ok(call, 'form mode writes through the same Host operation')
  assert.equal(call.body.name, 'demo')
  assert.equal(call.body.description, 'A demo skill description')
  assert.equal(runtime.errors().length, 0)
})

/**
 * The scan-path dialog must offer both views, and both must be usable: the path
 * is on screen in each, and each carries real 停用/删除 controls rather than
 * decoration. The switch is remembered, so leaving it on rows stays on rows.
 */
test('scan paths: cards and rows both render the path and both can act', async () => {
  const { runtime, log } = await boot()
  const launch = () => {
    runtime.fire(button(runtime, '[sourcesConfig]'), 'onClick')
  }
  launch()
  await flush(runtime, 4)

  // Cards are the default view.
  let cards = runtime.components('ScanSourceCard')
  assert.ok(cards.length >= 2, 'every source is drawn as a card')
  const cardText = nodeText(cards[0])
  assert.ok(cardText.includes('~\\'), 'the card shows the real path, not just a label: ' + cardText)
  assert.ok(cardText.includes('[sourceCardPath]'), 'and it labels that line as the path')

  // The configuration panel only lists sources actually being scanned. Hidden
  // history and dormant convention paths are not extra groups or cards.
  assert.equal(cards.length, 2, 'only the two active sources are listed')
  assert.equal(cards.some((card) => nodeText(card).includes('Agents')), false, 'dormant convention sources stay out of the panel')
  assert.equal(nodeText(runtime.components('ScanPathsPanel')[0]).includes('[sourcesDormantTitle]'), false, 'the dormant section is removed')
  // Switching to rows keeps the same information and the same actions.
  const rowTab = buttons(runtime, '[viewRow]')[0]
  assert.ok(rowTab, 'the row view has its own tab')
  runtime.fire(rowTab, 'onClick')
  await flush(runtime, 3)
  assert.equal(runtime.components('ScanSourceCard').length, 0, 'the card view is replaced, not stacked')
  const rows = runtime.components('ScanSourceRow')
  assert.ok(rows.length >= 2, 'every source is drawn as a row')
  assert.ok(nodeText(rows[0]).includes('~\\'), 'the row shows the same real path')

  // Both views expose the toggles. The DSH library is deliberately un-silenceable
  // (its own install/remove flow depends on it), so the toggle is exercised on a
  // normal convention source instead.
  const togglable = rows.find((row) => nodeText(row).includes('CLAUDE-G'))
  assert.ok(togglable, 'the convention source is listed')
  assert.equal(within(rows.find((row) => nodeText(row).includes('DSHLIB')), '[sourceDisable]'), null, 'the DSH library carries no silence control')
  runtime.fire(within(togglable, '[sourceDisable]'), 'onClick')
  await flush(runtime, 3)
  const hideCall = log.find((entry) => entry.route === '/source/hidden' && entry.body.sourceId === 'skill|global|.claude/skills')
  assert.ok(hideCall, 'silencing reaches the Host from the row view')
  assert.equal(hideCall.body.hidden, true)

  runtime.fire(buttons(runtime, '[viewCard]')[0], 'onClick')
  await flush(runtime, 3)
  assert.ok(runtime.components('ScanSourceCard').length >= 2, 'back on cards')

  // The add area is still present and still functional in both views. The path
  // field is located by its placeholder, which is the skill-directory hint.
  const pathInput = runtime
    .findAll((node) => node.host === 'input' && String(node.props.placeholder || '') === 'C:\\Users\\you\\skills')
    .pop()
  assert.ok(pathInput, 'the add-path field survived the rewrite')
  runtime.fire(pathInput, 'onChange', { target: { value: 'C:/Users/admin/new-skills' } })
  await flush(runtime, 2)
  runtime.fire(button(runtime, '[sourceAddBtn]'), 'onClick')
  await flush(runtime, 3)
  const addCall = log.find((entry) => entry.route === '/source/add')
  assert.ok(addCall, 'adding a source still works')
  assert.equal(addCall.body.path, 'C:/Users/admin/new-skills')
  assert.equal(runtime.errors().length, 0)
})

/**
 * Two things the user asked for explicitly: no success announcement anywhere
 * (neither the old bottom-right popup nor an inline banner), and a folder
 * chooser beside the path field. Both are asserted on the rendered tree.
 */
test('no result popup anywhere, and the path field carries a folder chooser', async () => {
  const { runtime, log } = await boot()
  assert.equal(
    runtime.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('msh-toast')).length,
    0,
    'nothing floats over the page corner',
  )

  // An operation that used to raise the corner card must leave the page silent.
  runtime.fire(button(runtime, 'DSHLIB'), 'onClick')
  await flush(runtime, 2)
  runtime.fire(within(runtime.components('ItemCard')[0], '[remove]'), 'onClick')
  runtime.fire(buttons(runtime, '[remove]').pop(), 'onClick')
  await flush(runtime, 4)
  assert.ok(log.some((entry) => entry.route === '/skill/remove'), 'the operation really ran')
  assert.equal(resultBanners(runtime).length, 0, 'no result banner after a successful operation')

  runtime.fire(button(runtime, '[sourcesConfig]'), 'onClick')
  await flush(runtime, 4)
  const panel = runtime.components('ScanPathsPanel')[0]
  assert.ok(panel, 'the scan-path dialog opened')

  const pick = within(panel, '[pickFolder]')
  assert.ok(pick, 'the add-path row has a 选择文件夹 button')
  // The chooser needs a real directory input to fall back on when the host
  // exposes no native picker; it stays out of the tab order and off screen.
  const directoryInput = runtime.findAll((node) => node.host === 'input' && node.props.webkitdirectory !== undefined)[0]
  assert.ok(directoryInput, 'a directory input backs the chooser')
  assert.equal(directoryInput.props.multiple, true)
  assert.equal(resultBanners(runtime).length, 0, 'still no result banner anywhere')
  assert.equal(runtime.errors().length, 0)
})

/**
 * Three tab labels + one toolbar row. MCP is its own tab now, so the local tab
 * is simply 技能 and the 全部/技能 switcher is gone; every tab's actions must sit
 * in the header row so MCP no longer looks like it starts a second row.
 */
test('tabs read 技能/MCP/市场, the kind switcher is gone, and every tab keeps one action row', async () => {
  const { runtime } = await boot()

  const tabs = runtime.findAll((node) => node.host === 'button' && node.props.className && node.props.className.includes('msh-tab'))
  const labels = tabs.map((node) => nodeText(node))
  assert.deepEqual(labels.slice(0, 3), ['[tabLocal]', '[tabMcp]', '[tabMarket]'], 'three tabs in order')
  assert.equal(labels.includes('[all]'), false, 'no 全部 switcher on the skills tab')
  assert.equal(labels.includes('[kindSkill]'), false, 'no 技能 switcher either')

  // 技能页的动作排在页签同一行的 msh-actions 里
  const actions = runtime.find((node) => node.host === 'div' && node.props.className === 'msh-actions')
  assert.ok(actions, 'the header action row exists')
  assert.ok(nodeText(actions).includes('[scan]'), 'and holds the skills actions beside the tabs')

  // MCP 页：按钮必须出现在同一行，正文里不再有第二条工具条
  runtime.fire(tabs[1], 'onClick')
  await flush(runtime, 4)
  const mcpActions = runtime.find((node) => node.host === 'div' && node.props.className === 'msh-actions')
  assert.ok(nodeText(mcpActions).includes('[mcpAdd]'), '添加服务器 sits in the tab row')
  assert.ok(nodeText(mcpActions).includes('[mcpImport]'), '粘贴 JSON 导入 too')
  assert.ok(nodeText(mcpActions).includes('[mcpRefresh]'), 'and 刷新')
  assert.equal(
    runtime.findAll((node) => node.host === 'div' && node.props.className === 'msh-bar').length,
    0,
    'MCP no longer renders its own second toolbar row',
  )

  // 市场页：类型切换同样撤掉，失败说明行不会被筛掉
  runtime.fire(tabs[2], 'onClick')
  await flush(runtime, 4)
  const marketLabels = runtime.findAll((node) => node.host === 'button').map((node) => nodeText(node))
  assert.equal(marketLabels.includes('[all]'), false, 'the market tab dropped its kind switcher too')
  assert.equal(runtime.errors().length, 0, 'no component threw: ' + runtime.errors().map((e) => e.message).join('; '))
})

/**
 * The upload dialog's path tab takes the same local path the scan-path panel
 * does, so it must carry the same folder chooser instead of a bare text field.
 */
test('upload by path offers the same folder chooser as the scan-path panel', async () => {
  const { runtime } = await boot()
  runtime.fire(button(runtime, '[upload]'), 'onClick')
  await flush(runtime, 3)
  assert.ok(runtime.components('UploadForm')[0], 'the upload dialog opened')

  // Switch to the path tab; the browser-picker tab already has its own buttons.
  runtime.fire(buttons(runtime, '[uploadPath]')[0], 'onClick')
  await flush(runtime, 3)

  const pick = within(runtime.components('UploadForm')[0], '[pickFolder]')
  assert.ok(pick, 'the path row carries a 选择文件夹 button')
  const pathInput = runtime.findAll((node) => node.host === 'input' && String(node.props.placeholder || '').includes('path\\to\\skill')).pop()
  assert.ok(pathInput, 'the path field is still there')
  // The chooser and the field share one row, so the button cannot wrap under it.
  assert.ok(
    runtime.find((node) => typeof node.props.className === 'string' && node.props.className.includes('msh-path-row')),
    'the field and the button sit in one path row',
  )
  assert.equal(runtime.errors().length, 0)
})

/**
 * Every card action takes the server object. Wiring `onClick: onTest` straight
 * to the button hands the DOM event to the handler instead, so serverName is
 * undefined and the Host answers 缺少 name — which is exactly what the user hit.
 * All five actions are asserted, because they shared the same mistake.
 */
test('mcp card actions pass the server, not the click event', async () => {
  const { runtime, log, components } = await boot()
  const run = (label, action) => action()
  // MCP 的弹框状态由页面层持有（工具条要排在页签同一行），这里替它扮演页面层，
  // 用真实 useState 驱动重渲染，而不是把 modal 当成普通变量。
  let host = null
  function McpHost() {
    const [modal, setModal] = runtime.React.useState(null)
    host = { modal, setModal }
    return runtime.React.createElement(components.McpPage, { t, run, modal, setModal, reloadToken: 0 })
  }
  runtime.mount(runtime.React.createElement(McpHost))
  await flush(runtime, 4)

  const card = runtime.components('McpCard')[0]
  assert.ok(card, 'the managed server renders as a card')
  assert.ok(nodeText(card).includes('dbx'), 'and shows its name')

  // 测试：直接打到宿主，参数必须带对名字
  runtime.fire(within(card, '[mcpTest]'), 'onClick')
  await flush(runtime, 3)
  const testCall = log.find((entry) => entry.route === '/mcp/test')
  assert.ok(testCall, '测试 posts to /mcp/test')
  assert.equal(testCall.body.name, 'dbx', 'with the real serverName, not undefined')

  // 编辑：表单必须收到服务器对象
  runtime.fire(within(runtime.components('McpCard')[0], '[mcpEdit]'), 'onClick')
  await flush(runtime, 3)
  const form = runtime.components('McpServerForm')[0]
  assert.ok(form, '编辑 opens the server form')
  assert.ok(form.props.server, 'and hands it the server')
  assert.equal(form.props.server.serverName, 'dbx')
  assert.equal(runtime.find((node) => node.host === 'input' && node.props.value === 'dbx') !== undefined, true, 'the name field is prefilled')

  // 停用：确认框同样要拿到服务器
  runtime.fire(button(runtime, '[cancel]'), 'onClick')
  await flush(runtime, 2)
  assert.equal(runtime.components('McpServerForm').length, 0, 'the form closed')
  runtime.fire(within(runtime.components('McpCard')[0], '[mcpDisable]'), 'onClick')
  await flush(runtime, 3)
  const toggleConfirm = runtime.components('McpDisableConfirm')[0]
  assert.ok(toggleConfirm, '停用 opens its confirmation')
  assert.equal(toggleConfirm.props.server.serverName, 'dbx')
  // 只验 props 不够：组件在 render 里抛错时节点依然存在、props 依然正确，
  // 但内容整体为空——浏览器里就是整页白屏。必须验正文真的渲染出来了。
  const toggleText = nodeText(toggleConfirm)
  assert.ok(toggleText.includes('[mcpDisableEffect]'), '停用 确认框渲染出了正文说明：' + JSON.stringify(toggleText.slice(0, 120)))
  assert.ok(toggleText.includes('dbx'), 'and names the server it will silence')
  assert.equal(runtime.errors().length, 0, '停用 rendered without throwing: ' + runtime.errors().map((e) => e.message).join('; '))

  // 移除：确认框同样必须拿到服务器对象，否则它连要删谁都显示不出来。
  runtime.fire(within(runtime.components('McpCard')[0], '[mcpRemove]'), 'onClick')
  await flush(runtime, 3)
  const removeConfirm = runtime.components('McpRemoveConfirm')[0]
  assert.ok(removeConfirm, '移除 opens its confirmation')
  assert.equal(removeConfirm.props.server.serverName, 'dbx')
  const removeText = nodeText(removeConfirm)
  assert.ok(removeText.includes('[mcpRemoveEffect]'), '移除 确认框渲染出了正文说明：' + JSON.stringify(removeText.slice(0, 120)))
  // 测试翻译器不展开 {name}，所以这里只确认询问文案本身渲染出来了；
  // 服务器名是否传到位由上一条 props 断言保证。
  assert.ok(nodeText(removeConfirm).includes('[mcpRemoveAsk]'), 'and renders the removal question')
  assert.equal(runtime.errors().length, 0, 'no component threw: ' + runtime.errors().map((e) => e.message).join('; '))
})

/**
 * Every writable skill entry must reach install-to-DSH, install-to and removal
 * from the list itself; a DSH copy shows the uninstall flow instead.
 */
test('skill rows offer 安装到 DSH / 安装到… / 移除 and each one reaches the Host', async () => {
  const { runtime, log } = await boot()
  runtime.fire(button(runtime, 'CLAUDE-G'), 'onClick')
  await flush(runtime, 3)

  // Card view first (the default), then the row view: both must carry them.
  const cards = runtime.components('ItemCard')
  const fileCard = cards.find((card) => nodeText(card).includes('other-skill'))
  assert.ok(fileCard, 'the writable skill card is listed')
  assert.ok(within(fileCard, '[installDsh]'), 'the card carries an install-into-DSH control')
  assert.ok(within(fileCard, '[installTo]'), 'and an install-to control')
  assert.ok(within(fileCard, '[remove]'), 'and a delete control')

  runtime.fire(buttons(runtime, '[viewList]')[0], 'onClick')
  await flush(runtime, 3)
  const rows = runtime.components('ItemRow')
  const fileRow = rows.find((row) => nodeText(row).includes('other-skill'))
  assert.ok(fileRow, 'the writable skill row is listed')
  assert.ok(within(fileRow, '[installDsh]') && within(fileRow, '[remove]'), 'the row carries the same controls')

  // The DSH copy offers uninstall + remove. We are still in row view from the
  // switch above, so look for the ItemRow rather than the card.
  const back = runtime.findAll((node) => node.host === 'button' && nodeText(node).includes('←')).pop()
  assert.ok(back, 'the crumb back button is rendered')
  runtime.fire(back, 'onClick')
  await flush(runtime, 2)
  runtime.fire(button(runtime, 'DSHLIB'), 'onClick')
  await flush(runtime, 3)
  const dshRow = runtime.components('ItemRow').find((row) => nodeText(row).includes('demo-skill'))
  assert.ok(dshRow, 'the DSH copy is listed (row view)')
  assert.ok(within(dshRow, '[uninstallDsh]'), 'it offers the uninstall control')
  assert.ok(within(dshRow, '[remove]'), 'and the remove control')

  // Removing is confirmed first, then posted.
  runtime.fire(within(dshRow, '[remove]'), 'onClick')
  await flush(runtime, 3)
  assert.ok(runtime.components('RemoveConfirm').length, 'removal asks first')
  runtime.fire(button(runtime, '[remove]') && buttons(runtime, '[remove]').pop(), 'onClick')
  await flush(runtime, 4)
  const removal = log.find((entry) => entry.route === '/skill/remove')
  assert.ok(removal, 'the removal reached the Host')
  assert.equal(removal.body.id, SKILL.id)
  assert.equal(runtime.errors().length, 0)
})

/**
 * The market-source list needs two things the user asked for: a sync button
 * that shows it is working on *that* row, and an editor that fills the form
 * with the current values and saves them back through the update route
 * (not as a brand-new source). A source owned by the config row is not
 * editable here, because the config would silently win over the save.
 */
test('market sources: per-row sync loading and edit-then-save through update', async () => {
  const { runtime, log, components } = await boot()
  let release = null
  const run = (label, action) => new Promise((resolve) => { release = () => resolve(action()) })
  // mount, not update: the stand-in keys hook slots by render path, so swapping
  // a different component type at the same path would inherit the old hooks.
  runtime.mount(runtime.React.createElement(components.SourcesPanel, { t, run, onClose: () => {}, onSynced: () => {} }))
  await flush(runtime, 4)

  const syncButtons = buttons(runtime, '[marketSync]')
  assert.equal(syncButtons.length, 2, 'every source row has a 同步 button')
  const editButtons = buttons(runtime, '[marketSourceEdit]')
  assert.equal(editButtons.length, 2, 'every source row has a 编辑 button')
  assert.equal(editButtons[0].props.disabled, false, 'the builtin source can be edited')
  assert.equal(editButtons[1].props.disabled, true, 'the config-row source cannot be edited here')

  // 点同步：只有这一条变「同步中…」，另一条只是禁用，不伪装忙碌。
  runtime.fire(syncButtons[0], 'onClick')
  await flush(runtime, 2)
  assert.equal(buttons(runtime, '[marketSyncBusy]').length, 1, 'the clicked row shows loading')
  assert.equal(buttons(runtime, '[marketSync]').length, 1, 'the other row keeps its normal label')
  assert.equal(buttons(runtime, '[marketSync]')[0].props.disabled, true, 'and is disabled while one sync runs')
  release()
  await flush(runtime, 4)
  assert.equal(buttons(runtime, '[marketSyncBusy]').length, 0, 'the loading clears when sync settles')
  assert.ok(log.some((entry) => entry.route === '/market/sync'), 'the sync reached the Host')

  // 点编辑：表单回填当前值，主按钮变成保存修改。
  release = null
  runtime.fire(buttons(runtime, '[marketSourceEdit]')[0], 'onClick')
  await flush(runtime, 2)
  assert.ok(buttons(runtime, '[marketSourceSave]').length, 'the footer switches to 保存修改')
  assert.ok(buttons(runtime, '[marketSourceCancelEdit]').length, 'and offers 取消编辑')
  assert.ok(runtime.find((node) => node.host === 'input' && node.props.value === 'anthropics/skills'), 'the repo field is prefilled')
  const labelInput = runtime.find((node) => node.host === 'input' && node.props.value === 'Anthropic 官方技能库')
  assert.ok(labelInput, 'the label is prefilled')
  assert.ok(runtime.find((node) => node.host === 'input' && String(node.props.value || '').includes('maxSkills')), 'the options JSON is prefilled')

  runtime.fire(labelInput, 'onChange', { target: { value: '改过的名字' } })
  await flush(runtime, 2)
  // 保存才是触发 run 的那一步：先点「保存修改」，再放行它挂起的请求。
  runtime.fire(buttons(runtime, '[marketSourceSave]')[0], 'onClick')
  await flush(runtime, 2)
  release()
  await flush(runtime, 4)
  const updateCall = log.find((entry) => entry.route === '/market/source/update')
  assert.ok(updateCall, 'saving edits posts to /market/source/update, not add')
  assert.equal(updateCall.body.id, 'anthropics-skills', 'and keeps the source id')
  assert.equal(updateCall.body.label, '改过的名字')
  assert.equal(buttons(runtime, '[marketSourceSave]').length, 0, 'the form leaves edit mode after saving')
  assert.equal(runtime.errors().length, 0)
})
