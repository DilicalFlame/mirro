import { Redis } from 'ioredis'
import { Server, type Document } from '@hocuspocus/server'
import { Redis as Relay } from '@hocuspocus/extension-redis'
import * as Y from 'yjs'
import { applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness'
import { apply, applyRun, complete, difference, docFrom, flipRun, listObjects, lookOf, objectsOf, removal, runsOf, setText, toJson, valid, type Ops } from '@mirro/board'
import { LIMITS, can, newId, type BoardEvent, type Ticket } from '@mirro/contracts'
import { ONE, TICKET_LIFE, TURN, beat, env, inside, later, log, readTicket, sameText, unbeat } from '@mirro/contracts/server'

/* The only writer. Every use of Hocuspocus is in this file. */
const E = env('DATABASE_URL', 'REDIS_URL', 'TICKET_SECRET', 'INTERNAL_KEY', 'PUBLIC_URL')
const { sql, load, catchUp, note, flush, compact, saveVersion, delays } = await import('./log.ts')
type Live = import('./log.ts').Live
const ID = process.env.INSTANCE ?? 'sync-' + process.pid, PORT = +(process.env.PORT ?? 4000)
const URL_ = `http://${process.env.PORT ? 'localhost' : ID}:${PORT}` // in compose the service is reachable by its name
const redis = inside.redis ?? new Redis(E.REDIS_URL, { maxRetriesPerRequest: 1 }), sub = inside.redis ?? new Redis(E.REDIS_URL), started = Date.now()
redis.on('error', () => {}); sub.on('error', () => {}) // it reconnects by itself; edits are logged either way

const live = new Map<string, Live>()
const changed = new Map<string, number>() // when a person's access last changed: older tickets are void
const seen = { latency: [] as { at: number; ms: number }[], load: [] as { at: number; ms: number }[] }
const local = (actor: string) => ({ source: 'local' as const, skipStoreHooks: true, context: { u: actor } })
const p95 = (l: number[]) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length * 0.95)] : null)
const fail = (reason: string) => Object.assign(new Error(reason), { reason })

class SafeRelay extends Relay {
  // Without Redis an instance still opens boards for its own clients, and catches up when Redis is back.
  async afterLoadDocument(p: any) { await Promise.race([super.afterLoadDocument(p).catch(() => {}), new Promise(r => setTimeout(r, 2500))]) }
}
/** The document says whether a result is undone, however that was done; the job row follows it. */
function follow(doc: Document) {
  runsOf(doc).observe((e, tr) => {
    if ((tr.origin as any)?.source === 'redis' || (tr.origin as any)?.loading) return
    for (const id of e.keysChanged) { const r = runsOf(doc).get(id); if (r?.kind && r.kind !== 'restore') void sql`update ai_job set undone = ${r.state === 'undone'} where id = ${id} and board_id = ${doc.name}`.catch(() => {}) }
  })
}
/** Clients cannot be trusted to send well-formed objects: what is wrong is taken out again. */
function watch(doc: Document) {
  objectsOf(doc).observeDeep((events, tr) => {
    const conn = (tr.origin as any)?.source === 'connection' ? (tr.origin as any).connection : null
    if (!conn) return
    const ids = new Set<string>()
    for (const e of events) e.path.length ? ids.add(String(e.path[0])) : (e as Y.YMapEvent<any>).keysChanged.forEach(k => ids.add(k))
    const O = objectsOf(doc), bad: string[] = [], long: string[] = []; let made = 0
    for (const id of ids) {
      const m = O.get(id); if (!m) continue
      const j = m instanceof Y.Map ? toJson(id, m) : null, text = m instanceof Y.Map ? m.get('text') : null
      if (j && text instanceof Y.Text && text.length > LIMITS.text && valid({ ...j, text: '' })) long.push(id)
      else if (!j || !(text instanceof Y.Text) || !valid(j) || id.length > 64) bad.push(id)
      else if (O.size > LIMITS.objects && events.some(e => !e.path.length && e.changes.keys.get(id)?.action === 'add')) { bad.push(id); made++ }
    }
    if (!bad.length && !long.length) return
    setImmediate(() => {
      doc.transact(() => { bad.forEach(i => O.delete(i)); long.forEach(i => { const t = O.get(i)?.get('text'); if (t instanceof Y.Text) setText(t, t.toString().slice(0, LIMITS.text)) }) }, local('server'))
      if (bad.length) { log('refused objects', { board: doc.name, user: conn.context.u, count: bad.length, full: made > 0 }); conn.sendStateless(JSON.stringify({ t: 'refused', reason: made ? 'board_full' : 'invalid_object' } satisfies BoardEvent)) }
    })
  })
}

