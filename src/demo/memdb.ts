/* A small in-memory database with the part of the PostgREST query builder that Cratewalk uses:
 * select (with embedded relations), insert, update, upsert, delete, filters, order, range, count.
 * Rows live in plain arrays; the whole state is saved to localStorage so a reload keeps your changes.
 * Triggers are plain functions registered in hooks.ts. RPCs live in rpc.ts. */
import schemaJson from './schema.json'

export type Row = Record<string, any>
interface ColDef {
  type: string
  unique?: boolean
  kind?: 'uuid' | 'now' | 'seq'
  value?: unknown
}
const schema = schemaJson as unknown as Record<string, Record<string, ColDef>>

/** What PostgREST would send back for a rejected statement. errText() in lib/supabase.ts reads these fields. */
export interface PgErrorShape {
  message: string
  code: string
  hint: string | null
  details: string | null
}
export function pgError(message: string, code = 'P0001', hint: string | null = null, details: unknown = null): PgErrorShape {
  return { message, code, hint, details: details == null ? null : typeof details === 'string' ? details : JSON.stringify(details) }
}
/** Thrown inside hooks and RPCs; turned into { error } at the API boundary. */
export class PgThrow extends Error {
  shape: PgErrorShape
  constructor(shape: PgErrorShape) {
    super(shape.message)
    this.shape = shape
  }
}
export function raise(message: string, code = 'P0001', hint: string | null = null, details: unknown = null): never {
  throw new PgThrow(pgError(message, code, hint, details))
}
/** A rejection the UI knows by its hint, e.g. raiseHint('grundriss.zu_hoch', {...}) */
export function raiseHint(hint: string, details: unknown = null, code = '23514'): never {
  raise(hint, code, 'cratewalk:' + hint, details)
}

export interface Hooks {
  beforeInsert?: (row: Row) => void
  afterInsert?: (row: Row) => void
  beforeUpdate?: (next: Row, old: Row) => void
  afterUpdate?: (next: Row, old: Row) => void
  beforeDelete?: (row: Row) => void
  afterDelete?: (row: Row) => void
}
export const hooks: Record<string, Hooks> = {}
/** Extra unique constraints beyond the single-column ones from the schema: table -> [constraint name, columns] */
export const uniques: Record<string, Array<[string, string[]]>> = {}
/** Embedded relations: 'parent.relation' -> foreign key on the parent and target table (many-to-one). */
export const relations: Record<string, { fk: string; table: string }> = {
  'items.raeume': { fk: 'platz_raum_id', table: 'raeume' },
  'raeume.grundrisse': { fk: 'grundriss_id', table: 'grundrisse' },
  'raeume.tags': { fk: 'tag_id', table: 'tags' },
}

/* ---------------------------------------------------------------- state */

const KEY = 'cratewalk.demo.db'
export const DB_VERSION = 3

export const state: { tables: Record<string, Row[]>; seq: number; uid: string | null } = {
  tables: {},
  seq: 1,
  uid: null,
}

let timer: ReturnType<typeof setTimeout> | null = null
export function persist(now = false): void {
  const write = () => {
    timer = null
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: DB_VERSION, tables: state.tables, seq: state.seq }))
    } catch {
      /* quota or private mode: the demo still works for this visit */
    }
  }
  if (now) {
    if (timer) clearTimeout(timer)
    write()
  } else if (!timer) timer = setTimeout(write, 60)
}
export function loadState(seed: () => void): void {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as { v: number; tables: Record<string, Row[]>; seq: number } | null
    if (raw && raw.v === DB_VERSION && raw.tables) {
      state.tables = raw.tables
      state.seq = raw.seq || 1
      return
    }
  } catch {
    /* fall through to a fresh seed */
  }
  state.tables = {}
  state.seq = 1
  seed()
  persist(true)
}
export function resetDemo(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

export const uuid = (): string => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(16).slice(2) + Date.now().toString(16))
export const nowIso = (): string => new Date().toISOString()

export function rows(name: string): Row[] {
  return (state.tables[name] ||= [])
}

/** Run fn; if it throws, put everything back as it was (a transaction). */
export function atomic<T>(fn: () => T): T {
  const backup = structuredClone({ tables: state.tables, seq: state.seq })
  try {
    return fn()
  } catch (e) {
    state.tables = backup.tables
    state.seq = backup.seq
    throw e
  }
}

/* ----------------------------------------------------------- row access */

