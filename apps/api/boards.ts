import { Hono } from 'hono'
import { randomBytes } from 'node:crypto'
import { difference, docFrom, listObjects, lookOf, template, toSvg, type ObjectJson } from '@mirro/board'
import { LIMITS, RANK, http, newId, type BoardObject, type Look, type Role } from '@mirro/contracts'
import { ONE, signTicket } from '@mirro/contracts/server'
import { E, Oops, SITE, accessChanged, address, body, boardFor, cur, hash, idFor, letInto, limit, linkOn, missing, need, newSession, notify, page, paged, peopleOf, redis, signedIn, sql, sync, toBoard, tooLow, who, workspace, type Board, type C, type Env, type User } from './core.ts'
import { address as webAddress } from '@mirro/board'
import { preview } from './frame.ts'
import { colourFor, cookie, inviteOut } from './accounts.ts'

const PAGE = 48
/** Behind Caddy there is one address. Without it, each ticket names one instance, so a retry soon finds a living one. */
const SYNC = (process.env.SYNC_URL ?? SITE.replace(/^http/, 'ws') + '/sync').split(',')
const out = (b: Board) => ({ id: b.id, title: b.title, role: b.role, workspace: { id: b.workspace_id, slug: b.ws_slug, name: b.ws_name, role: b.ws_role }, workspace_access: b.workspace_access, links_allowed: b.links_allowed, is_eval: b.is_eval, trashed_at: b.trashed_at, created_at: b.created_at, updated_at: b.updated_at })
const thumb = (id: string, seq: string | null) => (seq ? `/api/boards/${id}/thumb.svg?v=${seq}` : null)
async function presence(): Promise<Record<string, any[]>> {
  try { const keys = ONE ? await redis.keys('presence:') : (await sync.instances()).map(i => 'presence:' + i.id), all: Record<string, any[]> = {}; if (keys.length) for (const s of await redis.mget(keys)) for (const [b, l] of Object.entries<any[]>(JSON.parse(s ?? '{}'))) all[b] = [...new Map([...(all[b] ?? []), ...l].map(p => [p.id, p])).values()]; return all } catch { return {} }
}
/** What a file is follows from its first bytes, never from what the sender says; SVG can carry scripts, so it is not taken. */
const kindOf = (bytes: Buffer) => bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'image/jpeg' : bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : /^GIF8[79]a/.test(bytes.toString('latin1', 0, 6)) ? 'image/gif' : bytes.readUInt32BE(0) === 0x1a45dfa3 ? 'audio/webm' : bytes.toString('latin1', 0, 4) === 'OggS' ? 'audio/ogg' : bytes.toString('latin1', 4, 8) === 'ftyp' ? 'audio/mp4' : null
async function keep(board: string, user: string, bytes: Buffer) {
  const id = 'f_' + hash(bytes as any).toString('hex').slice(0, 32), [{ n }] = await sql`select count(*)::int as n from board_file where board_id = ${board} and id <> ${id}`
  if (n >= LIMITS.files) throw new Oops(413, 'too_large', `A board holds up to ${LIMITS.files} pictures and recordings.`) // ponytail: pictures taken off a board still count, because history and undo may need them
  await sql`insert into board_file (board_id, id, type, bytes, created_by) values (${board}, ${id}, ${kindOf(bytes)}, ${bytes}, ${user}) on conflict do nothing`
  return id
}
/** A new board, its first edit and its first version. */
export async function makeBoard(user: User, ws: { id: string; default_access: Role | null }, o: { id: string; title: string; access?: Role | null; objects?: Record<string, ObjectJson>; look?: Look; is_eval?: boolean }) {
  const [made] = await sql.begin(async t => {
    const r = await t`insert into board (id, workspace_id, title, workspace_access, created_by, is_eval) values (${o.id}, ${ws.id}, ${o.title}, ${o.access === undefined ? ws.default_access : o.access}, ${user.id}, ${o.is_eval ?? false}) on conflict (id) do nothing returning id`
    if (r.length) await t`insert into board_member values (${o.id}, ${user.id}, 'owner')`
    return r
  })
  if (made) {
    try { if (o.objects && Object.keys(o.objects).length) await sync.board(o.id, 'apply', 'POST', { by: user.id, create: o.objects, look: o.look }); if (!o.is_eval) await sync.board(o.id, 'versions', 'POST', { kind: 'created', by: user.id }) } catch (e) { await sql`delete from board where id = ${o.id}`; throw e }
  }
  const b = await boardFor(user.id, o.id); if (!b) throw new Oops(409, 'conflict', 'This id is taken.')
  return b
}
const suggested = { blank: 'Untitled board', retro: 'Retro', journey: 'User journey', system: 'System design', brainstorm: 'Brainstorm', decision: 'Decision log' }
export const suggestTitle = (t: keyof typeof suggested) => (t === 'blank' ? suggested[t] : `${suggested[t]}, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`)

