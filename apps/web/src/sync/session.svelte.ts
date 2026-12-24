import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { IndexeddbPersistence } from 'y-indexeddb'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { apply, combine, flipRun, isEmpty, listObjects, lookOf, objectsOf, revert, runsOf, toJson, type Changeset, type ObjectJson, type Ops, type Run } from '@mirro/board'
import { LIMITS, PLAIN, USER_COLOURS, can, newId, type BoardEvent, type BoardObject, type Job, type Look, type Role, type Round, type Thread } from '@mirro/contracts'
import { ApiError, api, early } from '../lib/api.ts'
import { first, forget, keep, localKey, plural, toasts, who } from '../lib/app.svelte.ts'

export type Details = { id: string; title: string; role: Role; workspace: { id: string; slug: string; name: string; role: Role | null }; workspace_access: Role | null; links_allowed: boolean; is_eval: boolean; trashed_at: string | null; starred: boolean; object_count: number; layout: number[][] }
export type Timer = { /** when it ends */ end: number; ms: number }
export type Peer = { client: number; /** the cell they are writing in */ cell?: unknown; id: string; name: string; colour: string; role: Role; cursor?: { x: number; y: number; /** the pointer has left the canvas */ off?: boolean; /** the laser is on */ down?: boolean; /** where it went since the last message, and the number of that message */ p?: number[]; n?: number } | null; /** what they are holding, or the stamp */ tool?: string; chat?: string | null; /** the newest reaction */ pop?: { n: number; e: string; x: number; y: number }; /** the newest part of a stroke that is still being drawn */ ink?: { id: string; c: string; w: number; m?: boolean; n: number; p: number[] } | null; /** the shared page they are in */ web?: string | null; selection?: string[]; editing?: string | null; view?: { x: number; y: number; z: number } }
type Entry = { cs: Changeset } | { run: string }
type Report = { sent: number; received: number; lost: { id: string; object: BoardObject }[] }
const ME = 'me' // the origin of this browser's own edits

/** One open board: the document, its local copy, the connection, and this person's undo. */
export class Session {
  id: string
  doc = new Y.Doc()
  awareness = new Awareness(this.doc)
  details = $state.raw<Details | null>(null)
  role = $state<Role>('viewer')
  phase = $state<'opening' | 'live' | 'offline' | 'merging' | 'denied'>('opening')
  ready = $state(false)
  synced = $state(false)
  saving = $state(false)
  waiting = $state.raw<{ n: number; ids: string[] }>({ n: 0, ids: [] })
  nextTry = $state(0)
  full = $state(false)
  people = $state.raw<Peer[]>([])
  jobs = $state.raw<Job[]>([])
  threads = $state.raw<Thread[]>([])
  runs = $state.raw<Run[]>([])
  look = $state.raw<Look>(PLAIN)
  timer = $state.raw<Timer | null>(null)
  round = $state.raw<Round | null>(null)
  /** This person's own votes, by object. */
  mine = $state.raw<Record<string, number>>({})
  names = $state.raw(new Map<string, { name: string; colour: string }>())
  undoable = $state(0)
  redoable = $state(0)
  stranded = $state.raw<BoardObject[] | null>(null)
  changedBy = $state<Role | null>(null)
  /** Who draws: called with the ids that changed. */
  onObjects: (ids: Iterable<string>, how: { local: boolean; run: boolean }) => void = () => {}
  onReport: (r: Report, received: string[]) => void = () => {}
  onKept: (ids: string[]) => void = () => {}
  say = $state('')

  #key: string; #store: IndexeddbPersistence; #provider: HocuspocusProvider; #ws: HocuspocusProviderWebsocket | null = null
  #timer: any; #tries = 0; #busy = false; #closed = false; #first = true; #before: Map<string, BoardObject> | null = null
  #undo: Entry[] = []; #redo: Entry[] = []; #gesture: Changeset | null = null; #savingTimer: any; #logOk = true; #sentAt = 0
  #offs: (() => void)[] = []; #news = new Map<string, number>(); #newsTimer: any; #loadSaid = false

