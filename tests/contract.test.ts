import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { apply, listObjects, objectsOf, runsOf } from '@mirro/board'
import { BASE, ORIGIN, call, evalSession, join, until, type Session } from './kit.ts'

const sticky = (x = 0, text = 'note') => ({ type: 'sticky', x, y: 0, w: 160, h: 160, text })
const tokens = (s: Session) => ({ viewer: s.viewer_token, commenter: s.commenter_token, editor: s.editor_token, owner: s.owner_token })
const me = async (t: string) => (await call(t, 'GET', '/api/me')).body
/** A real account, through the front door, with its cookie. */
async function account(name: string) {
  const email = `${name}.${Math.random().toString(36).slice(2)}@test.invalid`.toLowerCase(), r = await call(null, 'POST', '/api/auth/signup', { name, email, password: 'a fine long password' })
  expect(r.status).toBe(201); const token = /mirro=([^;]+)/.exec(r.headers.get('set-cookie')!)![1]; return { email, token: decodeURIComponent(token), id: r.body.id }
}

describe('hooks from the brief', () => {
  test('create, read and patch', async () => {
    const s = await evalSession(), O = `/api/boards/${s.board_id}/objects`
    expect(Object.keys(s).sort()).toEqual(['board_id', 'commenter_token', 'editor_token', 'owner_token', 'viewer_token'])
    const made = await call(s.editor_token, 'POST', O, { ...sticky(120, 'CI takes 40 minutes'), nonsense: 1 })
    expect(made.status).toBe(201); expect(made.body).toMatchObject({ type: 'sticky', x: 120, y: 0, w: 160, h: 160, text: 'CI takes 40 minutes', fill: 'canary' })
    const all = await call(s.viewer_token, 'GET', O); expect(all.body.objects.map((o: any) => o.id)).toEqual([made.body.id])
    const [a, b] = await Promise.all([call(s.editor_token, 'PATCH', `${O}/${made.body.id}`, { x: 7 }), call(s.owner_token, 'PATCH', `${O}/${made.body.id}`, { y: 9 })]); expect([a.status, b.status]).toEqual([200, 200])
    expect((await call(s.viewer_token, 'GET', O)).body.objects[0]).toMatchObject({ x: 7, y: 9, text: 'CI takes 40 minutes' })
    for (const type of ['rect', 'ellipse', 'text', 'connector', 'frame']) expect((await call(s.editor_token, 'POST', O, { type, x: 1, y: 2 })).status).toBe(201)
    expect((await call(s.editor_token, 'DELETE', `${O}/${made.body.id}`)).status).toBe(204); expect((await call(s.editor_token, 'DELETE', `${O}/${made.body.id}`)).status).toBe(204)
    expect((await call(s.editor_token, 'PATCH', `${O}/${made.body.id}`, { x: 1 })).status).toBe(404)
  })
  test('wrong input is refused in words, repeats are harmless', async () => {
    const s = await evalSession(), O = `/api/boards/${s.board_id}/objects`
    for (const bad of [{ type: 'star', x: 0, y: 0 }, { type: 'sticky', x: 'a', y: 0 }, { type: 'sticky', x: 1e9, y: 0 }, { type: 'sticky' }, { type: 'sticky', x: 0, y: 0, text: 'x'.repeat(5001) }]) { const r = await call(s.editor_token, 'POST', O, bad); expect(r.status).toBe(400); expect(r.body.error.code).toBe('invalid'); expect(Object.keys(r.body.error.fields).length).toBeGreaterThan(0) }
    const k = { 'idempotency-key': 'once' }, [a, b] = await Promise.all([call(s.editor_token, 'POST', O, sticky(), k), call(s.editor_token, 'POST', O, sticky(), k)]); expect(a.body.id).toBe(b.body.id)
    expect((await call(s.viewer_token, 'GET', O)).body.objects).toHaveLength(1)
  })
})

