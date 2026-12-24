import { Hono } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import { hash as argon, verify } from '@node-rs/argon2'
import { randomBytes } from 'node:crypto'
import { USER_COLOURS, can, http, newId } from '@mirro/contracts'
import { Oops, SITE, accessChanged, address, boardFor, body, hash, letInto, limit, linkOn, missing, newSession, notify, signedIn, sql, toUser, unread, who, workspace, type C, type Env, type User } from './core.ts'

const COMMON = new Set('1234567890 0123456789 12345678910 123456789a password12 password123 password1234 passwordpassword qwertyuiop qwerty1234 qwerty12345 qwertyuiop123 1q2w3e4r5t 1qaz2wsx3edc iloveyou12 iloveyou123 letmein123 welcome123 welcome1234 administrator admin12345 abcdefghij abcd123456 1111111111 0000000000 football123 sunshine123 princess123 monkey12345 changeme123 mirromirro'.split(' '))
const DAYS30 = 30 * 24
export const colourFor = (id: string) => USER_COLOURS[hash(id)[0] % USER_COLOURS.length]
export const say = (u: User) => ({ id: u.id, name: u.name, email: u.email, colour: u.colour, guest: u.guest, notify: u.notify })
export function cookie(c: C, token: string) { setCookie(c, 'mirro', token, { httpOnly: true, secure: SITE.startsWith('https'), sameSite: 'Lax', path: '/', maxAge: DAYS30 * 3600 }) }
const none = await argon(randomBytes(16)) // compared when the email is unknown, so both answers take as long

export const accounts = new Hono<Env>()
  .post('/auth/signup', async c => {
    await limit('signup:' + address(c), 30, 3600)
    const b = await body(c, http.signup), id = newId('u')
    if (COMMON.has(b.password.toLowerCase()) || b.password.toLowerCase() === b.email) throw new Oops(400, 'invalid', 'This password is very common. Choose another.', { fields: { password: 'This password is very common. Choose another.' } })
    const [u] = await sql<any[]>`insert into app_user (id, email, name, colour, password_hash) values (${id}, ${b.email}, ${b.name}, ${colourFor(id)}, ${await argon(b.password)}) on conflict (email) do nothing returning *`
    if (!u) throw new Oops(409, 'conflict', 'This email already has an account. Log in?', { fields: { email: 'This email already has an account. Log in?' } })
    cookie(c, await newSession(id, DAYS30))
    return c.json(say(u), 201)
  })
  .post('/auth/login', async c => {
    const b = await body(c, http.login), ip = address(c), k = 'login:' + ip
    const [u] = await sql<any[]>`select * from app_user where email = ${b.email}`
    const ok = await verify(u?.password_hash ?? none, b.password).catch(() => false)
    if (!ok || !u) { await limit(k, 10, 900, 'Too many tries. Wait 5 minutes.'); throw new Oops(401, 'signed_out', 'That email and password do not match.') }
    cookie(c, await newSession(u.id, DAYS30))
    return c.json(say(u))
  })
  .post('/auth/logout', signedIn, async c => { await sql`delete from session where token_hash = ${hash(c.get('token'))}`; deleteCookie(c, 'mirro', { path: '/' }); return c.body(null, 204) })
  .get('/me', signedIn, async c => {
    const u = c.get('user')
    const workspaces = await sql`select w.id, w.slug, w.name, m.role from workspace_member m join workspace w on w.id = m.workspace_id where m.user_id = ${u.id} order by w.created_at`
    const [{ shared }] = await sql`select exists (select 1 from board b where b.trashed_at is null and b.id in (${letInto(u.id)}) and not exists (select 1 from workspace_member m where m.workspace_id = b.workspace_id and m.user_id = ${u.id})) as shared` // boards outside their workspaces
    return c.json({ user: say(u), workspaces, shared, unread: await unread(u.id) })
  })
  .patch('/me', signedIn, async c => {
    const b = await body(c, http.me), u = c.get('user')
    const [n] = await sql<any[]>`update app_user set name = ${b.name ?? u.name}, colour = ${b.colour ?? u.colour}, notify = ${sql.json({ ...u.notify, ...b.notify })} where id = ${u.id} returning *`
    if (b.name || b.colour) await accessChanged([u.id]) // sockets come back with the new name in their ticket
    return c.json(say(n))
  })

