// Reads the CREATE TABLE / ALTER TABLE statements of a Postgres migration folder and writes
// src/demo/schema.json: per table the columns with their defaults, so the in-memory database in
// src/demo/memdb.ts creates rows with the same defaults as the real database would.
// Usage: node tools/schema-from-sql.mjs <migrations-dir>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = process.argv[2]
if (!dir) { console.error('usage: node tools/schema-from-sql.mjs <migrations-dir>'); process.exit(1) }
const schema = {}

function splitTop(body) {
  const parts = []; let depth = 0, cur = ''
  for (const ch of body) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { parts.push(cur); cur = '' } else cur += ch
  }
  if (cur.trim()) parts.push(cur)
  return parts
}
const safeJson = (s) => { try { return JSON.parse(s) } catch { return s } }

function column(def) {
  const m = def.trim().match(/^"?([a-z_0-9]+)"?\s+([a-z_ 0-9().\[\],]+?)(\s+(not null|null|default|primary|unique|references|check|generated|constraint)\b.*)?$/is)
  if (!m) return null
  const name = m[1]
  if (/^(constraint|primary|unique|foreign|check|exclude)$/i.test(name)) return null
  const type = m[2].trim().toLowerCase()
  const rest = (m[3] || '').trim()
  const col = { type: type.split(' ')[0].replace(/\(.*\)/, '') }
  if (/\b(unique|primary key)\b/i.test(rest)) col.unique = true
  if (/serial|generated (always|by default) as identity/i.test(type + ' ' + rest)) col.kind = 'seq'
  const d = rest.match(/default\s+(.+?)(\s+(not null|null|primary|unique|references|check|constraint)\b.*)?$/is)
  if (d) {
    const v = d[1].trim()
    if (/^gen_random_uuid\(\)/i.test(v)) col.kind = 'uuid'
    else if (/^(now\(\)|current_timestamp|timezone)/i.test(v)) col.kind = 'now'
    else if (/^(true|false)$/i.test(v)) col.value = v.toLowerCase() === 'true'
    else if (/^-?\d+(\.\d+)?$/.test(v)) col.value = Number(v)
    else if (/^'\{\}'|^array\[\]/i.test(v)) col.value = []
    else if (/^'\[\]'/.test(v)) col.value = []
    else if (/^'.*'(::[a-z ]+)?$/s.test(v)) { const s = v.match(/^'(.*?)'/s)[1].replace(/''/g, "'"); col.value = col.type === 'jsonb' || col.type === 'json' ? safeJson(s) : s }
    else if (/^null$/i.test(v)) col.value = null
  }
  return [name, col]
}

for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  const sql = readFileSync(join(dir, f), 'utf8')
  for (const m of sql.matchAll(/create table (?:if not exists )?(?:public\.)?"?([a-z_0-9]+)"?\s*\(([\s\S]*?)\n\)\s*;/gi)) {
    const t = (schema[m[1]] ||= {})
    for (const part of splitTop(m[2].replace(/--.*$/gm, ""))) { const c = column(part.replace(/--.*$/gm, '')); if (c) t[c[0]] = c[1] }
  }
  for (const m of sql.matchAll(/alter table (?:if exists )?(?:only )?(?:public\.)?"?([a-z_0-9]+)"?\s+([\s\S]*?);/gi)) {
    const t = (schema[m[1]] ||= {})
    for (const a of m[2].matchAll(/add column (?:if not exists )?([\s\S]*?)(?=,\s*add column|$)/gi)) { const c = column(a[1].replace(/--.*$/gm, '')); if (c) t[c[0]] = c[1] }
    for (const a of m[2].matchAll(/drop column (?:if exists )?"?([a-z_0-9]+)"?/gi)) delete t[a[1]]
  }
  for (const m of sql.matchAll(/drop table (?:if exists )?(?:public\.)?"?([a-z_0-9]+)"?/gi)) delete schema[m[1]]
}
writeFileSync(fileURLToPath(new URL('../src/demo/schema.json', import.meta.url)), JSON.stringify(schema, null, 1))
console.log(Object.keys(schema).length, 'tables')