test('the permission table holds on every route', async () => {
  const s = await evalSession(), B = `/api/boards/${s.board_id}`, T = tokens(s), roles = ['viewer', 'commenter', 'editor', 'owner'] as const
  const o = (await call(T.editor, 'POST', B + '/objects', sticky())).body.id, thread = (await call(T.commenter, 'POST', B + '/threads', { x: 0, y: 0, body: 'hm' })).body.id, v = (await call(T.editor, 'POST', B + '/versions', { name: 'v' })).body.id, person = (await me(T.viewer)).user.id
  const rows: [string, string, unknown, (typeof roles)[number]][] = [
    ['GET', B, undefined, 'viewer'], ['GET', B + '/objects', undefined, 'viewer'], ['GET', B + '/threads', undefined, 'viewer'], ['GET', B + '/members', undefined, 'viewer'], ['POST', B + '/ticket', undefined, 'viewer'], ['PUT', B + '/star', { starred: true }, 'viewer'],
    ['GET', B + '/people?q=', undefined, 'commenter'], ['POST', B + '/threads', { x: 1, y: 1, body: 'x' }, 'commenter'], ['POST', `/api/threads/${thread}/comments`, { body: 'x' }, 'commenter'], ['PATCH', `/api/threads/${thread}`, { resolved: false }, 'commenter'],
    ['POST', B + '/objects', sticky(), 'editor'], ['PATCH', `${B}/objects/${o}`, { x: 3 }, 'editor'], ['DELETE', `${B}/objects/none`, undefined, 'editor'], ['PATCH', B, { title: 'T' }, 'editor'], ['GET', B + '/versions', undefined, 'editor'], ['POST', B + '/versions', { name: 'n' }, 'editor'], ['GET', `${B}/versions/${v}`, undefined, 'editor'], ['PATCH', `${B}/versions/${v}`, { name: 'm' }, 'editor'], ['GET', B + '/ai/jobs', undefined, 'editor'],
    ['PATCH', B, { workspace_access: 'editor' }, 'owner'], ['GET', B + '/links', undefined, 'owner'], ['POST', B + '/links', { role: 'viewer' }, 'owner'], ['PUT', `${B}/members/${person}`, { role: 'viewer' }, 'owner'], ['DELETE', `${B}/members/${person}`, undefined, 'owner'], ['POST', B + '/invites', { emails: ['someone@test.invalid'], role: 'viewer' }, 'owner'], ['DELETE', `${B}/access-requests/${person}`, undefined, 'owner'],
  ]
  for (const [m, p, body, min] of rows) for (const r of roles) { const got = await call(T[r], m, p, body), may = roles.indexOf(r) >= roles.indexOf(min); expect(may ? got.status < 300 : got.status === 403 && got.body.error.code === 'role_too_low', `${r} ${m} ${p} gave ${got.status} ${JSON.stringify(got.body)?.slice(0, 200)}`).toBe(true) }
  for (const [m, p, body] of rows) expect((await call(null, m, p, body)).status, `${m} ${p}`).toBe(401)
  const other = await evalSession() // someone from another workspace learns nothing, not even that the board exists
  for (const [m, p, body] of rows) expect((await call(other.owner_token, m, p, body)).status, `${m} ${p}`).toBe(404)
  expect((await call(T.editor, 'DELETE', B)).status).toBe(403); expect((await call(T.owner, 'DELETE', B)).status).toBe(409)
})

describe('the socket', () => {
  test('REST edits appear live, socket edits appear in REST', async () => {
    const s = await evalSession(), a = await join(s.editor_token, s.board_id), O = `/api/boards/${s.board_id}/objects`
    const { id } = (await call(s.editor_token, 'POST', O, sticky(5, 'from REST'))).body; await until(() => objectsOf(a.doc).has(id))
    apply(a.doc, 'x', { create: { o_live: { type: 'rect', x: 1, y: 1 } } }); await until(async () => (await call(s.viewer_token, 'GET', O)).body.objects.some((o: any) => o.id === 'o_live')); a.close()
  })
  test('viewers and commenters cannot write, whatever their client does', async () => {
    const s = await evalSession(), v = await join(s.viewer_token, s.board_id), c = await join(s.commenter_token, s.board_id), e = await join(s.editor_token, s.board_id)
    for (const x of [v, c]) apply(x.doc, 'x', { create: { ['o_bad' + x.doc.clientID]: { type: 'rect', x: 1, y: 1 } } })
    apply(e.doc, 'x', { create: { o_good: { type: 'rect', x: 1, y: 1 } } }); await until(() => objectsOf(v.doc).has('o_good')); await new Promise(r => setTimeout(r, 300))
    expect((await call(s.viewer_token, 'GET', `/api/boards/${s.board_id}/objects`)).body.objects.map((o: any) => o.id)).toEqual(['o_good']); expect(objectsOf(e.doc).size).toBe(1);[v, c, e].forEach(x => x.close())
  })
  test('presence carries the name from the ticket, not the one a client claims', async () => {
    const s = await evalSession(), a = await join(s.viewer_token, s.board_id), b = await join(s.editor_token, s.board_id)
    a.provider.setAwarenessField('user', { id: 'u_boss', name: 'The Boss' }); a.provider.setAwarenessField('cursor', { x: 1, y: 2 })
    await until(() => [...b.provider.awareness!.getStates().values()].some((v: any) => v.cursor)); const st = [...b.provider.awareness!.getStates().values()].find((v: any) => v.cursor) as any; expect(st.user.name).toBe('Viewer (eval)'); expect(st.user.role).toBe('viewer'); a.close(); b.close()
  })
  test('malformed objects are taken out again and the sender is told', async () => {
    const s = await evalSession(), a = await join(s.editor_token, s.board_id), m = new Y.Map<any>(); m.set('type', 'rect'); m.set('x', 'far'); m.set('text', new Y.Text('')); objectsOf(a.doc).set('o_broken', m)
    await until(() => a.events.some(e => e.t === 'refused')); await until(() => !objectsOf(a.doc).has('o_broken')); a.close()
  })
  test('lowering a role closes the open socket and it comes back read-only', async () => {
    const s = await evalSession(), ed = (await me(s.editor_token)), e = await join(s.editor_token, s.board_id), at = Date.now()
    expect((await call(s.owner_token, 'PATCH', `/api/workspaces/${ed.workspaces[0].id}/members/${ed.user.id}`, { role: 'viewer' })).status).toBe(200)
    await until(() => e.closes.includes(4403)); expect(Date.now() - at).toBeLessThan(2000); await until(() => e.provider.authorizedScope === 'readonly'); e.close()
  })
  test('a stale or foreign ticket is refused', async () => {
    const s = await evalSession(), o = await evalSession(), t = (await call(o.owner_token, 'POST', `/api/boards/${o.board_id}/ticket`)).body
    const { HocuspocusProvider, HocuspocusProviderWebsocket } = await import('@hocuspocus/provider'), ws = new HocuspocusProviderWebsocket({ url: t.sync_url, WebSocketPolyfill: (await import('ws')).default }); let why = ''
    const p = new HocuspocusProvider({ websocketProvider: ws, name: s.board_id, document: new Y.Doc(), token: t.ticket, onAuthenticationFailed: ({ reason }: any) => { why = reason } } as any); p.attach(); await until(() => why); expect(why).toBe('ticket'); p.destroy(); ws.destroy()
  })
})

