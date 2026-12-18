/* The demo stand-in for @supabase/supabase-js. vite.config.ts and tsconfig.json alias the package to
 * this file, so every `import { createClient } from '@supabase/supabase-js'` lands here and the whole
 * app runs on the in-memory database without any server. */
import { installHooks } from './hooks'
import { find, from, insertRow, loadState, nowIso, resetDemo, rows, state } from './memdb'
import { callRpc } from './rpc'
import { seed, DEMO_PASSWORD } from './seed'

export interface User {
  id: string
  email?: string
  aud: string
  created_at: string
  app_metadata: Record<string, unknown>
  user_metadata: Record<string, unknown>
}
export interface Session {
  access_token: string
  refresh_token: string
  expires_in: number
  expires_at: number
  token_type: 'bearer'
  user: User
}
export type SupabaseClient = ReturnType<typeof createClient>
type Listener = (event: string, session: Session | null) => void

const SESSION_KEY = 'cratewalk.demo.session'
const listeners = new Set<Listener>()
const files = new Map<string, Blob>()
let booted = false

function boot(): void {
  if (booted) return
  booted = true
  installHooks()
  loadState(seed)
  try {
    const uid = localStorage.getItem(SESSION_KEY)
    if (uid && find('auth_users', uid)) state.uid = uid
  } catch {
    /* no storage: start signed out */
  }
}

function userOf(uid: string): User | null {
  const u = find('auth_users', uid)
  if (!u) return null
  return { id: u.id, email: u.email, aud: 'authenticated', created_at: u.created_at, app_metadata: {}, user_metadata: u.user_metadata ?? {} }
}
function sessionOf(uid: string | null): Session | null {
  const user = uid ? userOf(uid) : null
  if (!user) return null
  return { access_token: 'demo-token', refresh_token: 'demo-refresh', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user }
}
function emit(event: string): void {
  const s = sessionOf(state.uid)
  for (const l of listeners) l(event, s)
}
function authError(message: string, code: string, status = 400) {
  return { message, code, status, name: 'AuthApiError' }
}

const auth = {
  async initialize() {
    return { error: null }
  },
  async getSession() {
    return { data: { session: sessionOf(state.uid) }, error: null }
  },
  async getUser() {
    return { data: { user: state.uid ? userOf(state.uid) : null }, error: null }
  },
  onAuthStateChange(cb: Listener) {
    listeners.add(cb)
    setTimeout(() => cb('INITIAL_SESSION', sessionOf(state.uid)), 0)
    return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } }
  },
  async signInWithPassword(c: { email: string; password: string }) {
    const u = rows('auth_users').find((x) => String(x.email).toLowerCase() === String(c.email).trim().toLowerCase())
    if (!u || u.password !== c.password) {
      return { data: { user: null, session: null }, error: authError('Invalid login credentials', 'invalid_credentials') }
    }
    state.uid = u.id
    u.last_sign_in_at = nowIso()
    const mine = rows('sitzungen').find((s) => s.user_id === u.id && s.aktuell)
    if (mine) mine.zuletzt_aktiv = nowIso()
    else insertRow('sitzungen', { user_id: u.id, geraet: 'This browser', aktuell: true, angemeldet_seit: nowIso(), zuletzt_aktiv: nowIso() })
    try {
      localStorage.setItem(SESSION_KEY, u.id)
    } catch {
      /* ignore */
    }
    emit('SIGNED_IN')
    return { data: { user: userOf(u.id), session: sessionOf(u.id) }, error: null }
  },
  async signUp() {
    return { data: { user: null, session: null }, error: authError('Signups not allowed for this instance', 'signup_disabled', 422) }
  },
  async signOut(_o?: { scope?: string }) {
    if (_o?.scope === 'others') return { error: null }
    state.uid = null
    try {
      localStorage.removeItem(SESSION_KEY)
    } catch {
      /* ignore */
    }
    emit('SIGNED_OUT')
    return { error: null }
  },
  async updateUser(p: { password?: string; data?: Record<string, unknown> }) {
    const u = state.uid ? find('auth_users', state.uid) : undefined
    if (!u) return { data: { user: null }, error: authError('Auth session missing!', 'session_not_found', 401) }
    if (p.password) u.password = p.password
    if (p.data) u.user_metadata = { ...(u.user_metadata ?? {}), ...p.data }
    emit('USER_UPDATED')
    return { data: { user: userOf(u.id) }, error: null }
  },
  async resetPasswordForEmail() {
    return { data: {}, error: null }
  },
  async verifyOtp() {
    return { data: { user: null, session: null }, error: authError('Token has expired or is invalid', 'otp_expired') }
  },
}