export function defaults(table: string, row: Row): Row {
  const cols = schema[table] || {}
  const out: Row = {}
  for (const [name, c] of Object.entries(cols)) {
    if (c.kind === 'uuid') out[name] = uuid()
    else if (c.kind === 'now') out[name] = nowIso()
    else if (c.kind === 'seq') out[name] = state.seq++
    else if ('value' in c) out[name] = structuredClone(c.value)
    else out[name] = null
  }
  const merged: Row = { ...out }
  for (const [k, v] of Object.entries(row)) if (v !== undefined) merged[k] = v
  return merged
}

const same = (a: unknown, b: unknown): boolean => a === b || (a != null && b != null && String(a) === String(b))

function checkUnique(table: string, row: Row, skip?: Row): void {
  const cols = schema[table] || {}
  for (const [name, c] of Object.entries(cols)) {
    if (!c.unique || row[name] == null) continue
    if (rows(table).some((r) => r !== skip && same(r[name], row[name]))) {
      raise(`duplicate key value violates unique constraint "${table}_${name}_key"`, '23505')
    }
  }
  for (const [cname, list] of uniques[table] ?? []) {
    if (list.some((c) => row[c] == null)) continue
    if (rows(table).some((r) => r !== skip && list.every((c) => norm(r[c]) === norm(row[c])))) {
      raise(`duplicate key value violates unique constraint "${cname}"`, '23505')
    }
  }
}
const norm = (v: unknown): unknown => (typeof v === 'string' ? v.trim().toLowerCase() : v)

export function insertRow(table: string, input: Row): Row {
  const row = defaults(table, input)
  hooks[table]?.beforeInsert?.(row)
  checkUnique(table, row)
  rows(table).push(row)
  hooks[table]?.afterInsert?.(row)
  persist()
  return row
}
export function updateRow(table: string, row: Row, patch: Row): Row {
  const next: Row = { ...row }
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) next[k] = structuredClone(v)
  if ((schema[table] || {}).updated_at && !('updated_at' in patch)) next.updated_at = nowIso()
  hooks[table]?.beforeUpdate?.(next, row)
  checkUnique(table, next, row)
  const old = { ...row }
  Object.assign(row, next)
  hooks[table]?.afterUpdate?.(row, old)
  persist()
  return row
}
export function deleteRow(table: string, row: Row): void {
  hooks[table]?.beforeDelete?.(row)
  state.tables[table] = rows(table).filter((r) => r !== row)
  hooks[table]?.afterDelete?.(row)
  persist()
}
export const find = (table: string, id: unknown): Row | undefined => (id == null ? undefined : rows(table).find((r) => same(r.id, id)))

/* ---------------------------------------------------------- visibility */

/** A tiny stand-in for row level security: admins see everything, everybody else only their own projects. */
export const isAdmin = (uid = state.uid): boolean => !!uid && rows('app_admins').some((a) => a.user_id === uid)
export const isMember = (pid: string, uid = state.uid): boolean =>
  !!uid && (isAdmin(uid) || rows('project_members').some((m) => m.project_id === pid && m.user_id === uid))
export const isEditor = (pid: string, uid = state.uid): boolean =>
  !!uid && (isAdmin(uid) || rows('project_members').some((m) => m.project_id === pid && m.user_id === uid && m.role !== 'viewer'))

function visible(table: string, r: Row): boolean {
  if (!state.uid) return table === 'kisten_groessen'
  if (isAdmin()) return true
  if (table === 'projects') return isMember(r.id)
  if (table === 'bl_projekte') return rows('projects').some((p) => p.bl_projekt_id === r.id && isMember(p.id))
  if (table === 'bl_mitglieder') return r.user_id === state.uid
  if (table === 'app_admins' || table === 'konto_freigaben' || table === 'kalender_abo') return r.user_id === state.uid
  if (table === 'notification_prefs' || table === 'push_subscriptions') return r.user_id === state.uid
  if (table === 'raeume') return isMember(r.project_id)
  if (table === 'project_stats') return isMember(r.project_id)
  if ('project_id' in (schema[table] || {}) || r.project_id) return r.project_id == null || isMember(r.project_id)
  return true
}

function source(table: string): Row[] {
  if (table !== 'project_stats') return rows(table)
  return rows('projects').map((p) => {
    const items = rows('items').filter((i) => i.project_id === p.id)
    return {
      project_id: p.id,
      items_total: items.length,
      items_arrived: items.filter((i) => i.status === 'arrived').length,
      items_transit: items.filter((i) => i.status === 'transit').length,
      items_open: items.filter((i) => i.status === 'open').length,
    }
  })
}

/* --------------------------------------------------------------- filter */