test('share link: a guest joins with a name, and turning it off puts them out', async () => {
  const s = await evalSession(), l = (await call(s.owner_token, 'POST', `/api/boards/${s.board_id}/links`, { role: 'editor' })).body, token = l.url.split('/s/')[1]
  expect((await call(null, 'GET', '/api/share/' + token)).body).toMatchObject({ title: 'Evaluation board', role: 'editor' })
  const j = await call(null, 'POST', `/api/share/${token}/join`, { name: 'Tariq' }); expect(j.body).toEqual({ board_id: s.board_id, role: 'editor' }); const guest = decodeURIComponent(/mirro=([^;]+)/.exec(j.headers.get('set-cookie')!)![1])
  expect(j.headers.get('set-cookie')).toMatch(/HttpOnly/i)
  const g = await join(guest, s.board_id); expect((await call(guest, 'POST', `/api/boards/${s.board_id}/objects`, sticky())).status).toBe(201)
  expect((await call(guest, 'POST', '/api/workspaces', { name: 'Mine' })).status).toBe(403)
  expect((await call(s.owner_token, 'DELETE', '/api/links/' + l.id)).status).toBe(204); await until(() => g.closes.includes(4403)); g.close()
  expect((await call(guest, 'GET', '/api/boards/' + s.board_id)).status).toBe(404); expect((await call(null, 'GET', '/api/share/' + token)).status).toBe(410)
})

test('accounts, workspaces, invitations and the last owner', async () => {
  const ana = await account('Ana'), ben = await account('Ben')
  expect((await call(null, 'POST', '/api/auth/signup', { name: 'x', email: ana.email, password: 'a fine long password' })).status).toBe(409)
  expect((await call(null, 'POST', '/api/auth/signup', { name: 'x', email: 'y@test.invalid', password: 'short' })).body.error.fields.password).toMatch(/10/)
  const no = await call(null, 'POST', '/api/auth/login', { email: ana.email, password: 'nope' }), none = await call(null, 'POST', '/api/auth/login', { email: 'nobody@test.invalid', password: 'nope' }); expect([no.status, no.body]).toEqual([none.status, none.body])
  const w = (await call(ana.token, 'POST', '/api/workspaces', { name: 'Northwind Labs' })).body; expect(w.slug).toMatch(/^northwind-labs/); expect((await call(ben.token, 'POST', '/api/workspaces', { name: 'x', slug: w.slug })).body.error.suggestion).toBeTruthy()
  const inv = (await call(ana.token, 'POST', `/api/workspaces/${w.slug}/invites`, { emails: [ben.email, ana.email], role: 'commenter' })).body.items; expect(inv).toHaveLength(1); const t = inv[0].url.split('/invite/')[1]
  const bell = (await call(ben.token, 'GET', '/api/notifications')).body; expect(bell.unread).toBe(1); expect(bell.items[0]).toMatchObject({ kind: 'invite', link: '/invite/' + inv[0].id })
  expect((await call(null, 'GET', '/api/invites/' + t)).body).toMatchObject({ workspace: 'Northwind Labs', invited_by: 'Ana', role: 'commenter' })
  for (let i = 0; i < 2; i++) expect((await call(ben.token, 'POST', `/api/invites/${t}/accept`)).body.role).toBe('commenter')
  expect((await call(null, 'GET', '/api/invites/' + t)).status).toBe(410)
  expect((await call(ana.token, 'DELETE', `/api/workspaces/${w.id}/members/${ana.id}`)).body.error.code).toBe('last_owner'); expect((await call(ben.token, 'POST', `/api/workspaces/${w.id}/boards`, {})).status).toBe(403)
  const b = (await call(ana.token, 'POST', `/api/workspaces/${w.id}/boards`, { template: 'retro' })).body; expect(b.title).toMatch(/^Retro, /); expect((await call(ben.token, 'GET', `/api/boards/${b.id}/objects`)).body.objects.length).toBeGreaterThan(5)
  const copy = await call(ana.token, 'POST', `/api/boards/${b.id}/duplicate`, {}); expect(copy.status).toBe(201)
  await call(ana.token, 'PATCH', '/api/boards/' + b.id, { workspace_access: null }); expect((await call(ben.token, 'GET', '/api/boards/' + b.id)).status).toBe(404)
  await call(ana.token, 'PATCH', '/api/boards/' + b.id, { trashed: true }); expect((await call(ana.token, 'GET', `/api/workspaces/${w.id}/boards?filter=trash`)).body.items.map((x: any) => x.id)).toEqual([b.id]); expect((await call(ana.token, 'DELETE', '/api/boards/' + b.id)).status).toBe(204)
  await until(async () => { const l = (await call(ana.token, 'GET', `/api/workspaces/${w.id}/boards?q=copy`)).body.items; if (!l[0]?.thumb_url) return false; const svg = await call(ana.token, 'GET', l[0].thumb_url); return typeof svg.body === 'string' && svg.body.startsWith('<svg') }, 26_000, 'a thumbnail')
  expect((await call(ana.token, 'DELETE', '/api/workspaces/' + w.id, { confirm: 'wrong' })).status).toBe(400); expect((await call(ana.token, 'DELETE', '/api/workspaces/' + w.id, { confirm: w.slug })).status).toBe(204)
}, 40_000)

