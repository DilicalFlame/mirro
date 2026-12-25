import { createHash, randomBytes } from 'node:crypto'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import { getConnInfo } from '@hono/node-server/conninfo'
import { Redis } from 'ioredis'
import postgres from 'postgres'
import { NEEDS, can, newId, z, type Action, type BoardEvent, type Role } from '@mirro/contracts'
import { SyncError, dbUrl, env, inside, later, syncClient } from '@mirro/contracts/server'

export const E = env('DATABASE_URL', 'REDIS_URL', 'TICKET_SECRET', 'INTERNAL_KEY', 'PUBLIC_URL')
export const ORIGINS = E.PUBLIC_URL.split(','), SITE = ORIGINS[0], EVAL = process.env.EVAL_HOOKS === '1'
export const sql: ReturnType<typeof postgres> = inside.sql ?? postgres(dbUrl(E.DATABASE_URL), { max: 12, onnotice: () => {} })
export const redis = inside.redis ?? new Redis(E.REDIS_URL, { maxRetriesPerRequest: 1 }), sub = inside.redis ?? new Redis(E.REDIS_URL)
redis.on('error', () => {}); sub.on('error', () => {})
export const sync = syncClient(redis, E.INTERNAL_KEY)

export type User = { id: string; email: string | null; name: string; colour: string; guest: boolean; notify: any; is_eval?: boolean }
export type Board = { id: string; workspace_id: string; title: string; workspace_access: Role | null; created_by: string; is_eval: boolean; trashed_at: Date | null; updated_at: Date; created_at: Date; head_seq: string; role: Role; ws_name: string; ws_slug: string; ws_role: Role | null; links_allowed: boolean }
export type Env = { Variables: { user: User; token: string; board: Board; ws: any } }
export type C = Context<Env>

/* ---------- errors ---------- */
export class Oops extends Error { status: number; code: string; more: object; constructor(status: number, code: string, message: string, more: object = {}) { super(message); this.status = status; this.code = code; this.more = more } }
export const missing = () => new Oops(404, 'not_found', 'This is not here, or you cannot see it.')
export const tooLow = (needs: Role, has: Role | null, what = 'This') => new Oops(403, 'role_too_low', `${what} needs the ${needs} role.`, { needs, has })
export function onError(e: Error, c: Context) {
  let o = e as Oops
  if (e instanceof SyncError) o = e.status === 413 ? new Oops(413, 'board_full', 'A board holds up to 10,000 objects.') : e.status === 400 ? new Oops(400, 'invalid', 'One of the objects is not valid.') : e.status === 404 ? missing() : e.status === 409 ? new Oops(409, 'conflict', 'This has already been done.') : new Oops(503, 'sync_unavailable', 'The board service is starting. Try again.')
  else if (!(e instanceof Oops)) { const code = (e as any).code; if (/^(ECONNREFUSED|CONNECTION|ECONNRESET|CONNECT_TIMEOUT)/.test(code ?? '')) o = new Oops(503, 'unavailable', 'The database does not answer. Try again.'); else { console.error(JSON.stringify({ at: new Date().toISOString(), msg: 'request failed', path: c.req.path, error: e.message, stack: e.stack?.split('\n')[1]?.trim() })); o = new Oops(500, 'failed', 'The server could not finish this. Try again.') } }
  if (o.status === 429) c.header('Retry-After', String((o.more as any).retry ?? 60))
  return c.json({ error: { code: o.code, message: o.message, ...o.more } }, o.status as any)
}
export async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const raw = await c.req.text(); let json: unknown = {}
  try { if (raw) json = JSON.parse(raw) } catch { throw new Oops(400, 'invalid', 'The body is not valid JSON.') }
  const r = schema.safeParse(json)
  if (r.success) return r.data
  const fields: Record<string, string> = {}; for (const i of r.error.issues) fields[i.path.join('.') || 'body'] ??= i.message
  throw new Oops(400, 'invalid', Object.values(fields)[0], { fields })
}

