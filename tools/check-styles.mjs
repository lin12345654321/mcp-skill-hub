import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Display-discipline audit for the Client half, mirroring the plugin guidance:
 * styling must come from theme tokens (so light and dark both read correctly),
 * no Harness internal package may be required, and nothing may be appended to
 * the document outside the slot the plugin registered into.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const clientPath = path.join(here, '..', 'client.js')
const src = fs.readFileSync(clientPath, 'utf8')

const start = src.indexOf('const STYLE = `')
const styleEnd = start < 0 ? -1 : src.indexOf('`', start + 'const STYLE = `'.length)
const style = styleEnd < 0 ? '' : src.slice(start + 'const STYLE = `'.length, styleEnd)

const problems = []

// 1. Colours must be theme tokens. A var(...) including its fallback counts as a token.
// The live Client theme publishes exactly these names; anything else silently
// falls through to a hard-coded value and breaks dark mode.
const REAL_TOKENS = new Set([
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-overlay',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-brand-primary',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-idle-primary',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-state-warn-primary',
  '--dsw-specific-sidebar-fill',
])
const invented = [...new Set(src.match(/--dsw-[a-z0-9-]+/g) || [])].filter((name) => !REAL_TOKENS.has(name))
if (invented.length) problems.push('token names the live theme does not publish: ' + invented.join(', '))

const lines = style.split('\n')
lines.forEach((line, index) => {
  const stripped = line.replace(/var\([^)]*\)/g, 'TOKEN')
  // Two documented exceptions:
  //  - a modal scrim and its drop shadow have no token, and both read correctly
  //    as neutral black alpha in light and dark;
  //  - the install dialog ships a scoped IDE-dark palette (.msh-modal-dark, a
  //    user-requested design), which locally overrides theme tokens.
  const allowedScrim = (/\.msh-overlay|\.msh-drawer-wrap|box-shadow:/.test(line) && /rgba\(0,0,0,/.test(stripped))
  const allowedDark = line.includes('.msh-modal-dark')
  if (!allowedScrim && !allowedDark && (/#[0-9a-fA-F]{3,8}\b/.test(stripped) || /\brgba?\(/.test(stripped) || /\bhsla?\(/.test(stripped))) {
    problems.push('hard-coded colour at STYLE line ' + (index + 1) + ': ' + line.trim())
  }
})

// 2. No internal Harness package may be required by the client bundle.
const requires = src.match(/require\((['"])@deepseek-ai[^\1]*\1\)/g) || []
if (requires.length) problems.push('requires a Harness internal package: ' + requires.join(', '))

// 3. No escaping into the host document.
const escapes = src.match(/document\.body|document\.head|document\.createElement\((['"])(style|link|script)\1/g) || []
if (escapes.length) problems.push('touches the host document: ' + escapes.join(', '))

// 4. The stylesheet must be delivered component-locally.
if (!/dangerouslySetInnerHTML/.test(src)) problems.push('STYLE is not injected through a component-local <style>')

// 5. Slots used must be registered, not guessed.
const slotCalls = src.match(/ctx\.slots\.(inject|register)\(/g) || []
if (!slotCalls.length) problems.push('no slot registration found')

// 6. A focused control must keep its own border. Erasing it (border-color:
//    transparent) and relying on an outline alone made the field look
//    borderless after a selection, because the select keeps focus after pick.
for (const rule of style.match(/[^}]*:focus[^{]*\{[^}]*\}/g) || []) {
  const body = rule.slice(rule.indexOf('{') + 1, rule.lastIndexOf('}'))
  if (/border-color:\s*transparent/.test(body)) {
    problems.push('a :focus rule erases the control border: ' + rule.trim().slice(0, 120))
  }
}

// 6. 不允许角落浮层：界面基线是"任何位置都不播报成功"，成功由列表刷新自证。
//    这里守住角落浮层不被引入（position: fixed 同时贴 right 与 bottom）。
for (const line of lines) {
  if (!/position:\s*fixed/.test(line)) continue
  if (/right:\s*\d/.test(line) && /bottom:\s*\d/.test(line)) {
    problems.push('corner popup style reintroduced: ' + line.trim().slice(0, 120))
  }
}

// 7. 焦点态不得抹掉控件边框：原生 select 选中后仍带焦点，抹边框会让它看起来没框。
for (const rule of style.match(/[^}]*:focus[^{]*\{[^}]*\}/g) || []) {
  const body = rule.slice(rule.indexOf('{') + 1, rule.lastIndexOf('}'))
  if (/border-color:\s*transparent/.test(body)) {
    problems.push('a :focus rule erases the control border: ' + rule.trim().slice(0, 120))
  }
}

console.log('STYLE lines: ' + lines.length + ' | slot calls: ' + slotCalls.length)
for (const problem of problems) console.log('PROBLEM: ' + problem)
if (problems.length) process.exitCode = 1
