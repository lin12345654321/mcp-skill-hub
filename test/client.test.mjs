/**
 * Client-half contract test for @local/mcp-skill-hub.
 *
 * The Client file is a plain script for the browser module loader, so this test
 * installs a minimal loader + a React shim, takes the module out of the loader,
 * and checks the pure view helpers that build the two-pane detail: the file tree
 * the left pane renders, and the safe markdown/link handling the right pane uses.
 * It does not attempt real DOM rendering — the layout is verified by these
 * functions plus what the host returns.
 *
 *   node --test test/client.test.mjs
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = readFileSync(path.join(here, '..', 'client.js'), 'utf8')

/** Enough React for module evaluation and pure helpers; components are not run. */
function reactShim() {
  const noop = () => {}
  return {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat(4).filter((c) => c !== false && c !== null && c !== undefined) }
    },
    useState: (value) => [typeof value === 'function' ? value() : value, noop],
    useEffect: noop,
    useLayoutEffect: noop,
    useMemo: (fn) => fn(),
    useRef: (value = null) => ({ current: value }),
    useCallback: (fn) => fn,
  }
}

let descriptor = null
let loaded = null
const requireStub = (name) => {
  if (name === 'react') return reactShim()
  if (name === 'react-dom') return { createPortal: (element) => element }
  throw new Error('client.js must not require ' + name + ' — only the platform React/ReactDOM modules are allowed')
}
globalThis.window = {
  __ModuleLoader__: {
    load(module) {
      descriptor = module
      loaded = module.factory(requireStub)
    },
  },
}
new Function('require', 'window', 'document', 'location', 'localStorage', 'fetch', source)(
  requireStub,
  globalThis.window,
  undefined,
  undefined,
  undefined,
  undefined,
)

assert.ok(descriptor, 'the client module registered itself with the loader')
assert.equal(descriptor.id, '@local/mcp-skill-hub')

const core = loaded.apply.moduleInternals
const { buildTree, flattenTree, inlineNodes, formatBytes, avatarFor, settingsDialogFor, folderFromInput, groupItemsBySource } = core
const rels = (rows) => rows.map((row) => row.node.rel)
const depths = (rows) => rows.map((row) => row.depth)

test('scan paths: the outer Settings dialog, not its scrolling options column, is the positioning boundary', () => {
  const settings = { marker: 'settings' }
  const options = { marker: 'options', parentElement: settings }
  const root = { marker: 'root', parentElement: options }
  const slot = { parentElement: root, closest: (selector) => selector === '.msh-root' ? root : null }
  const backdrop = { parentElement: slot }
  root.closest = (selector) => {
    if (selector === '[data-shortcut-modal="settings"][role="dialog"]') return settings
    if (selector === '[data-shortcut-modal="settings"][role="dialog"]') return settings
    throw new Error('unexpected selector: ' + selector)
  }
  assert.equal(settingsDialogFor(backdrop), settings)
  assert.notEqual(settingsDialogFor(backdrop), options)
  assert.equal(settingsDialogFor(null), null)
  assert.equal(settingsDialogFor({ parentElement: { closest: () => null } }), null)
})

test('scan paths: panel rendering is owned by React, never manually moved or removed', () => {
  assert.ok(!source.includes('revealAnchoredPanel'))
  const modalStart = source.indexOf('    function Modal(props)')
  const modalEnd = source.indexOf('    function Banner(props)', modalStart)
  const modal = source.slice(modalStart, modalEnd)
  assert.ok(modal.includes('createPortal(overlay, panelPlacement.host)'))
  assert.ok(!modal.includes('.appendChild('))
  assert.ok(!modal.includes('.removeChild('))
  assert.ok(modal.includes('fallback: !host'), 'a missing Settings dialog still renders the visible viewport fallback')
})

test('directory input fallback names the picked folder, not one file inside it', () => {
  const windows = [{ path: 'C:\\Users\\admin\\skills\\demo\\SKILL.md', webkitRelativePath: 'demo/SKILL.md' }]
  assert.equal(folderFromInput(windows), 'C:\\Users\\admin\\skills')
  const posix = [{ path: '/home/me/skills/demo/SKILL.md', webkitRelativePath: 'demo/SKILL.md' }]
  assert.equal(folderFromInput(posix), '/home/me/skills')
  // Junk never becomes a path: no absolute path, no relative path, or a file
  // that does not actually sit under the claimed folder.
  assert.equal(folderFromInput([{ path: 'SKILL.md', webkitRelativePath: 'demo/SKILL.md' }]), '')
  assert.equal(folderFromInput([{ path: '/a/b/SKILL.md', webkitRelativePath: '' }]), '')
  assert.equal(folderFromInput([]), '')
  assert.equal(folderFromInput(undefined), '')
})

test('loader contract: one module, platform React only, settings seat declared', () => {
  assert.deepEqual(loaded.inject, ['slots', 'locale'])
  assert.equal(typeof loaded.apply, 'function')
})

