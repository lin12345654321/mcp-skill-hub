/**
 * @local/mcp-skill-hub — MCP 管理模块（Host half）。
 *
 * 设计取舍（与《DSH MCP 管理插件设计方案》一致）：
 *  - 不实现 MCP 协议、不管理连接生命周期：连接完全委托给官方
 *    @deepseek-ai/dsh-mcp-client（loader 按 cordis.patch.yml 的 insert 行挂载，
 *    HMR 热生效）。本模块只做「配置写层 + 状态/工具浏览层」。
 *  - 单一事实来源：每台服务器 = profile cordis.patch.yml 托管区块内的一条
 *    name 为 @deepseek-ai/dsh-mcp-client 的 insert 行。
 *  - 停用 = 行级 disabled: true（配置原样保留）；启用 = 移除该字段。
 *    移除 = 删除整条 insert 行（loader 卸载实例并注销全部 mcp__<server>__*
 *    工具）。
 *  - 托管区块之外已存在的 mcp-client 行（早期遗留区块、用户手写的行、
 *    其它插件写的行）会被发现并展示为「外部行」：只读，可收编（adopt =
 *    从原位删除 + 并入托管区块），也可直接移除（删行）。
 *  - 可用功能列表 = ctx.tools.schemas() 按 mcp__<serverName>__ 前缀过滤，
 *    不主动对远端发起 tools/list；未连接时展示缓存摘要并标注「非实时」。
 *  - 连接测试（initialize + tools/list）是一次性独立探针：探完即弃，
 *    绝不注册工具、不接管生命周期。
 *
 * 零依赖：自带面向本插件行格式的迷你 YAML 读写器。托管区块的内容完全由
 * 本模块生成；写盘只重新生成两个标记之间的区间 + 显式声明的删除区间，
 * 其余字节原样保留。写入前整份文本重新校验（标记不完整或重解析不一致
 * 即放弃写盘），临时文件 + rename 原子写，权限 0600。
 */

import { promises as fsp } from 'node:fs'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'

const MCP_CLIENT_NAME = '@deepseek-ai/dsh-mcp-client'
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/
const BLOCK_BEGIN_PREFIX = '# >>> mcp-skill-hub:dsh-mcp BEGIN'
const BLOCK_END_MARKER = '# <<< mcp-skill-hub:dsh-mcp END'
const LEGACY_BEGIN_PREFIX = '# >>> mcp-skill-hub:dsh-connector BEGIN'
const LEGACY_END_MARKER = '# <<< mcp-skill-hub:dsh-connector END'

const DEFAULT_TOOL_CALL_TIMEOUT_MS = 60000
const CONNECT_GRACE_MS = 15000

/* ------------------------------------------------------------------ *
 * 小工具
 * ------------------------------------------------------------------ */

function dshHome() {
  return (process.env.DSH_HOME || '').trim() || path.join(os.homedir(), '.dsh')
}

function profileDir() {
  const env = (process.env.DSH_PROFILE_DIR || '').trim()
  if (env) return env
  const name = (process.env.DSH_PROFILE || '').trim()
  if (name) return path.join(dshHome(), 'profiles', name)
  // 宿主主进程里 DSH_PROFILE 未必可见：在 ~/.dsh/profiles 下找唯一装着本插件
  // 的 profile（package.json 引用 @local/mcp-skill-hub）。0 个或多个 → default
  //（页面顶部显示最终选中的补丁文件路径，错位可发现）。
  const profilesRoot = path.join(dshHome(), 'profiles')
  const found = []
  try {
    for (const entry of readdirSync(profilesRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      try {
        if (readFileSync(path.join(profilesRoot, entry.name, 'package.json'), 'utf8').includes('@local/mcp-skill-hub')) {
          found.push(entry.name)
        }
      } catch {
        /* package.json missing */
      }
    }
  } catch {
    /* profiles root missing */
  }
  if (found.length === 1) return path.join(profilesRoot, found[0])
  return path.join(profilesRoot, 'default')
}

function patchFileOf() {
  return path.join(profileDir(), 'cordis.patch.yml')
}

/** 宿主根目录（工具缓存），与技能管理共用同一个目录。 */
function hubRoot() {
  return path.join(dshHome(), 'mcp-skill-hub')
}

function hasControl(text) {
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u001f\u007f]/.test(String(text ?? ''))
}

/** 与官方 dsh-subprocess 同思路：父环境里长得像凭据的变量不下发。 */
function scrubbedParentEnv() {
  const out = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue
    if (/dsh_|token|secret|password|api[-_]?key|authorization|bearer|cookie|credential|private[-_]?key/i.test(key)) continue
    out[key] = value
  }
  return out
}

function secretValuesOf(server) {
  const values = []
  for (const source of [server && server.env, server && server.headers]) {
    if (!source || typeof source !== 'object') continue
    for (const value of Object.values(source)) if (typeof value === 'string') values.push(value)
  }
  return values
}

function redact(text, secrets) {
  let out = String(text ?? '')
  for (const value of secrets) {
    if (value && String(value).length >= 4) out = out.split(String(value)).join('***')
  }
  return out
}

/* ------------------------------------------------------------------ *
 * 迷你 YAML：面向本插件行格式的标量 / 单行 flow 序列 / flow 字典
 * ------------------------------------------------------------------ */

const YAML_KEYWORD = /^(?:true|false|null|yes|no|on|off|~)$/i
const YAML_NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i

/** 写出 YAML 标量：安全裸标量或单引号（'' 转义）。 */
function yamlScalar(value) {
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  const s = String(value ?? '')
  if (s === '') return "''"
  if (/^[\w][\w.\-/]*$/.test(s) && !YAML_KEYWORD.test(s) && !YAML_NUMBER.test(s)) return s
  return "'" + s.replace(/'/g, "''") + "'"
}

/** 读 YAML 标量：去引号；数字/布尔还原类型，其余保字符串。 */
function yamlUnscalar(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1).replace(/''/g, "'")
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s
      .slice(1, -1)
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
  }
  if (YAML_KEYWORD.test(s)) {
    if (s.toLowerCase() === 'null' || s === '~') return ''
    return /^(true|yes|on)$/i.test(s)
  }
  if (YAML_NUMBER.test(s) && /^[-+]?\d+(?:\.\d+)?$/.test(s)) return Number(s)
  return s
}

function findTopLevel(text, needle) {
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (quote === "'" && ch === "'") {
        if (text[i + 1] === "'") i += 1
        else quote = ''
      } else if (quote === '"' && ch === '\\') i += 1
      else if (quote === '"' && ch === '"') quote = ''
      continue
    }
    if (ch === "'" || ch === '"') quote = ch
    else if (text.startsWith(needle, i)) return i
  }
  return -1
}

function splitFlow(inner) {
  const items = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (quote) {
      if (quote === "'" && ch === "'") {
        if (inner[i + 1] === "'") i += 1
        else quote = ''
      } else if (quote === '"' && ch === '\\') i += 1
      else if (quote === '"' && ch === '"') quote = ''
      continue
    }
    if (ch === "'" || ch === '"') quote = ch
    else if (ch === '[' || ch === '{') depth += 1
    else if (ch === ']' || ch === '}') depth -= 1
    else if (ch === ',' && depth === 0) {
      items.push(inner.slice(start, i).trim())
      start = i + 1
    }
  }
  if (quote) return { error: 'flow 值里的引号没有闭合' }
  const tail = inner.slice(start).trim()
  if (tail) items.push(tail)
  return { items }
}

