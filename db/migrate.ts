import { readdir, readFile } from 'node:fs/promises'
import postgres from 'postgres'
import { dbUrl } from '@mirro/contracts/server'

// Applies db/NNN_*.sql once each, in order. Safe to run from several containers at once.
const url = process.env.DATABASE_URL
if (!url) { console.error('DATABASE_URL is missing'); process.exit(1) }
const sql = postgres(dbUrl(url), { max: 1, onnotice: () => {} }), dir = new URL('.', import.meta.url)
await sql`select pg_advisory_lock(7061)`
await sql`create table if not exists migration (name text primary key, at timestamptz not null default now())`
const done = new Set((await sql`select name from migration`).map(r => r.name))
for (const f of (await readdir(dir)).filter(f => /^\d+_.*\.sql$/.test(f)).sort()) {
  if (done.has(f)) continue
  const text = await readFile(new URL(f, dir), 'utf8')
  await sql.begin(async t => { await t.unsafe(text); await t`insert into migration (name) values (${f})` })
  console.log('applied', f)
}
await sql.end()
