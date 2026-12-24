import postgres from 'postgres'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'

// A workspace to look around in, made through the public API like any other. The landing page links to /s/demo.
//   node db/seed.ts      (the stack must be running; API=http://localhost:3000)
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const API = process.env.API ?? 'http://localhost:3000', sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} })
if ((await sql`select 1 from share_link where token = 'demo'`).length) { console.log('The demo is already there: /s/demo'); await sql.end(); process.exit(0) }
const password = process.env.DEMO_PASSWORD ?? randomBytes(9).toString('base64url')
type P = { id: string; call: (m: string, p: string, b?: unknown) => Promise<any> }
async function person(name: string, colour: string): Promise<P> {
  const r = await fetch(API + '/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, email: name.split(' ')[0].toLowerCase() + '@northwind.example', password }) }), u = await r.json() as any
  if (!r.ok) throw new Error(`${name}: ${u.error.message}`)
  const cookie = r.headers.getSetCookie()[0].split(';')[0]
  const call = async (m: string, p: string, b?: unknown) => { const r = await fetch(API + '/api' + p, { method: m, headers: { cookie, origin: process.env.PUBLIC_URL ?? 'http://localhost:5173', ...(b ? { 'content-type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined }), t = await r.text(), j = t ? JSON.parse(t) : null; if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${t}`); return j }
  await call('PATCH', '/me', { colour }); return { id: u.id, call }
}
const ana = await person('Ana Ruiz', 'cobalt'), ben = await person('Ben Okoro', 'canary'), mia = await person('Mia Lindqvist', 'ink'), tom = await person('Tomas Vega', 'slate')
const w = await ana.call('POST', '/workspaces', { name: 'Northwind' })
for (const [p, role] of [[ben, 'editor'], [mia, 'editor'], [tom, 'commenter']] as const) { const { items: [i] } = await ana.call('POST', `/workspaces/${w.id}/invites`, { role }); await p.call('POST', `/invites/${i.url.split('/').pop()}/accept`); await ana.call('DELETE', '/invites/' + i.id) }
await ana.call('POST', `/workspaces/${w.id}/invites`, { emails: ['priya@northwind.example'], role: 'editor' })

let n = 0; const obj = (type: string, x: number, y: number, ww: number, h: number, text: string, more: object = {}) => ({ id: 'o_demo' + ++n, type, x, y, w: ww, h, text, ...more })
const board = (by: P, title: string, objects: any[], more: object = {}) => by.call('POST', `/workspaces/${w.id}/boards`, { title, objects, ...more })

/* The retro, after it was clustered and summarised. */
const themes: [string, string[]][] = [['Slow and unstable tooling', ['CI takes 40 minutes', 'Flaky login test', 'Staging is often broken', 'Cache the CI install step']], ['Unclear ownership and scope', ['Specs change mid sprint', 'No owner for docs', 'Freeze specs on Monday']], ['What to keep doing', ['Release shipped on time', 'Pairing on the parser', 'New on-call rota works']]]
const retro: any[] = []
themes.forEach(([t, l], i) => { const f = obj('frame', i * 424, 0, 384, 400, t, { fill: 'white' }); retro.push(f); l.forEach((x, k) => retro.push(obj('sticky', i * 424 + 20 + (k % 2) * 176, 20 + Math.floor(k / 2) * 180, 164, 160, x, { fill: 'canary', frame: f.id }))) })
const s = obj('frame', 0, 480, 1232, 260, 'Summary', { fill: 'white' }); retro.push(s, obj('text', 24, 500, 560, 60, 'The team ships well, and slow tooling costs the most time.', { frame: s.id, style: { bold: true, size: 20 } }), obj('text', 24, 572, 560, 96, 'CI and staging problems came up in 4 notes\nSpecs change after work has started\nDocs have no owner', { frame: s.id, style: { size: 16 } }))
;[['Cache the CI install step', 'Ana, Friday'], ['Freeze specs each Monday', 'Ben'], ['Name a docs owner per service', 'No owner yet']].forEach(([t, o], i) => retro.push(obj('sticky', 640 + i * 196, 500, 172, 150, t, { fill: 'canary', frame: s.id }), obj('text', 640 + i * 196, 660, 172, 30, o, { frame: s.id, style: { size: 14 } })))
const r = await board(ana, 'Q3 retro', retro), on = (t: string) => retro.find(o => o.text === t)
const say = (p: P, o: any, body: string, mentions: string[] = []) => p.call('POST', `/boards/${r.id}/threads`, { object_id: o.id, x: o.x + o.w, y: o.y, body, mentions })
const t1 = await say(ben, on('CI takes 40 minutes'), 'Half of this is the install step. It runs from scratch each time.'); await ana.call('POST', `/threads/${t1.id}/comments`, { body: `Agreed. @{${mia.id}} can you check what the runner keeps between jobs?`, mentions: [mia.id] }); await mia.call('POST', `/threads/${t1.id}/comments`, { body: 'It keeps nothing. I will add a cache on Friday.' })
await say(tom, on('No owner for docs'), 'Could each service list an owner in its readme?')
const t3 = await say(mia, on('Flaky login test'), 'Fixed this morning.'); await mia.call('PATCH', `/threads/${t3.id}`, { resolved: true })
await ana.call('POST', `/boards/${r.id}/versions`, { name: 'Retro finished' })
await sql`insert into share_link (id, board_id, token, role, created_by) values ('l_demo', ${r.id}, 'demo', 'viewer', ${ana.id})`

/* An architecture drawing. */
const box = (x: number, y: number, t: string, fill = 'white') => obj('rect', x, y, 184, 80, t, { fill }), browser = box(0, 180, 'Browser'), lb = box(270, 180, 'Load balancer'), api = box(560, 60, 'Shorten API'), red = box(560, 300, 'Redirect API'), key = box(880, -20, 'Key generator', 'paper'), cache = box(880, 180, 'Redis cache', 'cobalt-soft'), pg = box(880, 380, 'Postgres', 'paper')
const line = (a: any, b: any, text = '') => obj('connector', 0, 0, 0, 0, text, { from: { id: a.id, side: 'auto' }, to: { id: b.id, side: 'auto' }, style: { arrow: 'end', route: 'elbow' } })
await board(ben, 'URL shortener design', [browser, lb, api, red, key, cache, pg, line(browser, lb), line(lb, api), line(lb, red), line(api, key), line(red, cache, 'lookup'), line(red, pg)])

for (const [p, title, template] of [[mia, 'Onboarding journey', 'journey'], [ana, 'Launch ideas', 'brainstorm'], [ben, 'Which queue to use', 'decision']] as const) await p.call('POST', `/workspaces/${w.id}/boards`, { title, template })
const old = await board(ana, 'Sprint 13 notes', []); await ana.call('PATCH', '/boards/' + old.id, { trashed: true })
await ana.call('PUT', `/boards/${r.id}/star`, { starred: true }); await sql.end()
console.log(`Demo ready. Anyone can look: /s/demo\nTo edit, log in as ana@northwind.example (owner), ben@ or mia@ (editors), or tomas@ (commenter).\nPassword for all four: ${password}`)