const server = new Server({
  port: PORT, stopOnSignals: false, quiet: true,
  websocketOptions: { maxPayload: LIMITS.message, perMessageDeflate: { threshold: 1024 } } as any,
  extensions: ONE ? [] : [new SafeRelay({ createClient: () => { const r = new Redis(E.REDIS_URL, { maxRetriesPerRequest: 1 }); r.on('error', () => {}); return r }, identifier: ID, prefix: 'mirro', lockTimeout: 0, storeDelay: 0, awaitInitialSyncTimeout: 1500 })],

  async onAuthenticate({ token, documentName, connectionConfig, requestHeaders, instance }: any) {
    const origin = requestHeaders.get('origin')
    if (origin && !E.PUBLIC_URL.split(',').includes(origin)) throw fail('origin')
    const t = readTicket(token, E.TICKET_SECRET)
    if (!t || t.b !== documentName || t.exp - TICKET_LIFE < (changed.get(t.u) ?? 0)) throw fail('ticket')
    const d = instance.documents.get(documentName)
    if (ONE) { const at = await redis.mget(['changed:' + t.u, 'changed:board:' + t.b]); if (at.some(x => t.exp - TICKET_LIFE < +x!)) throw fail('ticket') }
    if (d && Math.max(d.getConnectionsCount(), d.awareness.getStates().size) >= LIMITS.people) throw fail('board_full')
    connectionConfig.readOnly = !can(t.role, 'object.write')
    return { ...t, tokens: LIMITS.burst, tick: Date.now() }
  },
  async onLoadDocument({ document, documentName }: any) {
    const at = await load(documentName, document)
    const b: Live = {
      id: documentName, doc: document, pending: [], actors: new Set(), since: 0, writing: null, failing: false, gone: false, ...at,
      onState: ok => document.broadcastStateless(JSON.stringify({ t: 'log', ok })), onGone: () => kick(documentName),
    }
    live.set(documentName, b); watch(document); follow(document)
    // Heard from the document itself and not from the onChange hook, which runs a moment later: a call that flushes right after its edit must find it here.
    // The relay's changes are already logged by the instance that received them.
    document.on('update', (update: Uint8Array, o: any) => { if (o?.source !== 'redis' && !o?.loading) note(b, update, (o?.connection?.context ?? o?.context)?.u ?? 'server') })
  },
  async beforeUnloadDocument({ documentName }: any) { const b = live.get(documentName); if (b) { await flush(b); if (!ONE) await compact(b).catch(e => log('compaction failed', { board: b.id, error: e })) } },
  async afterUnloadDocument({ documentName, instance }: any) { if (!instance.documents.has(documentName)) live.delete(documentName) },

  async beforeSync({ connection, type }: any) {
    if (type !== 2) return
    const c = connection.context, now = Date.now()
    c.tokens = Math.min(LIMITS.burst, c.tokens + ((now - c.tick) / 1000) * LIMITS.perSecond) - 1; c.tick = now
    if (c.tokens < -LIMITS.burst * 5) { log('flooding', { board: c.b, user: c.u }); connection.webSocket.close(1008, 'slow down'); return }
    if (c.tokens < 0) await new Promise(r => setTimeout(r, 1000 / LIMITS.perSecond))
  },
  async beforeHandleAwareness({ states, removedClients, connection, document }: any) {
    if (!connection) return // relayed from another instance, checked there
    const c: Ticket = connection.context, others = document.awareness.getStates()
    const foreign = (id: number) => { const u = others.get(id)?.user; return u && u.id !== c.u }
    for (const [id, s] of states) {
      if (foreign(id) || JSON.stringify(s).length > 8000) { states.delete(id); continue }
      s.user = { id: c.u, name: c.name, colour: c.colour, role: c.role }
      if (Array.isArray(s.selection)) s.selection = s.selection.slice(0, 50)
    }
    for (const id of removedClients) if (foreign(id)) removedClients.delete(id)
  },
  async onDisconnect({ documentName, context }: any) { context.deaf?.(); const b = live.get(documentName); if (ONE && b) later(flush(b).then(() => (b.doc as Document).getConnections().length ? undefined : compact(b)).then(() => new Promise(r => setTimeout(r, 1000)))) },
  async onAwarenessUpdate({ document, added, updated, removed, transactionOrigin }: any) { if (ONE && transactionOrigin?.source !== 'redis') tellAware(document, [...added, ...updated, ...removed]) },
  async connected({ documentName, connectionInstance, context }: any) {
    if (ONE) { context.deaf = inside.listen!(); const b = live.get(documentName); if (b) { later(catchUp(b)); later(redis.publish('who', `${ID} ${b.id}`)) } }
    if (ONE) setTimeout(() => connectionInstance?.webSocket?.close(1012, 'restarting'), TURN + Math.random() * 10_000)
    if (live.get(documentName)?.failing) connectionInstance?.sendStateless(JSON.stringify({ t: 'log', ok: false })) },
  async onStateless({ payload }: any) { // browsers report what they measured
    try { const m = JSON.parse(payload); for (const k of ['latency', 'load'] as const) if (Number.isFinite(m[k]) && m[k] > 0 && m[k] < 60_000) { seen[k].push({ at: Date.now(), ms: m[k] }); if (seen[k].length > 5000) seen[k].splice(0, 2500) } } catch { /* not ours */ }
  },
  async onRequest({ request, response }: any) { await http(request, response); throw null },
} as any)
const hp = server.hocuspocus