function bucket(name: string) {
  const key = (p: string) => `${name}/${p}`
  return {
    async upload(path: string, body: Blob, _opts?: unknown) {
      void _opts
      if (files.has(key(path))) return { data: null, error: { message: 'The resource already exists', code: 'Duplicate', status: 409 } }
      files.set(key(path), body)
      return { data: { path }, error: null }
    },
    async download(path: string) {
      const b = files.get(key(path))
      return b ? { data: b, error: null } : { data: null, error: { message: 'Object not found', status: 404 } }
    },
    async remove(paths: string[]) {
      for (const p of paths) files.delete(key(p))
      return { data: [], error: null }
    },
    async createSignedUrl(path: string) {
      const b = files.get(key(path))
      return b ? { data: { signedUrl: URL.createObjectURL(b) }, error: null } : { data: null, error: { message: 'Object not found', status: 404 } }
    },
    async createSignedUrls(paths: string[]) {
      return {
        data: paths.map((p) => {
          const b = files.get(key(p))
          return { path: p, signedUrl: b ? URL.createObjectURL(b) : null, error: b ? null : 'Object not found' }
        }),
        error: null,
      }
    },
  }
}

/** Seed pictures are drawn as small SVG files, so photos exist in the demo without shipping any images. */
export function putFile(name: string, path: string, body: Blob): void {
  files.set(`${name}/${path}`, body)
}

/* The demo mirrors only the parts of the real client that the app calls. Result shapes are kept loose on
 * purpose: the app treats every reply as the usual { data, error } pair. */
/* oxlint-disable-next-line no-explicit-any */
type Loose = any
interface Channel {
  on: (type: string, filter: unknown, cb: (payload: { new: unknown; old: unknown }) => void) => Channel
  subscribe: () => Channel
  unsubscribe: () => void
  send: () => Promise<string>
}
interface DemoClient {
  from: (t: string) => ReturnType<typeof from>
  rpc: (name: string, args?: Record<string, unknown>) => Promise<Loose>
  auth: Record<string, Loose> & {
    getSession: () => Promise<{ data: { session: Session | null }; error: null }>
    onAuthStateChange: (cb: Listener) => { data: { subscription: { unsubscribe: () => void } } }
  }
  storage: { from: (b: string) => Record<string, Loose> }
  functions: { invoke: (name: string, opts?: unknown) => Promise<Loose> }
  channel: (name?: string) => Channel
  removeChannel: (ch?: unknown) => Promise<string>
}

export function createClient(..._args: unknown[]): DemoClient {
  void _args
  boot()
  return {
    from: (t: string) => from(t),
    rpc: async (name: string, args?: Record<string, unknown>) => callRpc(name, args ?? {}),
    auth: auth as DemoClient['auth'],
    storage: { from: bucket as (b: string) => Record<string, Loose> },
    functions: {
      /* Edge functions (photo recognition, account creation, push) need a server and are not part of the demo. */
      async invoke(name: string, _opts?: unknown) {
        void _opts
        return { data: { error: 'demo' }, error: { message: `${name} is not available in the browser demo` } }
      },
    },
    channel(_name?: string) {
      void _name
      const ch: Channel = { on: () => ch, subscribe: () => ch, unsubscribe: () => undefined, send: async () => 'ok' }
      return ch
    },
    removeChannel: async (_ch?: unknown) => 'ok',
  }
}

/** For the demo banner: forget every change and start from the seed again. */
export function demoZuruecksetzen(): void {
  resetDemo()
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
  location.reload()
}

export { DEMO_PASSWORD }