/** flow 文本的括号净深度（引号内的括号不计；<0 表示多闭合）。 */
function flowDepth(text) {
  let depth = 0
  let quote = ''
  const s = String(text ?? '')
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (quote) {
      if (quote === "'" && ch === "'") {
        if (s[i + 1] === "'") i += 1
        else quote = ''
      } else if (quote === '"' && ch === '\\') i += 1
      else if (quote === '"' && ch === '"') quote = ''
      continue
    }
    if (ch === "'" || ch === '"') quote = ch
    else if (ch === '[' || ch === '{') depth += 1
    else if (ch === ']' || ch === '}') depth -= 1
  }
  return depth
}

/**
 * 处理「跨行 flow」：YAML 允许 flow 集合/序列跨行书写，且 flow 的起始括号可以放在
 * 键的下一行，例如
 *   env:
 *     {
 *       A: '1',
 *       B: 2
 *     }
 * 也可能起始括号与键同行：
 *   env: { A: '1',
 *          B: 2 }
 * 这里把相关行拼回单行文本交给 parseFlowValue。只有以 [ / { 开头且未闭合时才触发；
 * 遇到新的行条目（- id: / - insert:）立即放弃，绝不吞掉后面的服务器行。
 *
 * 返回 { open: false }                    —— 不是跨行 flow，按原样解析
 *      { open: true, text, endLine }      —— 已拼成闭合的单行 flow
 *      { open: true, unbalanced: true }   —— 到区块结束/下一条目仍未闭合（不消耗行）
 */
function collectFlowText(lines, startLine, rawValue, to) {
  let head = String(rawValue ?? '').trim()
  let i = startLine
  if (!head) {
    // 键上没有值：看下一条非空行是不是 flow 起始括号（否则是嵌套映射，不归这里管）。
    let probe = startLine + 1
    while (probe <= to) {
      const peek = String(lines[probe] ?? '').replace(/\r$/, '').trim()
      if (!peek || peek.startsWith('#')) { probe += 1; continue }
      break
    }
    const next = String(lines[probe] ?? '').replace(/\r$/, '').trim()
    if (!next.startsWith('[') && !next.startsWith('{')) return { open: false }
    head = next
    i = probe
  } else if (!head.startsWith('[') && !head.startsWith('{')) {
    return { open: false }
  }
  // 起始行已闭合 → 交给单行解析，行为不变。
  if (flowDepth(head) <= 0) return { open: false }
  let text = head
  for (let j = i + 1; j <= to; j += 1) {
    const line = lines[j]
    if (line === undefined) break
    const trimmed = String(line).replace(/\r$/, '').trim()
    // 撞上下一条目说明这个 flow 根本没闭合：不吞行，让上层报 parse error。
    if (/^-\s+(?:id|insert)\s*:/.test(trimmed)) return { open: true, unbalanced: true }
    text += ' ' + trimmed
    if (flowDepth(text) <= 0) return { open: true, text, endLine: j }
  }
  return { open: true, unbalanced: true }
}

/** 解析单行 flow 值：[ "a" ] / { "K": "V" } / 裸标量。跨行 flow 先由 collectFlowText 拼行。 */
function parseFlowValue(raw) {
  const s = String(raw ?? '').trim()
  if (s.startsWith('[')) {
    if (!s.endsWith(']')) return { error: 'flow 序列没有闭合 ]' }
    const inner = s.slice(1, -1).trim()
    if (!inner) return { value: [] }
    const parts = splitFlow(inner)
    if (parts.error) return parts
    return { value: parts.items.map((item) => yamlUnscalar(item)) }
  }
  if (s.startsWith('{')) {
    if (!s.endsWith('}')) return { error: 'flow 字典没有闭合 }' }
    const inner = s.slice(1, -1).trim()
    if (!inner) return { value: {} }
    const parts = splitFlow(inner)
    if (parts.error) return parts
    const out = {}
    for (const item of parts.items) {
      const at = findTopLevel(item, ':')
      if (at < 0) return { error: 'flow 字典项缺少冒号：' + item.slice(0, 40) }
      out[yamlUnscalar(item.slice(0, at))] = yamlUnscalar(item.slice(at + 1))
    }
    return { value: out }
  }
  return { value: yamlUnscalar(s) }
}

function renderFlowSeq(items) {
  return '[ ' + (items || []).map((item) => yamlScalar(item)).join(', ') + ' ]'
}

function renderFlowDict(dict) {
  const entries = Object.entries(dict || {})
  if (!entries.length) return '{}'
  return '{ ' + entries.map(([key, value]) => yamlScalar(key) + ': ' + yamlScalar(value)).join(', ') + ' }'
}

/* ------------------------------------------------------------------ *
 * 行解析
 * ------------------------------------------------------------------ */

function lineEndsWithCr(line) {
  return String(line).endsWith('\r')
}

function locateSpan(lines, beginPrefix, endMarker) {
  let begin = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (String(lines[i]).replace(/\r$/, '').startsWith(beginPrefix)) {
      begin = i
      break
    }
  }
  if (begin < 0) return undefined
  for (let i = begin + 1; i < lines.length; i += 1) {
    if (String(lines[i]).replace(/\r$/, '').includes(endMarker)) return { begin, end: i }
  }
  // 没有结束标记：区块损坏。
  return { begin, end: -1, broken: true }
}

/**
 * 解析 [from, to] 区间内的行，抽出 - id: ... 行（含每行的行号 span）。
 * 识别的行格式（托管区块由此模块写出；遗留/外部行按相同缩进规则解析）：
 *   - insert:
 *       - id: mcp-hub-x
 *         name: '@deepseek-ai/dsh-mcp-client'
 *         config:
 *           serverName: x
 *           ...
 *         disabled: true
 */