test('one board is shared by email, with people who never join the workspace', async () => {
  const [ana, ben, cy] = await Promise.all(['Ana', 'Ben', 'Cy'].map(account)), w = (await call(ana.token, 'POST', '/api/workspaces', { name: 'Board sharing' })).body, dan = `dan.${ana.id}@test.invalid`.toLowerCase()
  const [b, other] = (await Promise.all(['Shared', 'Not shared'].map(title => call(ana.token, 'POST', `/api/workspaces/${w.id}/boards`, { title })))).map(r => r.body), B = '/api/boards/' + b.id
  // someone with an account is in at once; someone without one gets a link
  const r = await call(ana.token, 'POST', B + '/invites', { emails: [ben.email.toUpperCase(), dan], role: 'editor' }); expect(r.status).toBe(201)
  expect(r.body.added).toMatchObject([{ user: { id: ben.id }, role: 'editor' }]); expect(r.body.items).toMatchObject([{ email: dan, role: 'editor' }])
  expect((await call(ben.token, 'POST', B + '/objects', sticky())).status).toBe(201); expect((await call(ben.token, 'GET', B)).body).toMatchObject({ role: 'editor', workspace: { role: null } })
  expect((await call(ben.token, 'GET', '/api/notifications')).body.items[0]).toMatchObject({ kind: 'added', body: 'You can edit' })
  expect(await me(ben.token)).toMatchObject({ workspaces: [], shared: true }); expect((await call(ben.token, 'GET', '/api/shared')).body.items).toMatchObject([{ id: b.id, role: 'editor', workspace: 'Board sharing' }])
  for (const p of [`/api/workspaces/${w.id}/members`, `/api/workspaces/${w.id}/boards`, '/api/boards/' + other.id]) expect((await call(ben.token, 'GET', p)).status, p).toBe(404) // nothing else came with it
  for (const [m, p, x] of [['POST', B + '/invites', { emails: [cy.email], role: 'viewer' }], ['DELETE', `${B}/members/${ana.id}`], ['DELETE', `${B}/access-requests/${cy.id}`]] as const) expect((await call(ben.token, m, p, x)).status, p).toBe(403)
  expect((await call(ben.token, 'DELETE', '/api/invites/' + r.body.items[0].id)).status).toBe(404); expect((await call(ana.token, 'POST', B + '/invites', { emails: [cy.email], role: 'owner' })).status).toBe(400)
  // the link opens one board for one person
  const t = r.body.items[0].url.split('/invite/')[1]; expect((await call(null, 'GET', '/api/invites/' + t)).body).toMatchObject({ board: { id: b.id, title: 'Shared' }, role: 'editor', email: dan })
  expect((await call(ana.token, 'GET', `/api/workspaces/${w.id}/members`)).body.invites).toEqual([]); expect((await call(ana.token, 'GET', B + '/members')).body.invites).toMatchObject([{ email: dan }])
  const d = await account('Dan'); for (let i = 0; i < 2; i++) expect((await call(d.token, 'POST', `/api/invites/${t}/accept`)).body).toEqual({ board_id: b.id, role: 'editor' })
  expect((await call(cy.token, 'POST', `/api/invites/${t}/accept`)).status).toBe(410); expect((await me(d.token)).workspaces).toEqual([])
  const again = (await call(ana.token, 'POST', B + '/invites', { emails: [dan], role: 'viewer' })).body.items[0]; expect((await call(ana.token, 'DELETE', '/api/invites/' + again.id)).status).toBe(204); expect((await call(d.token, 'POST', `/api/invites/${again.url.split('/invite/')[1]}/accept`)).status).toBe(410)
  // asking from outside: the answer never tells whether a board exists
  const [real, none] = await Promise.all([b.id, 'b_0000000000000000'].map(i => call(cy.token, 'POST', `/api/boards/${i}/access-requests`, { role: 'commenter' }))); expect([real.status, real.body]).toEqual([none.status, none.body])
  expect((await call(ana.token, 'GET', B + '/members')).body.requests).toMatchObject([{ user: { id: cy.id }, role: 'commenter' }]); expect((await call(ben.token, 'GET', B + '/members')).body.requests).toBeUndefined()
  expect((await call(ana.token, 'PUT', `${B}/members/${cy.id}`, { role: 'commenter' })).body.role).toBe('commenter'); expect((await call(ana.token, 'GET', B + '/members')).body.requests).toEqual([])
  // taken off again, live
  const live = await join(ben.token, b.id); expect((await call(ana.token, 'DELETE', `${B}/members/${ben.id}`)).status).toBe(204); await until(() => live.closes.includes(4403)); live.close(); expect((await call(ben.token, 'GET', B)).status).toBe(404); expect((await me(ben.token)).shared).toBe(false)
  // a stranger's id cannot be put on a board, and a role given to a guest replaces the one from the link
  expect((await call(ana.token, 'PUT', `${B}/members/${(await account('Eve')).id}`, { role: 'editor' })).status).toBe(404)
  const link = (await call(ana.token, 'POST', B + '/links', { role: 'editor' })).body.url.split('/s/')[1], g = decodeURIComponent(/mirro=([^;]+)/.exec((await call(null, 'POST', `/api/share/${link}/join`, { name: 'Gus' })).headers.get('set-cookie')!)![1]), gus = (await me(g)).user.id
  expect((await call(ana.token, 'PUT', `${B}/members/${gus}`, { role: 'viewer' })).body.role).toBe('viewer'); expect((await call(g, 'POST', B + '/objects', sticky())).status).toBe(403); expect((await call(ana.token, 'PUT', `${B}/members/${gus}`, { role: 'owner' })).status).toBe(409)
}, 30_000)

