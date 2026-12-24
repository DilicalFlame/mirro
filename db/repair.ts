import { deepStrictEqual } from 'node:assert'
import * as Y from 'yjs'
import { listObjects } from '@mirro/board'
import { log } from '@mirro/contracts/server'

/* node db/repair.ts BOARD_ID: for a board that does not load. Compaction keeps one older snapshot and every row since;
   this rebuilds the board from the oldest one that still reads, puts the result in as the newest snapshot, and saves a version. */
const id = process.argv[2]; if (!id || !process.env.DATABASE_URL) { console.error('usage: DATABASE_URL=... node db/repair.ts BOARD_ID'); process.exit(1) }
const { sql, layoutOf, saveVersion } = await import('../apps/sync/log.ts')
try {
  const doc = await sql.begin(async t => {
    const [b] = await t`select head_seq from board where id = ${id} for update`; if (!b) throw new Error('no such board')
    const snaps = await t`select upto_seq, bytes from board_snapshot where board_id = ${id} order by upto_seq`, rows = await t`select seq, bytes from board_update where board_id = ${id} order by seq`
    for (const s of snaps.length ? snaps : [{ upto_seq: 0, bytes: null }]) {
      const d = new Y.Doc(); let bad = 0
      try { if (s.bytes) Y.applyUpdate(d, s.bytes) } catch { log('snapshot does not read', { board: id, upto: s.upto_seq }); continue }
      for (const r of rows) if (BigInt(r.seq) > BigInt(s.upto_seq)) try { Y.applyUpdate(d, r.bytes) } catch { bad++; log('row does not read, skipped', { board: id, seq: r.seq }) }
      const bytes = Buffer.from(Y.encodeStateAsUpdate(d)), again = new Y.Doc(); Y.applyUpdate(again, bytes); const list = listObjects(d); deepStrictEqual(listObjects(again), list)
      await t`insert into board_snapshot (board_id, upto_seq, bytes, object_count, layout) values (${id}, ${b.head_seq}, ${bytes}, ${list.length}, ${t.json(layoutOf(list))}) on conflict (board_id, upto_seq) do update set bytes = excluded.bytes, object_count = excluded.object_count, layout = excluded.layout`
      log('repaired', { board: id, from: s.upto_seq, to: b.head_seq, objects: list.length, skipped: bad }); return d
    }
    throw new Error('no snapshot of this board reads: restore a version or a backup')
  })
  await saveVersion({ id, doc } as any, 'named', 'Repaired')
} finally { await sql.end() }