function parseRowsFromLines(lines, from, to) {
  const rows = []
  let current = undefined
  const closeCurrent = (endLine) => {
    if (!current) return
    current.lineFrom = current.lineStart
    current.lineTo = endLine
    rows.push(current)
    current = undefined
  }
  for (let i = from; i <= to; i += 1) {
    const line = lines[i]
    if (line === undefined) break
    const trimmed = String(line).replace(/\r$/, '').trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (/^-\s+insert\s*:/.test(trimmed)) {
      closeCurrent(i - 1)
      continue
    }
    const rowAt = trimmed.match(/^-\s+id\s*:\s*(.*)$/)
    if (rowAt) {
      closeCurrent(i - 1)
      current = { id: String(yamlUnscalar(rowAt[1])), keys: {}, config: {}, configIndent: 0, indent: String(line).length - String(line).trimStart().length, lineStart: i }
      continue
    }
    if (!current) continue
    const indent = String(line).length - String(line).trimStart().length
    const keyAt = trimmed.match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/)
    if (!keyAt) continue
    const key = keyAt[1]
    let rawValue = keyAt[2]
    // 跨行 flow：把后续行拼成单行后解析，并把循环推进到闭合行。
    const flow = collectFlowText(lines, i, rawValue, to)
    if (flow.open) {
      if (flow.unbalanced) {
        current.parseError = current.parseError || `config.${key}: flow 值没有闭合（到区块结束仍未闭合）`
        rawValue = String(rawValue ?? '').trim()
      } else {
        rawValue = flow.text
        i = flow.endLine
      }
    }
    if (key === 'config' && !rawValue) {
      current.configIndent = indent
      continue
    }
    if (current.configIndent && indent > current.configIndent) {
      const parsed = parseFlowValue(rawValue)
      if (parsed.error) current.parseError = current.parseError || `config.${key}: ${parsed.error}`
      current.config[key] = parsed.error ? String(rawValue) : parsed.value
      continue
    }
    if (key === 'config' && rawValue) {
      const parsed = parseFlowValue(rawValue)
      if (parsed.error) current.parseError = current.parseError || `config: ${parsed.error}`
      else current.config = parsed.value && typeof parsed.value === 'object' ? parsed.value : {}
      continue
    }
    if (key === 'name') current.name = String(yamlUnscalar(rawValue))
    else {
      const parsed = parseFlowValue(rawValue)
      if (parsed.error) current.parseError = current.parseError || `${key}: ${parsed.error}`
      current.keys[key] = parsed.error ? String(rawValue) : parsed.value
    }
  }
  closeCurrent(to)
  return rows
}

function plainStrings(value) {
  const out = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [key, item] of Object.entries(value)) out[String(key)] = String(item ?? '')
  return out
}

/** 行 → 服务器对象。非 mcp-client 行返回 undefined。 */
function normalizeRow(row) {
  if (!row || row.name !== MCP_CLIENT_NAME) return undefined
  const config = row.config && typeof row.config === 'object' ? row.config : {}
  const transportRaw = String(config.transport ?? '')
  const transport = transportRaw === 'streamable-http' || transportRaw === 'stdio' ? transportRaw : transportRaw
  const server = { id: row.id || '', serverName: String(config.serverName ?? ''), transport }
  if (transport === 'stdio') {
    server.command = String(config.command ?? '')
    server.args = Array.isArray(config.args) ? config.args.map((item) => String(item)) : []
    server.env = plainStrings(config.env)
    server.cwd = String(config.cwd ?? '')
  } else if (transport === 'streamable-http') {
    server.url = String(config.url ?? '')
    server.headers = plainStrings(config.headers)
  }
  server.failOnStartupError = config.failOnStartupError === true
  const timeout = Number(config.toolCallTimeoutMs)
  server.toolCallTimeoutMs = Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TOOL_CALL_TIMEOUT_MS
  server.enabled = row.keys.disabled === true || row.keys.disabled === 'true' ? false : config.enabled === false ? false : true
  if (row.parseError) server.parseError = row.parseError
  return server
}

/* ------------------------------------------------------------------ *
 * 行序列化（托管区块）
 * ------------------------------------------------------------------ */

function renderServerRow(server) {
  const id = 'mcp-hub-' + server.serverName
  const lines = []
  lines.push('    - id: ' + yamlScalar(id))
  lines.push("      name: '" + MCP_CLIENT_NAME + "'")
  lines.push('      config:')
  lines.push('        serverName: ' + yamlScalar(server.serverName))
  lines.push('        transport: ' + yamlScalar(server.transport))
  if (server.transport === 'stdio') {
    lines.push('        command: ' + yamlScalar(server.command))
    lines.push('        args: ' + renderFlowSeq(server.args))
    lines.push('        env: ' + renderFlowDict(server.env))
    lines.push('        cwd: ' + yamlScalar(server.cwd || ''))
  } else {
    lines.push('        url: ' + yamlScalar(server.url))
    lines.push('        headers: ' + renderFlowDict(server.headers))
  }
  lines.push('        failOnStartupError: ' + (server.failOnStartupError ? 'true' : 'false'))
  if (server.toolCallTimeoutMs !== DEFAULT_TOOL_CALL_TIMEOUT_MS) lines.push('        toolCallTimeoutMs: ' + server.toolCallTimeoutMs)
  if (server.enabled === false) lines.push('      disabled: true')
  return lines
}

function renderBlockBody(servers) {
  const lines = []
  lines.push(BLOCK_BEGIN_PREFIX + '（此区块由「扩展中心」维护，请勿手工编辑；每一行 = 一台 @deepseek-ai/dsh-mcp-client 服务器）')
  lines.push('- insert:')
  for (const server of servers) lines.push(...renderServerRow(server))
  lines.push(BLOCK_END_MARKER)
  return lines
}

/* ------------------------------------------------------------------ *
 * 配置校验（写文件之前；失败即 400，绝不落盘）
 * ------------------------------------------------------------------ */