/* ---------- workspaces ---------- */
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'team'
const wsOut = (w: any) => ({ id: w.id, slug: w.slug, name: w.name, default_access: w.default_access, links_allowed: w.links_allowed, role: w.role, created_at: w.created_at })
async function freeSlug(s: string) { const taken = new Set((await sql`select slug from workspace where slug = ${s} or slug like ${s + '-%'}`).map(r => r.slug)); if (!taken.has(s) && s !== 'new') return s; for (let i = 2; ; i++) if (!taken.has(`${s}-${i}`)) return `${s}-${i}` }
async function lastOwner(ws: string, user: string) { const [r] = await sql`select count(*) filter (where role = 'owner' and user_id <> ${user})::int as others, bool_or(user_id = ${user} and role = 'owner') as me from workspace_member where workspace_id = ${ws}`; if (r.me && !r.others) throw new Oops(409, 'last_owner', 'A workspace needs an owner. Make someone else an owner first.') }
export const inviteOut = (i: any) => ({ id: i.id, email: i.email, role: i.role, expires_at: i.expires_at })

export const workspaces = new Hono<Env>()
  .use('/workspaces/*', signedIn).use('/workspaces', signedIn)
  .get('/workspaces', async c => c.json({ items: await sql`select w.id, w.slug, w.name, m.role, (select count(*)::int from workspace_member x where x.workspace_id = w.id) as member_count from workspace_member m join workspace w on w.id = m.workspace_id where m.user_id = ${c.get('user').id} order by w.created_at`, next: null }))
  .post('/workspaces', async c => {
    const u = c.get('user'); if (u.guest) throw new Oops(403, 'role_too_low', 'Create an account to make a workspace.')
    const b = await body(c, http.workspace), slug = b.slug ?? (await freeSlug(slugify(b.name))), id = newId('w')
    if (slug === 'new') throw new Oops(409, 'conflict', 'This address is taken.', { suggestion: await freeSlug('new-team'), fields: { slug: 'This address is taken.' } })
    const w = await sql.begin(async t => { const [w] = await t`insert into workspace (id, slug, name) values (${id}, ${slug}, ${b.name}) on conflict (slug) do nothing returning *`; if (w) await t`insert into workspace_member values (${id}, ${u.id}, 'owner')`; return w })
    if (!w) throw new Oops(409, 'conflict', 'This address is taken.', { suggestion: await freeSlug(slug), fields: { slug: 'This address is taken.' } })
    return c.json(wsOut({ ...w, role: 'owner' }), 201)
  })
  .get('/workspaces/:id', async c => { const w = await workspace(c, c.req.param('id')); const [n] = await sql`select (select count(*)::int from board where workspace_id = ${w.id}) as boards, (select count(*)::int from workspace_member where workspace_id = ${w.id}) as members, (select count(*)::int from share_link l join board b on b.id = l.board_id where b.workspace_id = ${w.id} and ${linkOn}) as links`; return c.json({ ...wsOut(w), counts: n }) })
  .patch('/workspaces/:id', async c => {
    const w = await workspace(c, c.req.param('id'), 'owner'), b = await body(c, http.workspacePatch)
    const [n] = await sql`update workspace set name = ${b.name ?? w.name}, default_access = ${b.default_access === undefined ? w.default_access : b.default_access}, links_allowed = ${b.links_allowed ?? w.links_allowed} where id = ${w.id} returning *`
    if (b.links_allowed === false) {
      const guests = await sql`select distinct s.user_id from share_use s join share_link l on l.id = s.link_id join board b on b.id = l.board_id where b.workspace_id = ${w.id} and ${linkOn}`
      await sql`update share_link set revoked_at = now() where revoked_at is null and board_id in (select id from board where workspace_id = ${w.id})`
      await accessChanged(guests.map(g => g.user_id))
    }
    return c.json(wsOut({ ...n, role: w.role }))
  })
  .delete('/workspaces/:id', async c => {
    const w = await workspace(c, c.req.param('id'), 'owner'), b = await body(c, http.confirm)
    if (b.confirm !== w.slug && b.confirm !== w.name) throw new Oops(400, 'invalid', 'The name does not match.', { fields: { confirm: 'The name does not match.' } })
    const boards = await sql`select id from board where workspace_id = ${w.id}`, people = await sql`select user_id from workspace_member where workspace_id = ${w.id}`
    await sql`delete from workspace where id = ${w.id}`
    for (const x of boards) await accessChanged(undefined, x.id)
    people.forEach(p => toUser(p.user_id, { t: 'access' }))
    return c.body(null, 204)
  })
  .get('/workspaces/:id/members', async c => {
    const w = await workspace(c, c.req.param('id'))
    const items = (await sql`select u.id, u.name, u.email, u.colour, m.role, u.last_active_at from workspace_member m join app_user u on u.id = m.user_id where m.workspace_id = ${w.id} order by m.role desc, u.name`).map(({ role, last_active_at, ...user }) => ({ user, role, last_active_at }))
    const invites = w.role === 'owner' ? (await sql`select * from workspace_invite where workspace_id = ${w.id} and board_id is null and accepted_at is null and expires_at > now() order by expires_at desc`).map(inviteOut) : []
    return c.json({ items, invites, next: null })
  })
  .patch('/workspaces/:id/members/:user', async c => {
    const w = await workspace(c, c.req.param('id'), 'owner'), { role } = await body(c, http.role), user = c.req.param('user')
    if (role !== 'owner') await lastOwner(w.id, user)
    const [m] = await sql`update workspace_member set role = ${role} where workspace_id = ${w.id} and user_id = ${user} returning user_id, role`
    if (!m) throw missing()
    await accessChanged([user]); return c.json(m)
  })
  .delete('/workspaces/:id/members/:user', async c => {
    const user = c.req.param('user'), me = user === c.get('user').id, w = await workspace(c, c.req.param('id'), me ? 'viewer' : 'owner')
    await lastOwner(w.id, user)
    await sql.begin(async t => { await t`delete from board_member where user_id = ${user} and board_id in (select id from board where workspace_id = ${w.id})`; await t`delete from workspace_member where workspace_id = ${w.id} and user_id = ${user}` })
    await accessChanged([user]); return c.body(null, 204)
  })
  .post('/workspaces/:id/invites', async c => {
    const w = await workspace(c, c.req.param('id'), 'owner'), b = await body(c, http.invites), u = c.get('user'), items = []
    const here = new Set((await sql`select u.email from workspace_member m join app_user u on u.id = m.user_id where m.workspace_id = ${w.id}`).map(r => r.email))
    for (const email of b.emails?.length ? new Set(b.emails) : [null]) {
      if (email && here.has(email)) continue
      const token = randomBytes(24).toString('base64url'), id = newId('i')
      if (email) await sql`delete from workspace_invite where workspace_id = ${w.id} and board_id is null and email = ${email} and accepted_at is null`
      const [i] = await sql`insert into workspace_invite (id, workspace_id, token_hash, email, role, invited_by, expires_at) values (${id}, ${w.id}, ${hash(token)}, ${email}, ${b.role}, ${u.id}, now() + interval '14 days') returning *`
      items.push({ ...inviteOut(i), url: `${SITE}/invite/${token}` })
      if (email) { const [p] = await sql`select id from app_user where email = ${email}`; if (p) await notify([p.id], { kind: 'invite', actor: u.id, body: w.name, link: '/invite/' + id }) }
    }
    return c.json({ items }, 201)
  })