interface Filter {
  col?: string
  op: string
  val?: any
  inner?: Filter
  list?: Filter[][]
}
const cmp = (a: any, b: any): number => (a === b ? 0 : a == null ? -1 : b == null ? 1 : a < b ? -1 : 1)
const num = (v: any): any => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v)

function test(row: Row, f: Filter): boolean {
  const v = f.col ? row[f.col] : undefined
  const w = f.val
  switch (f.op) {
    case 'eq': return same(v, w)
    case 'neq': return !same(v, w)
    case 'gt': return v != null && cmp(num(v), num(w)) > 0
    case 'gte': return v != null && cmp(num(v), num(w)) >= 0
    case 'lt': return v != null && cmp(num(v), num(w)) < 0
    case 'lte': return v != null && cmp(num(v), num(w)) <= 0
    case 'is': return w === null || w === 'null' ? v == null : w === true || w === 'true' ? v === true : v === false
    case 'in': {
      const list: unknown[] = Array.isArray(w) ? w : String(w).replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, ''))
      return list.some((x) => same(x, v))
    }
    case 'like':
    case 'ilike': {
      const re = new RegExp('^' + String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', f.op === 'ilike' ? 'i' : '')
      return v != null && re.test(String(v))
    }
    case 'contains': return Array.isArray(v) && ([] as unknown[]).concat(w).every((x) => v.includes(x))
    case 'not': return !test(row, f.inner as Filter)
    case 'or': return (f.list ?? []).some((g) => g.every((x) => test(row, x)))
    default: return true
  }
}

function splitTop(s: string): string[] {
  const parts: string[] = []
  let d = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') d++
    if (ch === ')') d--
    if (ch === ',' && d === 0) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) parts.push(cur)
  return parts
}
function parseCond(s: string): Filter {
  const m = s.match(/^([a-z_0-9]+)\.(not\.)?([a-z]+)\.(.*)$/s)
  if (!m) return { op: 'true' }
  const f: Filter = { col: m[1], op: m[3], val: m[4].replace(/^"(.*)"$/s, '$1') }
  return m[2] ? { op: 'not', inner: f } : f
}

/* ---------------------------------------------------------------- select */

interface SelItem {
  alias: string
  table?: string
  cols?: SelItem[]
  star?: boolean
}
function parseSelect(sel: string): SelItem[] {
  return splitTop(sel).map((p) => {
    const part = p.trim()
    if (part === '*') return { alias: '*', star: true }
    const m = part.match(/^(?:([a-z_0-9]+):)?([a-z_0-9]+)(?:!([a-z_0-9]+))?\((.*)\)$/is)
    if (m) return { alias: m[1] || m[2], table: m[2], cols: parseSelect(m[4]) }
    return { alias: part }
  })
}
function shape(parent: string, r: Row, items: SelItem[]): Row {
  const out: Row = {}
  for (const it of items) {
    if (it.star) {
      for (const [k, v] of Object.entries(r)) out[k] = structuredClone(v)
    } else if (it.table) {
      const rel = relations[`${parent}.${it.table}`]
      const target = rel ? find(rel.table, r[rel.fk]) : undefined
      out[it.alias] = target && rel ? shape(rel.table, target, it.cols ?? []) : null
    } else out[it.alias] = r[it.alias] === undefined ? null : structuredClone(r[it.alias])
  }
  return out
}

/* ----------------------------------------------------------------- query */

type Mode = 'select' | 'insert' | 'update' | 'upsert' | 'delete'
export interface QueryResult {
  data: any
  error: PgErrorShape | null
  count: number | null
}

class Query implements PromiseLike<QueryResult> {
  table: string
  mode: Mode = 'select'
  filters: Filter[] = []
  orders: Array<{ col: string; asc: boolean }> = []
  lim: number | null = null
  skip = 0
  sel = '*'
  opts: { count?: string; head?: boolean } = {}
  one: 'single' | 'maybe' | null = null
  payload: any = null
  wantRows = false
  onConflict: string | null = null
  countMode = false

