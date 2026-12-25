import { UnrecoverableError, Worker } from 'bullmq'
import { Redis } from 'ioredis'
import postgres from 'postgres'
import { newId, type BoardEvent, type BoardObject } from '@mirro/contracts'
import { ONE, dbUrl, env, inside, log, syncClient } from '@mirro/contracts/server'
import { AskError, FAKE, MODEL, type Usage } from './ask.ts'
import { cluster, critique, diagram, summary, type Ctx, type Outcome } from './kinds.ts'

const E = env('DATABASE_URL', 'REDIS_URL', 'INTERNAL_KEY'), ID = 'worker-' + (process.env.HOSTNAME ?? '') + process.pid
if (!FAKE && !process.env.GROQ_API_KEY && !process.env.ANTHROPIC_API_KEY) log('GROQ_API_KEY or ANTHROPIC_API_KEY is not set: jobs fail unless this machine has another sign-in')
const sql: ReturnType<typeof postgres> = inside.sql ?? postgres(dbUrl(E.DATABASE_URL), { max: 6, onnotice: () => {} }), redis = inside.redis ?? new Redis(E.REDIS_URL, { maxRetriesPerRequest: 1 }); redis.on('error', () => {})
const sync = syncClient(redis, E.INTERNAL_KEY), KINDS = { cluster, diagram, summary, critique }
const LABEL = { cluster: 'clustered', diagram: 'drew', summary: 'added', critique: 'left' }

const row = async (id: string) => (await sql<any[]>`select j.*, u.name as by_name, u.notify, b.workspace_id, b.title from ai_job j join app_user u on u.id = j.requested_by join board b on b.id = j.board_id where j.id = ${id}`)[0]
const toBoard = (board: string, event: BoardEvent) => redis.publish('board:events', JSON.stringify({ board, event })).catch(() => {})
async function tell(id: string) { const j = await row(id); if (j) await toBoard(j.board_id, { t: 'job', job: { id: j.id, board_id: j.board_id, kind: j.kind, status: j.status, stage: j.stage, progress: j.progress, result: j.result, error: j.error, by: j.requested_by, by_name: j.by_name, object_ids: j.input.object_ids ?? [], at: j.input.at ?? null, undone: j.undone, created_at: j.created_at, input: { prompt: j.input.prompt, diagram_kind: j.input.diagram_kind, direction: j.input.direction, replaces: j.input.replaces } } }) }
class Cancelled extends Error {}