/* ---------- identity ---------- */
export const hash = (s: string) => createHash('sha256').update(s).digest()
/** Creates may carry an Idempotency-Key: the same key makes the same id, so a repeat finds the first result. */
export function idFor(c: C, prefix: string, given?: string) {
  const key = c.req.header('idempotency-key'); if (given || !key) return given ?? newId(prefix)
  return prefix + '_' + createHash('sha256').update(c.get('user').id + c.req.path + key).digest('hex').slice(0, 16)
}
export async function newSession(user: string, hours: number) {
  const token = 'mrt_' + randomBytes(32).toString('base64url')
  await sql`insert into session (token_hash, user_id, expires_at) values (${hash(token)}, ${user}, now() + ${hours} * interval '1 hour')`
  return token
}
export async function who(c: Context): Promise<{ user: User; token: string } | null> {
  const head = c.req.header('authorization'), bearer = head?.startsWith('Bearer ') ? head.slice(7) : null, token = head ? bearer : getCookie(c, 'mirro')
  if (!token) return null
  if (!head && !['GET', 'HEAD'].includes(c.req.method) && !ORIGINS.includes(c.req.header('origin') ?? '')) throw new Oops(403, 'origin', 'This request came from another site.')
  const [u] = await sql<any[]>`select u.id, u.email, u.name, u.colour, u.guest, u.notify, u.last_active_at from session s join app_user u on u.id = s.user_id where s.token_hash = ${hash(token)} and s.expires_at > now()`
  if (!u) return null
  if (!u.last_active_at || Date.now() - u.last_active_at > 60_000) later(sql`update app_user set last_active_at = now() where id = (select id from app_user where id = ${u.id} and coalesce(last_active_at < now() - interval '1 minute', true) for update skip locked)`) // many requests at once: one of them does it, and none waits
  return { user: u, token }
}
export const signedIn: MiddlewareHandler<Env> = async (c, next) => {
  const w = await who(c); if (!w) throw new Oops(401, 'signed_out', 'Log in to continue.')
  c.set('user', w.user); c.set('token', w.token); await next()
}

/* ---------- roles: read from the database for every request ---------- */
export const linkOn = sql`l.revoked_at is null and (l.expires_at is null or l.expires_at > now())`
export async function boardFor(user: string, id: string): Promise<Board | null> {
  const [b] = await sql<any[]>`select b.*, w.name as ws_name, w.slug as ws_slug, w.links_allowed, wm.role as ws_role, greatest(
      case when wm.role = 'owner' then 'owner'::role end,
      case when wm.role is not null and b.workspace_access is not null then least(wm.role, b.workspace_access) end,
      bm.role,
      (select max(l.role) from share_use s join share_link l on l.id = s.link_id where s.user_id = ${user} and l.board_id = b.id and w.links_allowed and ${linkOn})) as role
    from board b join workspace w on w.id = b.workspace_id
    left join workspace_member wm on wm.workspace_id = b.workspace_id and wm.user_id = ${user}
    left join board_member bm on bm.board_id = b.id and bm.user_id = ${user} where b.id = ${id}`
  return b?.role ? b : null
}
/** Boards this person was let into one by one, by a role on the board or by a link. */
export const letInto = (user: string) => sql`select board_id from board_member where user_id = ${user} union select l.board_id from share_use s join share_link l on l.id = s.link_id where s.user_id = ${user} and ${linkOn}`
/** 404 when the board cannot be seen, so ids reveal nothing; 403 only when the role is too low. */
export async function need(c: C, id: string, action: Action, trashed = false): Promise<Board> {
  const b = await boardFor(c.get('user').id, id)
  if (!b || (b.trashed_at && !(trashed && can(b.role, 'board.update')))) throw missing()
  if (!can(b.role, action)) throw tooLow(NEEDS[action], b.role, { 'object.write': 'Editing', 'comment.write': 'Commenting', 'ai.run': 'The facilitator', 'board.share': 'Sharing', 'version.read': 'History', 'version.restore': 'Restoring', 'board.update': 'Changing the board', 'board.delete': 'Deleting for good', 'board.read': 'Opening' }[action])
  if (!b.is_eval) await limit('u:' + c.get('user').id, 1200, 60)
  c.set('board', b); return b
}
export async function workspace(c: C, id: string, min: Role = 'viewer') {
  const [w] = await sql<any[]>`select w.*, m.role from workspace w join workspace_member m on m.workspace_id = w.id and m.user_id = ${c.get('user').id} where w.id = ${id} or w.slug = ${id}`
  if (!w) throw missing()
  const order = { viewer: 1, commenter: 2, editor: 3, owner: 4 } as const
  if (order[w.role as Role] < order[min]) throw tooLow(min, w.role)
  await limit('u:' + c.get('user').id, 1200, 60)
  return w
}
/** Everyone who can open a board, each with the highest role and where it comes from. */
export const peopleOf = (board: string) => sql<any[]>`select distinct on (p.user_id) u.id, u.name, u.colour, u.email, u.guest, p.role, p.via, p.given from (
    select m.user_id, case when m.role = 'owner' then 'owner'::role else least(m.role, b.workspace_access) end as role, 'workspace' as via, 1 as o, null::role as given from board b join workspace_member m on m.workspace_id = b.workspace_id where b.id = ${board} and (m.role = 'owner' or b.workspace_access is not null)
    union all select user_id, role, 'board', 0, role from board_member where board_id = ${board}
    union all select s.user_id, l.role, 'link', 2, null from share_use s join share_link l on l.id = s.link_id join board b on b.id = l.board_id join workspace w on w.id = b.workspace_id where l.board_id = ${board} and w.links_allowed and ${linkOn}
  ) p join app_user u on u.id = p.user_id order by p.user_id, p.role desc, p.o`

