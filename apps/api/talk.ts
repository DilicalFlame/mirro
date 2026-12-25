import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { Queue } from 'bullmq'
import { ONE, TURN, inside, later } from '@mirro/contracts/server'
import { LIMITS, http, newId, type BoardObject, type Job, type Thread } from '@mirro/contracts'
import { address as webAddress, wordsOf } from '@mirro/board'
import { copy, framed } from './frame.ts'
import { E, Oops, body, cur, idFor, missing, need, notify, page, paged, peopleOf, signedIn, sql, sub, sync, toBoard, toUser, tooLow, unread, type Board, type C, type Env, SITE, hash, limit, redis } from './core.ts'

/* ---------- comments ---------- */
const commentJson = sql`json_build_object('id', c.id, 'body', c.body, 'mentions', c.mentions, 'created_at', c.created_at, 'edited_at', c.edited_at, 'author', case when u.id is null then null else json_build_object('id', u.id, 'name', u.name, 'colour', u.colour) end)`
export const threadsWhere = (where: any) => sql<Thread[]>`select t.id, t.board_id, t.object_id, t.x, t.y, t.source, t.job_id, t.resolved_at, t.created_at, coalesce(json_agg(${commentJson} order by c.created_at) filter (where c.id is not null), '[]') as comments
  from thread t left join comment c on c.thread_id = t.id left join app_user u on u.id = c.author_id where ${where} group by t.id order by t.created_at desc`
const oneThread = async (id: string) => (await threadsWhere(sql`t.id = ${id}`))[0]
const tell = async (id: string) => { const thread = await oneThread(id); if (thread) await toBoard(thread.board_id, { t: 'thread', thread }); return thread }
/** The text holds @{id} markers; notifications show the names. */
async function plain(text: string) { const ids = [...text.matchAll(/@\{(u_\w+)\}/g)].map(m => m[1]); if (!ids.length) return text; const at = new Map((await sql`select id, name from app_user where id in ${sql(ids)}`).map(u => [u.id, u.name])); return text.replace(/@\{(u_\w+)\}/g, (_, i) => '@' + (at.get(i) ?? 'someone')) }
async function announce(c: C, b: Board, thread: string, comment: string, text: string, mentions: string[], old: string[] = []) {
  const me = c.get('user').id, able = new Set((await peopleOf(b.id)).map(p => p.id)), named = mentions.filter(m => able.has(m) && !old.includes(m)), words = await plain(text), n = { actor: me, board: b.id, thread, comment, body: words }
  await notify(named, { kind: 'mention', ...n })
  if (old.length === 0) { // an edit tells only people newly named
    const before = await sql`select distinct author_id from comment where thread_id = ${thread} and id <> ${comment} and author_id is not null`; await notify(before.map(r => r.author_id).filter(a => able.has(a) && !named.includes(a)), { kind: 'reply', ...n }) }
}
const ableTo = async (b: Board, m: string[] = []) => { const able = new Set((await peopleOf(b.id)).map(p => p.id)); return [...new Set(m)].filter(x => able.has(x)) }
async function threadFor(c: C, id: string) { const [t] = await sql<any[]>`select * from thread where id = ${id}`; if (!t) throw missing(); return { t, b: await need(c, t.board_id, 'comment.write') } }
async function commentFor(c: C, id: string) { const [m] = await sql<any[]>`select c.*, t.board_id from comment c join thread t on t.id = c.thread_id where c.id = ${id}`; if (!m) throw missing(); return { m, b: await need(c, m.board_id, 'board.read') } }
const oneComment = async (id: string) => (await sql`select ${commentJson} as j from comment c left join app_user u on u.id = c.author_id where c.id = ${id}`)[0].j

