import { ApiError, api, early, events, tabToken, type Me } from './api.ts'

/* ---------- where we are ---------- */
const now = () => ({ path: location.pathname, query: new URLSearchParams(location.search) })
class Router {
  at = $state.raw(now())
  constructor() {
    addEventListener('popstate', () => { this.at = now() })
    addEventListener('click', e => {
      const a = (e.target as Element)?.closest?.('a'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.origin !== location.origin || a.hasAttribute('download') || a.pathname === '/' || a.pathname.startsWith('/api/')) return
      e.preventDefault(); this.go(a.pathname + a.search)
    })
  }
  go(to: string, replace = false) {
    if (to === '/' || !to.startsWith('/')) { location.assign(to); return }
    const same = to.split('?')[0] === location.pathname
    history[replace ? 'replaceState' : 'pushState'](null, '', to); this.at = now(); if (!same) { scrollTo(0, 0); document.title = 'Mirro' }
  }
  /** Layers are query parameters: they can be linked to, and Back closes them. */
  set(q: Record<string, string | null>, replace = false) {
    const p = new URLSearchParams(location.search); for (const k in q) q[k] === null ? p.delete(k) : p.set(k, q[k]!)
    const s = p.toString(), to = location.pathname + (s ? '?' + s : ''); if (to !== location.pathname + location.search) this.go(to, replace)
  }
  q(k: string) { return this.at.query.get(k) }
}
export const router = new Router()
/** Only paths on this site are followed after signing in. */
export const safeNext = (n: string | null) => (n && /^\/(?![/\\])/.test(n) ? n : null)

/* ---------- who we are ---------- */
const saved = () => 'mirro:me' + (tabToken() ? ':' + tabToken()!.slice(-10) : '') // a token's person is remembered too, so its link opens offline
class Who {
  me = $state.raw<Me | null>(null)
  ready = $state(false)
  offline = $state(!navigator.onLine)
  heard = new Set<(e: any) => void>()
  #stop: (() => void) | null = null
  constructor() { addEventListener('online', () => { this.offline = false }); addEventListener('offline', () => { this.offline = true }) }
  async load(fresh = false) {
    try {
      this.me = await ((!fresh && early('me')) || api<Me>('GET', '/me')); localStorage.setItem(saved(), JSON.stringify(this.me))
      this.#stop ??= events(e => { if ('unread' in e && this.me) this.me = { ...this.me, unread: e.unread }; if (e.t === 'access' || e.t === 'again') void this.load(true); this.heard.forEach(f => f(e)) })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { this.clear(); localStorage.removeItem(saved()) }
      else { const s = localStorage.getItem(saved()); if (s) this.me = JSON.parse(s) } // offline: the last known person can still open their boards
    }
    this.ready = true; return this.me
  }
  clear() { this.me = null; this.#stop?.(); this.#stop = null }
  async logout() {
    await api('POST', '/auth/logout').catch(() => {}); await forgetBoards(this.me?.user.id); this.clear(); sessionStorage.removeItem('mirro_token')
    for (const k of Object.keys(localStorage)) if (k.startsWith('mirro:')) localStorage.removeItem(k)
    router.go('/login')
  }
}
export const who = new Who()

/* ---------- light or dark: a choice of each person on each device, unless the open board has a look of its own ---------- */
const night = matchMedia('(prefers-color-scheme: dark)')
class Tone {
  pick = $state<'auto' | 'light' | 'dark'>((localStorage.getItem('mirro-tone') as any) ?? 'auto')
  board = $state<boolean | null>(null)
  #auto = $state(night.matches)
  constructor() { night.addEventListener('change', e => { this.#auto = e.matches }); $effect.root(() => { $effect(() => { document.documentElement.dataset.tone = this.dark ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]')?.setAttribute('content', this.dark ? '#1D222B' : '#ffffff') }) }) }
  get mine() { return this.pick === 'auto' ? this.#auto : this.pick === 'dark' }
  get dark() { return this.board ?? this.mine }
  set(p: 'auto' | 'light' | 'dark') { this.pick = p; localStorage.setItem('mirro-tone', p) }
}
export const tone = new Tone()

/* ---------- copies of boards kept on this device ---------- */
export const localKey = (user: string, board: string) => `${user}:${board}`
export const kept = (): Record<string, number> => JSON.parse(localStorage.getItem('mirro:kept') ?? '{}')
export function keep(key: string) { const k = kept(); k[key] = Date.now(); localStorage.setItem('mirro:kept', JSON.stringify(k)) }
export async function forget(key: string) { const k = kept(); delete k[key]; localStorage.setItem('mirro:kept', JSON.stringify(k)); for (const p of ['wait', 'board', 'cam']) localStorage.removeItem(`mirro:${p}:${key}`); await new Promise<void>(r => { const q = indexedDB.deleteDatabase('mirro:' + key); q.onsuccess = q.onerror = q.onblocked = () => r() }) }
export async function forgetBoards(user?: string) { for (const k of Object.keys(kept())) if (!user || k.startsWith(user + ':')) await forget(k) }
/** Boards not opened in 30 days are dropped from the device, unless they hold unsent edits. */
export function dropOld() { for (const [k, at] of Object.entries(kept())) if (Date.now() - at > 30 * 864e5 && !localStorage.getItem('mirro:wait:' + k)) void forget(k) }
export const unsent = () => Object.keys(localStorage).filter(k => k.startsWith('mirro:wait:')).reduce((n, k) => n + (JSON.parse(localStorage.getItem(k)!).n ?? 0), 0)

/* ---------- short messages ---------- */
export type Toast = { id: number; text: string; detail?: string; tone?: 'dark' | 'light' | 'bad'; icon?: string; actions?: { label: string; run: () => void }[]; ms: number }
let nid = 0
class Toasts {
  list = $state.raw<Toast[]>([])
  show(text: string, o: Partial<Toast> = {}) { const t: Toast = { id: ++nid, text, ms: o.actions ? 9000 : 5000, ...o }; this.list = [...this.list.filter(x => x.text !== text).slice(-2), t]; if (t.ms) setTimeout(() => this.drop(t.id), t.ms); return t.id }
  drop(id: number) { this.list = this.list.filter(t => t.id !== id) }
  fail(e: unknown) { this.show(e instanceof Error ? e.message : 'That did not work. Try again.', { tone: 'bad' }) }
}
export const toasts = new Toasts()

/* ---------- words for times ---------- */
export function ago(at: string | Date | number, short = false) {
  const d = new Date(at), s = (Date.now() - +d) / 1000
  if (s < 60) return short ? 'now' : 'just now'
  if (s < 3600) { const n = Math.floor(s / 60); return short ? `${n} min` : `${n} minute${n > 1 ? 's' : ''} ago` }
  if (s < 86400) { const n = Math.floor(s / 3600); return short ? `${n} h` : `${n} hour${n > 1 ? 's' : ''} ago` }
  if (s < 172800) return short ? 'Yesterday' : 'yesterday'
  if (s < 604800) return short ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : `${Math.floor(s / 86400)} days ago`
  return (short ? '' : 'on ') + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}
export const clock = (at: string) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const dayWord = (at: string) => { const d = new Date(at), t = new Date(); return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === new Date(+t - 864e5).toDateString() ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) }
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`
export const first = (name: string) => name.split(' ')[0]
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export async function copyText(t: string, said = 'Copied') { try { await navigator.clipboard.writeText(t); toasts.show(said, { ms: 2500 }) } catch { toasts.show('Your browser did not allow copying.', { detail: t, ms: 15_000 }) } }
