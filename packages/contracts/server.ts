import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { lookup } from 'node:dns'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import type { Redis } from 'ioredis'
import type { Ticket } from './index.ts'

/* What the servers share. Never imported by the browser. */
export function env<K extends string>(...names: K[]): Record<K, string> {
  const missing = names.filter(n => !process.env[n])
  if (missing.length) { console.error('Missing settings: ' + missing.join(', ') + '. See .env.example.'); process.exit(1) }
  return Object.fromEntries(names.map(n => [n, process.env[n]!])) as Record<K, string>
}
/** JSON lines with ids. Note text is never logged. */
export const log = (msg: string, data: Record<string, unknown> = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), msg, ...data, ...(data.error instanceof Error ? { error: data.error.message } : {}) }))

export const sameText = (a: string, b: string) => { const h = (s: string) => createHash('sha256').update(s).digest(); return timingSafeEqual(h(a), h(b)) }
const mac = (body: string, secret: string) => createHmac('sha256', secret).update(body).digest('base64url')
export const TICKET_LIFE = 60_000
export function signTicket(t: Omit<Ticket, 'exp'>, secret: string) { const body = Buffer.from(JSON.stringify({ ...t, exp: Date.now() + TICKET_LIFE })).toString('base64url'); return body + '.' + mac(body, secret) }
export function readTicket(s: string, secret: string): Ticket | null {
  const [body, sig] = String(s).split('.')
  if (!body || !sig || !sameText(sig, mac(body, secret))) return null
  const t = JSON.parse(Buffer.from(body, 'base64url').toString()) as Ticket
  return t.exp > Date.now() ? t : null
}

/* ---------- one process for everything (apps/vercel) ---------- */
/** API, sync and worker in one process, where any number of copies may run and none has an address. */
export const ONE = process.env.ONE_PROCESS === '1'
/** Filled in by apps/vercel: the calls that otherwise go over the network or the queue. */
export const inside: { sync?: (path: string, body: any) => Promise<{ status: number; data: any }>; work?: (job: string) => Promise<void>; redis?: Redis; sql?: any; listen?: () => () => void } = {}
/** Keeps a function awake until this is done, although its answer has been sent. */
export function later(p: Promise<unknown>) { p = p.catch(() => {}); try { (globalThis as any)[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(p) } catch { /* elsewhere nothing sleeps */ } }
/** Providers add `channel_binding`, which the driver would pass on and the pooler refuse. */
export const dbUrl = (url: string) => { const u = new URL(url); u.searchParams.delete('channel_binding'); return u.toString() }
/** A function ends after 300 seconds: sockets and streams close in good order before that, and come back. */
export const TURN = 280_000

/* ---------- the way to the sync service ---------- */
export class SyncError extends Error { status: number; body: any; constructor(status: number, body: any) { super(body?.code ?? 'sync ' + status); this.status = status; this.body = body } }
const ALIVE = 'sync:alive'
export const beat = (r: Redis, id: string, url: string) => r.zadd(ALIVE, Date.now(), id + ' ' + url)
export const unbeat = (r: Redis, id: string, url: string) => r.zrem(ALIVE, id + ' ' + url)
export type Instance = { id: string; url: string }

/** Server-side calls about a board always go to one instance, so a read straight after a write sees it. */
export function syncClient(redis: Redis, key: string) {
  let known: Instance[] = [], at = 0
  async function instances(fresh = false) {
    if (inside.sync) return [{ id: process.env.INSTANCE!, url: '' }]
    if (!fresh && Date.now() - at < 500) return known
    try { known = (await redis.zrangebyscore(ALIVE, Date.now() - 3000, '+inf')).map(s => { const i = s.indexOf(' '); return { id: s.slice(0, i), url: s.slice(i + 1) } }); at = Date.now() } catch { /* Redis is away: the last known list still serves */ }
    return known
  }
  const rank = (board: string, i: Instance) => createHash('sha256').update(board + i.id).digest('hex')
  const home = (board: string, list: Instance[]) => [...list].sort((a, b) => (rank(board, a) < rank(board, b) ? -1 : 1)) // only the boards of a lost instance move
  async function call(url: string, method: string, body?: unknown, ms = 15_000) {
    if (inside.sync) { const r = await inside.sync(url, body === undefined ? {} : JSON.parse(JSON.stringify(body))); if (r.status !== 200) throw new SyncError(r.status, r.data); return r.data }
    const res = await fetch(url, { method, headers: { 'x-internal-key': key, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) })
    const json = await res.json().catch(() => null)
    if (!res.ok) throw new SyncError(res.status, json)
    return json
  }
  async function board(id: string, path: string, method = 'GET', body?: unknown) {
    // Every call is safe to repeat: creates carry ids and runs are applied once.
    for (let i = 0; ; i++) {
      const [h] = home(id, await instances(i > 0))
      try { if (h) return await call(`${h.url}/internal/boards/${id}/${path}`, method, body) } catch (e) { if (e instanceof SyncError && e.status !== 503) throw e }
      if (i >= 8) throw new SyncError(503, { code: 'sync_unavailable' })
      await new Promise(r => setTimeout(r, 150 + 100 * i))
    }
  }
  return { board, instances, call }
}
export type Sync = ReturnType<typeof syncClient>

/* ---------- addresses that people give us ---------- */
/* They must never lead into our own network. */
const inner = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) inner.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) inner.addSubnet(net, bits, 'ipv6') // these can wrap an inner address, or lead nowhere
const outer = new BlockList(); outer.addSubnet('2000::', 3, 'ipv6')
/** Whether an IP address belongs to the public internet. */
export const isPublic = (ip: string) => (isIP(ip) === 4 ? !inner.check(ip, 'ipv4') : isIP(ip) === 6 && outer.check(ip, 'ipv6') && !inner.check(ip, 'ipv6'))
/** Finds the address of a name, and only a public one: checked at the moment of connecting. */
export const guarded: LookupFunction = (host, o, done) => lookup(host, { ...o, all: true }, (e, l) => { const list = e ? [] : l.filter(a => isPublic(a.address)); if (!list.length) return done(e ?? new Error('not a public address'), '', 4); o.all ? done(null, list as any) : done(null, list[0].address, list[0].family) })