async function run(id: string) {
  const j = await row(id); if (!j || !['queued', 'running', 'applying'].includes(j.status)) return
  await sql`update ai_job set status = 'running', stage = 'reading', progress = 2, attempts = attempts + 1, error = null where id = ${id} and status in ('queued','running')`; await tell(id)
  const stop = new AbortController(), usage: Usage = { model: FAKE ? 'fake' : MODEL, input: 0, output: 0, ms: 0, repairs: 0 }; let shown = 0, sent = 0
  const stage: Ctx['stage'] = async (stage, progress, detail) => {
    if (stage === 'thinking' && !detail && (progress <= shown || Date.now() - sent < 250)) return
    shown = Math.max(shown, progress); sent = Date.now()
    const [r] = await sql`update ai_job set stage = ${stage}, progress = greatest(progress, ${progress}), result = ${detail ? sql.json(detail as any) : sql`result`} where id = ${id} and status = 'running' returning 1`
    if (!r) { stop.abort(); throw new Cancelled() }
    await tell(id)
  }
  const watch = setInterval(async () => { const [r] = await sql`select status from ai_job where id = ${id}`.catch(() => [{ status: 'running' }]); if (!r || r.status === 'cancelled') stop.abort() }, 1000)
  try {
    const { objects } = (await sync.board(j.board_id, 'objects')) as { objects: BoardObject[] }
    const previous = j.input.replaces ? await row(j.input.replaces) : undefined
    const people = (await sql`select u.name from board b join workspace_member m on m.workspace_id = b.workspace_id join app_user u on u.id = m.user_id where b.id = ${j.board_id} and (b.workspace_access is not null or m.role = 'owner') union select u.name from board_member m join app_user u on u.id = m.user_id where m.board_id = ${j.board_id}`).map(p => p.name)
    const threads = await sql<any[]>`select t.object_id, string_agg(c.body, E'\n' order by c.created_at) as text from thread t join comment c on c.thread_id = t.id where t.board_id = ${j.board_id} and t.resolved_at is null and t.source = 'person' group by t.id`
    const out: Outcome = await KINDS[j.kind as keyof typeof KINDS]({ objects, input: j.input, previous, people, threads, stage, usage, signal: stop.signal, today: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) })
    // asked, and checked again now: the role may have changed while the job ran
    const [ok] = await sql`select 1 from board b left join workspace_member w on w.workspace_id = b.workspace_id and w.user_id = ${j.requested_by} left join board_member m on m.board_id = b.id and m.user_id = ${j.requested_by}
      where b.id = ${j.board_id} and b.trashed_at is null and (w.role = 'owner' or (w.role >= 'editor' and b.workspace_access >= 'editor') or m.role >= 'editor' or exists (select 1 from share_use s join share_link l on l.id = s.link_id where s.user_id = ${j.requested_by} and l.board_id = b.id and l.role = 'editor' and l.revoked_at is null and (l.expires_at is null or l.expires_at > now())))`
    if (!ok) throw new Error('The person who asked can no longer edit this board.')
    const [go] = await sql`update ai_job set status = 'applying', stage = 'applying', progress = 92 where id = ${id} and status in ('running','applying') returning 1`; if (!go) throw new Cancelled()
    await tell(id)
    if (out.ops) await sync.board(j.board_id, 'apply', 'POST', { by: j.requested_by, save: 'before_ai', save_name: null, run: { id, kind: j.kind, label: out.label, who: j.requested_by, name: j.by_name }, ...out.ops, expect: out.expect })
    if (out.findings) for (const [i, f] of out.findings.entries()) { // ids follow from the job, so a second delivery adds nothing
      const t = `t_${id.slice(2)}${i}`, made = await sql.begin(async q => { const r = await q`insert into thread (id, board_id, object_id, x, y, source, job_id) values (${t}, ${j.board_id}, ${f.object_id}, ${f.x}, ${f.y}, 'facilitator', ${id}) on conflict do nothing returning *`; if (r.length) await q`insert into comment (id, thread_id, body) values (${newId('c')}, ${t}, ${f.body})`; return r[0] })
      if (made) { const cs = await sql`select id, body, mentions, created_at, edited_at from comment where thread_id = ${t}`; await toBoard(j.board_id, { t: 'thread', thread: { ...made, comments: cs.map(x => ({ ...x, author: null })) } as any }) }
    }
    await sql`update ai_job set status = 'done', stage = null, progress = 100, result = ${sql.json(out.result)}, usage = ${sql.json(usage)}, finished_at = now() where id = ${id}`
    await tell(id); log('job done', { job: id, board: j.board_id, kind: j.kind, ...usage })
    if (j.notify?.job !== false) {
      await sql`insert into notification (id, user_id, kind, board_id, body, link) values (${newId('n')}, ${j.requested_by}, 'job', ${j.board_id}, ${`The facilitator ${LABEL[j.kind as keyof typeof LABEL]} ${out.label}`}, ${`/b/${j.board_id}?panel=${j.kind === 'critique' ? 'comments' : 'ai'}`})`
      const [n] = await sql`select count(*)::int as n from notification where user_id = ${j.requested_by} and read_at is null`; await redis.publish('user:events', JSON.stringify({ user: j.requested_by, event: { t: 'notification', unread: n.n } })).catch(() => {})
    }
  } catch (e: any) {
    const now = await row(id); if (!now || now.status === 'cancelled') { log('job cancelled', { job: id }); return }
    log('job attempt failed', { job: id, kind: j.kind, error: e })
    if (e instanceof AskError && !e.retry) throw new UnrecoverableError(e.message)
    if (e instanceof AskError || e?.name === 'SyncError' || e?.status === 503 || e?.code) throw e
    throw new UnrecoverableError(e.message)
  } finally { clearInterval(watch) }
}

async function failed(id: string, err: Error, last: boolean) {
  if (!last) { await sql`update ai_job set stage = 'waiting to retry' where id = ${id} and status = 'running'`.catch(() => {}); return void tell(id).catch(() => {}) }
  await sql`update ai_job set status = 'failed', stage = null, error = ${err.message.slice(0, 300)}, finished_at = now() where id = ${id} and status in ('queued','running','applying')`.catch(() => {})
  await tell(id).catch(() => {})
}
const final = (e: Error) => e instanceof UnrecoverableError || e.name === 'UnrecoverableError', pause = (n: number) => (n === 1 ? 2000 : 8000)
/** One job from start to end, for when there is no queue. */
export async function work(id: string) {
  for (let n = 1; ; n++) try { return await run(id) } catch (e: any) { const last = final(e) || n === 3; await failed(id, e, last); if (last) return; await new Promise(r => setTimeout(r, pause(n))) }
}

if (!ONE) {
const worker = new Worker('ai', job => run(job.data.id), { connection: { url: E.REDIS_URL, maxRetriesPerRequest: null } as any, concurrency: 4, lockDuration: 90_000, settings: { backoffStrategy: pause } })
worker.on('failed', async (job, err) => {
  if (job) await failed(job.data.id, err, final(err) || job.attemptsMade >= (job.opts.attempts ?? 1))
})
worker.on('error', () => {})
const pulse = setInterval(() => void redis.zadd('worker:alive', Date.now(), ID).catch(() => {}), 2000)
log('worker ready', { id: ID, model: FAKE ? 'fake' : MODEL })
async function stop() { clearInterval(pulse); await redis.zrem('worker:alive', ID).catch(() => {}); setTimeout(() => process.exit(0), 15_000).unref(); await worker.close(); await sql.end({ timeout: 3 }); process.exit(0) }
process.on('SIGTERM', stop); process.on('SIGINT', stop)
}
process.on('unhandledRejection', e => log('unhandled', { error: e }))
