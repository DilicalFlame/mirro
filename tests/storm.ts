import { listObjects, objectsOf, apply } from '@mirro/board'
import { spawnSync } from 'node:child_process'
import { call, evalSession, join, until } from './kit.ts'

// Copies the published evaluation: many writers at once, a dropped connection, a stopped instance, then everyone compares.
//   node tests/storm.ts                 against BASE (default the local servers)
//   KILL="docker compose stop sync-1"   also stops a sync instance in the middle
const at = Date.now(), say = (s: string) => console.log(`${((Date.now() - at) / 1000).toFixed(1).padStart(5)}s  ${s}`), assert = (ok: unknown, what: string) => { if (!ok) { console.error('FAILED: ' + what); process.exit(1) } say('ok  ' + what) }
const s = await evalSession(), O = `/api/boards/${s.board_id}/objects`, ids = new Set<string>()
const six = await Promise.all(Array.from({ length: 6 }, (_, i) => join(i % 2 ? s.editor_token : s.owner_token, s.board_id))); say(`6 editors joined ${s.board_id}`)
/** Creates carry a key, so repeating after a lost answer cannot make a second one. */
async function rest(method: string, path: string, body: any, key?: string) { for (let i = 0; ; i++) { const r = await call(s.editor_token, method, path, body, key ? { 'idempotency-key': key } : {}).catch(() => ({ status: 0, body: null }) as any); if (r.status && r.status < 500) return r; if (i > 20) throw new Error(`${method} ${path}: ${r.status}`); await new Promise(r => setTimeout(r, 200)) } }
const targets: string[] = []; for (let i = 0; i < 100; i++) { targets.push(`o_target${i}`) } await Promise.all(targets.map((id, i) => rest('POST', O, { id, type: 'sticky', x: 0, y: 0, text: 'target ' + i }))); targets.forEach(t => ids.add(t))
const jobs: Promise<unknown>[] = [], lat: number[] = []
for (let w = 0; w < 20; w++) jobs.push((async () => { for (let i = 0; i < 10; i++) { const t = performance.now(), r = await rest('POST', O, { type: 'sticky', x: w * 200, y: i * 200, text: `rest ${w}.${i}` }, `k${w}.${i}`); lat.push(performance.now() - t); if (r.status !== 201) throw new Error('create ' + r.status); ids.add(r.body.id) } })())
six.forEach((c, k) => jobs.push((async () => { for (let i = 0; i < 50; i++) { const id = `o_c${k}n${i}`; apply(c.doc, 'c' + k, { create: { [id]: { type: 'sticky', x: 5000 + k * 200, y: i * 200, text: `socket ${k}.${i}` } } }); ids.add(id); await new Promise(r => setTimeout(r, 15 + Math.random() * 30)) } })()))
targets.forEach((t, i) => { jobs.push(rest('PATCH', `${O}/${t}`, { x: 10_000 + i })); jobs.push(rest('PATCH', `${O}/${t}`, { y: 20_000 + i })) })
jobs.push((async () => { await new Promise(r => setTimeout(r, 300)); six[0].socket.disconnect(); say('one editor loses the network'); await new Promise(r => setTimeout(r, 5000)); void six[0].socket.connect(); say('and is back') })())
if (process.env.KILL) jobs.push((async () => { await new Promise(r => setTimeout(r, 500)); say('stopping: ' + process.env.KILL); spawnSync(process.env.KILL!, { shell: true, stdio: 'inherit' }) })())
const outsiders = [s.viewer_token, s.commenter_token].map(t => join(t, s.board_id)); for (const o of outsiders) { const c = await o; apply(c.doc, 'x', { create: { ['o_no' + c.doc.clientID]: { type: 'rect', x: 0, y: 0 } } }) }
const refused = await Promise.all([s.viewer_token, s.commenter_token].map(t => call(t, 'POST', O, { type: 'sticky', x: 0, y: 0 })))
await Promise.all(jobs); say(`${ids.size} objects written, REST p95 ${lat.sort((a, b) => a - b)[Math.floor(lat.length * .95)].toFixed(0)} ms`)
const norm = (l: any[]) => JSON.stringify([...l].sort((a, b) => (a.id < b.id ? -1 : 1)).map(o => Object.fromEntries(Object.entries(o).sort()))), read = async () => (await rest('GET', O, undefined)).body.objects
await until(async () => { const r = norm(await read()); return six.every(c => norm(listObjects(c.doc)) === r) }, 30_000, 'everyone to agree').catch(async e => {
  const l: any[] = await read(), by = new Map(l.map(o => [o.id, o]))
  six.forEach((c, i) => { const m = listObjects(c.doc), here = new Map(m.map(o => [o.id, o])); console.error(`editor ${i}: ${m.length} of ${l.length} (written ${ids.size}), status ${c.socket.status}, missing ${l.filter(o => !here.has(o.id)).map(o => o.id).slice(0, 5)}, only here ${m.filter(o => !by.has(o.id)).map(o => o.id).slice(0, 5)}, different ${m.filter(o => by.has(o.id) && norm([o]) !== norm([by.get(o.id)])).map(o => o.id).slice(0, 5)}`) })
  throw e
})
const seventh = await join(s.viewer_token, s.board_id), final = await read(), have = new Set(final.map((o: any) => o.id))
assert([...ids].every(i => have.has(i)), `all ${ids.size} acknowledged objects are in REST`); assert(have.size === ids.size, 'and nothing else is')
assert([...six, seventh].every(c => norm(listObjects(c.doc)) === norm(final)), 'seven clients hold the same objects with the same fields')
assert(targets.every((t, i) => { const o = final.find((o: any) => o.id === t); return o.x === 10_000 + i && o.y === 20_000 + i }), 'every patched object has both its x and its y')
assert(refused.every(r => r.status === 403), 'viewer and commenter got 403'); assert(![...have].some((i: any) => i.startsWith('o_no')) && objectsOf(six[1].doc).size === ids.size, 'and their socket writes changed nothing')
process.exit(0)