export const comments = new Hono<Env>()
  .use('*', signedIn)
  .get('/boards/:id/threads', async c => {
    const b = await need(c, c.req.param('id'), 'board.read'), s = c.req.query('state'), src = c.req.query('source'), mine = c.req.query('mine')
    return c.json({ items: await threadsWhere(sql`t.board_id = ${b.id} ${s === 'open' ? sql`and t.resolved_at is null` : s === 'resolved' ? sql`and t.resolved_at is not null` : sql``} ${src ? sql`and t.source = ${src}` : sql``} ${mine ? sql`and exists (select 1 from comment m where m.thread_id = t.id and ${c.get('user').id} = any(m.mentions))` : sql``}`), next: null })
  })
  .post('/boards/:id/threads', async c => {
    const b = await need(c, c.req.param('id'), 'comment.write'), m = await body(c, http.thread), id = idFor(c, 't', m.id), me = c.get('user').id, mentions = await ableTo(b, m.mentions), cid = newId('c')
    const made = await sql.begin(async t => { const r = await t`insert into thread (id, board_id, object_id, x, y) values (${id}, ${b.id}, ${m.object_id ?? null}, ${m.x}, ${m.y}) on conflict (id) do nothing returning id`; if (r.length) await t`insert into comment (id, thread_id, author_id, body, mentions) values (${cid}, ${id}, ${me}, ${m.body}, ${mentions})`; return r.length })
    if (made) { await announce(c, b, id, cid, m.body, mentions); await tell(id) }
    const t = await oneThread(id); if (t.board_id !== b.id) throw new Oops(409, 'conflict', 'This id is taken.')
    return c.json(t, 201)
  })
  .post('/threads/:id/comments', async c => {
    const { t, b } = await threadFor(c, c.req.param('id')), m = await body(c, http.comment), me = c.get('user').id, key = c.req.header('idempotency-key'), ck = key ? me + ':' + key.slice(0, 100) : null, mentions = await ableTo(b, m.mentions), id = newId('c')
    const [r] = await sql`insert into comment (id, thread_id, author_id, body, mentions, client_key) values (${id}, ${t.id}, ${me}, ${m.body}, ${mentions}, ${ck}) on conflict (client_key) do nothing returning id`
    if (!r) return c.json(await oneComment((await sql`select id from comment where client_key = ${ck}`)[0].id), 201)
    if (t.resolved_at) await sql`update thread set resolved_at = null, resolved_by = null where id = ${t.id}` // a reply reopens
    await announce(c, b, t.id, id, m.body, mentions); await tell(t.id)
    return c.json(await oneComment(id), 201)
  })
  .patch('/threads/:id', async c => {
    const { t } = await threadFor(c, c.req.param('id')), { resolved } = await body(c, http.resolved)
    await sql`update thread set resolved_at = ${resolved ? t.resolved_at ?? new Date() : null}, resolved_by = ${resolved ? c.get('user').id : null} where id = ${t.id}`
    return c.json(await tell(t.id))
  })
  .patch('/comments/:id', async c => {
    const { m, b } = await commentFor(c, c.req.param('id')), n = await body(c, http.comment)
    if (m.author_id !== c.get('user').id) throw new Oops(403, 'role_too_low', 'Only the author can edit a comment.')
    if (!['commenter', 'editor', 'owner'].includes(b.role)) throw tooLow('commenter', b.role, 'Commenting')
    const mentions = await ableTo(b, n.mentions)
    await sql`update comment set body = ${n.body}, mentions = ${mentions}, edited_at = now() where id = ${m.id}`
    await announce(c, b, m.thread_id, m.id, n.body, mentions, [...m.mentions, 'edited']); await tell(m.thread_id)
    return c.json(await oneComment(m.id))
  })
  .delete('/comments/:id', async c => {
    const { m, b } = await commentFor(c, c.req.param('id'))
    if (m.author_id !== c.get('user').id && b.role !== 'owner') throw new Oops(403, 'role_too_low', 'Only the author or an owner can delete a comment.')
    await sql`delete from comment where id = ${m.id}`
    const [gone] = await sql`delete from thread where id = ${m.thread_id} and not exists (select 1 from comment where thread_id = ${m.thread_id}) returning id`
    await toBoard(b.id, gone ? { t: 'thread.deleted', id: m.thread_id } : { t: 'comment.deleted', id: m.id })
    return c.body(null, 204)
  })

