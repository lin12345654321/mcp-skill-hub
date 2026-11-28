import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Static consistency check for the Client half: referenced components exist. */
const here = path.dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

const used = new Set()
for (const match of source.matchAll(/h\(([A-Z][A-Za-z0-9]*),/g)) used.add(match[1])
const defined = new Set([...source.matchAll(/function ([A-Z][A-Za-z0-9]*)\(/g)].map((m) => m[1]))
const missing = [...used].filter((name) => !defined.has(name)).sort()

/**
 * Every component that calls t('key') must obtain `t` locally. A missing
 * declaration is not caught by any test that only mounts the parent, and in the
 * browser it throws ReferenceError at render time, blanking the whole settings
 * section (this actually happened in McpDisableConfirm).
 */
const lines = source.split('\n')
const undeclared = []
for (let i = 0; i < lines.length; i += 1) {
  const head = lines[i].match(/^\s*function ([A-Z][A-Za-z0-9]*)\s*\(\s*\w*\s*\)\s*\{/)
  if (!head) continue
  let depth = 0
  let end = i
  for (let j = i; j < lines.length; j += 1) {
    for (const ch of lines[j]) {
      if (ch === '{') depth += 1
      else if (ch === '}') depth -= 1
    }
    if (depth === 0 && j > i) { end = j; break }
  }
  const body = lines.slice(i, end + 1).join('\n')
  if (!/(^|[^A-Za-z0-9_$.])t\(/.test(body)) continue
  const declares =
    /const\s+t\s*=\s*props\.t\b/.test(body) ||
    /const\s*\{[^}]*\bt\b[^}]*\}\s*=\s*props\b/.test(body)
  if (!declares) undeclared.push(`${head[1]} (第 ${i + 1} 行)`)
}

console.log('components used (' + used.size + '): ' + [...used].sort().join(', '))
console.log('MISSING: ' + JSON.stringify(missing))
if (undeclared.length) console.log('PROBLEM: 组件使用 t(...) 但没有声明 t: ' + undeclared.join(', '))
if (missing.length || undeclared.length) process.exitCode = 1