  constructor(id: string) {
    this.id = id; this.#key = localKey(who.me!.user.id, id); keep(this.#key)
    this.waiting = JSON.parse(localStorage.getItem('mirro:wait:' + this.#key) ?? '{"n":0,"ids":[]}')
    const cached = localStorage.getItem('mirro:board:' + this.#key); if (cached) { this.details = JSON.parse(cached); this.role = this.details!.role }
    this.#store = new IndexeddbPersistence('mirro:' + this.#key, this.doc)
    this.#store.whenSynced.then(() => { if (!this.#closed && objectsOf(this.doc).size) this.#open('local') })
    this.#provider = new HocuspocusProvider({
      websocketProvider: new HocuspocusProviderWebsocket({ url: 'ws://localhost', autoConnect: false }), name: id, document: this.doc, awareness: this.awareness, flushDelay: 40, token: '',
      onSynced: () => this.#onSynced(), onStateless: ({ payload }: any) => this.#event(JSON.parse(payload)), onUnsyncedChanges: () => this.#unsaved(),
      onAuthenticated: ({ scope }: any) => { if (scope === 'readonly' && this.waiting.n) this.#strand() },
      onAuthenticationFailed: ({ reason }: any) => { this.full = reason === 'board_full'; if (reason === 'not_found') this.#lost(); else this.#ws?.disconnect() },
    } as any)
    objectsOf(this.doc).observeDeep((events, tr) => {
      const ids = new Set<string>(), local = tr.origin === ME; let run = false
      for (const e of events) e.path.length ? ids.add(String(e.path[0])) : (e as Y.YMapEvent<any>).keysChanged.forEach(k => ids.add(k))
      if (!local) { run = tr.changed.has(runsOf(this.doc) as any); if (this.synced) for (const e of events) if (!e.path.length) (e as Y.YMapEvent<any>).changes.keys.forEach((c, k) => { if (c.action === 'add') { const by = objectsOf(this.doc).get(k)?.get('by'); if (by) this.#news.set(by, (this.#news.get(by) ?? 0) + 1) } }) }
      this.onObjects(ids, { local, run }); if (this.#news.size) this.#announce()
    })
    runsOf(this.doc).observe((e, tr) => {
      this.runs = [...runsOf(this.doc).values()].sort((a, b) => (a.at < b.at ? 1 : -1))
      if (tr.origin === ME || !this.synced) return
      for (const k of e.keysChanged) { const r = runsOf(this.doc).get(k); if (r) this.#ran(r, e.changes.keys.get(k)?.action === 'add') }
    })
    this.doc.getMap('meta').observe(() => this.#meta())
    this.awareness.on('change', () => this.#peers())
    this.awareness.setLocalStateField('cursor', null)
    const on = (t: EventTarget, e: string, f: () => void) => { t.addEventListener(e, f); this.#offs.push(() => t.removeEventListener(e, f)) }
    on(window, 'online', () => this.now()); on(window, 'offline', () => { this.#ws?.disconnect(); this.#dropped(0) }); on(document, 'visibilitychange', () => { if (!document.hidden && this.phase === 'offline') this.now() })
    void this.#start()
  }

  /* ---------- opening and staying connected ---------- */
  async #start() {
    void this.#connect()
    try { this.#set(await (early('board', this.id) ?? api('GET', '/boards/' + this.id))) } catch (e) { if (e instanceof ApiError && [401, 403, 404].includes(e.status)) return this.#lost() }
    void this.refresh()
  }
  #set(d: Details) { this.details = d; this.role = d.role; localStorage.setItem('mirro:board:' + this.#key, JSON.stringify({ ...d, layout: [] })) }
  /** Everything that is in Postgres and not in the document. */
  async refresh() {
    const get = (p: string) => api('GET', `/boards/${this.id}/${p}`).catch(() => null), [v, t, m, j] = await Promise.all([get('votes'), get('threads'), get('members'), can(this.role, 'ai.run') ? get('ai/jobs') : null])
    if (this.#closed) return
    if (v) { this.round = v.round; this.mine = v.mine }
    if (t) this.threads = t.items; if (j) this.jobs = j.items
    if (m) this.names = new Map([...this.names, ...m.items.map((x: any) => [x.user.id, x.user] as const)])
  }
  now() { if (!this.#closed && !this.synced && this.phase !== 'denied') { this.#tries = 0; void this.#connect() } }
  async #connect() {
    clearTimeout(this.#timer); if (this.#busy || this.#closed) return
    this.#busy = true; this.nextTry = 0
    let t: { ticket: string; role: Role; sync_url: string }
    try { t = await ((this.#first && early('ticket', this.id)) || api('POST', `/boards/${this.id}/ticket`)) } catch (e) {
      this.#busy = false; this.#first = false
      return e instanceof ApiError && [401, 403, 404].includes(e.status) ? this.#lost() : this.#later()
    }
    this.#first = false; if (this.#closed) return
    const had = this.role; this.role = t.role; if (this.details && had !== t.role) { this.changedBy = had; this.#set({ ...this.details, role: t.role }) }
    if (this.phase === 'offline') this.phase = 'merging'
    if (this.ready && !this.synced) this.#before = new Map(listObjects(this.doc).map(o => [o.id, o]))
    const ws = new HocuspocusProviderWebsocket({ url: t.sync_url, autoConnect: false, maxAttempts: 1, delay: 60_000 } as any), old = this.#ws
    this.#ws = ws; this.#provider.detach(); old?.destroy()
    this.#provider.setConfiguration({ websocketProvider: ws, token: t.ticket } as any); this.#provider.attach()
    let done = false; const gone = (code: number) => { if (done || this.#ws !== ws) return; done = true; clearTimeout(slow); this.#busy = false; this.#dropped(code) }
    const slow = setTimeout(() => { if (!this.synced) { ws.disconnect(); gone(0) } }, 10_000)
    ws.on('close', ({ event }: any) => gone(event?.code ?? 0)); ws.on('disconnect', () => gone(0)); ws.connect().catch(() => gone(0))
  }
  #dropped(code: number) {
    if (this.#closed || this.phase === 'denied') return
    const was = this.synced; this.synced = false; this.people = []; this.#busy = false
    if (was) this.#before = new Map(listObjects(this.doc).map(o => [o.id, o]))
    if (code === 1009) { this.undo(); toasts.show('That was too large to send', { detail: 'It was taken off the board again. Paste it in smaller parts.', tone: 'bad' }) }
    if (code === 4403) { this.#tries = 0; this.#timer = setTimeout(() => this.#connect(), 50); return }
    if (code === 1012 && this.#tries === 0) { this.#tries++; this.#timer = setTimeout(() => this.#connect(), Math.random() * 600); return }
    this.#later()
  }
  /** 1, 2, 4, then 8 seconds, with a spread so that a restarted server is not hit by everyone at once. */
  #later() {
    if (this.#closed) return
    if (this.phase !== 'opening' || this.ready) this.phase = 'offline'
    const wait = Math.min(8000, 1000 * 2 ** this.#tries++) * (0.75 + Math.random() * 0.5)
    clearTimeout(this.#timer); this.nextTry = Date.now() + wait; this.#timer = setTimeout(() => this.#connect(), wait)
  }
  #lost() { this.phase = 'denied'; this.synced = false; this.#ws?.disconnect(); void this.#store.destroy().then(() => forget(this.#key)) }
  #open(how: 'local' | 'server') {
    if (this.ready) return
    this.#meta()
    this.ready = true; performance.mark('mirro:document'); this.runs = [...runsOf(this.doc).values()].sort((a, b) => (a.at < b.at ? 1 : -1))
    this.onObjects(objectsOf(this.doc).keys(), { local: false, run: false })
    if (how === 'local' && !this.synced && !navigator.onLine) this.phase = 'offline'
  }
  #onSynced() {
    const back = this.#before; this.#before = null; this.#tries = 0; this.#busy = false; this.synced = true; this.phase = 'live'; this.full = false; this.#open('server'); this.#logOk = true
    if (!this.#loadSaid) this.#loadSaid = true; else void this.refresh()
    void this.#outbox(); this.#peers()
    if (back && (this.waiting.n || !this.#fresh)) this.#compare(back)
    this.#fresh = false; this.#unsaved()
  }
  #fresh = true
  #compare(before: Map<string, BoardObject>) {
    const now = new Map(listObjects(this.doc).map(o => [o.id, o])), got: string[] = [], same = (a: BoardObject, b: BoardObject) => JSON.stringify(a) === JSON.stringify(b); let gone = 0
    for (const [id, o] of now) { const b = before.get(id); if (!b || !same(b, o)) got.push(id) }
    const lost = [...before].filter(([id]) => !now.has(id)); gone = lost.length
    const mine = new Set(this.waiting.ids), r = { sent: this.waiting.n, received: got.length + gone, lost: lost.filter(([id]) => mine.has(id)).map(([id, object]) => ({ id, object })) }
    if (r.sent || r.received) this.onReport(r, got)
  }
  /** The role no longer allows editing: what was written offline is kept aside, and the document starts again from the server. */
  #strand() { this.stranded = listObjects(this.doc); this.#wait({ n: 0, ids: [] }) }
  async restart() { this.close(); await this.#store.clearData().catch(() => {}); await forget(this.#key) }

  #unsaved() {
    const open = this.synced && ((this.#provider.hasUnsyncedChanges && can(this.role, 'object.write')) || !this.#logOk)
    if (open) { this.#sentAt ||= performance.now(); this.#savingTimer ??= setTimeout(() => { this.saving = true }, 300); return } // sooner would only flicker
    clearTimeout(this.#savingTimer); this.#savingTimer = undefined; this.saving = false
    if (this.synced) {
      if (this.#sentAt && this.#logOk) { const ms = performance.now() - this.#sentAt; if (Math.random() < 0.2 && ms < 20_000) this.#provider.sendStateless(JSON.stringify({ latency: ms })) }
      if (this.waiting.n) this.#wait({ n: 0, ids: [] })
    }
    this.#sentAt = 0
  }
  painted(ms: number) { if (this.synced) this.#provider.sendStateless(JSON.stringify({ load: ms })) }
  #wait(w: { n: number; ids: string[] }) { this.waiting = w; const k = 'mirro:wait:' + this.#key; w.n ? localStorage.setItem(k, JSON.stringify(w)) : localStorage.removeItem(k) }

  /* ---------- people ---------- */
  #peers() {
    if (!this.synced) return
    const list: Peer[] = []; for (const [client, s] of this.awareness.getStates() as Map<number, any>) if (client !== this.doc.clientID && s.user) list.push({ client, ...s.user, cursor: s.cursor, selection: s.selection, editing: s.editing, cell: s.cell, view: s.view, tool: s.tool, chat: s.chat, pop: s.pop, ink: s.ink, web: s.web })
    for (const p of list) if (!this.names.has(p.id)) this.names = new Map(this.names).set(p.id, { name: p.name, colour: p.colour })
    this.#greet(list); this.people = this.#apart(list)
  }
  /** Nobody looks like me or like another while there are colours left: a taken colour is swapped for a free one. */
  #apart(list: Peer[]) {
    const mine = who.me!.user, got = new Map([[mine.id, mine.colour]])
    for (const p of [...list].sort((a, b) => (a.id < b.id ? -1 : 1))) if (!got.has(p.id)) { const used = new Set(got.values()); got.set(p.id, used.has(p.colour) ? USER_COLOURS.find(c => !used.has(c)) ?? p.colour : p.colour) }
    return list.map(p => ({ ...p, colour: got.get(p.id)! }))
  }
  /** Says who came in, once for each person, and not in a crowd. */
  #met: Set<string> | null = null; #metAt = 0
  #greet(list: Peer[]) {
    if (!this.#met) { this.#met = new Set([who.me!.user.id]); this.#metAt = Date.now() }
    const came = list.filter(p => !this.#met!.has(p.id)); for (const p of came) this.#met.add(p.id)
    if (came.length && Date.now() - this.#metAt > 3000 && this.#met.size <= 9) toasts.show(`${came[0].name} is here`, { icon: 'users', ms: 3000 }) // those already here are not news
  }
  share(field: 'cursor' | 'selection' | 'editing' | 'view' | 'tool' | 'chat' | 'pop' | 'ink' | 'cell' | 'web', v: unknown) { this.awareness.setLocalStateField(field, v) }
  nameOf(by: string) { if (by === who.me?.user.id) return 'You'; if (by?.startsWith('run:')) return 'The facilitator'; return this.names.get(by)?.name ?? 'Someone' }
  /** Grouped, at most every ten seconds, for screen readers. */
  #announce() {
    this.#newsTimer ??= setTimeout(() => { this.#newsTimer = undefined; this.say = [...this.#news].map(([by, n]) => `${first(this.nameOf(by))} added ${plural(n, 'object')}`).join('. '); this.#news.clear() }, 10_000)
  }

  /* ---------- the look and the timer: they belong to the board ---------- */
  #meta() { const l = lookOf(this.doc), t = this.doc.getMap('meta').get('timer') as any; if (JSON.stringify(l) !== JSON.stringify(this.look)) this.look = l; this.timer = t && Number.isFinite(t.end) && Number.isFinite(t.ms) ? { end: t.end, ms: t.ms } : null }
  setMeta(m: Partial<Look> & { timer?: Timer | null }) { if (!this.canEdit) return; const M = this.doc.getMap('meta'); this.doc.transact(() => { for (const [k, v] of Object.entries(m)) v === null ? M.delete(k) : M.set(k, v) }, ME) }

  /* ---------- editing and undo ---------- */
  get canEdit() { return can(this.role, 'object.write') && this.phase !== 'denied' }
  get actor() { return who.me!.user.id }
  /** One action, one entry in undo. */
  edit(ops: Ops) { if (!this.canEdit) return; this.step(ops); this.commit() }
  /** Part of a gesture. Several steps become one entry when `commit` is called. */
  step(ops: Ops) { if (this.canEdit) this.#gesture = combine(this.#gesture, apply(this.doc, this.actor, ops, ME)) }
  /** Typing: written letter by letter, and recorded once by the caller when it ends. */
  write(ops: Ops) { if (this.canEdit) apply(this.doc, this.actor, ops, ME) }
  record(cs: Changeset) { this.#gesture = combine(this.#gesture, cs) }
  dropGesture() { this.#gesture = null }
  commit() {
    const cs = this.#gesture; this.#gesture = null; if (!cs || isEmpty(cs)) return
    this.#undo.push({ cs }); if (this.#undo.length > 200) this.#undo.shift(); this.#redo = []; this.#count(); this.#touched(cs)
  }
  #touched(cs: Changeset) { if (!this.synced) this.#wait({ n: this.waiting.n + 1, ids: [...new Set([...this.waiting.ids, ...cs.created, ...cs.patched.map(p => p.id), ...Object.keys(cs.removed)])] }) }
  #count() { this.undoable = this.#undo.length; this.redoable = this.#redo.length }
  undo() { this.commit(); this.#turn(this.#undo, this.#redo, 'undone') }
  redo() { this.#turn(this.#redo, this.#undo, 'applied') }
  #turn(from: Entry[], to: Entry[], state: 'undone' | 'applied') {
    if (!this.canEdit) return
    for (let e = from.pop(); e; e = from.pop()) {
      if ('run' in e) { const r = runsOf(this.doc).get(e.run); if (!r || r.state === state || !r.cs) continue; this.flip(e.run, state); to.push(e); break }
      const { inverse, kept } = revert(this.doc, this.actor, e.cs, ME)
      if (kept.length && isEmpty(inverse)) { const by = objectsOf(this.doc).get(kept[0])?.get('by'); toasts.show(`${by && by !== this.actor ? first(this.nameOf(by)) : 'Someone'} has changed this since`); break }
      if (isEmpty(inverse)) continue // its objects are gone: nothing to see, so the press is not spent on it
      to.push({ cs: inverse }); this.#touched(inverse); break
    }
    this.#count()
  }
  /** Undoes or redoes a facilitator result for everyone. */
  flip(id: string, state: 'undone' | 'applied') {
    const run = runsOf(this.doc).get(id); if (!run) return
    if (run.version) { if (state === 'undone') void api('POST', `/boards/${this.id}/versions/${run.version}/restore`).then(() => toasts.show('The restore was undone'), e => toasts.fail(e)); return }
    const r = flipRun(this.doc, id, this.actor, state, ME); if (!r) return
    if (!this.synced) this.#wait({ n: this.waiting.n + 1, ids: this.waiting.ids })
    if (state === 'undone') this.#undid(run, r.kept)
  }
  #undid(run: Run, kept: string[]) {
    const others = kept.filter(i => objectsOf(this.doc).has(i)), by = [...new Set(others.map(i => first(this.nameOf(objectsOf(this.doc).get(i)!.get('by')))))].join(' and '), what = ({ cluster: 'clustering', diagram: 'diagram', summary: 'summary' } as any)[run.kind] ?? 'change'
    this.onKept(others)
    toasts.show(`Undid the ${what} ${run.who === this.actor ? 'you' : first(run.name)} asked for`, { tone: 'light', icon: 'undo', ms: 12_000, detail: others.length ? `Kept ${plural(others.length, 'object')} that ${by} changed after it was made` : undefined, actions: [{ label: 'Redo', run: () => this.flip(run.id, 'applied') }, ...(others.length ? [{ label: 'Remove', run: () => this.edit({ remove: others }) }] : [])] })
  }
  /** A result or a restore landed, or somebody undid one. */
  #ran(r: Run, added: boolean) {
    const mine = r.who === this.actor
    if (added && r.kind !== 'restore' && mine) { this.#undo.push({ run: r.id }); this.#redo = []; this.#count() }
    if (added && r.kind === 'restore') toasts.show(`${mine ? 'You' : first(r.name)} restored an earlier version`, { icon: 'history', actions: this.canEdit ? [{ label: 'Undo', run: () => this.flip(r.id, 'undone') }] : undefined })
    else if (added && !mine) toasts.show(`${first(r.name)} ${r.kind === 'cluster' ? 'clustered' : 'added'} ${r.label}`, { icon: 'wand', actions: this.canEdit ? [{ label: 'Undo', run: () => this.flip(r.id, 'undone') }] : undefined })
  }

  /* ---------- events from the server ---------- */
  #event(e: BoardEvent | { t: 'log'; ok: boolean }) {
    if (e.t === 'vote') { const had = this.round; if (had && e.round && had.id === e.round.id && !had.open && e.round.open) return; if (had?.id !== e.round?.id) this.mine = {}; this.round = e.round; if (e.round?.id !== had?.id && e.round?.open) this.say = 'A vote has started'; else if (e.round && !e.round.open && had?.open) this.say = 'The vote has ended' } // a late message never opens a round again
    else if (e.t === 'job') { const had = this.jobs.find(j => j.id === e.job.id); this.jobs = had ? this.jobs.map(j => (j.id === e.job.id ? e.job : j)) : [e.job, ...this.jobs] }
    else if (e.t === 'thread') this.threads = [e.thread, ...this.threads.filter(t => t.id !== e.thread.id)].sort((a, b) => ((a as any).created_at < (b as any).created_at ? 1 : -1))
    else if (e.t === 'thread.deleted') this.threads = this.threads.filter(t => t.id !== e.id)
    else if (e.t === 'comment.deleted') this.threads = this.threads.map(t => ({ ...t, comments: t.comments.filter(c => c.id !== e.id) }))
    else if (e.t === 'board' && this.details) { if (e.title) this.#set({ ...this.details, title: e.title }) }
    else if (e.t === 'log') { this.#logOk = e.ok; this.#unsaved() }
    else if (e.t === 'refused') toasts.show(e.reason === 'board_full' ? 'This board is full' : 'Something on the board could not be kept', { detail: e.reason === 'board_full' ? `A board holds up to ${LIMITS.objects.toLocaleString('en-GB')} objects.` : 'An object was not valid and has been taken off again.', tone: 'bad' })
  }

  /* ---------- voting: kept by the server, so that nobody sees the result early or votes too often ---------- */
  #casting: Promise<unknown> = Promise.resolve()
  get left() { const O = objectsOf(this.doc); return Math.max(0, (this.round?.each ?? 0) - Object.entries(this.mine).reduce((n, [id, v]) => n + (O.has(id) ? v : 0), 0)) }
  async startVote(each: number) { try { const r = await api('POST', `/boards/${this.id}/votes`, { each }); this.round = r.round; this.mine = {} } catch (e) { toasts.fail(e) } }
  async endVote() { try { this.round = (await api('POST', `/boards/${this.id}/votes/${this.round!.id}/end`)).round } catch (e) { toasts.fail(e) } }
  async clearVote() { try { await api('DELETE', `/boards/${this.id}/votes/${this.round!.id}`); this.round = null; this.mine = {} } catch (e) { toasts.fail(e) } }
  /** Shown at once and sent one after the other. Votes on things that were deleted come back first. */
  cast(object: string, n: number) {
    const round = this.round!.id, O = objectsOf(this.doc), gone = Object.keys(this.mine).filter(i => !O.has(i)), put = (object_id: string, n: number) => api('PUT', `/boards/${this.id}/votes/${round}`, { object_id, n })
    this.mine = Object.fromEntries(Object.entries({ ...this.mine, [object]: n }).filter(([i, v]) => v && !gone.includes(i)))
    this.#casting = this.#casting.then(async () => { for (const g of gone) await put(g, 0); await put(object, n) }).catch(async e => { toasts.fail(e); const r = await api('GET', `/boards/${this.id}/votes`).catch(() => null); if (r) { this.round = r.round; this.mine = r.mine } })
  }
  async rename(title: string) { this.#set({ ...this.details!, title }); await api('PATCH', '/boards/' + this.id, { title }) }
  patchDetails(d: Partial<Details>) { this.#set({ ...this.details!, ...d }) }

  /* ---------- comments: what cannot be sent waits, with a key so that it is never posted twice ---------- */
  async post(path: string, body: object) {
    const item = { path, body, key: newId('k') }
    if (!this.synced) { this.#box([...this.#boxed(), item]); toasts.show('Your comment is sent when the connection returns'); return null }
    try { return await api('POST', path, body, { 'idempotency-key': item.key }) } catch (e) { if (e instanceof ApiError && e.status === 0) { this.#box([...this.#boxed(), item]); return null } throw e }
  }
  #boxed(): { path: string; body: object; key: string }[] { return JSON.parse(localStorage.getItem('mirro:outbox:' + this.#key) ?? '[]') }
  #box(l: object[]) { l.length ? localStorage.setItem('mirro:outbox:' + this.#key, JSON.stringify(l)) : localStorage.removeItem('mirro:outbox:' + this.#key) }
  async #outbox() { for (const m of this.#boxed()) { try { await api('POST', m.path, m.body, { 'idempotency-key': m.key }) } catch (e) { if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) return } this.#box(this.#boxed().filter(x => x.key !== m.key)) } }

  objects(): BoardObject[] { return listObjects(this.doc) }
  object(id: string): BoardObject | null { const m = objectsOf(this.doc).get(id); return m ? toJson(id, m) : null }
  create(o: ObjectJson, id = newId('o')) { this.step({ create: { [id]: o } }); return id }
  close() {
    if (this.#closed) return
    this.#closed = true; clearTimeout(this.#timer); clearTimeout(this.#newsTimer); this.#offs.forEach(f => f()); this.#provider.flushPendingUpdates(); this.#provider.destroy(); this.#ws?.destroy(); void this.#store.destroy()
  }
}
