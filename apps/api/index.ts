import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { USER_COLOURS, newId, type Role } from '@mirro/contracts'
import { ONE, later, log } from '@mirro/contracts/server'
import { EVAL, Oops, address, limit, missing, newSession, onError, redis, sql, sub, sync, type Env } from './core.ts'
import { accounts, invites, workspaces } from './accounts.ts'
import { boards, makeBoard, share } from './boards.ts'
import { ai, comments, frames, notifications, queue } from './talk.ts'
import { votes } from './votes.ts'

export const app = new Hono<Env>(), ID = process.env.INSTANCE ?? 'api-' + process.pid, PORT = +(process.env.PORT ?? 3000)
app.onError(onError)
app.notFound(c => onError(missing(), c))
app.use('*', async (c, next) => { await next(); c.header('X-Content-Type-Options', 'nosniff'); if (!c.res.headers.has('cache-control')) c.header('Cache-Control', 'no-store') })
app.use('/api/*', bodyLimit({ maxSize: 8 * 1024 * 1024, onError: c => onError(new Oops(413, 'too_large', 'This is too large to send.'), c) }))

// There is no steady process on Vercel, so once an hour somebody's request brings the tidying with it.
let tidied = !ONE
app.use('/api/*', async (_, next) => { if (!tidied) { tidied = true; later(redis.set('tidied', '1', 'EX', 3600, 'NX').then(ok => ok ? tidy() : undefined)) } await next() })

app.post('/api/eval/session', async c => {
  if (!EVAL) throw missing()
  await limit('eval:' + address(c), 120, 60)
  const roles: Role[] = ['owner', 'editor', 'commenter', 'viewer'], names = ['Owner', 'Editor', 'Commenter', 'Viewer'], ws = newId('w'), out: Record<string, string> = {}, users: any[] = []
  for (const [i, r] of roles.entries()) { const id = newId('u'); users.push({ id, email: `${id}@eval.invalid`.toLowerCase(), name: `${names[i]} (eval)`, colour: USER_COLOURS[i], password_hash: '!', role: r }) } // "!" matches no password
  await sql.begin(async t => {
    await t`insert into workspace (id, slug, name) values (${ws}, ${'eval-' + ws.slice(2).toLowerCase()}, 'Evaluation')`
    for (const { role, ...u } of users) { await t`insert into app_user ${t(u)}`; await t`insert into workspace_member values (${ws}, ${u.id}, ${role})` }
  })
  const b = await makeBoard(users[0], { id: ws, default_access: 'editor' }, { id: newId('b'), title: 'Evaluation board', is_eval: true })
  for (const u of users) out[u.role + '_token'] = await newSession(u.id, 48)
  return c.json({ board_id: b.id, ...out }, 201)
})

/* ---------- service ---------- */
const timed = async (f: () => Promise<unknown>) => { const at = performance.now(); try { await Promise.race([f(), new Promise((_, no) => setTimeout(no, 2000))]); return { ok: true, ms: Math.round(performance.now() - at) } } catch { return { ok: false, ms: null } } }
async function checks() {
  const [postgres, cache, inst] = await Promise.all([timed(() => sql`select 1`), timed(() => redis.ping()), sync.instances(true)])
  return { postgres, redis: cache, sync: { ok: inst.length > 0, instances: inst.length } }
}
app.get('/healthz', c => c.json({ ok: true, id: ID }))
app.get('/readyz', async c => { const r = await checks(), ok = r.postgres.ok && r.redis.ok && r.sync.ok; return c.json({ ok, checks: r }, ok ? 200 : 503) })
const p95 = (l: number[]) => (l.length ? Math.round(l.sort((a, b) => a - b)[Math.floor(l.length * 0.95)]) : null)
let last: { at: number; data: any } | null = null
app.get('/api/status', async c => {
  if (last && Date.now() - last.at < 1000) return c.json(last.data)
  const alive = async (k: string) => ONE ? 1 : redis.zcount(k, Date.now() - 5000, '+inf').catch(() => 0)
  const [ok, inst, api, worker, waiting] = await Promise.all([checks(), sync.instances(true), alive('api:alive'), alive('worker:alive'), queue.getWaitingCount().catch(() => null)])
  const s = (await Promise.all(inst.map(i => sync.call(i.url + '/internal/stats', 'GET', undefined, 2000).catch(() => null)))).filter(Boolean)
  const data = {
    services: { api: { ok: true, instances: Math.max(1, api) }, sync: { ok: s.length > 0, instances: s.length }, postgres: ok.postgres, redis: ok.redis, worker: { ok: worker > 0, instances: worker, waiting } },
    instances: s.map((x: any) => ({ id: x.id, up_since: x.up_since, connections: x.connections, boards: x.boards, memory: x.memory })).sort((a: any, b: any) => a.id.localeCompare(b.id)),
    latency: p95(s.flatMap((x: any) => x.latency)), load: p95(s.flatMap((x: any) => x.load)), log_lag: s.length ? Math.max(...s.map((x: any) => Math.max(x.log_lag, x.log_p95 ?? 0))) : null, eval_hooks: EVAL, at: new Date().toISOString(),
  }
  last = { at: Date.now(), data }; return c.json(data)
})

// after the public routes above: these ask who is calling
for (const r of [accounts, workspaces, invites, share, boards, comments, notifications, ai, votes, frames]) app.route('/api', r as any)

/* ---------- housekeeping ---------- */
async function tidy() {
  await sql`delete from session where expires_at < now()`
  await sql`delete from board where trashed_at < now() - interval '30 days'`
  await sql`delete from workspace w where slug like 'eval-%' and created_at < now() - interval '7 days' and not exists (select 1 from board b where b.workspace_id = w.id and not b.is_eval)`
  await sql`delete from kv where until < now()`
  await sql`delete from notification where created_at < now() - interval '90 days'`
}
if (!ONE) setInterval(() => void tidy().catch(e => log('tidy failed', { error: e })), 3_600_000).unref()
const pulse = ONE ? undefined : setInterval(() => void redis.zadd('api:alive', Date.now(), ID).catch(() => {}), 2000)
const server = ONE ? null : serve({ fetch: app.fetch, port: PORT }, () => log('api ready', { id: ID, port: PORT }))
let stopping = false
async function stop() {
  if (stopping) return
  stopping = true; clearInterval(pulse); setTimeout(() => process.exit(0), 5000).unref()
  await redis.zrem('api:alive', ID).catch(() => {}); server?.close(); (server as any)?.closeIdleConnections?.()
  await queue.close().catch(() => {}); await sql.end({ timeout: 3 }); redis.disconnect(); sub.disconnect(); process.exit(0)
}
if (!ONE) { process.on('SIGTERM', stop); process.on('SIGINT', stop) } // the sync part leaves in order for both
process.on('unhandledRejection', e => log('unhandled', { error: e }))