function validateServerInput(input, { existingNames }) {
  const problems = []
  const server = {}
  const name = String(input.serverName ?? input.name ?? '').trim()
  if (!SERVER_NAME_PATTERN.test(name)) problems.push(`serverName 必须匹配 [A-Za-z0-9_-]{1,32}，收到「${name.slice(0, 40)}」`)
  else if (existingNames.has(name)) problems.push(`serverName「${name}」已存在（同名服务器必须先移除，或改用其它名称）`)
  server.serverName = name

  const transport = input.transport === 'stdio' || input.transport === 'streamable-http' ? input.transport : input.command ? 'stdio' : input.url ? 'streamable-http' : ''
  if (transport !== 'stdio' && transport !== 'streamable-http') problems.push('transport 必须是 stdio 或 streamable-http（或提供 command / url 让插件推断）')
  server.transport = transport || 'stdio'

  if (server.transport === 'stdio') {
    const command = String(input.command ?? '').trim()
    if (!command) problems.push('stdio 必须提供 command')
    else if (hasControl(command)) problems.push('command 含控制字符')
    else {
      const isAbsolute = /^([A-Za-z]:[\\/]|\\\\|\/)/.test(command)
      if (!isAbsolute) {
        if (/\s/.test(command)) problems.push('command 必须是单个词（无空格）或绝对路径，收到「' + command + '」')
        else if (/[\\/]/.test(command)) problems.push('command 不允许相对路径：请写绝对路径，或直接写可在 PATH 中找到的命令名')
      }
    }
    server.command = command

    const args = Array.isArray(input.args) ? input.args : typeof input.args === 'string' ? splitLines(input.args) : []
    server.args = args.map((item) => String(item ?? ''))
    server.args.forEach((item, index) => {
      if (hasControl(item)) problems.push(`args[${index}] 含控制字符`)
    })

    const env = typeof input.env === 'string' ? parseKeyValueLines(input.env, '=') : input.env && typeof input.env === 'object' ? input.env : {}
    server.env = {}
    for (const [key, value] of Object.entries(env || {})) {
      if (!/^[A-Za-z_][\w.-]*$/.test(key)) problems.push(`env 的键不合法：「${String(key).slice(0, 40)}」`)
      if (hasControl(key) || hasControl(value)) problems.push(`env[${key}] 含控制字符`)
      server.env[key] = String(value ?? '')
    }

    server.cwd = String(input.cwd ?? '').trim()
    if (server.cwd && hasControl(server.cwd)) problems.push('cwd 含控制字符')
  } else {
    const url = String(input.url ?? '').trim()
    if (!url) problems.push('streamable-http 必须提供 url')
    else if (hasControl(url)) problems.push('url 含控制字符')
    else {
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') problems.push('url 必须是 http(s)（收到 ' + parsed.protocol + '）')
      } catch {
        problems.push('url 不是合法 URL：「' + url.slice(0, 80) + '」')
      }
    }
    server.url = url

    const headers = typeof input.headers === 'string' ? parseKeyValueLines(input.headers, ':') : input.headers && typeof input.headers === 'object' ? input.headers : {}
    server.headers = {}
    for (const [key, value] of Object.entries(headers || {})) {
      if (!/^[\w!#$%&'*+.^`|~-]+$/.test(key)) problems.push(`headers 的键不是合法 header 名：「${String(key).slice(0, 40)}」`)
      if (hasControl(key) || hasControl(value)) problems.push(`headers[${key}] 含控制字符`)
      server.headers[key] = String(value ?? '')
    }
  }

  server.failOnStartupError = input.failOnStartupError === true
  const timeout = Number(input.toolCallTimeoutMs)
  server.toolCallTimeoutMs = Number.isFinite(timeout) && timeout > 0 && timeout <= 3600000 ? Math.round(timeout) : DEFAULT_TOOL_CALL_TIMEOUT_MS
  server.enabled = input.enabled === false ? false : true

  // 明文凭据形状提示（不阻止写入；${ENV} 引用更安全）。
  const warnings = []
  for (const [key, value] of Object.entries({ ...server.env, ...server.headers })) {
    if (typeof value === 'string' && (/^(sk-|ghp_|gho_|xoxb-|Bearer\s)/i.test(value) || (value.length >= 32 && /^[\w-]{20,}$/.test(value) && /\d/.test(value) && /[A-Z]/.test(value)))) {
      warnings.push(`${key} 的值像是明文凭据；建议改成 $\{ENV_VAR\} 引用（本文件以 0600 权限落盘，但补丁文件可能被同步或备份）`)
    }
  }
  return { server, problems, warnings }
}

function splitLines(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

function parseKeyValueLines(text, separator) {
  const out = {}
  for (const line of splitLines(text)) {
    const at = line.indexOf(separator)
    if (at <= 0) continue
    const key = line.slice(0, at).trim()
    const value = line.slice(at + separator.length).trim()
    if (key) out[key] = value
  }
  return out
}

/** PATH 可达性校验：绝对路径查存在；命令名尝试宿主 subprocess 解析（尽力而为）。 */
async function checkCommandReachable(server, subprocess) {
  if (!server || server.transport !== 'stdio' || !server.command) return undefined
  if (/^([A-Za-z]:[\\/]|\\\\|\/)/.test(server.command)) {
    try {
      await fsp.access(server.command)
      return undefined
    } catch {
      return `command 是绝对路径但文件不存在：${server.command}`
    }
  }
  const resolver = subprocess && typeof subprocess.resolveExecutable === 'function' ? subprocess : undefined
  if (!resolver) return undefined // 无法校验时交由官方 client 启动时报错
  try {
    await resolver.resolveExecutable(server.command)
    return undefined
  } catch {
    return `在 PATH 中找不到命令「${server.command}」`
  }
}

/* ------------------------------------------------------------------ *
 * 工具表状态层：ctx.tools.schemas() 按 mcp__<server>__ 前缀过滤
 * ------------------------------------------------------------------ */

function collectLiveTools(ctx) {
  const byServer = new Map()
  let schemas = []
  try {
    schemas = ctx.tools && typeof ctx.tools.schemas === 'function' ? ctx.tools.schemas() : []
  } catch {
    schemas = []
  }
  for (const schema of schemas) {
    const name = schema && typeof schema.name === 'string' ? schema.name : ''
    if (!name.startsWith('mcp__')) continue
    const rest = name.slice(5)
    const at = rest.indexOf('__')
    if (at <= 0) continue
    const serverName = rest.slice(0, at)
    const bucket = byServer.get(serverName) || []
    bucket.push({
      name,
      rawName: rest.slice(at + 2),
      description: typeof schema.description === 'string' ? schema.description : '',
    })
    byServer.set(serverName, bucket)
  }
  return byServer
}

async function readToolCache() {
  try {
    const data = JSON.parse(await fsp.readFile(path.join(hubRoot(), 'mcp-tools-cache.json'), 'utf8'))
    return data && data.servers && typeof data.servers === 'object' ? data.servers : {}
  } catch {
    return {}
  }
}

async function writeToolCache(servers) {
  try {
    await fsp.mkdir(hubRoot(), { recursive: true })
    const file = path.join(hubRoot(), 'mcp-tools-cache.json')
    const tmp = file + '.tmp-' + Date.now()
    await fsp.writeFile(tmp, JSON.stringify({ savedAt: new Date().toISOString(), servers }, null, 2), { encoding: 'utf8', mode: 0o600 })
    await fsp.rename(tmp, file)
  } catch {
    /* 缓存失败不影响主流程 */
  }
}

/* ------------------------------------------------------------------ *
 * 一次性探针：initialize + tools/list（探完即弃，不注册任何工具）
 * ------------------------------------------------------------------ */

const PROBE_PROTOCOL_VERSION = '2025-06-18'

function jsonRpc(id, method, params) {
  return JSON.stringify({ jsonrpc: '2.0', id, method, params })
}

function tryParseJson(text) {
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

function probeResultFromTools(result, started, server) {
  const tools = Array.isArray(result && result.tools) ? result.tools : []
  return {
    ok: true,
    latencyMs: Date.now() - started,
    toolCount: tools.length,
    tools: tools.map((tool) => String(tool && tool.name)).filter(Boolean).slice(0, 80),
  }
}

async function probeStdio(server, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now()
    const secrets = secretValuesOf(server)
    let child
    let stdoutText = ''
    let stderrText = ''
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        if (child && child.exitCode === null && child.pid) child.kill()
      } catch {
        /* 已退出 */
      }
      resolve(result)
    }
    const timer = setTimeout(() => {
      finish({
        ok: false,
        latencyMs: Date.now() - started,
        error: '探针超时（' + Math.round(timeoutMs / 1000) + 's）：' + (stderrText.trim() ? redact(stderrText.trim().split('\n').slice(-2).join('\n').slice(0, 300), secrets) : '服务器没有在时限内完成 initialize + tools/list'),
      })
    }, timeoutMs)
    try {
      child = spawn(server.command, server.args || [], {
        cwd: server.cwd || undefined,
        env: { ...scrubbedParentEnv(), ...server.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      finish({ ok: false, latencyMs: Date.now() - started, error: '无法启动 stdio 子进程：' + redact(error.message, secrets) })
      return
    }
    child.on('error', (error) => finish({ ok: false, latencyMs: Date.now() - started, error: '无法启动 stdio 子进程：' + redact(error.message, secrets) }))
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdoutText += chunk
      const lines = stdoutText.split('\n')
      stdoutText = lines.pop() || ''
      for (const line of lines) {
        const parsed = tryParseJson(line)
        if (!parsed || parsed.id !== 2) continue
        if (parsed.error) {
          finish({ ok: false, latencyMs: Date.now() - started, error: 'tools/list 返回错误：' + redact(JSON.stringify(parsed.error).slice(0, 300), secrets) })
          return
        }
        finish(probeResultFromTools(parsed.result, started, server))
        return
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      stderrText += chunk
      if (stderrText.length > 8000) stderrText = stderrText.slice(-8000)
    })
    child.on('exit', () => {
      const message = stderrText.trim().split('\n').slice(-3).join('\n')
      finish({ ok: false, latencyMs: Date.now() - started, error: 'stdio 子进程提前退出：' + (message ? redact(message.slice(0, 400), secrets) : '（无 stderr 输出）') })
    })
    try {
      child.stdin.write(jsonRpc(1, 'initialize', {
        protocolVersion: PROBE_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'mcp-skill-hub-probe', version: '1.0.0' },
      }) + '\n')
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      child.stdin.write(jsonRpc(2, 'tools/list', {}) + '\n')
      child.stdin.end()
    } catch (error) {
      finish({ ok: false, latencyMs: Date.now() - started, error: '写 stdin 失败：' + redact(error.message, secrets) })
    }
  })
}

