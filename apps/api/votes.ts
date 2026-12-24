import { Hono } from 'hono'
import { http, newId, type Round } from '@mirro/contracts'
import { Oops, body, missing, need, signedIn, sql, toBoard, type Env } from './core.ts'

/** What everybody may know: how many took part, and the result only once the round is over. */
async function roundOf(board: string): Promise<Round | null> {
  const [r] = await sql<any[]>`select r.id, r.each, r.ended_at, (select count(distinct user_id)::int from vote where round_id = r.id) as voters,
    (select coalesce(json_object_agg(object_id, n), '{}') from (select object_id, sum(n)::int as n from vote where round_id = r.id group by object_id) t) as totals from vote_round r where r.board_id = ${board}`
  return r ? { id: r.id, each: r.each, open: !r.ended_at, voters: r.voters, totals: r.ended_at ? r.totals : null } : null
}
const tell = async (board: string) => { const round = await roundOf(board); await toBoard(board, { t: 'vote', round }); return round }
const mineOf = async (round: string, user: string) => Object.fromEntries((await sql<any[]>`select object_id, n from vote where round_id = ${round} and user_id = ${user}`).map(v => [v.object_id, v.n]))

export const votes = new Hono<Env>().use(signedIn)
  .get('/boards/:id/votes', async c => { const b = await need(c, c.req.param('id'), 'board.read'), round = await roundOf(b.id); return c.json({ round, mine: round ? await mineOf(round.id, c.get('user').id) : {} }) })
  .post('/boards/:id/votes', async c => {
    const b = await need(c, c.req.param('id'), 'object.write'), m = await body(c, http.round)
    const made = await sql.begin(async t => { await t`delete from vote_round where board_id = ${b.id} and ended_at is not null`; return t`insert into vote_round (id, board_id, each, started_by) values (${newId('v')}, ${b.id}, ${m.each}, ${c.get('user').id}) on conflict (board_id) do nothing returning id` })
    if (!made.length) throw new Oops(409, 'conflict', 'A vote is already running on this board.')
    return c.json({ round: await tell(b.id), mine: {} }, 201)
  })
  .put('/boards/:id/votes/:round', async c => {
    const b = await need(c, c.req.param('id'), 'comment.write'), m = await body(c, http.vote), me = c.get('user').id, id = c.req.param('round')
    await sql.begin(async t => { // the lock keeps two tabs from spending the same votes, and keeps late votes out of the result
      const [r] = await t<any[]>`select each, ended_at from vote_round where id = ${id} and board_id = ${b.id} for update`
      if (!r) throw missing(); if (r.ended_at) throw new Oops(409, 'conflict', 'This vote has ended.')
      const [{ used }] = await t<any[]>`select coalesce(sum(n), 0)::int as used from vote where round_id = ${id} and user_id = ${me} and object_id <> ${m.object_id}`
      if (used + m.n > r.each) throw new Oops(409, 'conflict', 'You have used all your votes.')
      if (m.n) await t`insert into vote values (${id}, ${me}, ${m.object_id}, ${m.n}) on conflict (round_id, user_id, object_id) do update set n = excluded.n`; else await t`delete from vote where round_id = ${id} and user_id = ${me} and object_id = ${m.object_id}`
    })
    return c.json({ round: await tell(b.id), mine: await mineOf(id, me) })
  })
  .post('/boards/:id/votes/:round/end', async c => {
    const b = await need(c, c.req.param('id'), 'object.write'), r = await sql`update vote_round set ended_at = coalesce(ended_at, now()) where id = ${c.req.param('round')} and board_id = ${b.id} returning id`
    if (!r.length) throw missing()
    return c.json({ round: await tell(b.id) })
  })
  .delete('/boards/:id/votes/:round', async c => { const b = await need(c, c.req.param('id'), 'object.write'); await sql`delete from vote_round where id = ${c.req.param('round')} and board_id = ${b.id}`; await tell(b.id); return c.body(null, 204) })
