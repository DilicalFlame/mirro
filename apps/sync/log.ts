import * as Y from 'yjs'
import postgres from 'postgres'
import { listObjects } from '@mirro/board'
import { FILLS, newId, type BoardObject } from '@mirro/contracts'
import { ONE, dbUrl, inside, later, log } from '@mirro/contracts/server'

/* The append log, compaction and versions. Everything that makes a board durable is in this file. */
export const sql: ReturnType<typeof postgres> = inside.sql ?? postgres(dbUrl(process.env.DATABASE_URL!), { max: 12, onnotice: () => {} })
const BATCH = 50, COMPACT_AFTER = 500, AUTO = 10 * 60_000
export const KEEP: Record<string, number> = { auto: 50, before_ai: 20, before_restore: 20 }

/** All copies with a board see at the same moment that its log is long. One of them is enough. */
const myTurn = async (id: string) => !ONE || !!(await inside.redis!.set('compact:' + id, '1', 'EX', 10, 'NX'))

export type Live = {
  id: string; doc: Y.Doc; pending: Uint8Array[]; actors: Set<string>; since: number; timer?: NodeJS.Timeout
  writing: Promise<void> | null; /** the log is applied up to here */ upto: number; rows: number; versionAt: number; failing: boolean; gone: boolean; onState: (ok: boolean) => void; onGone: () => void
}
export const delays: number[] = [] // received to logged, for /status

export async function load(id: string, doc: Y.Doc) {
  const [b] = await sql`select 1 from board where id = ${id}`
  if (!b) throw Object.assign(new Error('no such board'), { reason: 'not_found' })
  // one statement, so a compaction in between cannot hide rows
  const rows = await sql`with s as (select upto_seq, bytes from board_snapshot where board_id = ${id} order by upto_seq desc limit 1)
    select 0 as k, upto_seq as seq, bytes from s union all
    select 1, seq, bytes from board_update where board_id = ${id} and seq > coalesce((select upto_seq from s), 0) order by k, seq`
  doc.transact(() => { for (const r of rows) Y.applyUpdate(doc, r.bytes) }, { source: 'local', skipStoreHooks: true, loading: true })
  const [v] = await sql`select max(created_at) as at from board_version where board_id = ${id} and kind in ('auto','created')`
  return { upto: Number(rows.at(-1)?.seq ?? 0), rows: rows.filter(r => r.k === 1).length, versionAt: v.at ? +v.at : Date.now() }
}

const reading = new WeakMap<Live, { now: Promise<void>; next?: Promise<void> }>()
/** Takes in what other instances have written since. Their relay is quick, but a read straight after a write must not depend on it.
    Calls that arrive during one query share the next: it begins after them, so it sees all they may expect. */
export function catchUp(b: Live): Promise<void> {
  const r = reading.get(b); if (r?.next) return r.next
  const begin = () => { const now = readOn(b), mine = { now }; reading.set(b, mine); return now.finally(() => { if (reading.get(b) === mine && !(mine as any).next) reading.delete(b) }) }
  return r ? (r.next = r.now.catch(() => {}).then(begin)) : begin()
}
async function readOn(b: Live) {
  const rows = await sql`with s as (select upto_seq, bytes from board_snapshot where board_id = ${b.id} and upto_seq > ${b.upto} order by upto_seq desc limit 1)
    select 0 as k, upto_seq as seq, bytes from s union all
    select 1, seq, bytes from board_update where board_id = ${b.id} and seq > coalesce((select upto_seq from s), ${b.upto}) order by k, seq`
  if (rows.length) b.doc.transact(() => { for (const r of rows) Y.applyUpdate(b.doc, r.bytes, { source: 'redis' }) }, { source: 'redis' })
  b.upto = Math.max(b.upto, Number(rows.at(-1)?.seq ?? 0)); b.rows += rows.length
}

export function note(b: Live, update: Uint8Array, actor: string) {
  if (b.gone) return
  if (!b.pending.length) b.since = Date.now()
  b.pending.push(update); b.actors.add(actor)
  b.timer ??= setTimeout(() => void flush(b).catch(() => {}), BATCH)
}