  constructor(table: string) {
    this.table = table
  }
  select(cols = '*', opts: { count?: string; head?: boolean } = {}): this {
    this.sel = cols
    this.opts = { ...this.opts, ...opts }
    if (this.mode !== 'select') this.wantRows = true
    return this
  }
  insert(p: any): this { this.mode = 'insert'; this.payload = p; return this }
  update(p: any, o: { count?: string } = {}): this { this.mode = 'update'; this.payload = p; this.opts = { ...this.opts, ...o }; return this }
  upsert(p: any, o: { onConflict?: string } = {}): this { this.mode = 'upsert'; this.payload = p; this.onConflict = o.onConflict ?? null; return this }
  delete(o: { count?: string } = {}): this { this.mode = 'delete'; this.opts = { ...this.opts, ...o }; return this }
  private f(col: string, op: string, val: unknown): this { this.filters.push({ col, op, val }); return this }
  eq(c: string, v: unknown): this { return this.f(c, 'eq', v) }
  neq(c: string, v: unknown): this { return this.f(c, 'neq', v) }
  gt(c: string, v: unknown): this { return this.f(c, 'gt', v) }
  gte(c: string, v: unknown): this { return this.f(c, 'gte', v) }
  lt(c: string, v: unknown): this { return this.f(c, 'lt', v) }
  lte(c: string, v: unknown): this { return this.f(c, 'lte', v) }
  is(c: string, v: unknown): this { return this.f(c, 'is', v) }
  in(c: string, v: unknown): this { return this.f(c, 'in', v) }
  like(c: string, v: unknown): this { return this.f(c, 'like', v) }
  ilike(c: string, v: unknown): this { return this.f(c, 'ilike', v) }
  contains(c: string, v: unknown): this { return this.f(c, 'contains', v) }
  match(obj: Record<string, unknown>): this { for (const [k, v] of Object.entries(obj || {})) this.eq(k, v); return this }
  not(col: string, op: string, val: unknown): this { this.filters.push({ op: 'not', inner: { col, op, val } }); return this }
  or(expr: string): this {
    this.filters.push({ op: 'or', list: splitTop(String(expr)).map((c) => [parseCond(c)]) })
    return this
  }
  order(col: string, o: { ascending?: boolean } = {}): this { this.orders.push({ col, asc: o.ascending !== false }); return this }
  limit(n: number): this { this.lim = n; return this }
  range(a: number, b: number): this { this.skip = a; this.lim = b - a + 1; return this }
  single(): this { this.one = 'single'; return this }
  maybeSingle(): this { this.one = 'maybe'; return this }

  run(): QueryResult {
    try {
      return this.exec()
    } catch (e) {
      if (e instanceof PgThrow) return { data: null, error: e.shape, count: null }
      throw e
    }
  }
  private exec(): QueryResult {
    const table = this.table
    const hit = (): Row[] => source(table).filter((r) => visible(table, r) && this.filters.every((f) => test(r, f)))
    let result: Row[] = []
    const mutated = this.mode !== 'select'

    if (mutated) {
      atomic(() => {
        if (this.mode === 'insert' || this.mode === 'upsert') {
          const list: Row[] = ([] as Row[]).concat(this.payload)
          const keys = this.onConflict ? this.onConflict.split(',').map((s) => s.trim()) : ['id']
          for (const p of list) {
            const clash = this.mode === 'upsert' ? rows(table).find((r) => keys.every((k) => r[k] != null && same(r[k], p[k]))) : undefined
            result.push(clash ? updateRow(table, clash, p) : insertRow(table, p))
          }
        } else if (this.mode === 'update') {
          result = hit()
          for (const r of result) updateRow(table, r, this.payload)
        } else {
          result = hit()
          for (const r of result) deleteRow(table, r)
        }
      })
    } else result = hit()

    if (this.mode === 'select' || this.wantRows) {
      for (const o of [...this.orders].reverse()) result = [...result].sort((a, b) => (o.asc ? 1 : -1) * cmp(num(a[o.col]), num(b[o.col])))
    }
    const count = result.length
    if (this.skip) result = result.slice(this.skip)
    if (this.lim != null) result = result.slice(0, this.lim)
    if (this.opts.head) return { data: null, error: null, count }
    if (mutated && !this.wantRows) return { data: null, error: null, count: this.opts.count ? count : null }
    const items = parseSelect(this.sel)
    const data = result.map((r) => shape(table, r, items))
    const c = this.opts.count ? count : null
    if (this.one) {
      if (data.length > 1 && this.one === 'single') return { data: null, error: pgError('multiple rows returned', 'PGRST116'), count: c }
      if (!data.length && this.one === 'single') return { data: null, error: pgError('no rows returned', 'PGRST116'), count: c }
      return { data: data[0] ?? null, error: null, count: c }
    }
    return { data, error: null, count: c }
  }
  then<A = QueryResult, B = never>(ok?: ((v: QueryResult) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return Promise.resolve().then(() => this.run()).then(ok, bad)
  }
}

export const from = (table: string): Query => new Query(table)