async function parseRpcResponse(response, id) {
  const contentType = String(response.headers.get('content-type') || '')
  const text = await response.text()
  if (contentType.includes('text/event-stream')) {
    for (const line of text.split('\n')) {
      if (!line.startsWith('data:')) continue
      const parsed = tryParseJson(line.slice(5).trim())
      if (parsed && parsed.id === id) return parsed
    }
    return undefined
  }
  const parsed = tryParseJson(text)
  return parsed && parsed.id === id ? parsed : parsed
}

async function probeHttp(server, timeoutMs) {
  const started = Date.now()
  const secrets = secretValuesOf(server)
  const finish = (result) => ({ ...result, latencyMs: Date.now() - started })
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(server.headers || {}) }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const initResponse = await fetch(server.url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: jsonRpc(1, 'initialize', {
        protocolVersion: PROBE_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'mcp-skill-hub-probe', version: '1.0.0' },
      }),
    })
    if (!initResponse.ok) return finish({ ok: false, error: `initialize HTTP ${initResponse.status} ${initResponse.statusText}` })
    const session = initResponse.headers.get('mcp-session-id') || ''
    const initPayload = await parseRpcResponse(initResponse, 1)
    if (initPayload && initPayload.error) return finish({ ok: false, error: 'initialize 返回错误：' + redact(JSON.stringify(initPayload.error).slice(0, 300), secrets) })
    const sessionHeaders = session ? { ...headers, 'mcp-session-id': session } : headers
    await fetch(server.url, { method: 'POST', headers: sessionHeaders, signal: controller.signal, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }).catch(() => undefined)
    const listResponse = await fetch(server.url, { method: 'POST', headers: sessionHeaders, signal: controller.signal, body: jsonRpc(2, 'tools/list', {}) })
    if (!listResponse.ok) return finish({ ok: false, error: `tools/list HTTP ${listResponse.status} ${listResponse.statusText}` })
    const payload = await parseRpcResponse(listResponse, 2)
    if (payload && payload.error) return finish({ ok: false, error: 'tools/list 返回错误：' + redact(JSON.stringify(payload.error).slice(0, 300), secrets) })
    return finish(probeResultFromTools(payload && payload.result, started, server))
  } catch (error) {
    const reason = controller.signal.aborted ? '探针超时（' + Math.round(timeoutMs / 1000) + 's）' : redact(String((error && error.message) || error), secrets)
    return finish({ ok: false, error: reason })
  } finally {
    clearTimeout(timer)
  }
}

/* ------------------------------------------------------------------ *
 * 工厂：ctx.tools 用于状态层；ctx.get('subprocess') 用于命令可达性校验
 * ------------------------------------------------------------------ */