/** Resolves once everything received so far is in Postgres. Edits that arrive during a write share the next one. */
export async function flush(b: Live): Promise<void> {
  clearTimeout(b.timer); b.timer = undefined
  if (b.writing) { await b.writing.catch(() => {}); return flush(b) }
  if (!b.pending.length || b.gone) return
  const batch = b.pending, actors = [...b.actors], since = b.since
  b.pending = []; b.actors = new Set()
  b.writing = append(b, batch, actors).then(() => {
    delays.push(Date.now() - since); if (delays.length > 2000) delays.splice(0, 1000)
    if (b.failing) { b.failing = false; b.onState(true) }
  }, e => {
    b.pending = [...batch, ...b.pending]; actors.forEach(a => b.actors.add(a)); b.since = since
    if (!b.failing) { b.failing = true; b.onState(false); log('log write failed', { board: b.id, error: e }) }
    b.timer ??= setTimeout(() => void flush(b).catch(() => {}), 1000)
    throw e
  }).finally(() => { b.writing = null })
  await b.writing
  if (b.rows >= COMPACT_AFTER) later((async () => { if (await myTurn(b.id)) await compact(b, COMPACT_AFTER) })().catch(e => log('compaction failed', { board: b.id, error: e })))
  if (Date.now() - b.versionAt > AUTO) { b.versionAt = Date.now(); later(saveVersion(b, 'auto', null, actors).catch(e => log('version failed', { board: b.id, error: e }))) }
}
async function append(b: Live, batch: Uint8Array[], actors: string[]) {
  const bytes = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch)
  // The number is taken under the board's row lock, so commit order and number order are the same.
  // One statement and not a transaction of several: the lock is held for no round trip, and many instances may be waiting for it.
  const [got] = await sql`with h as (update board set head_seq = head_seq + 1, updated_at = now() where id = ${b.id} returning id, head_seq)
    ${ONE ? sql`, told as (select pg_notify('mirro', ${JSON.stringify(['log', b.id + ' ' + process.env.INSTANCE])}) from h)` : sql``}
    , made as (insert into board_update (board_id, seq, bytes, actor) select id, head_seq, ${Buffer.from(bytes)}, ${actors.join(',').slice(0, 2000)} from h returning seq)
    select seq ${ONE ? sql`, (select count(*) from told)` : sql``} from made`
  if (!got) b.gone = true
  b.rows++; if (Number(got?.seq) === b.upto + 1) b.upto++
  if (b.gone) b.onGone()
}

export const layoutOf = (list: BoardObject[]) => list.filter(o => o.type !== 'connector').slice(0, 3000).map(o => [Math.round(o.x), Math.round(o.y), Math.round(o.w), Math.round(o.h), o.type === 'text' ? -2 : o.type === 'frame' ? -1 : FILLS.indexOf(o.fill as any)])

/** Reads the log again, so rows written by another instance are included. Two statements and no lock: a snapshot is complete in itself, so it
    does not matter who else compacts, writers never wait, and an instance that is frozen or stopped halfway leaves nothing locked. */
export async function compact(b: Live, atLeast = 1) {
  if (b.gone) return
  const all = await sql`with s as (select upto_seq, bytes from board_snapshot where board_id = ${b.id} order by upto_seq desc limit 1)
    select 0 as k, upto_seq as seq, bytes from s union all
    select 1, seq, bytes from board_update where board_id = ${b.id} and seq > coalesce((select upto_seq from s), 0) order by k, seq`
  const s = all[0]?.k === 0 ? all[0] : null, n = all.length - (s ? 1 : 0)
  b.rows = n; if (n < atLeast) return
  const d = new Y.Doc(); d.transact(() => { for (const r of all) Y.applyUpdate(d, r.bytes) })
  const list = listObjects(d), bytes = Buffer.from(Y.encodeStateAsUpdate(d)); d.destroy()
  // one extra generation stays: if this snapshot ever failed to load, the previous one and its rows rebuild the board
  await sql`with made as (insert into board_snapshot (board_id, upto_seq, bytes, object_count, layout) values (${b.id}, ${all.at(-1)!.seq}, ${bytes}, ${list.length}, ${sql.json(layoutOf(list))}) on conflict do nothing),
    old as (delete from board_update where board_id = ${b.id} and seq <= ${s?.seq ?? 0})
    delete from board_snapshot where board_id = ${b.id} and upto_seq < ${s?.seq ?? 0}`
  b.rows = 0
}

export async function saveVersion(b: Live, kind: string, name: string | null, actors: string[] = []) {
  const id = newId('v'), list = listObjects(b.doc)
  const [last] = await sql`select created_at from board_version where board_id = ${b.id} order by created_at desc limit 1`
  const since = last ? last.created_at.toISOString() : ''
  const who = [...new Set([...actors.flatMap(a => a.split(',')), ...list.filter(o => o.at > since).map(o => o.by)])].filter(a => a?.startsWith('u_')).slice(0, 50)
  const [v] = await sql`insert into board_version (id, board_id, kind, name, bytes, object_count, actors) values (${id}, ${b.id}, ${kind}, ${name}, ${Buffer.from(Y.encodeStateAsUpdate(b.doc))}, ${list.length}, ${who}) returning id, kind, name, object_count, actors, created_at`
  if (KEEP[kind]) await sql`delete from board_version where board_id = ${b.id} and kind = ${kind} and id not in (select id from board_version where board_id = ${b.id} and kind = ${kind} order by created_at desc limit ${KEEP[kind]})`
  return v
}