export const boards = new Hono<Env>()
  .use('/boards/*', signedIn).use('/workspaces/:id/boards', signedIn).use('/links/*', signedIn).use('/shared', signedIn)
  // boards this person was let into without being in their workspace
  // ponytail: the latest 200, pages when someone is in that many
  .get('/shared', async c => {
    const u = c.get('user').id, rows = await sql<any[]>`select b.id, b.title, b.updated_at, w.name as workspace, o.name as owner_name, (select max(upto_seq) from board_snapshot s where s.board_id = b.id) as seq,
        greatest((select role from board_member m where m.board_id = b.id and m.user_id = ${u}), (select max(l.role) from share_use s join share_link l on l.id = s.link_id where s.user_id = ${u} and l.board_id = b.id and ${linkOn})) as role
      from board b join workspace w on w.id = b.workspace_id join app_user o on o.id = b.created_by
      where b.id in (${letInto(u)}) and b.trashed_at is null and not exists (select 1 from workspace_member m where m.workspace_id = b.workspace_id and m.user_id = ${u}) order by b.updated_at desc limit 200`, on = await presence()
    return c.json({ items: rows.map(({ seq, ...b }) => ({ ...b, online: on[b.id] ?? [], thumb_url: thumb(b.id, seq) })), next: null })
  })
  .get('/workspaces/:id/boards', async c => {
    const w = await workspace(c, c.req.param('id')), u = c.get('user').id, q = c.req.query('q')?.trim(), f = c.req.query('filter'), p = page(c)
    if (f === 'trash' && !['editor', 'owner'].includes(w.role)) throw tooLow('editor', w.role, 'The trash')
    const rows = await sql<any[]>`select * from (select b.id, b.title, b.updated_at, b.created_at, b.trashed_at, b.workspace_access, st.user_id is not null as starred, ${cur(sql`b.updated_at`, sql`b.id`)} as cur, u.name as owner_name,
        greatest(case when ${w.role} = 'owner' then 'owner'::role end, case when b.workspace_access is not null then least(${w.role}::role, b.workspace_access) end, bm.role) as role,
        (select max(upto_seq) from board_snapshot s where s.board_id = b.id) as seq
      from board b join app_user u on u.id = b.created_by left join board_star st on st.board_id = b.id and st.user_id = ${u} left join board_member bm on bm.board_id = b.id and bm.user_id = ${u}
      where b.workspace_id = ${w.id} and ${f === 'trash' ? sql`b.trashed_at is not null` : sql`b.trashed_at is null`}
        ${f === 'mine' ? sql`and b.created_by = ${u}` : f === 'shared' ? sql`and b.created_by <> ${u}` : f === 'starred' ? sql`and st.user_id is not null` : sql``}
        ${q ? sql`and b.title ilike ${'%' + q.replace(/[\\%_]/g, '\\$&') + '%'}` : sql``}
        ${p ? sql`and (b.updated_at, b.id) < (${p.at}::timestamptz, ${p.id})` : sql``}) x where role is not null ${f === 'trash' ? sql`and role >= 'editor'` : sql``} order by updated_at desc, id desc limit ${PAGE + 1}`
    const on = await presence(), r = paged(rows, PAGE)
    return c.json({ items: r.items.map(({ seq, ...b }) => ({ ...b, online: on[b.id] ?? [], thumb_url: thumb(b.id, seq) })), next: r.next })
  })
  .post('/workspaces/:id/boards', async c => {
    const w = await workspace(c, c.req.param('id'), 'editor'), b = await body(c, http.board), t = b.template ?? 'blank'
    const objects = b.objects ? Object.fromEntries(b.objects.filter(o => o && typeof o.id === 'string').map(({ id, by, at, ...o }) => [id, o])) : template(t, () => newId('o'))
    return c.json(out(await makeBoard(c.get('user'), w, { id: idFor(c, 'b', b.id), title: b.title ?? suggestTitle(t), access: b.workspace_access, objects })), 201)
  })
  .get('/boards/:id', async c => {
    const b = await need(c, c.req.param('id'), 'board.read', true), [s] = await sql`select object_count, layout from board_snapshot where board_id = ${b.id} order by upto_seq desc limit 1`, [st] = await sql`select 1 from board_star where board_id = ${b.id} and user_id = ${c.get('user').id}`
    return c.json({ ...out(b), starred: !!st, object_count: s?.object_count ?? 0, layout: s?.layout ?? [] })
  })
  .patch('/boards/:id', async c => {
    const m = await body(c, http.boardPatch), b = await need(c, c.req.param('id'), m.workspace_access !== undefined ? 'board.share' : 'board.update', true)
    const trashed = m.trashed === undefined ? b.trashed_at : m.trashed ? b.trashed_at ?? new Date() : null
    await sql`update board set title = ${m.title ?? b.title}, workspace_access = ${m.workspace_access === undefined ? b.workspace_access : m.workspace_access}, trashed_at = ${trashed} where id = ${b.id}`
    if (m.title && m.title !== b.title) await toBoard(b.id, { t: 'board', title: m.title })
    if (m.trashed && !b.trashed_at) { await toBoard(b.id, { t: 'board', trashed: true }); await accessChanged(undefined, b.id) }
    if (m.workspace_access !== undefined && m.workspace_access !== b.workspace_access) await accessChanged(undefined, b.id)
    return c.json(out((await boardFor(c.get('user').id, b.id))!))
  })
  .delete('/boards/:id', async c => {
    const b = await need(c, c.req.param('id'), 'board.delete', true)
    if (!b.trashed_at) throw new Oops(409, 'conflict', 'Move the board to the trash first.')
    await sql`delete from board where id = ${b.id}`; await accessChanged(undefined, b.id)
    return c.body(null, 204)
  })
  .post('/boards/:id/duplicate', async c => {
    const b = await need(c, c.req.param('id'), 'board.read'), m = await body(c, http.title), w = await workspace(c, b.workspace_id, 'editor')
    const { objects, look } = await sync.board(b.id, 'objects')
    const made = await makeBoard(c.get('user'), w, { id: idFor(c, 'b'), title: m.title ?? `${b.title} copy`.slice(0, 80), access: b.workspace_access, look, objects: Object.fromEntries(objects.map(({ id, by, at, created_by, ...o }: BoardObject) => [id, o])) })
    await sql`insert into board_file (board_id, id, type, bytes, created_by) select ${made.id}, id, type, bytes, created_by from board_file where board_id = ${b.id} on conflict do nothing`
    return c.json(out(made), 201)
  })
  .put('/boards/:id/star', async c => {
    const b = await need(c, c.req.param('id'), 'board.read'), { starred } = await body(c, http.star), u = c.get('user').id
    starred ? await sql`insert into board_star values (${b.id}, ${u}) on conflict do nothing` : await sql`delete from board_star where board_id = ${b.id} and user_id = ${u}`
    return c.body(null, 204)
  })
  /* ---------- pictures and recordings ---------- */
  .post('/boards/:id/files', async c => {
    const b = await need(c, c.req.param('id'), 'object.write'), bytes = Buffer.from(await c.req.arrayBuffer()); if (bytes.length > LIMITS.file || bytes.length < 12) throw new Oops(413, 'too_large', 'A file can be up to 5 MB.')
    if (!kindOf(bytes)) throw new Oops(415, 'invalid', 'Use a PNG, JPEG, WebP or GIF picture.')
    return c.json({ id: await keep(b.id, c.get('user').id, bytes) }, 201)
  })
  /** What a web page is called and looks like, asked by us, so nobody's browser meets that site before they open it. */
  .post('/boards/:id/preview', async c => {
    const b = await need(c, c.req.param('id'), 'object.write'), link = webAddress((await body(c, http.preview)).url); if (!link) throw new Oops(400, 'invalid', 'This is not a web address.')
    await limit('preview:' + c.get('user').id, 30, 60); const { title, picture } = await preview(link, LIMITS.file, x => x.length >= 12 && !!kindOf(x)?.startsWith('image/'))
    return c.json({ title, ...(picture ? { src: await keep(b.id, c.get('user').id, picture) } : {}) })
  })
  .get('/boards/:id/files/:file', async c => {
    const b = await need(c, c.req.param('id'), 'board.read', true), [x] = await sql`select type, bytes from board_file where board_id = ${b.id} and id = ${c.req.param('file')}`
    if (!x) throw missing()
    return c.body(x.bytes, 200, { 'content-type': x.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" })
  })
  .get('/boards/:id/thumb.svg', async c => {
    const b = await need(c, c.req.param('id'), 'board.read', true), [s] = await sql`select upto_seq, bytes from board_snapshot where board_id = ${b.id} order by upto_seq desc limit 1`
    if (!s) throw missing()
    const d = docFrom(s.bytes), list = listObjects(d), look = lookOf(d); d.destroy()
    // ponytail: 600 objects are plenty at this size; more would only make the file heavy
    return c.body(toSvg(list.slice(0, 600), { all: list, background: look.theme !== 'paper', look, dark: c.req.query('dark') === '1' }), 200, { 'content-type': 'image/svg+xml', 'cache-control': c.req.query('v') === s.upto_seq ? 'private, max-age=31536000, immutable' : 'private, no-cache', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
  })
  .post('/boards/:id/ticket', async c => {
    const b = await need(c, c.req.param('id'), 'board.read'), u = c.get('user')
    return c.json({ ticket: signTicket({ u: u.id, name: u.name, colour: u.colour, role: b.role, b: b.id }, E.TICKET_SECRET), role: b.role, sync_url: SYNC[Math.floor(Math.random() * SYNC.length)] })
  })
  .post('/boards/:id/access-requests', async c => {
    const id = c.req.param('id'), m = await body(c, http.access), u = c.get('user'), b = await boardFor(u.id, id), asked = () => c.json({ asked: true }, 202)
    if (b) { await need(c, id, 'board.read'); if (RANK[b.role] >= RANK[m.role]) throw new Oops(409, 'conflict', 'You already have this role.') }
    else { await limit('ask:' + u.id, 20, 3600); const [there] = await sql`select 1 from board where id = ${id} and trashed_at is null`; if (!there) return asked() } // the same answer, so ids still reveal nothing
    const [had] = await sql`select 1 from notification where kind = 'access' and actor_id = ${u.id} and board_id = ${id} and created_at > now() - interval '1 day' limit 1`
    if (had) { if (!b) return asked(); throw new Oops(409, 'conflict', 'You asked already. The owners have been told.') }
    await notify((await peopleOf(id)).filter(p => p.role === 'owner').map(p => p.id), { kind: 'access', actor: u.id, board: id, role: m.role, body: m.message || `Asks to be ${m.role === 'editor' ? 'an editor' : 'a ' + m.role}`, link: `/b/${id}?share=1` })
    return asked()
  })
  .delete('/boards/:id/access-requests/:user', async c => { const b = await need(c, c.req.param('id'), 'board.share'); await sql`update notification set role = null where kind = 'access' and board_id = ${b.id} and actor_id = ${c.req.param('user')}`; return c.body(null, 204) })

  /* ---------- objects: the contract from the brief ---------- */
  .get('/boards/:id/objects', async c => { const b = await need(c, c.req.param('id'), 'board.read'); return c.json(await sync.board(b.id, 'objects')) })
  .post('/boards/:id/objects', async c => {
    const b = await need(c, c.req.param('id'), 'object.write'), { id: given, ...o } = await body(c, http.object), id = idFor(c, 'o', given)
    if (o.type !== 'connector') { if (o.w !== undefined) o.w = Math.max(8, o.w); if (o.h !== undefined) o.h = Math.max(8, o.h) }
    const r = await sync.board(b.id, 'apply', 'POST', { by: c.get('user').id, create: { [id]: o } })
    return c.json(r.objects[id], 201)
  })
  .patch('/boards/:id/objects/:object', async c => {
    const b = await need(c, c.req.param('id'), 'object.write'), id = c.req.param('object'), r = await sync.board(b.id, 'apply', 'POST', { by: c.get('user').id, patch: { [id]: await body(c, http.objectPatch) } })
    if (!r.objects[id]) throw missing()
    return c.json(r.objects[id])
  })
  .delete('/boards/:id/objects/:object', async c => { const b = await need(c, c.req.param('id'), 'object.write'); await sync.board(b.id, 'apply', 'POST', { by: c.get('user').id, remove: [c.req.param('object')] }); return c.body(null, 204) })

  /* ---------- people and links ---------- */
  .get('/boards/:id/members', async c => {
    const b = await need(c, c.req.param('id'), 'board.read'), order: any = { owner: 0, editor: 1, commenter: 2, viewer: 3 }, own = b.role === 'owner', people = await peopleOf(b.id)
    const items = people.sort((x, y) => order[x.role] - order[y.role] || x.name.localeCompare(y.name)).map(({ role, via, given, email, ...user }) => ({ user: own ? { ...user, email } : user, role, via, given }))
    if (!own) return c.json({ items, next: null })
    const has = new Map(people.map(p => [p.id, p.role as Role]))
    const [invites, asks] = await Promise.all([
      sql`select * from workspace_invite where board_id = ${b.id} and accepted_at is null and expires_at > now() order by email`,
      sql<any[]>`select distinct on (n.actor_id) u.id, u.name, u.colour, u.email, u.guest, n.role from notification n join app_user u on u.id = n.actor_id where n.board_id = ${b.id} and n.kind = 'access' and n.role is not null and n.created_at > now() - interval '14 days' order by n.actor_id, n.created_at desc`,
    ])
    return c.json({ items, invites: invites.map(inviteOut), requests: asks.filter(a => !has.has(a.id) || RANK[has.get(a.id)!] < RANK[a.role as Role]).map(({ role, ...user }) => ({ user, role })), next: null })
  })
  /** People with an account are on the board at once. The others get a link that works for one person. */
  .post('/boards/:id/invites', async c => {
    const b = await need(c, c.req.param('id'), 'board.share'), m = await body(c, http.boardInvites), u = c.get('user'), added = [], items = []
    await limit('board-invites:' + u.id, 60, 3600)
    for (const email of new Set(m.emails)) {
      const [p] = await sql`select id, name, colour, email from app_user where email = ${email}`
      if (p) { added.push({ user: p, role: await give(b, u.id, p.id, m.role, true) }); continue }
      const token = randomBytes(24).toString('base64url')
      await sql`delete from workspace_invite where board_id = ${b.id} and email = ${email} and accepted_at is null`
      const [i] = await sql`insert into workspace_invite (id, workspace_id, board_id, token_hash, email, role, invited_by, expires_at) values (${newId('i')}, ${b.workspace_id}, ${b.id}, ${hash(token)}, ${email}, ${m.role}, ${u.id}, now() + interval '14 days') returning *`
      items.push({ ...inviteOut(i), url: `${SITE}/invite/${token}` })
    }
    return c.json({ added, items }, 201)
  })
  .put('/boards/:id/members/:user', async c => {
    const b = await need(c, c.req.param('id'), 'board.share'), { role } = await body(c, http.role), user = c.req.param('user')
    const [p] = await sql`select guest from app_user u where id = ${user} and (id in (select user_id from workspace_member where workspace_id = ${b.workspace_id} union select user_id from board_member where board_id = ${b.id} union select s.user_id from share_use s join share_link l on l.id = s.link_id where l.board_id = ${b.id} and ${linkOn})
      or exists (select 1 from notification where board_id = ${b.id} and kind = 'access' and role is not null and actor_id = u.id))`
    if (!p) throw new Oops(404, 'not_found', 'This person is not on the board or in the workspace. Invite them by email.')
    if (role === 'owner' && p.guest) throw new Oops(409, 'conflict', 'A guest cannot own a board. They need an account first.')
    if (role !== 'owner') await lastOwner(b, user)
    return c.json({ user_id: user, role: await give(b, c.get('user').id, user, role) })
  })
  .delete('/boards/:id/members/:user', async c => {
    const b = await need(c, c.req.param('id'), 'board.share'), user = c.req.param('user'); await lastOwner(b, user)
    await sql.begin(async t => { await t`delete from board_member where board_id = ${b.id} and user_id = ${user}`; await t`delete from share_use where user_id = ${user} and link_id in (select id from share_link where board_id = ${b.id})` })
    await accessChanged([user], b.id); return c.body(null, 204)
  })
  .get('/boards/:id/people', async c => {
    const b = await need(c, c.req.param('id'), 'comment.write'), q = (c.req.query('q') ?? '').toLowerCase()
    return c.json({ items: (await peopleOf(b.id)).filter(p => p.name.toLowerCase().split(/\s+/).some((w: string) => w.startsWith(q)) || p.name.toLowerCase().startsWith(q)).slice(0, 8).map(p => ({ id: p.id, name: p.name, colour: p.colour, role: p.role })) })
  })
  .get('/boards/:id/links', async c => { const b = await need(c, c.req.param('id'), 'board.share'); return c.json({ items: (await sql`select * from share_link l where board_id = ${b.id} and ${linkOn} order by created_at`).map(linkOut), next: null }) })
  .post('/boards/:id/links', async c => {
    const b = await need(c, c.req.param('id'), 'board.share'), m = await body(c, http.link)
    if (!b.links_allowed) throw new Oops(409, 'conflict', 'Links are turned off in this workspace.')
    const [l] = await sql`insert into share_link (id, board_id, token, role, expires_at, created_by) values (${idFor(c, 'l')}, ${b.id}, ${randomBytes(12).toString('base64url')}, ${m.role}, ${m.expires_at ?? null}, ${c.get('user').id}) on conflict (id) do update set id = excluded.id returning *`
    return c.json(linkOut(l), 201)
  })
  .delete('/links/:id', async c => {
    const [l] = await sql`select board_id from share_link where id = ${c.req.param('id')}`; if (!l) throw missing()
    await need(c, l.board_id, 'board.share'); await sql`update share_link set revoked_at = coalesce(revoked_at, now()) where id = ${c.req.param('id')}`
    await accessChanged((await sql`select user_id from share_use where link_id = ${c.req.param('id')}`).map(r => r.user_id), l.board_id)
    return c.body(null, 204)
  })

  /* ---------- versions ---------- */
  .get('/boards/:id/versions', async c => {
    const b = await need(c, c.req.param('id'), 'version.read'), k = c.req.query('kind'), p = page(c)
    const r = paged(await sql<any[]>`select id, kind, name, actors, object_count, created_at, ${cur(sql`created_at`, sql`id`)} as cur from board_version where board_id = ${b.id} ${k ? sql`and kind = ${k}` : sql``} ${p ? sql`and (created_at, id) < (${p.at}::timestamptz, ${p.id})` : sql``} order by created_at desc, id desc limit 51`, 50)
    return c.json({ items: await named(r.items), next: r.next })
  })
  .post('/boards/:id/versions', async c => { const b = await need(c, c.req.param('id'), 'version.read'), { name } = await body(c, http.named); return c.json((await named([await sync.board(b.id, 'versions', 'POST', { kind: 'named', name, by: c.get('user').id })]))[0], 201) })
  .get('/boards/:id/versions/:version', async c => {
    const b = await need(c, c.req.param('id'), 'version.read'), [v] = await sql`select * from board_version where id = ${c.req.param('version')} and board_id = ${b.id}`; if (!v) throw missing()
    const d = docFrom(v.bytes), objects = listObjects(d), now = await sync.board(b.id, 'objects'), x = difference(now.objects, objects); d.destroy()
    const { bytes, board_id, ...version } = v
    return c.json({ version: (await named([version]))[0], objects, diff: { added: Object.keys(x.create), removed: x.remove, changed: Object.keys(x.patch) } })
  })
  .patch('/boards/:id/versions/:version', async c => {
    const b = await need(c, c.req.param('id'), 'version.read'), { name } = await body(c, http.named)
    const [v] = await sql`update board_version set name = ${name}, kind = case when kind = 'created' then kind else 'named' end where id = ${c.req.param('version')} and board_id = ${b.id} returning id, kind, name, actors, object_count, created_at`; if (!v) throw missing()
    return c.json((await named([v]))[0])
  })
  .post('/boards/:id/versions/:version/restore', async c => { const b = await need(c, c.req.param('id'), 'version.restore'), u = c.get('user'); return c.json(await sync.board(b.id, 'versions', 'POST', { restore: c.req.param('version'), by: u.id, name: u.name })) })

const linkOut = (l: any) => ({ id: l.id, url: `${SITE}/s/${l.token}`, role: l.role, uses: l.uses, expires_at: l.expires_at })
/** Actors come with names, so history can be read without another call. */
async function named(list: any[]) {
  const ids = [...new Set(list.flatMap(v => v.actors))]; if (!ids.length) return list
  const at = new Map((await sql`select id, name, colour from app_user where id in ${sql(ids)}`).map(u => [u.id, u]))
  return list.map(v => ({ ...v, actors: v.actors.map((a: string) => at.get(a)).filter(Boolean) }))
}
/** Gives a role on one board, in place of what a link gave, and answers with the role that counts: the workspace may allow more. */
async function give(b: Board, by: string, user: string, role: Role, raise = false): Promise<Role> {
  const before = (await boardFor(user, b.id))?.role; if (raise && before && RANK[before] >= RANK[role]) return before
  await sql.begin(async t => {
    await t`insert into board_member values (${b.id}, ${user}, ${role}) on conflict (board_id, user_id) do update set role = excluded.role`
    await t`delete from share_use where user_id = ${user} and link_id in (select id from share_link where board_id = ${b.id})`
    await t`update notification set role = null where kind = 'access' and board_id = ${b.id} and actor_id = ${user}`
  })
  await accessChanged([user], b.id); const now = (await boardFor(user, b.id))!.role
  if (!before || RANK[now] > RANK[before]) await notify([user], { kind: 'added', actor: by, board: b.id, body: `You can ${{ viewer: 'view', commenter: 'view and comment', editor: 'edit', owner: 'edit and share' }[now]}` })
  return now
}
async function lastOwner(b: Board, user: string) {
  const people = await peopleOf(b.id), left = people.filter(p => p.role === 'owner' && p.id !== user), [ws] = await sql`select role from workspace_member where workspace_id = ${b.workspace_id} and user_id = ${user}`
  if (!left.length && ws?.role !== 'owner') throw new Oops(409, 'last_owner', 'A board needs an owner. Make someone else an owner first.')
}

/* ---------- opening a share link ---------- */
async function link(token: string) {
  const [l] = await sql<any[]>`select l.*, b.title, b.workspace_id, w.name as ws_name, u.name as by_name, ${linkOn} and w.links_allowed and b.trashed_at is null as on from share_link l join board b on b.id = l.board_id join workspace w on w.id = b.workspace_id left join app_user u on u.id = coalesce(l.created_by, b.created_by) where l.token = ${token}`
  if (!l?.on) throw new Oops(410, 'link_off', 'This link has been turned off.', { by: l?.by_name })
  return l
}
export const share = new Hono<Env>()
  .get('/share/:token', async c => { const l = await link(c.req.param('token')); return c.json({ title: l.title, shared_by: l.by_name, workspace: l.ws_name, role: l.role }) })
  .post('/share/:token/join', async c => {
    const l = await link(c.req.param('token')), m = await body(c, http.join); let u = (await who(c))?.user
    if (!u) {
      await limit('guest:' + address(c), 60, 3600)
      if (!m.name) throw new Oops(400, 'invalid', 'Enter a name.', { fields: { name: 'Enter a name. Others see it beside your cursor.' } })
      const id = newId('u'); [u] = await sql<any[]>`insert into app_user (id, name, colour, guest) values (${id}, ${m.name}, ${colourFor(id)}, true) returning *` as any
      cookie(c as C, await newSession(id, 30 * 24))
    }
    const [first] = await sql`insert into share_use values (${l.id}, ${u!.id}) on conflict do nothing returning 1`
    if (first) await sql`update share_link set uses = uses + 1 where id = ${l.id}`
    return c.json({ board_id: l.board_id, role: (await boardFor(u!.id, l.board_id))!.role })
  })