/* ---------- notifications and the event stream ---------- */
const streams = new Map<string, Set<(e: string) => void>>()
sub.subscribe('user:events').catch(() => {})
sub.on('message', (channel, raw) => { if (channel !== 'user:events') return; const m = JSON.parse(raw); streams.get(m.user)?.forEach(send => send(JSON.stringify(m.event))) })
/** Whether a page can be shown on a board. Asked once an hour for each address, whoever asks. */
export const frames = new Hono<Env>().use(signedIn).get('/frame', async c => {
  const link = webAddress(c.req.query('url') ?? ''); if (!link) throw new Oops(400, 'invalid', 'This is not a web address.')
  const k = 'frame:' + hash(link), had = await redis.get(k).catch(() => null); if (had) return c.json({ ok: had === '1' })
  await limit('frame:' + c.get('user').id, 60, 60); const ok = await framed(link, SITE); await redis.set(k, ok ? '1' : '0', 'EX', 3600).catch(() => {}); return c.json({ ok })
})
/** The code of a page whose site refuses to be framed. As JSON, so it never becomes a page of our own address. */
.get('/page', async c => {
  const link = webAddress(c.req.query('url') ?? ''); if (!link) throw new Oops(400, 'invalid', 'This is not a web address.')
  await limit('page:' + c.get('user').id, 60, 60); return c.json((await copy(link)) ?? { html: null })
})
export const notifications = new Hono<Env>()
  .use('*', signedIn)
  .get('/notifications', async c => {
    const u = c.get('user').id, k = c.req.query('kind'), p = page(c)
    const r = paged(await sql<any[]>`select n.id, n.kind, n.thread_id, n.body, n.link, n.created_at, n.read_at, ${cur(sql`n.created_at`, sql`n.id`)} as cur,
        case when a.id is null then null else json_build_object('id', a.id, 'name', a.name, 'colour', a.colour) end as actor, case when b.id is null then null else json_build_object('id', b.id, 'title', b.title) end as board
      from notification n left join app_user a on a.id = n.actor_id left join board b on b.id = n.board_id where n.user_id = ${u} ${k ? sql`and n.kind = any(${k.split(',')})` : sql``} ${p ? sql`and (n.created_at, n.id) < (${p.at}::timestamptz, ${p.id})` : sql``} order by n.created_at desc, n.id desc limit 31`, 30)
    return c.json({ ...r, unread: await unread(u) })
  })
  .post('/notifications/read', async c => {
    const u = c.get('user').id, { ids } = await body(c, http.read)
    await sql`update notification set read_at = now() where user_id = ${u} and read_at is null ${ids ? sql`and id = any(${ids})` : sql``}`
    const n = await unread(u); await toUser(u, { t: 'unread', unread: n }); return c.json({ unread: n })
  })
  .get('/events', c => {
    const u = c.get('user').id; c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async s => {
      const send = (e: string) => void s.writeSSE({ data: e, id: String(Date.now()) }).catch(() => {}), set = streams.get(u) ?? new Set(); set.add(send); streams.set(u, set); const deaf = inside.listen?.()
      const off = () => { deaf?.(); set.delete(send); if (!set.size) streams.delete(u) }; s.onAbort(off)
      send(JSON.stringify({ t: 'unread', unread: await unread(u) })) // whatever was missed is in the count
      const until = ONE ? Date.now() + TURN - 20_000 : Infinity
      while (!s.aborted && !s.closed && Date.now() < until) { await s.sleep(20_000); await s.write(': still here\n\n') }
      off()
    })
  })

/* ---------- the facilitator ---------- */
type Jobs = Pick<Queue, 'add' | 'remove' | 'getWaitingCount' | 'close'>
export const queue: Jobs = ONE
  ? { add: async (_: string, d: any) => { later(inside.work!(d.id)) }, remove: async () => 0, getWaitingCount: async () => 0, close: async () => {} } as any
  : new Queue('ai', { connection: { url: E.REDIS_URL, maxRetriesPerRequest: 1, enableOfflineQueue: false } as any }).on('error', () => {})
export const jobOut = (j: any): Job => ({ id: j.id, board_id: j.board_id, kind: j.kind, status: j.status, stage: j.stage, progress: j.progress, result: j.result, error: j.error, by: j.requested_by, by_name: j.by_name, object_ids: j.input.object_ids ?? [], at: j.input.at ?? null, input: { prompt: j.input.prompt, diagram_kind: j.input.diagram_kind, direction: j.input.direction, replaces: j.input.replaces }, undone: j.undone, created_at: j.created_at })
export const oneJob = async (id: string) => (await sql<any[]>`select j.*, u.name as by_name from ai_job j join app_user u on u.id = j.requested_by where j.id = ${id}`)[0]
async function jobFor(c: C, id: string) { const j = await oneJob(id); if (!j) throw missing(); return { j, b: await need(c, j.board_id, 'ai.run') } }
const tellJob = async (id: string) => { const job = jobOut(await oneJob(id)); await toBoard(job.board_id, { t: 'job', job }); return job }