export function createMcpApi(ctx, rowConfig) {
  const cfg = rowConfig && typeof rowConfig === 'object' ? rowConfig : {}
  const mcpCfg = cfg.mcp && typeof cfg.mcp === 'object' ? cfg.mcp : cfg
  const probeTimeout = Math.min(Math.max(Number(mcpCfg.probeTimeoutMs) || 12000, 2000), 60000)
  const connectGraceMs = Number.isFinite(Number(mcpCfg.connectGraceMs)) ? Math.min(Math.max(Number(mcpCfg.connectGraceMs), 0), 60000) : CONNECT_GRACE_MS

  const subprocess = (() => {
    try {
      return ctx && typeof ctx.get === 'function' ? ctx.get('subprocess') : undefined
    } catch {
      return undefined
    }
  })()

  class McpError extends Error {
    constructor(message, status) {
      super(message)
      this.name = 'McpError'
      this.status = status || 400
    }
  }
  const fail = (message, status) => {
    throw new McpError(message, status)
  }

  // 串行化所有写操作：读-改-写全程持锁，避免并发交错撕碎补丁文件。
  let writeLock = Promise.resolve()
  function withLock(job) {
    const next = writeLock.then(job, job)
    writeLock = next.catch(() => {})
    return next
  }

  /** 本次进程生命周期内的内存态：刚写入的服务器、成功的工具快照。 */
  const recentWrites = {}
  const liveCache = {}

  /* ---------------- 文件读写 ---------------- */

  async function readPatchFile() {
    try {
      return await fsp.readFile(patchFileOf(), 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return ''
      throw error
    }
  }

  /**
   * 读出文件全貌：托管区块行、遗留区块行、区块外的 mcp-client 行（都带
   * 行号 span），供视图与手术共用。
   */
  function survey(text) {
    const lines = String(text ?? '').split('\n')
    const managedSpan = locateSpan(lines, BLOCK_BEGIN_PREFIX, BLOCK_END_MARKER)
    const managedRows = managedSpan && managedSpan.end >= 0 ? parseRowsFromLines(lines, managedSpan.begin + 1, managedSpan.end - 1) : []
    const legacySpan = locateSpan(lines, LEGACY_BEGIN_PREFIX, LEGACY_END_MARKER)
    const legacyRows = legacySpan && legacySpan.end >= 0 ? parseRowsFromLines(lines, legacySpan.begin + 1, legacySpan.end - 1) : []

    const inSpan = (index, span) => span && span.end >= 0 && index >= span.begin && index <= span.end
    const external = []
    for (let i = 0; i < lines.length; i += 1) {
      if (inSpan(i, managedSpan) || inSpan(i, legacySpan)) continue
      const match = String(lines[i]).match(/^(\s*)-\s+id\s*:\s*(.*)$/)
      if (!match) continue
      const rowIndent = match[1].length
      // 未来 2 行内出现 name: @deepseek-ai/dsh-mcp-client 才算 mcp-client 行。
      let nameAt = -1
      for (let k = i + 1; k <= Math.min(i + 2, lines.length - 1); k += 1) {
        const nameMatch = String(lines[k]).match(/^\s*name\s*:\s*(.*)$/)
        if (nameMatch && String(yamlUnscalar(nameMatch[1])) === MCP_CLIENT_NAME) {
          nameAt = k
          break
        }
        if (String(lines[k]).trim() !== '') break
      }
      if (nameAt < 0) continue
      // 向后吃满这一行的嵌套键，直到出现同缩进或更低缩进的下一行。
      let end = nameAt
      for (let k = nameAt + 1; k < lines.length; k += 1) {
        const line = String(lines[k])
        if (line.trim() === '' || line.trimStart().startsWith('#')) {
          end = k
          continue
        }
        if (line.length - line.trimStart().length > rowIndent) {
          end = k
          continue
        }
        break
      }
      const rows = parseRowsFromLines(lines, i, end)
      const normalized = rows.length ? normalizeRow(rows[0]) : undefined
      if (normalized && !external.some((row) => row.lineFrom === normalized.lineFrom)) {
        external.push({ ...normalized, lineFrom: i, lineTo: end, external: true, legacy: false })
      }
    }
    // 遗留区块行同样展示为外部行（legacy 标记），供收编 / 移除。
    // normalizeRow 不携带行号，这里显式带上：dropSpans 手术依赖它们。
    const legacyExternal = legacyRows.map((row) => {
      const normalized = normalizeRow(row)
      return normalized ? { ...normalized, lineFrom: row.lineFrom, lineTo: row.lineTo, external: true, legacy: true } : undefined
    }).filter(Boolean)
    return { lines, managedSpan, managedRows, legacySpan, legacyRows, external: [...external, ...legacyExternal] }
  }

  /**
   * 渲染下一版文件：托管区块整体替换为 body；dropSpans 里的区间整段删除
   * （收编/移除外部行时用）；其余字节原样保留。
   */
  function renderNext(state, managedServers, dropSpans) {
    const body = renderBlockBody(managedServers)
    // 每个删除区间向下吞掉紧跟的空行，避免残留孤立空行。
    const drops = (dropSpans || [])
      .slice()
      .sort((a, b) => a.from - b.from)
      .map((span) => {
        let to = span.to
        while (to + 1 < state.lines.length && String(state.lines[to + 1]).trim() === '') to += 1
        return { from: span.from, to }
      })
    const out = []
    let i = 0
    const managedReplace = state.managedSpan && state.managedSpan.end >= 0
      ? { from: state.managedSpan.begin, to: state.managedSpan.end }
      : undefined
    const skipAt = (index) => {
      if (managedReplace && index === managedReplace.from) return managedReplace.to
      for (const span of drops) if (index === span.from) return span.to
      return undefined
    }
    while (i < state.lines.length) {
      const skipTo = skipAt(i)
      if (skipTo !== undefined) {
        if (managedReplace && i === managedReplace.from) out.push(...body)
        i = skipTo + 1
        continue
      }
      out.push(state.lines[i])
      i += 1
    }
    if (!managedReplace) {
      while (out.length && String(out[out.length - 1]).trim() === '') out.pop()
      if (out.length) out.push('')
      out.push(...body)
    }
    let text = out.join('\n')
    if (!text.endsWith('\n')) text += '\n'
    return text
  }

  async function writePatchFile(text) {
    // 写前校验：托管区块标记必须完整（防止把损坏的区块写回盘上）。
    const check = survey(text)
    if (check.managedSpan && check.managedSpan.end < 0) fail('写入前校验失败：托管区块标记不完整（已放弃写盘）', 500)
    const file = patchFileOf()
    await fsp.mkdir(path.dirname(file), { recursive: true })
    const tmp = file + '.mcp-hub-tmp-' + Date.now()
    await fsp.writeFile(tmp, text, { encoding: 'utf8', mode: 0o600 })
    await fsp.rename(tmp, file)
    await fsp.chmod(file, 0o600).catch(() => {})
  }

  /**
   * 读-改-写手术（调用方必须已持有写锁；锁在操作层拿一次，避免同链死锁）：
   * survey → mutator(托管行, 全部行) → { servers, dropSpans } → 渲染 →
   * 重解析校验（托管行集合必须与预期一致）→ 原子写。
   */
  async function mutateManaged(mutator) {
    const text = await readPatchFile()
    const state = survey(text)
    const current = state.managedRows.map(normalizeRow).filter(Boolean)
    const outcome = await mutator(current, state)
    const servers = outcome.servers
    for (const server of servers) server.managed = true
    const nextText = renderNext(state, servers, outcome.dropSpans)
    const recheck = survey(nextText)
    const reRows = recheck.managedRows.map(normalizeRow).filter(Boolean)
    if (reRows.length !== servers.length || reRows.some((row, index) => row.serverName !== servers[index].serverName)) {
      if (process.env.MCP_HUB_DEBUG) {
        console.error('[mcp-hub debug] nextText:', JSON.stringify(nextText.slice(0, 1200)))
        console.error('[mcp-hub debug] recheck span:', JSON.stringify(recheck.managedSpan))
      }
      fail(
        '写入前校验失败：重解析托管区块与预期不一致（已放弃写盘）' +
          '（预期=' + servers.map((server) => server.serverName).join(',') + '，实得=' + reRows.map((row) => row.serverName).join(',') + '）',
        500,
      )
    }
    await writePatchFile(nextText)

    // 状态侧即时收口：被移除/停用的服务器不再展示 live 工具。
    const liveNames = new Set(servers.filter((server) => server.enabled !== false).map((server) => server.serverName))
    for (const name of Object.keys(liveCache)) if (!liveNames.has(name)) delete liveCache[name]
    return { servers, notices: outcome.notices || [], externalLeft: recheck.external }
  }

  function existingNamesOf(state) {
    const names = new Set()
    for (const row of state.managedRows) {
      const server = normalizeRow(row)
      if (server && server.serverName) names.add(server.serverName)
    }
    for (const row of state.external) if (row.serverName) names.add(row.serverName)
    return names
  }

  function findExternal(state, key) {
    return state.external.find((row) => row.serverName === key)
  }

  /* ---------------- 视图 ---------------- */

  function serverCard(server, liveByServer, toolCache, now) {
    const live = liveByServer.get(server.serverName)
    const cached = toolCache[server.serverName]
    let status = 'unknown'
    let statusNote = ''
    let tools = []
    let toolsSource = 'cache'
    let toolsAt = 0
    if (server.enabled === false) {
      status = 'disabled'
      statusNote = '已停用（行级 disabled: true，配置原样保留；模型不可见）'
      tools = cached ? cached.tools : []
      toolsAt = cached ? cached.at : 0
    } else if (live && live.length) {
      status = 'connected'
      statusNote = '依据宿主实时工具表'
      tools = live
      toolsSource = 'live'
      toolsAt = now
      liveCache[server.serverName] = { tools: live.map((tool) => ({ name: tool.name, description: tool.description })), at: now }
    } else if (recentWrites[server.serverName] && now - recentWrites[server.serverName] < connectGraceMs) {
      status = 'loading'
      statusNote = '刚写入/启用，等待 loader HMR 挂载（几秒后刷新）…'
      tools = cached ? cached.tools : []
      toolsAt = cached ? cached.at : 0
    } else {
      status = 'failed'
      statusNote = '宿主工具表里没有观察到 mcp__' + server.serverName + '__* 工具（服务器可能启动失败；用「测试」探针验证）'
      tools = cached ? cached.tools : []
      toolsAt = cached ? cached.at : 0
    }
    return {
      id: server.id || 'mcp-hub-' + server.serverName,
      serverName: server.serverName,
      transport: server.transport,
      command: server.command || '',
      args: server.args || [],
      env: server.env || {},
      cwd: server.cwd || '',
      url: server.url || '',
      headers: server.headers || {},
      failOnStartupError: server.failOnStartupError === true,
      toolCallTimeoutMs: server.toolCallTimeoutMs,
      enabled: server.enabled !== false,
      managed: server.managed === true,
      external: server.external === true,
      legacy: server.legacy === true,
      lineFrom: server.lineFrom,
      lineTo: server.lineTo,
      parseError: server.parseError || '',
      status,
      statusNote,
      toolCount: tools.length,
      tools: tools.map((tool) => ({ name: tool.name, description: tool.description || '' })),
      toolsSource,
      toolsAt,
      toolsCached: toolsSource === 'cache',
    }
  }

  async function buildView() {
    const text = await readPatchFile()
    const state = survey(text)
    const liveByServer = collectLiveTools(ctx)
    const toolCache = { ...(await readToolCache()), ...liveCache }
    const now = Date.now()
    const managed = state.managedRows.map(normalizeRow).filter(Boolean)
    const cards = managed.map((server) => serverCard({ ...server, managed: true }, liveByServer, toolCache, now))
    const externalCards = state.external
      .filter((row) => !managed.some((server) => server.serverName === row.serverName))
      .map((row) => serverCard(row, liveByServer, toolCache, now))
    if (Object.keys(liveCache).length) await writeToolCache({ ...toolCache, ...liveCache })
    return {
      generatedAt: new Date().toISOString(),
      patchFile: patchFileOf(),
      servers: cards,
      external: externalCards,
      counts: {
        managed: cards.length,
        external: externalCards.length,
        connected: cards.filter((card) => card.status === 'connected').length,
        enabled: cards.filter((card) => card.enabled).length,
        tools: cards.reduce((sum, card) => sum + (card.status === 'connected' ? card.toolCount : 0), 0),
      },
    }
  }

  /* ---------------- 操作 ---------------- */

  const ops = {
    async mcpServersView() {
      return await buildView()
    },

    async mcpServerTools({ name } = {}) {
      const key = String(name || '').trim()
      if (!key) fail('缺少 name')
      const view = await buildView()
      const card = view.servers.find((server) => server.serverName === key) || view.external.find((server) => server.serverName === key)
      if (!card) fail(`找不到服务器「${key}」；请先刷新列表`)
      const live = collectLiveTools(ctx).get(key)
      if (live && live.length && card.enabled) {
        return { serverName: key, source: 'live', tools: live.map((tool) => ({ name: tool.name, description: tool.description })), cached: false, note: '来自宿主实时工具表（ctx.tools.schemas 按 mcp__ 前缀过滤）' }
      }
      const cached = await readToolCache()
      const entry = cached[key]
      if (entry) return { serverName: key, source: 'cache', tools: entry.tools, cached: true, cachedAt: entry.at, note: '缓存快照，非实时（服务器当前未连接或已停用）' }
      return { serverName: key, source: 'none', tools: [], cached: false, note: '没有实时工具，也没有历史缓存' }
    },

    async mcpServerCreate(input = {}) {
      const server = input.server && typeof input.server === 'object' ? input.server : input
      return withLock(async () => {
        const text = await readPatchFile()
        const state = survey(text)
        const checked = validateServerInput(server, { existingNames: existingNamesOf(state) })
        if (checked.problems.length) fail(checked.problems.join('；'), 400)
        const unreachable = await checkCommandReachable(checked.server, subprocess)
        if (unreachable) fail(unreachable, 400)
        const result = await mutateManaged((servers) => ({ servers: [...servers, { ...checked.server, enabled: true }] }))
        recentWrites[checked.server.serverName] = Date.now()
        return {
          created: checked.server.serverName,
          notices: [...(result.notices || []), ...checked.warnings.map((warning) => '提示：' + warning)],
          view: await buildView(),
        }
      })
    },

    async mcpServersImport({ json, overwrite } = {}) {
      let parsed
      try {
        parsed = JSON.parse(String(json ?? ''))
      } catch (error) {
        fail('JSON 解析失败：' + (error && error.message ? error.message : String(error)), 400)
      }
      let map
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (parsed.mcpServers && typeof parsed.mcpServers === 'object') map = parsed.mcpServers
        else if (parsed.servers && typeof parsed.servers === 'object') map = parsed.servers
        else if (parsed.serverName || parsed.command || parsed.url) map = { [String(parsed.serverName || 'imported')]: parsed }
        else if (Object.values(parsed).some((item) => item && typeof item === 'object' && (item.command || item.url))) map = parsed
      }
      if (!map || typeof map !== 'object') {
        fail('没有识别出 mcpServers 形状：需要 { "mcpServers": { 名: 配置 } }、{ "servers": … }、单个 server 对象，或裸 名→配置 映射', 400)
      }
      return withLock(async () => {
        const text = await readPatchFile()
        const state = survey(text)
        const results = []
        const toInsert = []
        for (const [name, raw] of Object.entries(map)) {
          const entry = raw && typeof raw === 'object' ? raw : {}
          const input = { ...entry, serverName: entry.serverName || entry.name || name }
          const names = existingNamesOf(state)
          for (const pending of toInsert) names.add(pending.serverName)
          // overwrite 模式下允许覆盖同名托管行：校验时排除该名字自身。
          const namesForCheck = overwrite ? new Set([...names].filter((existing) => existing !== input.serverName)) : names
          const checked = validateServerInput(input, { existingNames: namesForCheck })
          if (checked.problems.length) {
            results.push({ name, ok: false, error: checked.problems.join('；') })
            continue
          }
          const duplicate = existingNamesOf(state).has(checked.server.serverName)
          if (duplicate && !overwrite) {
            results.push({ name: checked.server.serverName, ok: false, error: '同名服务器已存在；勾选「已存在则覆盖」可替换托管行' })
            continue
          }
          toInsert.push(checked.server)
          results.push({ name: checked.server.serverName, ok: true, warnings: checked.warnings })
        }
        if (!toInsert.length) return { created: [], results, notices: ['没有可写入的条目'], view: await buildView() }
        const result = await mutateManaged((servers) => ({
          servers: [...servers.filter((server) => !toInsert.some((item) => item.serverName === server.serverName)), ...toInsert],
        }))
        for (const server of toInsert) recentWrites[server.serverName] = Date.now()
        return { created: toInsert.map((server) => server.serverName), results, notices: result.notices || [], view: await buildView() }
      })
    },

    async mcpServerUpdate({ name, server } = {}) {
      const key = String(name || '').trim()
      if (!key) fail('缺少 name')
      if (!server || typeof server !== 'object') fail('缺少 server 配置')
      return withLock(async () => {
        const text = await readPatchFile()
        const state = survey(text)
        const current = state.managedRows.map(normalizeRow).find((row) => row.serverName === key)
        if (!current) fail(`托管列表里找不到服务器「${key}」（外部遗留行请先「收编」再编辑）`, 404)
        const names = existingNamesOf(state)
        names.delete(key)
        const input = { ...server, serverName: String(server.serverName || key) }
        const checked = validateServerInput(input, { existingNames: names })
        if (checked.problems.length) fail(checked.problems.join('；'), 400)
        const unreachable = await checkCommandReachable(checked.server, subprocess)
        if (unreachable) fail(unreachable, 400)
        const keepDisabled = current.enabled === false && server.enabled === undefined
        const insert = { ...checked.server, enabled: keepDisabled ? false : checked.server.enabled }
        const result = await mutateManaged((rows) => ({ servers: rows.map((row) => (row.serverName === key ? insert : row)) }))
        if (checked.server.serverName !== key) {
          delete recentWrites[key]
          delete liveCache[key]
        }
        recentWrites[checked.server.serverName] = Date.now()
        return {
          updated: key,
          renamedTo: checked.server.serverName !== key ? checked.server.serverName : undefined,
          notices: [...(result.notices || []), ...checked.warnings.map((warning) => '提示：' + warning)],
          view: await buildView(),
        }
      })
    },

    async mcpServerSetDisabled({ name, disabled } = {}) {
      const key = String(name || '').trim()
      const wantDisabled = disabled !== false
      if (!key) fail('缺少 name')
      return withLock(async () => {
        const text = await readPatchFile()
        const state = survey(text)
        const current = state.managedRows.map(normalizeRow).find((row) => row.serverName === key)
        if (!current) fail(`托管列表里找不到服务器「${key}」`, 404)
        if (current.enabled === false && wantDisabled) fail(`服务器「${key}」已经停用`, 409)
        if (current.enabled !== false && !wantDisabled) fail(`服务器「${key}」已经启用`, 409)
        const result = await mutateManaged((rows) => ({ servers: rows.map((row) => (row.serverName === key ? { ...row, enabled: !wantDisabled } : row)) }))
        if (wantDisabled) delete liveCache[key]
        else recentWrites[key] = Date.now()
        return { serverName: key, enabled: !wantDisabled, notices: result.notices || [], view: await buildView() }
      })
    },

    async mcpServerRemove({ name } = {}) {
      const key = String(name || '').trim()
      if (!key) fail('缺少 name')
      return withLock(async () => {
        const text = await readPatchFile()
        const state = survey(text)
        const managed = state.managedRows.map(normalizeRow).find((row) => row.serverName === key)
        const external = findExternal(state, key)
        if (!managed && !external) fail(`找不到服务器「${key}」；可能已被移除，请刷新列表`, 404)
        if (managed) {
          await mutateManaged((servers) => ({ servers: servers.filter((row) => row.serverName !== key) }))
        } else {
          // 外部行（含早期遗留区块的行）：直接删掉它的行区间。
          await mutateManaged((servers, fullState) => {
            const target = findExternal(fullState, key)
            if (!target) return { servers, dropSpans: [] }
            return { servers, dropSpans: [{ from: target.lineFrom, to: target.lineTo }] }
          })
        }
        delete recentWrites[key]
        delete liveCache[key]
        return {
          removed: key,
          gone: true,
          notices: [`已删除 ${managed ? '托管' : '外部'}行；loader HMR 会卸载对应实例并注销全部 mcp__${key}__* 工具`],
          view: await buildView(),
        }
      })
    },

    async mcpServerAdopt({ name } = {}) {
      const key = String(name || '').trim()
      if (!key) fail('缺少 name')
      return withLock(async () => {
        const text = await readPatchFile()
        const state = survey(text)
        const external = findExternal(state, key)
        if (!external) fail(`区块外找不到服务器「${key}」；请刷新列表`, 404)
        const result = await mutateManaged((rows, fullState) => {
          if (rows.some((row) => row.serverName === key)) fail(`托管区块里已有「${key}」，无需收编`, 409)
          const target = findExternal(fullState, key)
          if (!target) return { servers: rows, dropSpans: [] }
          const drops = [{ from: target.lineFrom, to: target.lineTo }]
          // 目标行来自早期遗留区块时，整个区块骨架一起删（它只剩空壳）。
          if (target.legacy && fullState.legacySpan && fullState.legacySpan.end >= 0) {
            drops.push({ from: fullState.legacySpan.begin, to: fullState.legacySpan.end })
          }
          return { servers: [...rows, { ...target, enabled: target.enabled !== false }], dropSpans: drops }
        })
        recentWrites[key] = Date.now()
        return { adopted: key, notices: [...(result.notices || []), `已把「${key}」收编进托管区块（原位置的行已删除）`], view: await buildView() }
      })
    },

    async mcpServerTest({ name, timeoutMs } = {}) {
      const key = String(name || '').trim()
      if (!key) fail('缺少 name')
      const text = await readPatchFile()
      const state = survey(text)
      const managed = state.managedRows.map(normalizeRow).find((row) => row.serverName === key)
      const external = findExternal(state, key)
      const server = managed || external
      if (!server) fail(`找不到服务器「${key}」`, 404)
      if (server.enabled === false) fail(`服务器「${key}」已停用；启用后再测试`, 409)
      if (server.transport !== 'stdio' && server.transport !== 'streamable-http') fail(`服务器「${key}」的 transport 无法识别：${server.transport}`)
      const limit = Math.min(Math.max(Number(timeoutMs) || probeTimeout, 2000), 60000)
      const result = server.transport === 'stdio' ? await probeStdio(server, limit) : await probeHttp(server, limit)
      if (result.ok && result.tools && result.tools.length) {
        liveCache[key] = { tools: result.tools.map((tool) => ({ name: tool, description: '' })), at: Date.now() }
        await writeToolCache({ ...(await readToolCache()), ...liveCache })
      }
      return {
        serverName: key,
        transport: server.transport,
        ...result,
        note: '独立探针（initialize + tools/list），探完即弃：不注册工具、不影响官方 client 的连接生命周期',
      }
    },

    async mcpHelp() {
      return {
        endpoints: {
          'GET /mcp/servers': '卡片列表（托管 + 外部遗留行；状态依据宿主实时工具表）',
          'GET /mcp/tools?name=': '某服务器的可用功能列表（实时优先，未连接回缓存并标注非实时）',
          'POST /mcp/create': '创建（body.server 或平铺字段）',
          'POST /mcp/import': 'mcpServers JSON 批量导入（body.json + overwrite）',
          'POST /mcp/update': '编辑托管服务器（body.name + body.server）',
          'POST /mcp/enable': '启用（移除行级 disabled）',
          'POST /mcp/disable': '停用（写入行级 disabled: true，配置保留）',
          'POST /mcp/remove': '移除（删除整条 insert 行 / 外部行，破坏性）',
          'POST /mcp/adopt': '把外部遗留行收编进托管区块（原位删除 + 并入）',
          'POST /mcp/test': '一次性探针（initialize + tools/list），不影响官方 client 连接',
        },
        invariants: [
          '单一事实来源：profile cordis.patch.yml 托管区块内的 @deepseek-ai/dsh-mcp-client insert 行',
          '停用 = 行级 disabled: true（配置原样保留）；移除 = 删除整条 insert 行',
          '工具列表来自宿主 ctx.tools.schemas() 的 mcp__<server>__ 前缀过滤，不对远端发起 tools/list',
          '写盘只重写托管区块标记之间的区间 + 显式声明的删除区间，其余字节原样保留；0600 原子写入，写前整份校验',
        ],
      }
    },
  }

  return { ops, patchFile: patchFileOf, surveyNow: async () => survey(await readPatchFile()) }
}
