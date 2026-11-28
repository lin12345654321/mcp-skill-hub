import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Locale audit: every t('key') used in the page must exist in zh and en. */
const here = path.dirname(fileURLToPath(import.meta.url))
const raw = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

/**
 * Only real translator calls count. A bare `t('…')` also appears inside other
 * identifiers (`createElement('input')`) and inside prose comments, so:
 *  - comments are dropped first (string literals never span a line here);
 *  - the call name must be a whole identifier, not the tail of a longer one.
 */
const source = raw
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^[ \t]*\/\/.*$/gm, '')
  .replace(/([^:])\/\/[^\n]*$/gm, '$1')

const keys = new Set([...source.matchAll(/(?<![A-Za-z0-9_$.])t\('([A-Za-z0-9_]+)'\)/g)].map((m) => m[1]))
const withVars = new Set([...source.matchAll(/(?<![A-Za-z0-9_$.])t\('([A-Za-z0-9_]+)', \{/g)].map((m) => m[1]))

const zhStart = source.indexOf('const ZH = {')
const enStart = source.indexOf('const EN = {')
const enEnd = source.indexOf('/* ---')
const zh = source.slice(zhStart, enStart)
const en = source.slice(enStart, enEnd)

const missingZh = [...keys].filter((key) => !zh.includes(key + ':')).sort()
const missingEn = [...keys].filter((key) => !en.includes(key + ':')).sort()

console.log('keys used: ' + keys.size)
console.log('MISSING ZH: ' + JSON.stringify(missingZh))
console.log('MISSING EN: ' + JSON.stringify(missingEn))
console.log('keys with {vars}: ' + JSON.stringify([...withVars]))

for (const key of withVars) {
  const zhLine = zh.split('\n').find((line) => line.trimStart().startsWith(key + ':')) || ''
  const enLine = en.split('\n').find((line) => line.trimStart().startsWith(key + ':')) || ''
  if (!zhLine.includes('{') || !enLine.includes('{')) console.log('WARN placeholder missing for ' + key)
}

/** The bound translator resolves keys; {name} expansion is our own wrapper. */
const bindStyle = source.includes("typeof ctx.locale.bind === 'function'")
console.log('translator binds locale: ' + bindStyle)

/** Every key used with vars must carry the placeholder in both languages. */
let placeholderProblems = 0
for (const key of withVars) {
  const zhLine = zh.split('\n').find((line) => line.trimStart().startsWith(key + ':')) || ''
  const enLine = en.split('\n').find((line) => line.trimStart().startsWith(key + ':')) || ''
  const used = [...source.matchAll(new RegExp("t\\('" + key + "', \\{ ([A-Za-z0-9_]+):", 'g'))].map((m) => m[1])
  for (const [language, line] of [['zh', zhLine], ['en', enLine]]) {
    for (const name of used) {
      if (!line.includes('{' + name + '}')) {
        console.log('PLACEHOLDER MISSING in ' + language + ': ' + key + ' {' + name + '}')
        placeholderProblems += 1
      }
    }
  }
}
if (placeholderProblems) process.exitCode = 1

if (missingZh.length || missingEn.length) process.exitCode = 1