export const ai = new Hono<Env>()
  .use('*', signedIn)
  .post('/boards/:id/ai/jobs', async c => {
    const b = await need(c, c.req.param('id'), 'ai.run'), m = await body(c, http.job), id = idFor(c, 'j'), u = c.get('user')
    const [again] = await sql`select board_id from ai_job where id = ${id}`; if (again?.board_id === b.id) return c.json(jobOut(await oneJob(id)), 202)
    if (m.kind === 'diagram' && !m.prompt && !m.tidy) throw new Oops(400, 'invalid', 'Describe what to draw.', { fields: { prompt: 'Describe what to draw.' } })
    const prev = m.replaces ? await oneJob(m.replaces) : null; if (m.replaces && prev?.board_id !== b.id) throw missing()
    const [day] = await sql`select count(*)::int as n from ai_job j join board x on x.id = j.board_id where x.workspace_id = ${b.workspace_id} and j.created_at > now() - interval '1 day'`
    if (day.n >= LIMITS.aiPerDay) throw new Oops(429, 'slow_down', 'This workspace has used its 100 jobs for today. More are free tomorrow.', { retry: 3600 })
    if (prev && m.kind === 'cluster' && prev.status === 'done' && !prev.undone) await sync.board(b.id, 'apply', 'POST', { undo: prev.id, by: u.id, name: u.name }).catch(() => {}) // "Run again" undoes first
    const { objects } = (await sync.board(b.id, 'objects')) as { objects: BoardObject[] }
    if (m.kind === 'cluster') {
      m.object_ids = objects.filter(o => o.type === 'sticky' && o.text.trim() && (!m.object_ids || m.object_ids.includes(o.id))).map(o => o.id)
      if (m.object_ids.length < 3) throw new Oops(400, 'invalid', 'Select at least three notes with text.', { fields: { object_ids: 'Select at least three notes with text.' } })
    } else if (m.kind !== 'diagram' && !objects.some(o => wordsOf(o).trim())) throw new Oops(400, 'invalid', 'There is nothing written on this board yet.')
    if ((m.object_ids?.length ?? 0) > LIMITS.aiObjects || (m.kind !== 'diagram' && objects.length > LIMITS.aiObjects && !m.object_ids)) throw new Oops(400, 'invalid', 'This is too much at once. Select up to 1,000 objects.')
    if (ONE) await sql`update ai_job set status = 'failed', stage = null, error = 'The facilitator was interrupted.', finished_at = now() where board_id = ${b.id} and status in ('queued','running','applying') and created_at < now() - interval '5 minutes'` // its function has ended
    const [made] = await sql`insert into ai_job (id, board_id, kind, input, requested_by) values (${id}, ${b.id}, ${m.kind}, ${sql.json(m as any)}, ${u.id}) on conflict do nothing returning id`
    if (!made) throw new Oops(409, 'conflict', 'Another job is running on this board. Wait for it, or cancel it.')
    try { await queue.add(m.kind, { id }, { jobId: id, attempts: 3, backoff: { type: 'custom' }, removeOnComplete: 100, removeOnFail: 100 }) } catch { await sql`delete from ai_job where id = ${id}`; throw new Oops(503, 'unavailable', 'The facilitator is not available right now. Try again in a moment.') }
    return c.json(await tellJob(id), 202)
  })
  .get('/boards/:id/ai/jobs', async c => {
    const b = await need(c, c.req.param('id'), 'ai.run'), p = page(c)
    const r = paged(await sql<any[]>`select j.*, u.name as by_name, ${cur(sql`j.created_at`, sql`j.id`)} as cur from ai_job j join app_user u on u.id = j.requested_by where j.board_id = ${b.id} ${p ? sql`and (j.created_at, j.id) < (${p.at}::timestamptz, ${p.id})` : sql``} order by j.created_at desc, j.id desc limit 21`, 20)
    return c.json({ items: r.items.map(jobOut), next: r.next })
  })
  .get('/ai/jobs/:id', async c => c.json(jobOut((await jobFor(c, c.req.param('id'))).j)))
  .post('/ai/jobs/:id/cancel', async c => {
    const { j } = await jobFor(c, c.req.param('id')), [r] = await sql`update ai_job set status = 'cancelled', finished_at = now() where id = ${j.id} and status in ('queued','running') returning id`
    if (!r && j.status !== 'cancelled') throw new Oops(409, 'conflict', 'This job has already been applied.')
    await queue.remove(j.id).catch(() => {}); return c.json(await tellJob(j.id))
  })
  .post('/ai/jobs/:id/undo', async c => flip(c, 'undo'))
  .post('/ai/jobs/:id/redo', async c => flip(c, 'redo'))
async function flip(c: C, way: 'undo' | 'redo') {
  const { j, b } = await jobFor(c, c.req.param('id')!), u = c.get('user')
  if (j.status !== 'done' || j.kind === 'critique') throw new Oops(409, 'conflict', 'This job left nothing on the board to undo.')
  const r = await sync.board(b.id, 'apply', 'POST', { [way]: j.id, by: u.id, name: u.name })
  await sql`update ai_job set undone = ${way === 'undo'} where id = ${j.id}`
  const job = await tellJob(j.id); return c.json(way === 'undo' ? { undone: true, kept: r.kept } : job)
}
