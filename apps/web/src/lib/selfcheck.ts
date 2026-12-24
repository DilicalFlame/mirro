import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { apply, listObjects, objectsOf, type ObjectJson } from '@mirro/board'
import { FILLS, newId } from '@mirro/contracts'

/* Runs the published claims from a browser, on a fresh evaluation board. */
type S = { board_id: string } & Record<string, string>
const call = async (t: string, m: string, p: string, body?: unknown) => { const r = await fetch('/api' + p, { method: m, headers: { authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) } }
const until = async (f: () => boolean | Promise<boolean>, ms = 20_000) => { const end = Date.now() + ms; while (!(await f())) { if (Date.now() > end) throw new Error('This took too long.'); await new Promise(r => setTimeout(r, 40)) } }
async function join(token: string, id: string) {
  const doc = new Y.Doc(); let ws: HocuspocusProviderWebsocket, synced = false; const p = new HocuspocusProvider({ websocketProvider: new HocuspocusProviderWebsocket({ url: 'ws://localhost', autoConnect: false }), name: id, document: doc, token: '', onSynced: () => (synced = true) } as any)
  const connect = async () => { const t = (await call(token, 'POST', `/boards/${id}/ticket`)).body; synced = false; p.detach(); ws?.destroy(); ws = new HocuspocusProviderWebsocket({ url: t.sync_url, autoConnect: false }); p.setConfiguration({ websocketProvider: ws, token: t.ticket } as any); p.attach(); void ws.connect(); await until(() => synced) }
  await connect(); return { doc, connect, drop: () => { p.detach(); ws.destroy(); p.synced = false }, close: () => { p.destroy(); ws.destroy() } }
}
export async function fillBoard(s: S, n: number) {
  const c = await join(s.editor_token, s.board_id), start = objectsOf(c.doc).size, cols = 50
  for (let i = 0; i < n; i += 250) { const create: Record<string, ObjectJson> = {}; for (let k = i; k < Math.min(n, i + 250); k++) { const j = start + k; create[newId('o')] = { type: k % 9 === 0 ? 'rect' : 'sticky', x: (j % cols) * 180, y: Math.floor(j / cols) * 180, w: 160, h: k % 9 === 0 ? 90 : 160, text: `Note ${j + 1}`, fill: FILLS[k % 4] } } apply(c.doc, 'fill', { create }); await new Promise(r => setTimeout(r, 60)) }
  await until(async () => (await call(s.viewer_token, 'GET', `/boards/${s.board_id}/objects`)).body.objects.length >= start + n); c.close()
}
export async function selfCheck(show: (l: { text: string; ok: boolean | null; value: string }[]) => void) {
  const names = ['Six writers and 600 objects: every edit present in every browser', 'Viewer and commenter writes refused', 'Offline edits merge after reconnect', '2,000-object board: document received'], out = names.map(text => ({ text, ok: null as boolean | null, value: '' })), say = (i: number, ok: boolean, value: string) => { out[i] = { ...out[i], ok, value }; show([...out]) }
  show([...out]); const s = (await call('', 'POST', '/eval/session')).body as S, O = `/boards/${s.board_id}/objects`, six = await Promise.all(Array.from({ length: 6 }, (_, i) => join(i % 2 ? s.editor_token : s.owner_token, s.board_id)))
  const norm = (d: Y.Doc) => JSON.stringify(listObjects(d).sort((a, b) => (a.id < b.id ? -1 : 1)).map(o => [o.id, o.x, o.y, o.text, o.fill]))
  await Promise.all(six.map(async (c, k) => { for (let i = 0; i < 100; i++) { apply(c.doc, 'c' + k, { create: { [`o_s${k}n${i}`]: { type: 'sticky', x: k * 200, y: i * 200, text: `${k}.${i}` } } }); await new Promise(r => setTimeout(r, 12)) } }))
  try { await until(async () => (await call(s.viewer_token, 'GET', O)).body.objects.length === 600 && six.every(c => norm(c.doc) === norm(six[0].doc))); say(0, true, '600 of 600') } catch { say(0, false, `${objectsOf(six[0].doc).size} of 600`) }
  const no = await Promise.all([s.viewer_token, s.commenter_token].map(t => call(t, 'POST', O, { type: 'sticky', x: 0, y: 0 }))); say(1, no.every(r => r.status === 403), no.map(r => r.status).join(' and '))
  six[0].drop(); apply(six[0].doc, 'c0', { create: { o_offline: { type: 'sticky', x: 0, y: -400, text: 'made offline' } } }); apply(six[1].doc, 'c1', { create: { o_online: { type: 'sticky', x: 200, y: -400, text: 'made online' } } }); await new Promise(r => setTimeout(r, 400))
  try { await six[0].connect(); await until(() => six.every(c => objectsOf(c.doc).has('o_offline') && objectsOf(c.doc).has('o_online'))); say(2, true, 'Passed') } catch { say(2, false, 'Failed') } six.forEach(c => c.close())
  await fillBoard(s, 1400); const t = performance.now(), last = await join(s.viewer_token, s.board_id), n = objectsOf(last.doc).size, ms = Math.round(performance.now() - t); last.close(); say(3, n >= 2000 && ms < 2000, `${n.toLocaleString('en-GB')} objects in ${ms} ms`)
}