test('file tree nests paths, keeps empty folders and puts directories first', () => {
  const hostNodes = [
    { rel: '', name: 'projA', dir: true, exists: true },
    { rel: 'SKILL.md', name: 'SKILL.md', dir: false, exists: true, bytes: 400 },
    { rel: 'references', name: 'references', dir: true, exists: true },
    { rel: 'references/guide.md', name: 'guide.md', dir: false, exists: true, bytes: 120 },
    { rel: 'assets', name: 'assets', dir: true, exists: false },
    { rel: 'scripts', name: 'scripts', dir: true, exists: true },
    { rel: 'scripts/run.js', name: 'run.js', dir: false, exists: true, bytes: 90 },
  ]
  const rows = flattenTree(buildTree(hostNodes))
  assert.deepEqual(rels(rows).slice(0, 1), ['assets'], 'folders sort before files at the same level')
  assert.ok(rels(rows).includes('references/guide.md'))
  assert.ok(rels(rows).includes('scripts'), 'folders are listed even without their children in the listing')
  assert.deepEqual(depths(rows)[rels(rows).indexOf('references/guide.md')], 1)
  assert.deepEqual(depths(rows)[rels(rows).indexOf('scripts/run.js')], 1)
  const missing = rows.find((row) => row.node.rel === 'assets')
  assert.equal(missing.node.exists, false, 'a convention folder that does not exist stays visible as a placeholder')
  assert.equal(rows.filter((row) => row.node.rel === 'SKILL.md').length, 1, 'no duplicate leaves')
})

test('file tree renders market listings (flat paths with dir flags) the same way', () => {
  const marketFiles = [
    { path: 'forms.md', dir: false },
    { path: 'scripts', dir: true },
    { path: 'scripts/fill.py', dir: false },
    { path: 'SKILL.md', dir: false },
  ]
  const rows = flattenTree(buildTree(marketFiles))
  assert.deepEqual(rels(rows).slice(0, 1), ['scripts'], 'the folder is listed first')
  assert.deepEqual(rels(rows).slice().sort(), ['SKILL.md', 'forms.md', 'scripts', 'scripts/fill.py'].sort())
  assert.ok(rows.some((row) => row.node.rel === 'scripts' && row.node.dir))
  assert.equal(depths(rows)[rels(rows).indexOf('scripts/fill.py')], 1)
})

test('grouping: opening one source lists only that source’s items', () => {
  const items = [
    { id: 'a1', sourceId: 'skill|global|.dsh/skills', name: 'alpha' },
    { id: 'b1', sourceId: 'skill|global|.qoder-cn/skills', name: 'beta' },
    { id: 'b2', sourceId: 'skill|global|.qoder-cn/skills', name: 'gamma' },
    { id: 'c1', sourceId: 'skill|global|.claude/skills', name: 'delta' },
  ]
  assert.deepEqual(groupItemsBySource(items, 'skill|global|.qoder-cn/skills').map((i) => i.name), ['beta', 'gamma'])
  assert.equal(groupItemsBySource(items, 'skill|global|.dsh/skills').length, 1)
  assert.equal(groupItemsBySource(items, '').length, 4, 'no source selected means no filtering at all')
  assert.equal(groupItemsBySource(items, 'skill|nope|.skills').length, 0, 'an unknown group yields nothing rather than everything')
  assert.equal(groupItemsBySource(undefined, 'x').length, 0, 'missing data never throws')
})

test('group avatars are deterministic and stay inside theme tokens', () => {
  const a = avatarFor('Qoder Cn')
  const b = avatarFor('Qoder Cn')
  assert.deepEqual(a, b, 'same source name always yields the same tile')
  assert.equal(a.letter, 'Q')
  // Generating a hue per name meant inventing colours outside the theme, which
  // read badly in dark mode. The tile colour must be a published token instead.
  assert.match(a.background, /^var\(--dsw-alias-[a-z0-9-]+\)$/, 'the tile uses a theme token: ' + a.background)
  assert.equal(a.background, avatarFor('dsh').background, 'colour no longer varies with the name')
  assert.equal(avatarFor('dsh').letter, 'D', 'lowercase names are upper-cased')
  assert.equal(avatarFor('').letter, '?', 'an empty name still renders a tile')
})

test('markdown inline nodes never become an unsafe link', () => {
  const nodes = inlineNodes('see [docs](https://example.com/a) and [evil](javascript:alert(1)) plus `code`', 'k')
  const anchors = nodes.filter((node) => node && typeof node === 'object' && node.type === 'a')
  assert.equal(anchors.length, 1, 'only the http link became an anchor')
  assert.equal(anchors[0].props.href, 'https://example.com/a')
  assert.equal(anchors[0].props.rel, 'noreferrer noopener')
  assert.equal(anchors[0].props.target, '_blank')
  const codes = nodes.filter((node) => node && typeof node === 'object' && node.type === 'code')
  assert.equal(codes.length, 1)
  assert.ok(nodes.some((node) => typeof node === 'string' && node.includes('javascript:')), 'the unsafe target stays plain text')
})

test('markdown inline nodes keep bold and emphasis as elements, not markup', () => {
  const nodes = inlineNodes('**bold** and *em*', 'k2')
  assert.deepEqual(nodes.filter((n) => n && typeof n === 'object').map((n) => n.type), ['strong', 'em'])
})

test('byte formatting degrades instead of throwing on junk', () => {
  assert.equal(formatBytes(900), '900 B')
  assert.equal(formatBytes(2048), '2.0 KB')
  assert.equal(formatBytes(undefined), '-')
  assert.equal(formatBytes(-5), '-')
})