test('a cookie works only from our own pages', async () => {
  const a = await account('Cy'), post = (origin?: string) => fetch(BASE + '/api/workspaces', { method: 'POST', headers: { cookie: 'mirro=' + a.token, 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: '{"name":"W"}' }).then(r => r.status)
  expect(await post('https://evil.example')).toBe(403); expect(await post()).toBe(403); expect(await post(ORIGIN)).toBe(201)
})

test('comments: mentions reach the bell once, live, and only people with access', async () => {
  const s = await evalSession(), B = `/api/boards/${s.board_id}`, own = (await me(s.owner_token)).user, live = await join(s.viewer_token, s.board_id), stranger = (await me((await evalSession()).owner_token)).user.id
  const stop = new AbortController(), heard: any[] = []; void (async () => { const r = await fetch(BASE + '/api/events', { headers: { authorization: 'Bearer ' + s.owner_token }, signal: stop.signal }); const d = new TextDecoder(); for await (const c of r.body as any) for (const l of d.decode(c).split('\n')) if (l.startsWith('data: ')) heard.push(JSON.parse(l.slice(6))) })().catch(() => {})
  await until(() => heard.length)
  const t = await call(s.commenter_token, 'POST', B + '/threads', { x: 1, y: 2, body: `Look @{${own.id}}`, mentions: [own.id, stranger] }); expect(t.status).toBe(201); expect(t.body.comments[0].mentions).toEqual([own.id])
  await until(() => heard.some(e => e.t === 'notification' && e.unread === 1)); await until(() => live.events.some(e => e.t === 'thread')); stop.abort()
  expect((await call(s.owner_token, 'GET', '/api/notifications')).body.items[0]).toMatchObject({ kind: 'mention', body: 'Look @Owner (eval)', board: { id: s.board_id } })
  const k = { 'idempotency-key': 'k1' }; for (let i = 0; i < 2; i++) await call(s.editor_token, 'POST', `/api/threads/${t.body.id}/comments`, { body: 'yes' }, k)
  const list = (await call(s.viewer_token, 'GET', B + '/threads')).body.items; expect(list[0].comments.map((c: any) => c.body.slice(0, 4))).toEqual(['Look', 'yes'])
  expect((await call(s.commenter_token, 'GET', '/api/notifications')).body.items.map((n: any) => n.kind)).toEqual(['reply'])
  expect((await call(s.editor_token, 'PATCH', `/api/comments/${list[0].comments[0].id}`, { body: 'z' })).status).toBe(403)
  for (const c of list[0].comments) expect((await call(s.owner_token, 'DELETE', '/api/comments/' + c.id)).status).toBe(204); expect((await call(s.viewer_token, 'GET', B + '/threads')).body.items).toEqual([]); live.close()
  expect((await call(s.viewer_token, 'POST', B + '/access-requests', { role: 'editor' })).status).toBe(202); expect((await call(s.viewer_token, 'POST', B + '/access-requests', { role: 'editor' })).status).toBe(409)
})

test('history: restore goes forward, merges with offline work, and can be undone', async () => {
  const s = await evalSession(), B = `/api/boards/${s.board_id}`, O = B + '/objects', ben = await join(s.editor_token, s.board_id)
  const a = (await call(s.owner_token, 'POST', O, sticky(1, 'first'))).body.id, v = (await call(s.owner_token, 'POST', B + '/versions', { name: 'Before' })).body; expect(v.name).toBe('Before')
  await call(s.owner_token, 'PATCH', `${O}/${a}`, { text: 'changed' }); const extra = (await call(s.owner_token, 'POST', O, sticky(500, 'later'))).body.id; await until(() => objectsOf(ben.doc).has(extra))
  ben.provider.disconnect(); ben.socket.disconnect(); apply(ben.doc, 'ben', { create: { o_offline: { type: 'sticky', x: 900, y: 0, text: 'offline' } } })
  expect((await call(s.owner_token, 'GET', `${B}/versions/${v.id}`)).body.diff).toEqual({ added: [], removed: [extra], changed: [a] })
  const r = (await call(s.owner_token, 'POST', `${B}/versions/${v.id}/restore`)).body; expect(r.saved_version_id).toBeTruthy(); expect((await call(s.owner_token, 'GET', O)).body.objects).toMatchObject([{ id: a, text: 'first' }])
  void ben.socket.connect(); await until(async () => (await call(s.owner_token, 'GET', O)).body.objects.length === 2); await until(() => !objectsOf(ben.doc).has(extra)); expect(listObjects(ben.doc).map(o => o.text).sort()).toEqual(['first', 'offline'])
  expect(runsOf(ben.doc).get(r.run_id)).toMatchObject({ kind: 'restore', version: r.saved_version_id }); await call(s.owner_token, 'POST', `${B}/versions/${r.saved_version_id}/restore`)
  expect((await call(s.owner_token, 'GET', O)).body.objects.map((o: any) => o.text).sort()).toEqual(['changed', 'later']); ben.close()
})

describe('the facilitator, with fixed answers', () => {
  const done = async (t: string, id: string) => { let j: any; await until(async () => ((j = (await call(t, 'GET', '/api/ai/jobs/' + id)).body), ['done', 'failed', 'cancelled'].includes(j.status)), 25_000, 'the job'); return j }
  const TEXTS = ['CI takes 40 minutes', 'Flaky login test', 'Staging is often broken', 'Cache the CI install step, Ana by Friday', 'No owner for docs', 'Specs change mid sprint', 'Pairing on the parser works', 'Release shipped on time', 'bananas']
  test('cluster: every note in one theme, live progress, undo and redo for everyone', async () => {
    const s = await evalSession(), B = `/api/boards/${s.board_id}`, ids: string[] = []; for (const [i, t] of TEXTS.entries()) ids.push((await call(s.editor_token, 'POST', B + '/objects', sticky(i * 180, t))).body.id)
    const ben = await join(s.editor_token, s.board_id), before = listObjects(ben.doc).map(o => [o.id, o.x, o.y])
    const j = await call(s.owner_token, 'POST', B + '/ai/jobs', { kind: 'cluster' }); expect(j.status).toBe(202); expect((await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'cluster' })).status).toBe(409)
    await until(() => ben.events.some(e => e.t === 'job' && e.job.stage === 'thinking' && e.job.progress > 10)); apply(ben.doc, 'ben', { patch: { [ids[8]]: { x: 5000, y: 5000 } } }) // moved during the run: stays
    const r = await done(s.editor_token, j.body.id); expect(r.status, r.error).toBe('done'); await until(() => runsOf(ben.doc).has(j.body.id)); const now = listObjects(ben.doc), frames = new Set(now.filter(o => o.type === 'frame').map(o => o.id))
    for (const id of ids.slice(0, 8)) expect(frames.has(now.find(o => o.id === id)!.frame!)).toBe(true); expect(now.find(o => o.id === ids[8])).toMatchObject({ x: 5000, y: 5000 })
    expect((await call(s.editor_token, 'POST', `/api/ai/jobs/${j.body.id}/undo`)).body).toEqual({ undone: true, kept: [] }); await until(() => runsOf(ben.doc).get(j.body.id)!.state === 'undone')
    expect(listObjects(ben.doc).filter(o => o.id !== ids[8]).map(o => [o.id, o.x, o.y])).toEqual(before.filter(b => b[0] !== ids[8])); expect((await call(s.editor_token, 'POST', `/api/ai/jobs/${j.body.id}/undo`)).status).toBe(409)
    expect((await call(s.editor_token, 'POST', `/api/ai/jobs/${j.body.id}/redo`)).status).toBe(200); expect((await call(s.owner_token, 'GET', '/api/notifications')).body.items[0].kind).toBe('job'); ben.close()
  })
  test('diagram: attached at both ends, a changed shape survives undo, a follow-up adds', async () => {
    const s = await evalSession(), B = `/api/boards/${s.board_id}`, j = (await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'diagram', prompt: 'A URL shortener', at: { x: 0, y: 0 } })).body, r = await done(s.editor_token, j.id); expect(r.result).toMatchObject({ shapes: 7, connectors: 6 })
    const all = (await call(s.viewer_token, 'GET', B + '/objects')).body.objects, ids = new Set(all.map((o: any) => o.id)); for (const c of all.filter((o: any) => o.type === 'connector')) expect(ids.has(c.from.id) && ids.has(c.to.id)).toBe(true)
    const f = await done(s.editor_token, (await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'diagram', prompt: 'Add a queue', replaces: j.id })).body.id); expect(f.result).toMatchObject({ shapes: 8, added: 1 })
    const t = await done(s.editor_token, (await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'diagram', tidy: true, replaces: j.id })).body.id); expect(t.status, t.error).toBe('done'); await call(s.editor_token, 'POST', `/api/ai/jobs/${t.id}/undo`); await call(s.editor_token, 'POST', `/api/ai/jobs/${f.id}/undo`)
    const shape = all.find((o: any) => o.text === 'Redirect API').id; await call(s.owner_token, 'PATCH', `${B}/objects/${shape}`, { text: 'Redirect service' })
    expect((await call(s.editor_token, 'POST', `/api/ai/jobs/${j.id}/undo`)).body.kept).toEqual([shape]); expect((await call(s.viewer_token, 'GET', B + '/objects')).body.objects.map((o: any) => o.text)).toEqual(['Redirect service'])
  })
  test('summary and critique, cancelling, and a failure that changes nothing', async () => {
    const s = await evalSession(), B = `/api/boards/${s.board_id}`; for (const [i, t] of TEXTS.entries()) await call(s.editor_token, 'POST', B + '/objects', sticky(i * 180, t))
    expect((await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'cluster', object_ids: ['x'] })).status).toBe(400)
    const c = (await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'summary' })).body; expect((await call(s.editor_token, 'POST', `/api/ai/jobs/${c.id}/cancel`)).body.status).toBe('cancelled')
    const m = await done(s.editor_token, (await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'summary' })).body.id); expect(m.status, m.error).toBe('done'); expect(m.result.actions[0]).toMatchObject({ text: 'Cache the CI install step, Ana by Friday', owner: null, due: 'Friday' }) // nobody called Ana has access here
    const q = await done(s.editor_token, (await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'critique' })).body.id); expect(q.result.findings).toBe(3); expect((await call(s.viewer_token, 'GET', B + '/threads?source=facilitator')).body.items).toHaveLength(3)
    const n = (await call(s.viewer_token, 'GET', B + '/objects')).body.objects.length; const bad = await done(s.editor_token, (await call(s.editor_token, 'POST', B + '/ai/jobs', { kind: 'diagram', prompt: 'FAIL_PLEASE' })).body.id); expect(bad.status).toBe('failed'); expect((await call(s.viewer_token, 'GET', B + '/objects')).body.objects).toHaveLength(n)
  })
})