/* ---------- between copies without a relay (apps/vercel) ---------- */
const moved = new Map<string, Set<number>>()
/** Cursors and selections, a few times a second. Edits need no message of their own: the log announces them. */
function tellAware(d: Document, ids: number[]) {
  let set = moved.get(d.name); if (set) return void ids.forEach(i => set!.add(i))
  moved.set(d.name, (set = new Set(ids)))
  setTimeout(() => { moved.delete(d.name); later(redis.publish('aware', `${ID} ${d.name} ${Buffer.from(encodeAwarenessUpdate(d.awareness, [...set!])).toString('base64')}`)) }, 60)
}
if (ONE) sub.on('message', (channel, m) => {
  if (channel === 'back') { for (const b of live.values()) { later(catchUp(b)); later(redis.publish('who', `${ID} ${b.id}`)) } return } // whatever was said before we listened
  if (channel === 'log') { const [id, from] = m.split(' '), b = live.get(id); if (b && from !== ID) later(catchUp(b)); return }
  const [from, id, data] = m.split(' '), d = channel === 'who' || channel === 'aware' ? live.get(id)?.doc as Document | undefined : undefined; if (!d || from === ID) return
  if (channel === 'aware') applyAwarenessUpdate(d.awareness, Buffer.from(data, 'base64'), { source: 'redis' })
  else if (d.getConnections().length) tellAware(d, [...d.awareness.getStates().keys()])
})

/** Closes sockets so that they come back with a new ticket. Nothing more is taken from them meanwhile. */
function kick(board: string | null, users?: string[]) {
  for (const d of hp.documents.values()) if (!board || d.name === board) for (const c of d.getConnections()) if (!users || users.includes(c.context.u)) { c.readOnly = true; c.webSocket.close(4403, 'access changed') }
}

/* ---------- internal endpoints ---------- */
const held = new Map<string, { conn: Promise<any>; timer?: NodeJS.Timeout; busy: number }>()
/** Keeps a board warm for a while after a call, so a burst of REST writes loads it once. */
async function withBoard<T>(id: string, fn: (d: Document, b: Live) => Promise<T>): Promise<T> {
  let h = held.get(id)
  if (!h) { h = { conn: hp.openDirectConnection(id, { u: 'server' }), busy: 0 }; held.set(id, h); h.conn.catch(() => held.delete(id)) }
  clearTimeout(h.timer); h.busy++
  try { const c = await h.conn; return await fn(c.document, live.get(id)!) } finally { if (!--h.busy) h.timer = setTimeout(() => release(id), 20_000) }
}
async function release(id: string) { const h = held.get(id); if (!h) return; held.delete(id); clearTimeout(h.timer); await h.conn.then(c => c.disconnect({ unloadImmediately: true })).catch(() => {}) }
class Refuse extends Error { status: number; code: string; constructor(status: number, code: string) { super(code); this.status = status; this.code = code } }