/* ---------- limits ---------- */
export function address(c: Context) {
  const from = getConnInfo(c as any).remote.address ?? '', near = /^(::1|127\.|::ffff:(127|10|172|192)\.|10\.|172\.|192\.168\.)/.test(from)
  return (near && c.req.header('x-forwarded-for')?.split(',').pop()?.trim()) || from // only our own proxy may name the visitor
}
export async function limit(key: string, max: number, seconds: number, words = 'Too many requests. Wait a moment.') {
  let n = 0; const k = `rl:${key}:${seconds}`
  try { n = await redis.incr(k); if (n === 1) await redis.expire(k, seconds) } catch { return } // without Redis nobody is locked out
  if (n > max) throw new Oops(429, 'slow_down', words, { retry: Math.max(1, await redis.ttl(k).catch(() => seconds)) })
}

/* ---------- telling others ---------- */
const publish = (channel: string, m: unknown) => redis.publish(channel, JSON.stringify(m)).catch(() => {})
export const toBoard = (board: string, event: BoardEvent) => publish('board:events', { board, event })
export const toUser = (user: string, event: object) => publish('user:events', { user, event })
/** Open sockets of these people close and come back with a new ticket. */
export const accessChanged = (users: string[] | undefined, board?: string) => { users?.forEach(u => toUser(u, { t: 'access', board })); return publish('access:changed', { users, board }) }

export async function notify(users: string[], n: { kind: 'mention' | 'reply' | 'job' | 'access' | 'added' | 'invite'; role?: Role; actor?: string; board?: string; thread?: string; comment?: string; body: string; link?: string }) {
  const list = [...new Set(users)].filter(u => u && u !== n.actor)
  if (!list.length) return
  const want = ['mention', 'reply', 'job'].includes(n.kind) ? sql`and (notify->>${n.kind})::boolean is distinct from false` : sql``
  for (const { id } of await sql`select id from app_user where id in ${sql(list)} ${want}`) {
    await sql`insert into notification (id, user_id, kind, actor_id, board_id, thread_id, comment_id, body, link, role) values (${newId('n')}, ${id}, ${n.kind}, ${n.actor ?? null}, ${n.board ?? null}, ${n.thread ?? null}, ${n.comment ?? null}, ${n.body.slice(0, 300)}, ${n.link ?? null}, ${n.role ?? null})`
    void toUser(id, { t: 'notification', unread: await unread(id) })
  }
}
export const unread = async (user: string) => (await sql`select count(*)::int as n from notification where user_id = ${user} and read_at is null`)[0].n as number
export const page = (c: Context) => { const [at, id] = (c.req.query('cursor') ?? '').split('_~'); return at && !isNaN(+new Date(at)) ? { at, id } : null }
/** Postgres keeps microseconds and a Date does not, so the cursor carries the text form. */
export const paged = <T extends { cur?: string }>(rows: T[], size: number) => { const more = rows.length > size, items = rows.slice(0, size), next = more ? items[size - 1].cur! : null; items.forEach(r => delete r.cur); return { items, next } }
export const cur = (col: any, id: any) => sql`to_char(${col} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '_~' || ${id}`