test('pictures belong to their board: checked by their bytes, copied with it, and closed to others', async () => {
  const s = await evalSession(), other = await evalSession(), png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const send = async (token: string, data: Buffer, type = 'image/png') => { const r = await fetch(`${BASE}/api/boards/${s.board_id}/files`, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': type }, body: data as any }); return { status: r.status, body: await r.json() } }
  const a = await send(s.editor_token, png), b = await send(s.editor_token, png); expect(a.status).toBe(201); expect(b.body.id).toBe(a.body.id); expect(a.body.id).toMatch(/^f_[0-9a-f]{32}$/)
  expect((await send(s.viewer_token, png)).status).toBe(403); expect((await send(s.editor_token, Buffer.from('<svg onload="alert(1)"/>'))).status).toBe(415); expect((await send(s.editor_token, Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413)
  const get = (token: string, board: string) => fetch(`${BASE}/api/boards/${board}/files/${a.body.id}`, { headers: { authorization: 'Bearer ' + token } })
  const r = await get(s.viewer_token, s.board_id); expect(r.headers.get('content-type')).toBe('image/png'); expect(r.headers.get('x-content-type-options')).toBe('nosniff'); expect(Buffer.from(await r.arrayBuffer()).equals(png)).toBe(true)
  expect((await get(other.owner_token, s.board_id)).status).toBe(404)
  const copy = await call(s.owner_token, 'POST', `/api/boards/${s.board_id}/duplicate`, {}); expect(copy.status).toBe(201); expect((await get(s.owner_token, copy.body.id)).status).toBe(200)
})

test('shapes, strokes and pictures can be made over REST, and a style that is not known is left out', async () => {
  const s = await evalSession(), O = `/api/boards/${s.board_id}/objects`, make = (o: object) => call(s.editor_token, 'POST', O, { x: 0, y: 0, ...o })
  const r = await make({ type: 'rect', style: { shape: 'diamond', stroke: 'green', width: 9, link: 'javascript:alert(1)', other: 1 } }); expect(r.status).toBe(201); expect(r.body.style).toEqual({ shape: 'diamond', stroke: 'green' })
  expect((await make({ type: 'draw', pts: [0, 0, 10_000, 10_000] })).body.pts).toEqual([0, 0, 10_000, 10_000]); expect((await make({ type: 'image', src: 'f_' + 'a'.repeat(32) })).status).toBe(201)
  expect((await make({ type: 'draw' })).status).toBe(400); expect((await make({ type: 'image', src: '../secret' })).status).toBe(400)
  expect((await call(s.editor_token, 'PATCH', `${O}/${r.body.id}`, { style: { shape: 'star' } })).body.style).toEqual({ shape: 'star' })
})

test('an object keeps its angle, and an impossible one is refused', async () => {
  const s = await evalSession(), O = `/api/boards/${s.board_id}/objects`, o = (await call(s.owner_token, 'POST', O, { ...sticky(), turn: 30 })).body, set = (turn: unknown) => call(s.owner_token, 'PATCH', `${O}/${o.id}`, { turn }); expect(o.turn).toBe(30)
  expect((await set(-45)).body.turn).toBe(-45); for (const bad of [400, 'left', null]) expect((await set(bad)).status).toBe(400)
})
test('a table is made from rows of text, a web page from its address, and wrong ones are refused', async () => {
  const s = await evalSession(), O = `/api/boards/${s.board_id}/objects`, make = (o: object) => call(s.editor_token, 'POST', O, { x: 0, y: 0, ...o })
  const t = await make({ type: 'table', cells: [['Task', 'Who'], ['Cache', 'Ana']] }); expect(t.status).toBe(201); expect(t.body).toMatchObject({ w: 280, h: 80, 't:1:1': 'Ana' }); expect((await make({ type: 'table' })).body).toMatchObject({ w: 420, h: 120 })
  expect((await call(s.editor_token, 'PATCH', `${O}/${t.body.id}`, { w: 500, fill: 'mint' })).body).toMatchObject({ w: 500, 't:0:0': 'Task' })
  expect((await make({ type: 'embed', style: { link: 'https://example.com' } })).status).toBe(201)
  for (const bad of [{ type: 'embed' }, { type: 'embed', style: { link: 'javascript:alert(1)' } }, { type: 'table', cells: [] }, { type: 'table', cells: [['x'.repeat(1001)]] }, { type: 'table', cells: Array(101).fill(['a']) }]) expect((await make(bad)).status, JSON.stringify(bad).slice(0, 80)).toBe(400)
})
test('asking whether a page can be shown: signed in, and only for web addresses', async () => {
  const s = await evalSession(), ask = (t: string | null, u: string) => call(t, 'GET', '/api/frame?url=' + encodeURIComponent(u)); expect((await ask(null, 'https://a.test')).status).toBe(401); expect((await ask(s.viewer_token, 'javascript:alert(1)')).status).toBe(400)
  expect((await ask(s.viewer_token, 'https://localhost/')).body).toEqual({ ok: true }) // never asked, so nothing is learnt from the answer
})
test('the preview of a page: for editors, and never from inside our own network', async () => {
  const s = await evalSession(), ask = (t: string | null, url: string) => call(t, 'POST', `/api/boards/${s.board_id}/preview`, { url }); expect((await ask(null, 'https://a.test')).status).toBe(401); expect((await ask(s.viewer_token, 'https://a.test')).status).toBe(403); for (const no of ['javascript:alert(1)', 'https://[::1]/']) expect((await ask(s.editor_token, no)).status, no).toBe(400)
  for (const u of ['https://localhost/', 'https://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/']) expect((await ask(s.editor_token, u)).body, u).toEqual({ title: '' })
})
test('a recording is known by its first bytes, whatever the sender calls it', async () => {
  const s = await evalSession(), send = async (head: string) => { const r = await fetch(`${BASE}/api/boards/${s.board_id}/files`, { method: 'POST', headers: { authorization: 'Bearer ' + s.owner_token, 'content-type': 'audio/webm' }, body: Buffer.concat([Buffer.from(head, 'hex'), Buffer.alloc(32)]) as any }); return { status: r.status, id: (await r.json()).id } }
  for (const [head, type] of [['1a45dfa3', 'audio/webm'], ['4f676753', 'audio/ogg'], ['0000001c66747970', 'audio/mp4']]) { const f = await send(head); expect(f.status, type).toBe(201); const r = await fetch(`${BASE}/api/boards/${s.board_id}/files/${f.id}`, { headers: { authorization: 'Bearer ' + s.viewer_token } }); expect(r.headers.get('content-type')).toBe(type); await r.arrayBuffer() }
  expect((await send('3c68746d6c3e')).status).toBe(415)
})
test('voting: secret until it ends, counted by the server, and open to commenters', async () => {
  const s = await evalSession(), V = `/api/boards/${s.board_id}/votes`, put = (t: string, id: string, object_id: string, n: number) => call(t, 'PUT', `${V}/${id}`, { object_id, n })
  expect((await call(s.commenter_token, 'POST', V, { each: 3 })).status).toBe(403); const started = await call(s.editor_token, 'POST', V, { each: 3 }), id = started.body.round.id; expect(started.status).toBe(201); expect((await call(s.owner_token, 'POST', V, { each: 1 })).status).toBe(409)
  expect((await put(s.viewer_token, id, 'o_1', 1)).status).toBe(403); expect((await put(s.commenter_token, id, 'o_1', 2)).body).toMatchObject({ mine: { o_1: 2 }, round: { voters: 1, totals: null } })
  const many = await Promise.all(['o_2', 'o_3', 'o_4'].map(o => put(s.commenter_token, id, o, 1))); expect(many.map(r => r.status).sort()).toEqual([200, 409, 409]) // at the same moment, and still three in all
  await put(s.owner_token, id, 'o_1', 1); const seen = (await call(s.viewer_token, 'GET', V)).body; expect(seen).toMatchObject({ mine: {}, round: { open: true, voters: 2, totals: null } })
  expect((await call(s.commenter_token, 'POST', `${V}/${id}/end`)).status).toBe(403); expect((await call(s.editor_token, 'POST', `${V}/${id}/end`)).body.round).toMatchObject({ open: false, totals: { o_1: 3 } }); expect((await put(s.owner_token, id, 'o_1', 2)).status).toBe(409)
  const other = await evalSession(); expect((await put(other.owner_token, id, 'o_1', 1)).status).toBe(404); expect((await call(other.owner_token, 'DELETE', `/api/boards/${other.board_id}/votes/${id}`)).status).toBe(204); expect((await call(s.viewer_token, 'GET', V)).body.round.totals).toMatchObject({ o_1: 3 })
  expect((await call(s.editor_token, 'POST', V, { each: 5 })).status).toBe(201); expect((await call(s.editor_token, 'GET', V)).body).toMatchObject({ mine: {}, round: { each: 5, open: true } })
})
test('the copy of a page: for people who are signed in, and never from inside our own network', async () => {
  const s = await evalSession(), ask = (t: string | null, url: string) => call(t, 'GET', '/api/page?url=' + encodeURIComponent(url)); expect((await ask(null, 'https://a.test')).status).toBe(401); expect((await ask(s.viewer_token, 'javascript:alert(1)')).status).toBe(400)
  for (const no of ['https://127.0.0.1/', 'https://localhost/', 'http://localhost:3000/healthz', 'https://169.254.169.254/']) { const r = await ask(s.viewer_token, no); expect(r.status === 400 || r.body.html === null, no).toBe(true) }
})
