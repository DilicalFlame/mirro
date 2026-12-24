import { createServer } from 'node:http'
import { Redis } from 'ioredis'
import { chromium, type Browser } from 'playwright-core'
import { WebSocketServer, type WebSocket } from 'ws'
import { can, webHello, webInput } from '@mirro/contracts'
import { TICKET_LIFE, env, log, readTicket, syncClient } from '@mirro/contracts/server'
import { closed, outlet } from './proxy.ts'
import { Room, type Watcher } from './room.ts'

/* Real pages on a board: a browser that runs here, one closed-off profile for each card, and its screen sent to everybody who looks. */
const E = env('REDIS_URL', 'TICKET_SECRET', 'INTERNAL_KEY', 'PUBLIC_URL'), PORT = +(process.env.PORT ?? 4100), MOST = +(process.env.BROWSER_PAGES || 4), EACH = 2
const redis = new Redis(E.REDIS_URL, { maxRetriesPerRequest: 1 }), sub = new Redis(E.REDIS_URL), sync = syncClient(redis, E.INTERNAL_KEY)
redis.on('error', () => {}); sub.on('error', () => {})
// ponytail: rooms live in this one process, so there is one instance of it. For more, send each board to its own
const rooms = new Map<string, Promise<Room>>(), changed = new Map<string, number>(), out = await outlet()

let running: Promise<Browser> | null = null, rest: NodeJS.Timeout | undefined
/** Started when somebody needs it, and stopped a minute after the last page closed. */
function browser() {
  clearTimeout(rest)
  return (running ??= chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined, ...closed(out.url) }).then(b => {
    b.on('disconnected', () => { running = null; for (const r of rooms.values()) void r.then(x => x.end('crashed'), () => {}) }); return b
  }, e => { running = null; throw e }))
}
const drop = (key: string) => { rooms.delete(key); clearTimeout(rest); if (!rooms.size) rest = setTimeout(() => { if (!rooms.size) void running?.then(b => b.close()).catch(() => {}) }, 60_000) }
function room(board: string, object: string, link: string) {
  const key = board + '/' + object, had = rooms.get(key); if (had) return had
  const r = new Room(key, board, link, () => drop(key)), p = browser().then(b => r.open(b)).then(() => r); rooms.set(key, p); p.catch(() => r.end('crashed')); return p
}

class No extends Error {}
async function enter(ws: WebSocket, raw: string): Promise<{ w: Watcher; r: Room }> {
  const { ticket, object } = webHello.parse(JSON.parse(raw)), t = readTicket(ticket, E.TICKET_SECRET); if (!t || t.exp - TICKET_LIFE < (changed.get(t.u) ?? 0)) throw new No('ticket')
  const o = (await sync.board(t.b, 'objects')).objects.find((x: any) => x.id === object), link: string | undefined = o?.type === 'embed' ? o.style?.link : undefined; if (!link) throw new No('gone')
  const key = t.b + '/' + object, drives = can(t.role, 'object.write'), here = [...rooms.keys()]
  if (!rooms.has(key)) { if (!drives) throw new No('nobody'); if (here.length >= MOST || here.filter(k => k.startsWith(t.b + '/')).length >= EACH) throw new No('full') }
  const r = await room(t.b, object, link); if (ws.readyState !== 1) throw new No('left'); if (r.link !== link) { r.link = link; r.go(link) }
  const w: Watcher = { ws, u: t.u, name: t.name, drives }; people.set(ws, { u: t.u, b: t.b }); r.join(w); return { w, r }
}
const people = new Map<WebSocket, { u: string; b: string }>()
const http = createServer((q, a) => { const ok = q.url === '/healthz'; a.writeHead(ok ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify({ ok, pages: rooms.size })) })
const wss = new WebSocketServer({ server: http, path: '/browse', maxPayload: 128 * 1024, verifyClient: ({ origin }: { origin?: string }) => !origin || E.PUBLIC_URL.split(',').includes(origin) })
wss.on('connection', ws => {
  let at: { w: Watcher; r: Room } | null = null, asked = false, bye = false, n = 0, since = Date.now(), line = Promise.resolve(); const late = setTimeout(() => ws.close(4401), 5000)
  ws.on('error', () => {}); ws.on('close', () => { clearTimeout(late); people.delete(ws); at?.r.leave(at.w, bye) })
  ws.on('message', (d, binary) => {
    if (binary) return ws.close(1003)
    if (!asked) { asked = true; clearTimeout(late); void enter(ws, String(d)).then(x => { at = x; if (ws.readyState !== 1) x.r.leave(x.w, bye) }, e => { if (!(e instanceof No)) log('a page did not open', { error: e }); if (ws.readyState === 1) { ws.send(JSON.stringify({ t: 'no', why: e instanceof No ? e.message : 'failed' })); ws.close(1000) } }); return }
    if (Date.now() - since > 1000) { since = Date.now(); n = 0 } if (++n > 400) return ws.close(1008, 'slow down')
    let m; try { m = webInput.parse(JSON.parse(String(d))) } catch { return }
    if (m.t === 'bye') { bye = true; ws.close(1000); return }
    line = line.then(() => at?.r.take(at.w, m)).then(() => {}, () => {}) // one after the other: a letter must not overtake the click before it
  })
})
sub.subscribe('access:changed').catch(() => {})
sub.on('message', (_, raw) => { const { users, board } = JSON.parse(raw) as { users?: string[]; board?: string }; users?.forEach(u => changed.set(u, Date.now())); for (const [ws, p] of people) if ((!board || p.b === board) && (!users || users.includes(p.u))) ws.close(4403, 'access changed') })
setInterval(() => { for (const [u, at] of changed) if (Date.now() - at > TICKET_LIFE) changed.delete(u) }, TICKET_LIFE).unref()

http.listen(PORT, () => log('browser ready', { port: PORT, pages: MOST }))
const stop = async () => { wss.clients.forEach(w => w.close(1012)); http.close(); out.close(); await Promise.race([running?.then(b => b.close()).catch(() => {}), new Promise(r => setTimeout(r, 4000))]); process.exit(0) }
process.on('SIGTERM', stop); process.on('SIGINT', stop)