async function applyCall(id: string, m: any) {
  return withBoard(id, async (d, b) => {
    if (ONE) await catchUp(b)
    const by: string = m.by, o = local(by); let kept: string[] = [], version: any
    if (m.undo || m.redo) {
      const run = runsOf(d).get(m.undo ?? m.redo)
      if (!run) throw new Refuse(404, 'not_found')
      if (run.state === (m.undo ? 'undone' : 'applied')) throw new Refuse(409, 'conflict')
      if (run.version) return m.undo ? restore(d, b, run.version, by, m.name ?? '', run.id) : Promise.reject(new Refuse(409, 'conflict'))
      kept = flipRun(d, run.id, by, m.undo ? 'undone' : 'applied', o)?.kept ?? []
      await flush(b); return { kept }
    }
    let ops: Ops = { create: m.create ?? {}, patch: m.patch ?? {}, remove: m.remove ?? [] }; const O = objectsOf(d)
    if (ops.remove!.length) { const all = listObjects(d), at = new Map(all.map(x => [x.id, x])), r = removal(all, i => at.get(i), ops.remove!); ops = { ...ops, patch: { ...r.patch, ...ops.patch } } }
    for (const [k, j] of Object.entries(ops.create!)) if (k.length > 64 || !valid({ ...complete(j, by, 'a0'), id: k })) throw new Refuse(400, 'invalid')
    for (const [k, p] of Object.entries(ops.patch!)) { const cur = O.get(k); if (cur && !valid({ ...toJson(k, cur), ...Object.fromEntries(Object.entries(p).map(([f, v]) => [f, v ?? undefined])) })) throw new Refuse(400, 'invalid') }
    if (O.size + Object.keys(ops.create!).filter(k => !O.has(k)).length > LIMITS.objects) throw new Refuse(413, 'board_full')
    if (m.save && !(m.run && runsOf(d).has(m.run.id))) version = await saveVersion(b, m.save, m.save_name ?? null)
    // A person may have moved or removed something while a job ran: `expect` drops those patches, and frames nobody needs any more.
    if (m.expect) for (const [k, e] of Object.entries<any>(m.expect)) { const cur = O.get(k); if (!cur || cur.get('x') !== e.x || cur.get('y') !== e.y) delete ops.patch![k] }
    if (m.run) applyRun(d, m.run, ops, o); else apply(d, by, ops, o)
    if (m.look) d.transact(() => { for (const k of ['theme', 'grid', 'hand']) if (m.look[k] !== undefined) d.getMap('meta').set(k, m.look[k]) }, o)
    await flush(b)
    const objects: any = {}; if (!m.run) for (const k of [...Object.keys(ops.create!), ...Object.keys(ops.patch!)]) { const x = O.get(k); if (x) objects[k] = toJson(k, x) }
    return { objects, kept, version }
  })
}
async function restore(d: Document, b: Live, versionId: string, by: string, name: string, undoOf?: string) {
  const [v] = await sql`select id, name, kind, created_at, bytes from board_version where id = ${versionId} and board_id = ${b.id}`
  if (!v) throw new Refuse(404, 'not_found')
  const saved = await saveVersion(b, 'before_restore', null), then = docFrom(v.bytes), ops = difference(listObjects(d), listObjects(then)), id = newId('r')
  then.destroy()
  d.transact(() => {
    applyRun(d, { id, kind: 'restore', label: v.name ?? v.created_at.toISOString(), who: by, name, version: saved.id }, ops, local(by))
    if (undoOf) { const r = runsOf(d).get(undoOf); if (r) runsOf(d).set(undoOf, { ...r, state: 'undone' }) }
  }, local(by))
  await flush(b)
  return { run_id: id, saved_version_id: saved.id, kept: [], diff: { added: Object.keys(ops.create), removed: ops.remove, changed: Object.keys(ops.patch) } }
}
function stats() {
  const hour = Date.now() - 3_600_000, recent = (l: { at: number; ms: number }[]) => l.filter(x => x.at > hour).map(x => x.ms), lag = Math.max(0, ...[...live.values()].filter(b => b.pending.length).map(b => Date.now() - b.since))
  return { id: ID, up_since: started, connections: hp.getConnectionsCount() - held.size, boards: hp.getDocumentsCount(), memory: process.memoryUsage().rss, latency: recent(seen.latency).slice(-1000), load: recent(seen.load).slice(-1000), log_p95: p95(delays), log_lag: lag }
}
async function body(req: any) { const parts: Buffer[] = []; let n = 0; for await (const c of req) { n += c.length; if (n > 30e6) throw new Refuse(413, 'too_large'); parts.push(c) } return parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {} }
async function http(req: any, res: any) {
  const send = (status: number, data: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
  try {
    if (req.url === '/healthz') return send(stopping ? 503 : 200, { ok: !stopping, id: ID })
    if (!req.url.startsWith('/internal/') || !sameText(String(req.headers['x-internal-key'] ?? ''), E.INTERNAL_KEY)) return send(404, { code: 'not_found' })
    const r = await answer(req.url, () => body(req)); send(r.status, r.data)
  } catch (e) { log('request failed', { error: e }); send(503, { code: 'sync_unavailable' }) }
}
/** What the API and the worker ask, over the network or from the same process. */
export async function answer(url: string, body: () => Promise<any>): Promise<{ status: number; data: any }> {
  const send = (status: number, data: any) => ({ status, data })
  try {
    if (stopping) return send(503, { code: 'sync_unavailable' })
    if (url === '/internal/stats') return send(200, stats())
    const [, id, what] = /^\/internal\/boards\/([\w-]+)\/(apply|objects|versions)$/.exec(url) ?? []
    if (what === 'objects') return send(200, await withBoard(id, async (d, b) => { if (ONE) await catchUp(b); return { objects: listObjects(d), look: lookOf(d) } }))
    if (what === 'apply') return send(200, await applyCall(id, await body()))
    if (what === 'versions') { const m = await body(); return send(200, await withBoard(id, async (d, b) => { if (ONE) await catchUp(b); await flush(b); return m.restore ? restore(d, b, m.restore, m.by, m.name ?? '') : saveVersion(b, m.kind, m.name ?? null, [m.by]).then(async v => { if (m.kind === 'created') await compact(b); return v }) })) }
    return send(404, { code: 'not_found' })
  } catch (e: any) {
    if (e instanceof Refuse) return send(e.status, { code: e.code })
    if (e?.reason === 'not_found') return send(404, { code: 'not_found' })
    log('internal call failed', { url, error: e }); return send(503, { code: 'sync_unavailable' })
  }
}

/* ---------- messages from the API and the worker ---------- */
sub.subscribe('board:events', 'access:changed').catch(() => {})
sub.on('message', (channel, raw) => {
  if (channel !== 'board:events' && channel !== 'access:changed') return
  const m = JSON.parse(raw)
  if (channel === 'board:events') { hp.documents.get(m.board)?.relayStateless(JSON.stringify(m.event)); return }
  // {users, board?}: these people changed. {board}: everyone on it.
  for (const u of m.users ?? []) changed.set(u, Date.now())
  if (changed.size > 5000) for (const [u, at] of changed) if (Date.now() - at > TICKET_LIFE) changed.delete(u)
  kick(m.board ?? null, m.users)
})

let stopping = false
/** Who is on which board, for the faces on the boards page. */
function presence() {
  const out: Record<string, unknown[]> = {}
  for (const d of hp.documents.values()) { const at = new Map(d.getConnections().map((c: any) => [c.context.u, { id: c.context.u, name: c.context.name, colour: c.context.colour }])); if (at.size) out[d.name] = [...at.values()] }
  return JSON.stringify(out)
}
const pulse = ONE
  ? setInterval(() => { const p = presence(); if (p !== '{}') redis.set('presence:' + ID, p, 'EX', 15).catch(() => {}) }, 10_000)
  : setInterval(() => { beat(redis, ID, URL_).catch(() => {}); redis.set('presence:' + ID, presence(), 'EX', 4).catch(() => {}) }, 1000)
export const sockets = server.httpServer
// The balancer prefers whoever has the fewest connections, which is the one that is leaving: it takes nobody new.
const raw = new Set<import('node:stream').Duplex>()
if (!ONE) sockets.prependListener('upgrade', (_, s) => { if (stopping) s.destroy(); else { raw.add(s); s.on('close', () => raw.delete(s)) } })
if (!ONE) { await server.listen(); await beat(redis, ID, URL_).catch(() => {}) }
log('sync ready', { id: ID, port: PORT })

/** Leave in order: no new calls, everything written, sockets closed with "restarting". */
async function stop() {
  if (stopping) return
  stopping = true; clearInterval(pulse); setTimeout(() => process.exit(1), 15_000).unref()
  await unbeat(redis, ID, URL_).catch(() => {}); await redis.del('presence:' + ID).catch(() => {})
  await Promise.all([...live.values()].map(b => flush(b).catch(e => log('unsaved on exit, browsers still hold it', { board: b.id, error: e }))))
  for (const d of hp.documents.values()) for (const c of d.getConnections()) c.webSocket.close(1012, 'restarting')
  setTimeout(() => raw.forEach(s => s.destroy()), 300) // those that were still logging in; what they had to say they say again
  await Promise.all([...held.keys()].map(release))
  await Promise.all([...live.values()].map(b => flush(b).then(() => compact(b)).catch(() => {})))
  await server.destroy().catch(() => {})
  await sql.end({ timeout: 5 }); log('sync stopped', { id: ID }); process.exit(0)
}
process.on('SIGTERM', stop); process.on('SIGINT', stop)
process.on('unhandledRejection', e => log('unhandled', { error: e }))