/** The token opens an invite; so does its id, for the person it was addressed to. */
async function invite(t: string, email?: string | null) {
  const [i] = await sql<any[]>`select i.*, w.name as ws_name, w.slug, b.title, b.trashed_at, u.name as inviter, u.email as inviter_email from workspace_invite i join workspace w on w.id = i.workspace_id left join board b on b.id = i.board_id join app_user u on u.id = i.invited_by where i.token_hash = ${hash(t)} or (i.id = ${t} and i.email = ${email ?? null})`
  if (!i || i.trashed_at || i.expires_at < new Date() || (i.accepted_at && i.email)) throw new Oops(410, 'link_off', 'This invitation has ended.', { by: i?.inviter })
  return i
}
export const invites = new Hono<Env>()
  .get('/invites/:token', async c => { const w = await who(c), i = await invite(c.req.param('token'), w?.user.email); return c.json({ workspace: i.ws_name, slug: i.slug, board: i.board_id ? { id: i.board_id, title: i.title } : null, invited_by: i.inviter, invited_by_email: i.inviter_email, role: i.role, email: i.email }) })
  .post('/invites/:token/accept', signedIn, async c => {
    const u = c.get('user'); if (u.guest) throw new Oops(403, 'role_too_low', 'Create an account to accept an invitation.')
    const [one] = await sql`select id, board_id, accepted_at from workspace_invite where token_hash = ${hash(c.req.param('token'))} and board_id is not null`
    if (one) { // one board, not its workspace
      const has = await boardFor(u.id, one.board_id); if (one.accepted_at && has) return c.json({ board_id: one.board_id, role: has.role })
      const i = await invite(c.req.param('token')); await sql.begin(async t => {
        const [used] = await t`update workspace_invite set accepted_at = now() where id = ${i.id} and accepted_at is null returning 1`; if (!used) throw new Oops(410, 'link_off', 'This invitation has ended.', { by: i.inviter }) // two people with one link: the first has it
        await t`insert into board_member values (${i.board_id}, ${u.id}, ${i.role}) on conflict (board_id, user_id) do update set role = greatest(board_member.role, excluded.role)`
      })
      await accessChanged([u.id], i.board_id); return c.json({ board_id: i.board_id, role: (await boardFor(u.id, i.board_id))!.role })
    }
    const [had] = await sql`select w.*, m.role from workspace_invite i join workspace w on w.id = i.workspace_id join workspace_member m on m.workspace_id = w.id and m.user_id = ${u.id} where i.token_hash = ${hash(c.req.param('token'))} or (i.id = ${c.req.param('token')} and i.email = ${u.email})`
    if (had?.role === 'owner') return c.json(wsOut(had))
    let i; try { i = await invite(c.req.param('token'), u.email) } catch (e) { if (had) return c.json(wsOut(had)); throw e } // twice is harmless
    await sql`insert into workspace_member values (${i.workspace_id}, ${u.id}, ${i.role}) on conflict (workspace_id, user_id) do update set role = greatest(workspace_member.role, excluded.role)`
    await sql`update workspace_invite set accepted_at = now() where id = ${i.id} and email is not null`
    await accessChanged([u.id])
    const [w] = await sql`select w.*, m.role from workspace w join workspace_member m on m.workspace_id = w.id and m.user_id = ${u.id} where w.id = ${i.workspace_id}`
    return c.json(wsOut(w))
  })
  .delete('/invites/:id', signedIn, async c => {
    const u = c.get('user').id, [i] = await sql`select i.id, i.board_id, m.role from workspace_invite i left join workspace_member m on m.workspace_id = i.workspace_id and m.user_id = ${u} where i.id = ${c.req.param('id')}`
    if (!i || (i.role !== 'owner' && !(i.board_id && can((await boardFor(u, i.board_id))?.role, 'board.share')))) throw missing()
    await sql`delete from workspace_invite where id = ${i.id}`; return c.body(null, 204)
  })
