import { EventEmitter } from 'node:events'
import postgres from 'postgres'
import { dbUrl, later, log } from '@mirro/contracts/server'

/* What Redis does for the separate services, done by Postgres. A burst of requests starts a hundred copies of the function. Through Redis every edit would
   go to all of them, which costs more than a small plan has; here only copies with somebody connected listen, and they read what is new from the log. */
const url = dbUrl(process.env.DATABASE_URL!), quiet = { onnotice: () => {} }, CHANNEL = 'mirro', LONG = 7500 // Postgres takes 8000 bytes
const pool = postgres(url, { max: 2, prepare: false, ...quiet }) // one pool for the whole copy; names of statements clash behind the pooler
const REFUSED = ['53200', '53300', '57P03', '08P01'] // no memory, no connection to spare, starting, or the pooler could not log in: the statement was not done
/** A small Postgres that a hundred copies ask at once refuses some. They ask again a little later. */
export const sql = new Proxy(pool, { apply(_, self, args: any) {
  const first: any = Reflect.apply(pool as any, self, args); if (!args[0]?.raw) return first
  const then = first.then
  first.then = (ok: any, no: any) => then.call(first, (x: any) => x, async (e: any) => {
    for (let i = 1; REFUSED.includes(e?.code) && i < 16; i++) { await new Promise(r => setTimeout(r, i * 100 * (1 + Math.random()))); try { return await Reflect.apply(pool as any, self, args) } catch (again) { e = again } }
    throw e
  }).then(ok, no)
  return first
} }) as typeof pool
const bell = new EventEmitter(); bell.setMaxListeners(0)
const until = (s: number) => sql`now() + make_interval(secs => ${s})`

async function ring(raw: string) {
  if (raw[0] === '#') { const [r] = await sql`select v from kv where k = ${raw.slice(1)}`; if (!r) return; raw = r.v }
  const [channel, message] = JSON.parse(raw); bell.emit('message', channel, message)
}
let line: ReturnType<typeof postgres> | null = null, open = 0
/** Listens while somebody is connected. The pooler cannot pass notifications on, so this is a connection of its own. */
export function listen() {
  if (!open++) { line = postgres(url.replace('-pooler.', '.'), { max: 1, ...quiet }); line.listen(CHANNEL, raw => void ring(raw).catch(() => {}), () => bell.emit('message', 'back', '')).catch(e => log('cannot listen', { error: e })) }
  let left = false
  return () => { if (left) return; left = true; if (!--open) { const l = line; line = null; if (l) later(l.end({ timeout: 1 })) } }
}

const local = new Map<string, { n: number; until: number }>() // the generous limit on every request is kept here: it is not worth a query each time
export const bus = {
  on: (e: string, f: (...a: any[]) => void) => { if (e === 'message') bell.on('message', f) },
  subscribe: async () => 0, disconnect: () => {}, ping: () => sql`select 1 from kv limit 1`,
  async publish(channel: string, message: string) {
    // a ticket is good for a minute on any copy, also on one that was not listening
    if (channel === 'access:changed') { const m = JSON.parse(message); for (const k of m.users ?? ['board:' + m.board]) await bus.set('changed:' + k, String(Date.now()), 'EX', 120) }
    let raw = JSON.stringify([channel, message])
    if (Buffer.byteLength(raw) > LONG) { const k = 'm:' + crypto.randomUUID(); await bus.set(k, raw, 'EX', 60); raw = '#' + k }
    await sql`select pg_notify(${CHANNEL}, ${raw})`; return 1
  },
  async incr(k: string) {
    if (k.startsWith('rl:u:')) { let o = local.get(k); if (!o || o.until < Date.now()) { if (local.size > 5000) local.clear(); local.set(k, (o = { n: 0, until: Date.now() + 60_000 })) } return ++o.n }
    const [r] = await sql`insert into kv values (${k}, '1', ${until(86_400)}) on conflict (k) do update set v = case when kv.until < now() then '1' else (kv.v::int + 1)::text end, until = case when kv.until < now() then excluded.until else kv.until end returning v`
    return +r.v
  },
  expire: (k: string, s: number) => local.has(k) ? 1 : sql`update kv set until = ${until(s)} where k = ${k}`,
  async ttl(k: string) { if (local.has(k)) return 60; const [r] = await sql`select extract(epoch from until - now())::int as s from kv where k = ${k}`; return r?.s ?? -2 },
  async get(k: string) { const [r] = await sql`select v from kv where k = ${k} and until > now()`; return r?.v ?? null },
  async set(k: string, v: string, _: 'EX', s: number, once?: 'NX') {
    const r = await sql`insert into kv values (${k}, ${v}, ${until(s)}) on conflict (k) do update set v = excluded.v, until = excluded.until ${once ? sql`where kv.until < now()` : sql``} returning k`
    return r.length ? 'OK' : null
  },
  mget: async (keys: string[]) => (await sql`select v from kv where k in ${sql(keys)} and until > now()`).map(r => r.v as string),
  keys: async (start: string) => (await sql`select k from kv where starts_with(k, ${start}) and until > now()`).map(r => r.k as string),
}
