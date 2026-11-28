import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * A dialog that can be opened must also be rendered, and every rendered branch
 * must be reachable. A missing branch is a button that silently does nothing —
 * exactly the class of defect being reported.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const clientPath = path.join(here, '..', 'client.js')
const src = fs.readFileSync(clientPath, 'utf8')

const problems = []

// The 手动添加 button is a deliberate plain toolbar action. Assert it carries
// no variant at all, so a later edit cannot reintroduce a filled/coloured look.
const addButtons = ['addSkill']
for (const label of addButtons) {
  // Find the button call by its translation key, then read the props object between
  // `h(Btn, {` and the matching `}`.
  const key = "t('" + label + "')"
  const at = src.indexOf(key)
  if (at < 0) {
    problems.push('could not find the ' + label + ' button')
    continue
  }
  const start = src.lastIndexOf('h(Btn, {', at)
  if (start < 0 || src.indexOf('}', start) < start) {
    problems.push('could not read the ' + label + ' button props')
    continue
  }
  const props = src.slice(start + 'h(Btn, {'.length, src.indexOf('}', start))
  if (/kind:/.test(props)) problems.push('the ' + label + ' button declares a variant (' + props.trim() + '); it must carry no colour')
}

// 打开入口有两种拼法：技能/市场用页面层的 setModal，MCP 的工具条提到页面层后
// 走 setMcpModal。审计必须都认，否则会把"由上层打开"误判成"没人打开"。
const opened = new Set((src.match(/set(?:Mcp)?Modal\(\{ type: '([A-Za-z]+)'/g) || []).map((match) => match.split("'")[1]))
const handled = new Set((src.match(/modal\.type === '([A-Za-z]+)'/g) || []).map((match) => match.split("'")[1]))

for (const type of opened) if (!handled.has(type)) problems.push('opened but never rendered: ' + type)
for (const type of handled) if (!opened.has(type)) problems.push('rendered but never opened: ' + type)

// Removal is final: the client must not call the endpoints that used to undo it.
const host = fs.readFileSync(path.join(here, '..', 'index.js'), 'utf8')
for (const route of ['/trash/restore', '/trash/purge']) {
  if (src.includes("post('" + route + "'")) problems.push('the client still POSTs to the removed ' + route)
  if (new RegExp("'" + route + "': \\(body\\) => ops\\.trash").test(host)) problems.push('the host still implements ' + route)
}
// The skill delete path must not keep a restorable copy around.
if (!/fsp\.rm\(target, \{ recursive: true, force: true \}\)/.test(host)) problems.push('skill removal no longer deletes the folder from disk')
if (/state\.trash\.unshift[\s\S]{0,200}storedAt: toPosix\(dest\)/.test(host)) problems.push('skill removal still moves the folder into the trash instead of deleting it')

// 界面基线：本插件每个弹框都相对外层设置弹框定位 —— 内容弹框四周各 10%（panel），
// 确认框紧凑居中（panel-sm）。sm/md/lg 是相对整个窗口居中的旧档位，不允许再出现。
const declared = [...src.matchAll(/size:\s*'([a-z-]+)'/g)].map((m) => m[1])
const legacy = declared.filter((value) => value === 'sm' || value === 'md' || value === 'lg')
if (legacy.length) problems.push('dialogs must anchor to the Settings dialog (panel / panel-sm), found legacy sizes: ' + legacy.join(', '))
if (!declared.length) problems.push('no dialog sizes declared')

console.log('add buttons without a colour variant: ' + (problems.length ? 'no' : 'yes (2/2)'))
console.log('modal types opened: ' + [...opened].sort().join(', '))
console.log('modal types rendered: ' + [...handled].sort().join(', '))
for (const problem of problems) console.log('PROBLEM: ' + problem)
if (problems.length) process.exitCode = 1
