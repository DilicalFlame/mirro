import { flushSync } from 'svelte'
import { CELL, COLUMN, MARKER, PEN, ROW, SIZE, addLine, address, anchor, beamPath, boundsOf, cellAt, cellKey, centre, connectorPoints, extent, fitRows, freeSpot, fromExcalidraw, fromMermaid, fromSheet, gridOf, guess, inkBox, inkPath, inside, lowZ, leaning, mirrored, moveLine, nextZ, objectsOf, overlaps, reboxed, removal, removeLine, siteOf, sizeLine, spin, tableOf, tableSize, topZ, turnOf, upright, valid, wordsOf, type Box, type ObjectJson, type Patch, type Pt } from '@mirro/board'
import { LIMITS, PALETTE as FIXED, SHAPES, inkOn, isDark, newId, paletteOf, type BoardObject, type End, type ObjectType, type Shape, type Style } from '@mirro/contracts'
import { api, blob } from '../lib/api.ts'
import type { Flow } from '@mirro/board'
import { Pics } from './pics.ts'
import { calm, first, localKey, plural, toasts, tone, who } from '../lib/app.svelte.ts'
import { GLYPHS, STAMPS, glyphPaths, pointer } from './glyphs.ts'
import type { Peer, Session } from '../sync/session.svelte.ts'
import { Remote } from './remote.svelte.ts'
import { SANS, Stage, box as roundBox, labelOf, line, measure, tilt, wheel, type Camera } from './stage.ts'

export type Tool = 'select' | 'hand' | 'zoom' | 'pen' | 'marker' | 'eraser' | 'laser' | 'sticky' | 'rect' | 'ellipse' | Shape | 'text' | 'connector' | 'frame' | 'image' | 'table' | 'embed' | 'stamp' | 'comment' | 'voice'
export const DRAWS: Tool[] = ['pen', 'marker'], FORMS: Tool[] = ['rect', 'ellipse', ...SHAPES]
/** Tools that change nothing on the board, so everybody may use them. */
const FREE: Tool[] = ['comment', 'zoom', 'laser', 'stamp']
/** Tools that stay in the hand until another is taken. */
const STAYS: Tool[] = [...DRAWS, 'eraser', 'laser', 'stamp']
type Drag = { move(e: PointerEvent, p: Pt): void; up(e: PointerEvent, p: Pt): void; cancel?(): void; cursor?: string }
/** Where a laser went, and when. */
type Beam = { x: number; y: number; t: number }[]
type Kind = 'r' | 'c'
type Guide = { x?: number; y?: number; a: number; b: number }
/** Whose laser trail it is, when it is your own. */
const MINE = -1
const SNAP = 6, SIDES = ['n', 'e', 's', 'w'] as const, HANDLES: Pt[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const shape = (o?: BoardObject | null) => !!o && o.type !== 'connector' && o.type !== 'frame'
/** What a vote can be given to. */
export const VOTABLE: ObjectType[] = ['sticky', 'rect', 'ellipse', 'text', 'image']
/** What has a colour of its own to fill. */
export const FILLED: ObjectType[] = ['sticky', 'rect', 'ellipse', 'frame', 'table']
/** What a line can be joined to. */
const joins = (o?: BoardObject | null) => shape(o) && o!.type !== 'draw'
/** A new height for an object whose top edge stays where it is seen. */
const taller = (o: BoardObject, h: number) => { if (!turnOf(o)) return { h }; const n = reboxed(o, { x: o.x, y: o.y, w: o.w, h }); return { x: n.x, y: n.y, h } }
/** 0 to 360, in tenths of a degree. */
const round360 = (d: number) => (Math.round((((d % 360) + 360) % 360) * 10) / 10) % 360
const saved = <T>(k: string, or: T): T => { try { return JSON.parse(localStorage.getItem('mirro:' + k)!) ?? or } catch { return or } }
type Ink = { pts: Pt[]; colour: string; size: number; marker: boolean; shape: ReturnType<typeof guess> }
/** What a person does to the board: tools, selection, gestures, and everything drawn above the objects. */
export class Board {
  s: Session
  stage!: Stage
  tool = $state<Tool>('select')
  sel = $state.raw<string[]>([])
  editing = $state<string | null>(null)
  view = $state.raw({ x: 0, y: 0, z: 1, w: 0, h: 0 })
  rev = $state(0)
  fill = $state(localStorage.getItem('mirro:fill') ?? 'canary')
  follow = $state<string | null>(null)
  /** The pen, the kind of shape, the kind of line and the stamp somebody used last come back. */
  kit = $state<{ pen: NonNullable<Style['stroke']>; marker: NonNullable<Style['stroke']>; width: 1 | 2 | 3; form: Tool; draw: Tool; route: NonNullable<Style['route']>; stamp: string; /** columns and rows of the next table */ grid: [number, number] }>({ pen: 'ink', marker: 'orange', width: 1, form: 'rect', draw: 'pen', route: 'elbow', stamp: STAMPS[0], grid: [3, 3], ...saved('kit', {}) })
  /** What is being written beside the pointer, for everybody to read. */
  chat = $state<string | null>(null)
  /** Where the pointer is on the canvas, while something follows it. */
  spot = $state.raw<Pt>([0, 0])
  /** The frame being shown, while presenting. */
  slide = $state<number | null>(null)
  menu = $state.raw<{ x: number; y: number } | null>(null)
  comment = $state.raw<{ object_id: string | null; x: number; y: number } | null>(null)
  dragging = $state(false)
  many = $state.raw<{ lines: string[]; at: Pt } | null>(null)
  merged = $state.raw<{ sent: number; received: number; lost: { id: string; object: BoardObject }[] } | null>(null)
  hover = $state.raw<BoardObject | null>(null)
  cursor = $state('')
  /** Where a diagram that is being described would go. */
  place = $state.raw<Box | null>(null)
  /** The cell of a table that was pressed last: rows and columns are added beside it. */
  cell = $state.raw<{ id: string; r: string; c: string } | null>(null)
  /** Pages this person has opened, and the one that takes the pointer. Nothing is loaded from another site before somebody asks for it. */
  live = $state.raw<string[]>([])
  using = $state<string | null>(null)
  #asked = new Map<string, Promise<boolean>>()
  /** The voice note that plays. */
  playing = $state.raw<{ id: string; on: boolean; at: number } | null>(null)
  /** Changes while something is dragged, for what lies on the canvas. */
  moved = $state(0)
  openThread: (id: string) => void = () => {}

  #el!: HTMLElement; #keep = false; #opened = false; #offs: (() => void)[] = []; #drag: Drag | null = null; #space = false; #at: Pt | null = null; #atScreen: Pt = [0, 0]
  #touch = new Map<number, Pt>(); #pinch: { d: number; z: number } | null = null; #press: any
  #marquee: Box | null = null; #guides: Guide[] = []; #label: { text: string; x: number; y: number } | null = null; #ghost: Box | null = null; #wire: ObjectJson | null = null; #target: { id: string; side?: string } | null = null
  #ink: Ink | null = null; #inks = new Map<number, { id: string; pts: Pt[]; c: string; w: number; m: boolean; seen: number }>(); #beams = new Map<number, Beam>(); #seen = new Map<number, number>(); #pops: { e: string; x: number; y: number; t: number }[] = []; #popped = new Map<number, number>(); #popN = 0
  #flash = new Map<string, { until: number; colour: string }>(); #cur = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; f: number; p: Peer }>(); #glide = new Map<string, { fx: number; fy: number; turn: number; t: number; ms: number }>()
  #fresh: { id: string; by: 'key' | 'click' } | null = null; #sent = 0; #nudge: any; #cam: any; #last = { cursor: 0, view: 0 }; #move: { to: Camera; from: Camera; t: number } | null = null; #clip = 0

  constructor(s: Session) {
    this.s = s; s.onObjects = this.#changed
    if (!DRAWS.includes(this.kit.draw)) this.kit.draw = 'pen' // the eraser and the laser used to be kept here
    s.onReport = (r, got) => { this.merged = r; this.flash(got, 3000, this.stage.pal['cobalt-mid']) }
    s.onKept = ids => this.flash(ids, 4000)
  }
  get me() { return who.me!.user.id }
  /** Without the right to edit there are two tools: move the view, and zoom. */
  get mode(): Tool { return this.s.canEdit || FREE.includes(this.tool) ? this.tool : 'hand' }
  /** The colours of the board as it looks now. */
  get colours() { return paletteOf(this.s.look, tone.mine) }
  objects = () => [...this.stage.objs.values()]
  picked = (): BoardObject[] => this.sel.map(i => this.stage.get(i)!).filter(Boolean)

  attach(el: HTMLElement, base: HTMLCanvasElement, live: HTMLCanvasElement) {
    this.#el = el; const st = (this.stage = new Stage(base, live)); st.drawLive = c => this.#live(c); this.#pics = new Pics(this.s.id, () => st.redraw()); st.picture = this.#pics.get
    st.onCamera = () => { this.view = { ...st.cam, w: st.w, h: st.h }; clearTimeout(this.#cam); this.#cam = setTimeout(() => this.#homed && localStorage.setItem('mirro:cam:' + localKey(this.me, this.s.id), JSON.stringify(st.cam)), 400); this.#shareView(); if (this.#at) this.#shareCursor((this.#at = st.toWorld(...this.#atScreen))) }
    const on = (t: EventTarget, n: string, f: (e: any) => void, o?: AddEventListenerOptions) => { t.addEventListener(n, f, o); this.#offs.push(() => t.removeEventListener(n, f, o)) }
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(), before = st.w; st.resize(r.width, r.height); if (!before) this.#home(); else if (this.slide !== null) this.frameSlide() }); ro.observe(el); this.#offs.push(() => ro.disconnect())
    this.#offs.push(wheel(el, () => st, () => { this.follow = null; this.#move = null }))
    // a press would move focus to the canvas after a text box has just opened under it
    on(el, 'mousedown', e => { if (e.target !== el && e.target !== live && e.target !== base) return; e.preventDefault(); if (!this.editing && !this.comment) el.focus({ preventScroll: true }) })
    on(el, 'pointerdown', this.#down); on(el, 'pointermove', this.#moveTo); on(el, 'pointerup', this.#up); on(el, 'pointercancel', this.#cancel)
    on(el, 'pointerleave', () => { this.#at = null; this.hover = null; if (!this.#drag) this.#shareCursor(null) }); on(document, 'visibilitychange', () => { if (document.hidden) this.#shareCursor(null) }); on(el, 'dblclick', this.#double); on(el, 'contextmenu', this.#context)
    on(el, 'dragover', e => { if (['Files', 'text/uri-list'].some(t => e.dataTransfer?.types.includes(t))) e.preventDefault() }); on(el, 'drop', e => { const l = [...e.dataTransfer?.files ?? []]; if (l.length) { e.preventDefault(); void this.pictures(l, this.#pt(e)) } else if (this.embed(e.dataTransfer?.getData('text/uri-list').split('\n')[0] ?? '', this.#pt(e))) e.preventDefault() })
    on(window, 'keydown', this.#key); on(window, 'keyup', e => { if (e.key === ' ') { this.#space = false; this.#look() } }); on(window, 'blur', () => { this.#space = false })
    on(window, 'copy', e => this.#copy(e)); on(window, 'cut', e => { if (this.#copy(e)) this.remove() }); on(window, 'paste', this.#paste)
    this.#offs.push($effect.root(() => { $effect(() => { this.#peers(this.s.people) }); $effect(() => { if (this.s.round?.open) this.s.share('cursor', null) }); // a cursor would tell what somebody votes for
      $effect(() => { void [this.s.jobs, this.s.waiting, this.s.phase, this.sel, this.editing, this.place]; st.wake() }); $effect(() => { this.s.share('selection', this.sel.slice(0, 50)) }); $effect(() => { this.s.share('editing', this.editing); this.s.share('cell', this.editing && this.cell ? cellKey(this.cell.r, this.cell.c) : null) }); $effect(() => { st.setLook(this.s.look, isDark(this.s.look, tone.mine)); this.#look() }); $effect(() => { this.s.share('tool', this.mode === 'stamp' ? this.kit.stamp : this.mode); this.#look() }); $effect(() => { localStorage.setItem('mirro:kit', JSON.stringify(this.kit)) }) }))
    if (this.s.ready) this.#open()
    return () => { this.stopEdit(); this.#offs.forEach(f => f()); clearTimeout(this.#cam); this.silence(); this.#sounds.forEach(u => URL.revokeObjectURL(u)) }
  }

  /* ---------- from the document to the screen ---------- */
  #open() { this.#opened = true; this.stage.reset(this.s.objects()); this.rev++; if (this.stage.w) this.#home() }
  #homed = false
  /** Where you left off on this device, or the whole board. */
  #home() {
    if (this.#homed || !this.stage.w) return
    const saved = localStorage.getItem('mirro:cam:' + localKey(this.me, this.s.id)), l = this.s.details?.layout
    if (saved) { this.stage.setCamera(JSON.parse(saved)); this.#homed = true; return }
    const b = this.#opened ? this.stage.bounds() : l?.length ? boundsOf(l.map(([x, y, w, h]) => ({ x, y, w, h }))) : null
    if (b) this.stage.setCamera(this.stage.fitTo(b, this.stage.w < 640 ? 20 : 84)); else if (this.#opened) this.stage.setCamera({ x: -this.stage.w / 2, y: -this.stage.h / 2, z: 1 })
    this.#homed = this.#opened
  }
  layoutArrived() { if (!this.#opened) { this.#home(); this.stage.wake() } }
  #changed = (ids: Iterable<string>, how: { local: boolean; run: boolean }) => {
    if (!this.stage || !this.s.ready) return
    if (!this.#opened) return this.#open()
    const list: [string, BoardObject | null][] = [], glide: [string, Partial<BoardObject>][] = [], now = performance.now(); let gone = false
    for (const id of ids) {
      const o = this.s.object(id), ok = o && valid(o) ? o : null, was = this.stage.get(id)
      if (!ok) { gone ||= this.sel.includes(id); this.#glide.delete(id) }
      else if (!how.local && was && was.type !== 'connector' && (was.x !== ok.x || was.y !== ok.y || turnOf(was) !== turnOf(ok)) && !this.stage.held.has(id) && !calm() && !document.hidden) { this.#glide.set(id, { fx: was.x, fy: was.y, turn: turnOf(was), t: now, ms: how.run ? 240 : 80 }); glide.push([id, { x: was.x, y: was.y, turn: turnOf(was) }]) }
      list.push([id, ok])
    }
    this.stage.update(list); if (glide.length) { this.stage.shift(glide); this.#run() }
    if (gone) { this.sel = this.sel.filter(i => this.stage.objs.has(i)); if (this.editing && !this.stage.objs.has(this.editing)) { this.editing = this.stage.editing = null } }
    this.rev++
  }
  #running = false
  /** Moves things that glide, and the camera when it travels. */
  #run() {
    if (this.#running) return; this.#running = true
    const step = () => {
      const now = performance.now(), out: [string, Partial<BoardObject> | null][] = []
      for (const [id, g] of this.#glide) { const o = this.stage.objs.get(id), t = Math.min(1, (now - g.t) / g.ms), k = 1 - (1 - t) ** 3; if (!o || t >= 1) { this.#glide.delete(id); if (!this.stage.held.has(id)) out.push([id, null]) } else out.push([id, { x: g.fx + (o.x - g.fx) * k, y: g.fy + (o.y - g.fy) * k, turn: g.turn + (((turnOf(o) - g.turn + 540) % 360) - 180) * k }]) }
      if (out.length) this.stage.shift(out)
      const m = this.#move; if (m) { const t = Math.min(1, (now - m.t) / 240), k = 1 - (1 - t) ** 3, z = m.from.z * (m.to.z / m.from.z) ** k, w = this.stage.w / 2, h = this.stage.h / 2, cx = m.from.x + w / m.from.z, cy = m.from.y + h / m.from.z, tx = m.to.x + w / m.to.z, ty = m.to.y + h / m.to.z; this.stage.setCamera({ z, x: cx + (tx - cx) * k - w / z, y: cy + (ty - cy) * k - h / z }); if (t >= 1) this.#move = null }
      if (this.#glide.size || this.#move) requestAnimationFrame(step); else this.#running = false
    }
    requestAnimationFrame(step)
  }
  travel(to: Camera) { if (calm()) return this.stage.setCamera(to); this.#move = { from: this.stage.cam, to, t: performance.now() }; this.#run() }
  fitAll() { this.follow = null; const b = this.stage.bounds(); if (b) this.travel(this.stage.fitTo(b)) }
  fitSel() { this.follow = null; const b = this.box(this.picked()); if (b) this.travel(this.stage.fitTo(b, 96, 2)) }
  /** Brings a box into view without losing the current scale when it already fits. */
  show(b: Box) { if (inside(b, this.stage.view())) return; const u = boundsOf([b, this.stage.view()])!; this.follow = null; this.travel(this.stage.fitTo(u, 24, this.stage.cam.z)) }
  zoom(k: number) { this.follow = null; const z = (this.#move?.to ?? this.stage.cam).z * k; /* pressed again on the way: it counts from where the view is going */ this.travel(this.#about(z)) }
  zoomTo(z: number) { this.travel(this.#about(z)) }
  #about(z: number): Camera { const { cam, w, h } = this.stage; z = Math.min(4, Math.max(0.05, z)); return { z, x: cam.x + w / 2 / cam.z - w / 2 / z, y: cam.y + h / 2 / cam.z - h / 2 / z } }
  /** Brings objects into view and outlines them for a moment. */
  reveal(ids: string[], ms = 2000) { const l = ids.map(i => this.stage.get(i)!).filter(Boolean), b = this.box(l); if (!b) return false; this.follow = null; if (!inside(b, this.stage.view())) this.travel(this.stage.fitTo(b, 120, Math.max(this.stage.cam.z, 0.8))); if (ms) this.flash(ids, ms); return true }
  flash(ids: string[], ms: number, colour = this.stage?.pal.cobalt) { for (const i of ids) this.#flash.set(i, { until: performance.now() + ms, colour }); this.stage?.wake(); setTimeout(() => this.stage?.wake(), ms + 20) }
  box(list: BoardObject[]): Box | null { return boundsOf(list.map(o => extent(o, this.stage.get))) }
  #solid(): Box[] { return this.objects().filter(o => o.type !== 'connector').map(o => extent(o, this.stage.get)) }
  /** The nearest empty space to the middle of the view. */
  roomFor(w: number, h: number) { const [x, y] = this.middle(); return freeSpot({ x: Math.round(x - w / 2), y: Math.round(y - h / 2), w, h }, this.#solid()) }
  middle(): Pt { return centre(this.stage.view()) }

  /* ---------- others ---------- */
  #peers(list: Peer[]) {
    const now = performance.now(), here = new Set(list.map(p => p.client))
    for (const m of [this.#cur, this.#inks, this.#beams, this.#seen, this.#popped]) for (const id of m.keys()) if (!here.has(id) && id !== MINE) m.delete(id)
    for (const p of list) {
      this.#extras(p, now); const c = this.#cur.get(p.client); if (!p.cursor) { this.#cur.delete(p.client); continue }
      const { x, y } = p.cursor
      if (!c) this.#cur.set(p.client, { x, y, sx: x, sy: y, t: now, f: now, p })
      else { if (c.x !== x || c.y !== y || (c.p.cursor?.off && !p.cursor.off)) Object.assign(c, { x, y, t: now }); c.p = p }
    }
    const f = this.follow && list.find(p => p.id === this.follow); if (f && f.view) { const { x, y, z } = f.view; this.travel({ z, x: x - this.stage.w / 2 / z, y: y - this.stage.h / 2 / z }) } else if (this.follow && !f) this.follow = null
    this.stage.wake()
  }
  /** Strokes being drawn, and reactions. All of it comes from other browsers, so each part is checked. */
  #extras(p: Peer, now: number) {
    const k = p.ink, had = this.#inks.get(p.client)
    if (k && typeof k.id === 'string' && Array.isArray(k.p) && k.p.length < 2000 && k.p.every(Number.isFinite) && Number.isInteger(k.n) && k.n >= 0) {
      const i = had?.id === k.id ? had : { id: k.id, pts: [] as Pt[], c: String(k.c), w: Math.min(3, Math.max(1, k.w | 0)), m: !!k.m, seen: now }
      if (k.n <= i.pts.length && i.pts.length < 20_000) { i.pts.length = k.n; for (let j = 0; j + 1 < k.p.length; j += 2) i.pts.push([k.p[j], k.p[j + 1]]) } i.seen = now; this.#inks.set(p.client, i)
    } else if (had) this.#inks.delete(p.client)
    const l = p.cursor, was = this.#seen.get(p.client)
    if (l?.down === true && Number.isInteger(l.n) && l.n !== was && Array.isArray(l.p) && l.p.length < 1000 && l.p.every(Number.isFinite)) {
      this.#seen.set(p.client, l.n!); const trail = this.#beams.get(p.client) ?? [], k = l.p.length / 2; for (let i = 0; i + 1 < l.p.length; i += 2) trail.push({ x: l.p[i], y: l.p[i + 1], t: now - 50 + (50 * (i / 2 + 1)) / k }); this.#beams.set(p.client, trail)
    } else if (l && !l.down) this.#seen.delete(p.client)
    const last = this.#popped.get(p.client), n = p.pop?.n ?? 0; this.#popped.set(p.client, n)
    if (last !== undefined && n !== last && STAMPS.includes(p.pop?.e as string) && Number.isFinite(p.pop!.x) && Number.isFinite(p.pop!.y)) this.#burst(p.pop!.e, p.pop!.x, p.pop!.y)
  }
  #burst(e: string, x: number, y: number) { this.#pops.push({ e, x, y, t: performance.now() }); if (this.#pops.length > 40) this.#pops.shift(); this.stage.wake() }
  /** A reaction floats up on every screen. People who can edit leave the stamp behind. */
  stampAt(p: Pt) { const e = this.kit.stamp; this.#burst(e, ...p); this.s.share('pop', { n: ++this.#popN, e, x: Math.round(p[0]), y: Math.round(p[1]) }); if (this.s.canEdit) { this.s.create({ type: 'text', x: Math.round(p[0] - 36), y: Math.round(p[1] - 33), w: 72, h: 66, text: e, style: { size: 48, align: 'center' }, ...this.#in(p) }); this.s.commit() } }
  say(t: string | null) { this.chat = t; this.s.share('chat', t?.slice(0, 120) || null) }

  /* ---------- pictures ---------- */
  #pics!: Pics
  /** Large photographs are made smaller here, so a board stays quick to open. */
  async pictures(files: File[], at: Pt = this.middle()) {
    if (!this.s.canEdit) return
    const other = files.find(f => /\.(excalidraw|json)$/i.test(f.name)); if (other) { if (other.size > 60e6 || !(await this.excalidraw(await other.text(), at))) toasts.show(`${other.name} is not an Excalidraw file`, { tone: 'bad' }); return }
    const list = files.filter(f => f.type.startsWith('image/')).slice(0, 10)
    if (!list.length) { toasts.show('Only pictures can be put on a board', { tone: 'bad' }); return }
    if (!this.s.synced) { toasts.show('Pictures need a connection', { detail: 'Add it again when you are back online.' }); return }
    const id = toasts.show(`Adding ${plural(list.length, 'picture')}`, { ms: 60_000 }), made: string[] = []; let x = at[0]
    try {
      for (const f of list) {
        const pic = await createImageBitmap(f).catch(() => { throw new Error(`${f.name || 'This picture'} could not be read.`) }), k = Math.min(1, 2000 / Math.max(pic.width, pic.height)), W = Math.round(pic.width * k), H = Math.round(pic.height * k); let data: Blob = f
        if (f.type !== 'image/gif' && (k < 1 || f.size > 400_000 || !/png|jpeg|webp/.test(f.type))) { const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d')!.drawImage(pic, 0, 0, W, H); data = (await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', 0.86))) ?? f }
        const src = await this.upload(data), s = Math.min(1, 480 / Math.max(W, H)), w = Math.max(8, Math.round(W * s)), h = Math.max(8, Math.round(H * s)); this.#pics.set(src, pic)
        made.push(this.s.create({ type: 'image', src, x: Math.round(x - w / 2), y: Math.round(at[1] - h / 2), w, h, text: f.name && !/^image\.\w+$/.test(f.name) ? f.name.replace(/\.\w+$/, '').slice(0, 200) : '', ...this.#in(at) })); x += w + 24
      }
    } catch (e) { toasts.fail(e) }
    toasts.drop(id); this.s.commit(); if (made.length) { this.pick('select'); this.sel = made }
  }
  /** Puts what an Excalidraw file or clipboard holds on this board. False when it is something else. */
  async excalidraw(raw: string, at: Pt = this.middle()) {
    const d = fromExcalidraw(raw); if (!d) return false
    const note = toasts.show('Opening the drawing', { ms: 60_000 }), empty = !this.objects().length, up = new Map<string, string>(); let lost = 0
    for (const [id, data] of d.files) try { if (!/^data:image\//.test(data)) throw 0; up.set(id, await this.#raster(await (await fetch(data)).blob())) } catch { lost++ }
    const list = d.objects.flatMap(({ file, ...o }) => (o.type !== 'image' ? [o] : up.has(file) ? [{ ...o, src: up.get(file) }] : [])).map((o, i) => ({ text: '', fill: 'none', z: 'a' + String(i).padStart(6, '0'), ...o }) as unknown as BoardObject).filter(valid), b = this.box(list) ?? (list.length ? boundsOf(list) : null)
    toasts.drop(note); if (!b) { toasts.show('There was nothing in it to add', { tone: 'bad' }); return true }
    this.#place(list, Math.round(at[0] - b.x - b.w / 2), Math.round(at[1] - b.y - b.h / 2)); if (empty && d.hand) this.s.setMeta({ hand: true }); this.pick('select'); this.fitAll()
    toasts.show(`Added ${plural(list.length, 'object')} from Excalidraw`, lost ? { detail: `${plural(lost, 'picture')} could not be added.` } : {})
    return true
  }
  /** The server takes no SVG, because one can carry scripts: it goes up as a plain picture. */
  async #raster(f: Blob) { if (/png|jpeg|webp|gif/.test(f.type) && f.size < LIMITS.file) return this.upload(f); const i = new Image(), url = URL.createObjectURL(f); i.src = url; await i.decode(); const k = Math.min(1, 2000 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, i.naturalWidth * k); c.height = Math.max(1, i.naturalHeight * k); c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(url); return this.upload((await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', 0.86)))!) }
  upload = async (data: Blob): Promise<string> => { if (data.size > LIMITS.file) throw new Error('A file can be up to 4 MB.'); return (await api('POST', `/boards/${this.s.id}/files`, data)).id }

  /** Closes most of the gap in each frame, at the same speed on every screen: smooth between messages, and never far behind. */
  #chase(c: { x: number; y: number; sx: number; sy: number; f: number }, now: number) {
    const k = calm() ? 1 : 1 - Math.exp(-Math.min(34, now - c.f) / 35); c.f = now; c.sx += (c.x - c.sx) * k; c.sy += (c.y - c.sy) * k
    if (Math.hypot(c.x - c.sx, c.y - c.sy) * this.stage.cam.z > 0.4) return true
    c.sx = c.x; c.sy = c.y; return false
  }
  /** Goes to where somebody is pointing. */
  visit(p: { x: number; y: number }) { this.follow = null; const { cam, w, h } = this.stage; this.travel({ z: cam.z, x: p.x - w / 2 / cam.z, y: p.y - h / 2 / cam.z }) }
  #shareView() { const now = performance.now(); if (now - this.#last.view < 100) { this.#viewLate ??= setTimeout(() => { this.#viewLate = undefined; this.#shareView() }, 110); return } this.#last.view = now; const [x, y] = this.middle(); this.s.share('view', { x: Math.round(x), y: Math.round(y), z: +this.stage.cam.z.toFixed(3) }) }
  #viewLate: any
  /** At most every 50 ms, and the last place always arrives. Without a point, the cursor stays where it was, marked as away. */
  #shareCursor(p: Pt | null, down = this.#beaming) {
    if (!p && !this.#mine) return
    this.#mine = p ? { x: Math.round(p[0]), y: Math.round(p[1]), ...(down ? { down } : {}) } : { x: this.#mine!.x, y: this.#mine!.y, off: true }
    const send = () => { if (this.#mine && this.#beamed.length) { this.#mine = { ...this.#mine, n: ++this.#beamN, p: this.#beamed }; this.#beamed = [] } this.#cursorLate = undefined; this.#last.cursor = performance.now(); this.s.share('cursor', this.s.round?.open ? null : this.#mine) }, wait = 50 - (performance.now() - this.#last.cursor)
    if (wait <= 0) { clearTimeout(this.#cursorLate); send() } else this.#cursorLate ??= setTimeout(send, wait)
  }
  /** Where the laser went since the last message, so others see the same line and not a guess. */
  #beamed: number[] = []; #beamN = 0
  #beaming = false; #mine: Peer['cursor'] = null; #cursorLate: any

  /* ---------- the pointer ---------- */
  #pt(e: { clientX: number; clientY: number }): Pt { const r = this.#el.getBoundingClientRect(); this.#atScreen = [e.clientX - r.left, e.clientY - r.top]; return this.stage.toWorld(...this.#atScreen) }
  #look() { const m = this.mode; this.cursor = this.#drag?.cursor ?? (this.#space || m === 'hand' ? 'grab' : m === 'zoom' ? 'zoom-in' : m === 'select' ? '' : m === 'text' ? 'text' : this.#held(m)) }
  /** Your own pointer is the tool too, in the colour it writes in. */
  #held(m: Tool | 'turn') { const P = this.stage?.pal ?? FIXED; return pointer(m === 'stamp' ? this.kit.stamp : m, P[m === 'pen' ? this.kit.pen : m === 'marker' ? this.kit.marker : m === 'laser' ? 'red' : m === 'sticky' ? this.fill : 'ink'] ?? P.ink, P.canvas) }
  pick(t: Tool, keep = false) { this.stopEdit(); this.tool = t; this.#keep = keep || STAYS.includes(t); if (DRAWS.includes(t)) this.kit.draw = t; if (FORMS.includes(t)) this.kit.form = t; if (this.chat !== null) this.say(null); if (t !== 'select') this.sel = []; if (t !== 'comment') this.comment = null; this.#look() }
  #used() { if (!this.#keep) this.tool = 'select'; this.#look() }

  #down = (e: PointerEvent) => {
    if (e.target !== this.#el && !(e.target instanceof HTMLCanvasElement)) return
    if (!this.s.ready || e.button === 2) return
    this.#el.setPointerCapture(e.pointerId); const p = this.#pt(e), touch = e.pointerType === 'touch', m = this.mode; this.#move = null; this.hover = null
    if (touch) {
      this.#touch.set(e.pointerId, [e.clientX, e.clientY])
      if (this.#touch.size === 2) { clearTimeout(this.#press); this.#drag?.cancel?.(); this.#drag = null; const [a, b] = [...this.#touch.values()]; this.#pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this.stage.cam.z }; return }
    }
    const was = this.editing, empty = was && this.#fresh?.id === was && !this.stage.get(was)?.text ? this.#fresh : null
    if (empty?.by === 'key' && m === 'select' && (this.stage.hit(p[0], p[1], new Set([was!]))?.type ?? 'frame') === 'frame') { e.preventDefault(); const o = this.stage.get(was!)!; this.s.write({ patch: { [was!]: { x: Math.round(p[0] - o.w / 2), y: Math.round(p[1] - o.h / 2), frame: null, ...this.#in(p) } } }); this.#fresh!.by = 'click'; return } // N, then a click: the waiting note goes there
    this.stopEdit(); this.dragging = false; this.using = null
    if (e.button === 1 || this.#space || m === 'hand') this.#drag = this.#panning(e)
    else if (m === 'zoom') { this.stage.zoomAt(...this.#atScreen, this.stage.cam.z * (e.altKey ? 0.5 : 2)); return }
    else if (m === 'select') this.#drag = this.#select(e, p, touch)
    else if (m === 'connector') this.#drag = this.#wiring(p)
    else if (m === 'pen' || m === 'marker') this.#drag = this.#inking(p, m === 'marker')
    else if (m === 'eraser') this.#drag = this.#erasing(p)
    else if (m === 'laser') this.#drag = this.#pointing(p)
    else if (m === 'stamp') this.stampAt(p)
    else if (m === 'image') this.pickFile(p)
    else if (m === 'comment') { e.preventDefault(); const o = this.stage.hit(...p); this.comment = o ? { object_id: o.id, ...this.pinAt(o) } : { object_id: null, x: p[0], y: p[1] }; this.#used(); flushSync() } // open and in focus before the next key, or its letters would pick tools
    else if (m === 'sticky') { e.preventDefault(); this.note(p, 'click'); this.#used() }
    else if (m === 'text') { e.preventDefault(); this.begin(this.s.create({ type: 'text', x: Math.round(p[0]), y: Math.round(p[1] - 16), w: 240, h: 32, ...this.#in(p) }), 'click'); this.#used() }
    else if (m === 'embed') this.pick('select')
    else if (m !== 'voice') this.#drag = this.#drawing(m, p)
    this.#look()
  }
  #moveTo = (e: PointerEvent) => {
    if (this.#touch.has(e.pointerId)) {
      this.#touch.set(e.pointerId, [e.clientX, e.clientY])
      if (this.#pinch && this.#touch.size === 2) { const [a, b] = [...this.#touch.values()], r = this.#el.getBoundingClientRect(), mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top; this.follow = null; if (this.#mid) this.stage.pan(this.#mid[0] - mx, this.#mid[1] - my); this.#mid = [mx, my]; this.stage.zoomAt(mx, my, (this.#pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / this.#pinch.d); return }
    }
    const p = this.#pt(e); this.#at = p; this.#shareCursor(p); if (this.chat !== null) this.spot = this.#atScreen; if (this.mode === 'sticky') this.stage.wake()
    if (this.#drag) { this.#drag.move(e, p); if (this.dragging) this.moved++; this.stage.wake(); return }
    const m = this.mode
    if (m === 'select' && e.pointerType !== 'touch') { const h = this.#handle(p); this.cursor = h ? h.cursor : this.stage.hit(...p) ? 'move' : '' }
    if (m === 'connector') { this.#target = this.#aim(p); this.stage.wake() }
    if (!this.s.canEdit) { const o = this.stage.hit(...p); if (o?.id !== this.hover?.id) this.hover = o }
  }
  #mid: Pt | null = null
  #up = (e: PointerEvent) => {
    this.#touch.delete(e.pointerId); clearTimeout(this.#press); if (this.#pinch) { if (!this.#touch.size) { this.#pinch = null; this.#mid = null } return }
    const d = this.#drag; this.#drag = null; if (d) { d.up(e, this.#pt(e)); this.#clear() } this.dragging = false; this.#look()
  }
  #cancel = (e: PointerEvent) => { this.#touch.delete(e.pointerId); if (!this.#touch.size) { this.#pinch = null; this.#mid = null } clearTimeout(this.#press); this.#drag?.cancel?.(); this.#drag = null; this.#clear(); this.dragging = false; this.#look() }
  #clear() { this.#ink = null; if (this.stage.faint.size) { const l = [...this.stage.faint]; this.stage.faint.clear(); l.forEach(i => this.stage.touch(i)) } this.#marquee = this.#ghost = this.#wire = this.#label = this.#target = null; this.#guides = []; this.stage.wake() }
  #double = (e: MouseEvent) => {
    if (!this.s.canEdit || this.mode !== 'select' || (e.target !== this.#el && !(e.target instanceof HTMLCanvasElement))) return
    const p = this.#pt(e), o = this.stage.hit(...p); if (o?.style?.locked) return; const g = o?.style?.group; if (g && this.#entered !== g) { this.#entered = g; this.sel = [o!.id]; return } // the first double click goes into the group
    o ? this.begin(o.id, undefined, o.type === 'table' ? cellAt(o, p) : null) : this.note(p, 'click')
  }

  #panning(e: PointerEvent): Drag {
    let x = e.clientX, y = e.clientY, far = false; const o = this.stage.hit(...this.#pt(e)); this.follow = null
    return { cursor: 'grabbing', move: v => { if (!far && Math.hypot(v.clientX - x, v.clientY - y) < 4) return; far = true; this.stage.pan(x - v.clientX, y - v.clientY); x = v.clientX; y = v.clientY }, up: () => { if (far || this.s.canEdit) return; if (o?.type === 'embed') this.use(o.id); else if (o?.type === 'audio') this.play(o.id); else if (o?.style?.link) open(o.style.link, '_blank', 'noopener,noreferrer') } }
  }
  #select(e: PointerEvent, p: Pt, touch: boolean): Drag | null {
    const h = this.#handle(p, touch ? 18 : 0); if (h) return h.start(p)
    if (this.#entered && this.stage.hit(...p)?.style?.group !== this.#entered) this.#entered = null
    const top = this.stage.hit(...p), o = top?.style?.locked && top.type !== 'frame' ? null : top, add = e.shiftKey || e.ctrlKey || e.metaKey
    if (touch && !(o && this.sel.includes(o.id))) { // one finger pans, a long press or a tap selects
      const pan = this.#panning(e), x = e.clientX, y = e.clientY; let far = false
      this.#press = setTimeout(() => { if (!far && o) { navigator.vibrate?.(8); this.sel = [...new Set([...this.sel, ...this.kin([o.id])])]; this.#drag = this.#moving(p, o.id, false) } }, 420)
      return { move: (v, q) => { if (Math.hypot(v.clientX - x, v.clientY - y) > 8) { far = true; clearTimeout(this.#press) } pan.move(v, q) }, up: () => { if (far) return; this.sel = o ? this.kin([o.id]) : []; if (o) this.#tap(o.id, p, false) } }
    }
    if (!o) {
      const had = add ? this.sel : []; this.sel = had
      return { move: (_, q) => { const b = (this.#marquee = { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(q[0] - p[0]), h: Math.abs(q[1] - p[1]) }); this.dragging = true; const inBox = this.stage.within(b).filter(o => (o.type === 'frame' ? inside(o, b) && !o.style?.locked : o.type === 'connector' ? inside(extent(o, this.stage.get), b) : overlaps(extent(o, this.stage.get), b) && !o.style?.locked)).map(o => o.id); this.sel = [...new Set([...had, ...this.kin(inBox)])] }, up: () => {} }
    }
    const all = this.kin([o.id]); if (add) { this.sel = this.sel.includes(o.id) ? this.sel.filter(i => !all.includes(i)) : [...new Set([...this.sel, ...all])]; return null }
    const was = this.sel.includes(o.id); if (!was) this.sel = all
    return this.#moving(p, o.id, was)
  }

  /** The group somebody went into: there, each object is on its own. */
  #entered: string | null = null
  /** These objects, each with the rest of its group. ponytail: groups do not nest, joining two makes one */
  kin(ids: string[]) { const g = new Set(ids.map(i => this.stage.get(i)?.style?.group).filter(x => x && x !== this.#entered)); if (!g.size) return ids; const s = new Set(ids); for (const o of this.stage.objs.values()) if (g.has(o.style?.group)) s.add(o.id); return [...s] }
  /** The objects a move takes along: the selection, and what is inside a moved frame. */
  #along(ids: string[]) { const s = new Set(ids.filter(i => !this.stage.get(i)?.style?.locked)); for (const o of this.stage.objs.values()) if (o.frame && s.has(o.frame)) s.add(o.id); return [...s].map(i => this.stage.get(i)!).filter(o => o && !(o.type === 'connector' && o.from && o.to)) }
  #moving(p: Pt, id: string, was: boolean): Drag {
    const list = this.#along(this.sel), from = new Map(list.map(o => [o.id, { x: o.x, y: o.y }])), solid = list.filter(o => o.type !== 'connector'), b = this.box(solid.length ? solid : list); let far = false, at: Pt = [0, 0], lines: ReturnType<Board['lines']> | null = null
    const write = (round = false) => this.s.step({ patch: Object.fromEntries([...from].map(([i, f]) => [i, { x: round ? Math.round(f.x + at[0]) : f.x + at[0], y: round ? Math.round(f.y + at[1]) : f.y + at[1] }])) })
    return {
      cursor: 'move',
      move: (e, q) => {
        let dx = q[0] - p[0], dy = q[1] - p[1]; if (!far) { if (Math.hypot(dx, dy) * this.stage.cam.z < 3 || !b) return; far = true; this.dragging = true; this.stage.hold(from.keys()); lines = this.lines(new Set(from.keys())) }
        this.#guides = []; if (!e.altKey) { const s = this.#snap({ x: b!.x + dx, y: b!.y + dy, w: b!.w, h: b!.h }, lines!, [0, 0.5, 1], [0, 0.5, 1]); dx += s[0]; dy += s[1] }
        at = [dx, dy]; this.#label = { text: `${Math.round(b!.x + dx)}, ${Math.round(b!.y + dy)}`, x: b!.x + dx + b!.w / 2, y: b!.y + dy + b!.h }
        this.stage.shift([...from].map(([i, f]) => [i, { x: f.x + dx, y: f.y + dy }]))
        if (performance.now() - this.#sent > (from.size > 200 ? 200 : 50)) { this.#sent = performance.now(); write() } // x and y always travel together
      },
      up: () => { if (!far) { if (was && this.sel.length > 1) this.sel = this.kin([id]); else this.#tap(id, p, was); return } write(true); this.#settle([...from.keys()]); this.s.commit(); this.#release(from.keys()) },
      cancel: () => { if (!far) return; at = [0, 0]; write(); this.s.commit(); this.#release(from.keys()) },
    }
  }
  /** A press that did not move anything. On a table it marks a cell, and opens it when the table was selected before; a page is opened the same way. */
  #tap(id: string, p: Pt, was: boolean) {
    const o = this.stage.get(id); if (o?.type === 'embed' && was) this.use(id); if (o?.type !== 'table') return
    const at = cellAt(o, p); if (at) was ? this.begin(id, undefined, at) : (this.cell = { id, ...at })
  }
  #release(ids: Iterable<string>) { const l = [...ids]; this.stage.hold([]); this.stage.shift(l.map(i => [i, null])) }
  /** Dropping an object in a frame puts it there. */
  #settle(ids: string[]) { const moved = new Set(ids), patch: Patch = {}; for (const id of ids) { const o = this.s.object(id); if (!shape(o) || (o!.frame && moved.has(o!.frame))) continue; const f = this.frameAt(centre(o!), moved)?.id ?? null; if (f !== (o!.frame ?? null)) patch[id] = { frame: f } } this.s.step({ patch }) }
  frameAt([x, y]: Pt, not?: Set<string>) { return this.stage.within({ x, y, w: 0, h: 0 }).filter(o => o.type === 'frame' && !not?.has(o.id) && x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h).sort((a, b) => a.w * a.h - b.w * b.h)[0] }
  #in(p: Pt) { const f = this.frameAt(p); return f ? { frame: f.id } : {} }

  /* ---------- snapping ---------- */
  lines(not: Set<string>) { const xs: [number, Box][] = [], ys: [number, Box][] = []; for (const o of this.stage.within(this.stage.view()).slice(0, 500)) if (o.type !== 'connector' && !not.has(o.id)) { const e = extent(o, this.stage.get); for (const k of [0, 0.5, 1]) { xs.push([e.x + e.w * k, e]); ys.push([e.y + e.h * k, e]) } } return { xs, ys } }
  #snap(b: Box, l: ReturnType<Board['lines']>, kx: number[], ky: number[]): Pt {
    const m = SNAP / this.stage.cam.z, near = (list: [number, Box][], at: number[]) => { let best = m, d = 0, hit: [number, Box] | null = null; for (const [v, o] of list) for (const a of at) if (Math.abs(v - a) < best) { best = Math.abs(v - a); d = v - a; hit = [v, o] } return { d, hit } }
    const x = near(l.xs, kx.map(k => b.x + b.w * k)), y = near(l.ys, ky.map(k => b.y + b.h * k))
    if (x.hit) this.#guides.push({ x: x.hit[0], a: Math.min(b.y, x.hit[1].y), b: Math.max(b.y + b.h, x.hit[1].y + x.hit[1].h) }); if (y.hit) this.#guides.push({ y: y.hit[0], a: Math.min(b.x, y.hit[1].x), b: Math.max(b.x + b.w, y.hit[1].x + y.hit[1].w) })
    return [x.d, y.d]
  }

  /* ---------- handles ---------- */
  /** What a press would take hold of: the nearest of the handles, if one is near enough. */
  #handle(p: Pt, more = 0): { cursor: string; start: (p: Pt) => Drag } | null {
    const list = this.picked(), z = this.stage.cam.z, r = (7 + more) / z, found: { d: number; cursor: string; start: (p: Pt) => Drag }[] = [], near = (x: number, y: number, k = r) => Math.abs(p[0] - x) <= k && Math.abs(p[1] - y) <= k
    if (!list.length || this.editing || !this.s.canEdit) return null
    if (list.length === 1 && list[0].type === 'connector') { const pts = connectorPoints(list[0], this.stage.get); for (const [end, q] of [['from', pts[0]], ['to', pts[pts.length - 1]]] as const) if (near(...q, r * 1.3)) return { cursor: 'crosshair', start: () => this.#rewire(list[0], end) }; return null }
    if (list.some(o => o.style?.locked)) return null
    // one object is held by its own corners, however it is turned
    const solo = list.length === 1 ? list[0] : null, b: Box = solo ?? this.box(list)!, lean = solo ? turnOf(solo) : 0, at = solo ? upright(solo, p) : p, add = ([x, y]: Pt, cursor: string, start: (p: Pt) => Drag) => { const d = Math.max(Math.abs(at[0] - x), Math.abs(at[1] - y)); if (d <= r) found.push({ d, cursor, start }) }
    if (solo && joins(solo) && solo.type !== 'text' && solo.type !== 'table') SIDES.forEach((s, i) => add(this.#dot(b, s), 'crosshair', q => this.#wiring(q, { id: solo.id, side: 'auto' }, SIDES[(i + Math.round(lean / 90) + 8) % 4])))
    if (solo?.type === 'table') { // a plus at the end of the rows and of the columns, and every line inside can be moved
      const g = gridOf(solo), m = (4 + more / 4) / z, within = at[0] > b.x && at[0] < b.x + b.w && at[1] > b.y && at[1] < b.y + b.h
      for (const [s, k] of [['e', 'c'], ['s', 'r']] as const) add(this.#dot(b, s), 'pointer', () => ({ move() {}, up: () => this.line(k, 'end') }))
      if (within) for (const [k, edges, l] of [['c', g.xs, g.cols], ['r', g.ys, g.rows]] as const) l.slice(0, -1).forEach(({ id }, i) => { const d = Math.abs(at[k === 'c' ? 0 : 1] - edges[i + 1]); if (d < m) found.push({ d: d + r, cursor: lean ? resizer(k === 'c' ? 1 : 0, k === 'r' ? 1 : 0, lean) : k === 'c' ? 'col-resize' : 'row-resize', start: q => this.#dividing(solo, k, id, q) }) })
    }
    for (const [hx, hy] of this.#corners(list)) add([b.x + ((hx + 1) / 2) * b.w, b.y + ((hy + 1) / 2) * b.h], resizer(hx, hy, lean), q => this.#sizing(list, b, hx, hy, q))
    if (list.some(shape) && !list.some(o => o.type === 'frame')) {
      const turn = (q: Pt) => this.#turning(list, q), look = this.#held('turn'); add(this.#knob(b), look, turn)
      // just outside a corner turns too, as in other drawing programs
      if (!found.length && !more) for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) if (Math.hypot(at[0] - x, at[1] - y) * z < 16 && (at[0] < b.x || at[0] > b.x + b.w) && (at[1] < b.y || at[1] > b.y + b.h)) found.push({ d: 0, cursor: look, start: turn })
    }
    return found.sort((a, b) => a.d - b.d)[0] ?? null
  }
  /** The handles that resize. Text only gets wider; a group with something turned in it keeps its proportions. */
  #corners(list: BoardObject[]) { const wide = list.length === 1 && (list[0].type === 'text' || list[0].type === 'audio'), even = list.length > 1 && list.some(turnOf); return HANDLES.filter(([hx, hy]) => !(wide && hy) && !(even && !(hx && hy))) }
  /** The handle that turns, beyond the lower left corner. */
  #knob(b: Box): Pt { const g = 17 / this.stage.cam.z; return [b.x - g, b.y + b.h + g] }
  #dot(b: Box, s: (typeof SIDES)[number]): Pt { const g = 20 / this.stage.cam.z; return anchor({ x: b.x - g, y: b.y - g, w: b.w + 2 * g, h: b.h + 2 * g }, s) }
  #sizing(list: BoardObject[], b: Box, hx: number, hy: number, p: Pt): Drag {
    const movable = list.filter(o => !(o.type === 'connector' && o.from && o.to)), ids = movable.map(o => o.id), solid = movable.filter(o => o.type !== 'connector'), minX = Math.max(...solid.map(o => Math.min(1, 24 / o.w)), 0.01), minY = Math.max(...solid.map(o => Math.min(1, 24 / o.h)), 0.01), solo = list.length === 1 ? list[0] : null, lean = solo ? turnOf(solo) : 0, even = !solo && list.some(turnOf), whole = solid.length > 0 && solid.every(o => o.type === 'image' || o.type === 'draw'), lines = this.lines(new Set(ids)); let now: Patch = {}, far = false
    return {
      cursor: resizer(hx, hy, lean),
      move: (e, q) => {
        let [dx, dy] = spin([q[0] - p[0], q[1] - p[1]], [0, 0], -lean); if (!far) { if (Math.hypot(dx, dy) * this.stage.cam.z < 2) return; far = true; this.dragging = true; this.stage.hold(ids) }
        this.#guides = []; const raw = (): Box => ({ x: hx < 0 ? b.x + dx : b.x, y: hy < 0 ? b.y + dy : b.y, w: b.w + hx * dx, h: b.h + hy * dy })
        if (!e.altKey && !lean && !even && e.shiftKey === whole) { const s = this.#snap(raw(), lines, hx ? [(hx + 1) / 2] : [], hy ? [(hy + 1) / 2] : []); dx += s[0]; dy += s[1] }
        let kx = Math.max(minX, (b.w + hx * dx) / b.w), ky = Math.max(minY, (b.h + hy * dy) / b.h); if ((even || e.shiftKey !== whole) && hx && hy) kx = ky = Math.max(kx, ky, minX, minY)
        const ox = hx < 0 ? b.x + b.w * (1 - kx) : b.x, oy = hy < 0 ? b.y + b.h * (1 - ky) : b.y; now = {}
        for (const o of movable) { const n: any = { x: ox + (o.x - b.x) * kx, y: oy + (o.y - b.y) * ky, w: o.w * kx, h: o.h * ky }; if (o.type === 'text') n.h = labelOf({ ...o, ...n }).height; now[o.id] = lean ? reboxed(o, n) : n }
        const e2 = lean ? extent({ ...solo!, ...now[solo!.id] }, this.stage.get) : { x: ox, y: oy, w: b.w * kx, h: b.h * ky }
        this.#label = { text: `${Math.round(b.w * kx)} x ${Math.round(b.h * ky)}`, x: e2.x + e2.w / 2, y: e2.y + e2.h }
        this.stage.shift(Object.entries(now)); if (performance.now() - this.#sent > 50) { this.#sent = performance.now(); this.s.step({ patch: now }) }
      },
      up: () => { if (!far) return; for (const id in now) { const n = now[id], o = { ...this.stage.objs.get(id)!, ...n } as BoardObject; if (o.type === 'sticky') Object.assign(n, taller(o, Math.max(o.h, labelOf(o).height))); else if (o.type === 'table') Object.assign(n, fitRows(o, measure)) } this.s.step({ patch: this.#whole(now) }); this.s.commit(); this.#release(ids) },
      cancel: () => { if (!far) return; this.s.step({ patch: Object.fromEntries(movable.map(o => [o.id, { x: o.x, y: o.y, w: o.w, h: o.h }])) }); this.s.commit(); this.#release(ids) },
    }
  }

  /** Moves the line behind a row or column. The others keep their size, and the table grows or shrinks. */
  #dividing(o: BoardObject, k: Kind, id: string, p: Pt): Drag {
    const g = gridOf(o), i = (k === 'c' ? g.cols : g.rows).findIndex(x => x.id === id), edges = k === 'c' ? g.xs : g.ys, had = edges[i + 1] - edges[i], lean = turnOf(o); let now: ObjectJson = {}, far = false
    return {
      cursor: lean ? resizer(k === 'c' ? 1 : 0, k === 'r' ? 1 : 0, lean) : k === 'c' ? 'col-resize' : 'row-resize',
      move: (_, q) => {
        const d = spin([q[0] - p[0], q[1] - p[1]], [0, 0], -lean)[k === 'c' ? 0 : 1]; if (!far) { if (Math.abs(d) * this.stage.cam.z < 2) return; far = true; this.dragging = true; this.stage.hold([o.id]) }
        now = sizeLine(o, k, id, Math.max(k === 'c' ? 40 : 28, had + d)); now = { ...now, ...fitRows({ ...o, ...now } as BoardObject, measure) }
        this.stage.shift([[o.id, now]]); if (performance.now() - this.#sent > 50) { this.#sent = performance.now(); this.s.step({ patch: { [o.id]: now } }) }
      },
      up: () => { if (!far) return this.#tap(o.id, p, true); this.s.step({ patch: this.#whole({ [o.id]: now }) }); this.s.commit(); this.#release([o.id]) },
      cancel: () => { if (!far) return; const was: any = o; this.s.step({ patch: { [o.id]: Object.fromEntries(['x', 'y', 'w', 'h', ...Object.keys(o).filter(x => /^[rc]:/.test(x))].map(x => [x, was[x]])) } }); this.s.commit(); this.#release([o.id]) },
    }
  }

  /* ---------- turning ---------- */
  /** Everything in the list turned about one point. A line goes along unless both its ends are held by something. */
  #spun(list: BoardObject[], c: Pt, d: number): Patch {
    const out: Patch = {}
    for (const o of list) {
      if (o.style?.locked || o.type === 'frame') continue
      if (o.type === 'connector') { if (o.from && o.to) continue; const [x, y] = spin([o.x, o.y], c, d), [r, b] = spin([o.x + o.w, o.y + o.h], c, d); out[o.id] = { x, y, w: r - x, h: b - y }; continue }
      const [x, y] = spin(centre(o), c, d), turn = round360(turnOf(o) + d); out[o.id] = list.length === 1 ? { turn } : { x: x - o.w / 2, y: y - o.h / 2, turn }
    }
    return out
  }
  #whole(p: Patch): Patch { for (const n of Object.values(p) as any[]) for (const k of ['x', 'y', 'w', 'h']) if (k in n) n[k] = Math.round(n[k]); return p }
  #turning(list: BoardObject[], p: Pt): Drag {
    const c = centre(this.box(list)!), was = list.length === 1 ? turnOf(list[0]) : 0, angle = (q: Pt) => (Math.atan2(q[1] - c[1], q[0] - c[0]) * 180) / Math.PI, from = angle(p); let now: Patch = {}, far = false
    return {
      cursor: this.#held('turn'),
      move: (e, q) => {
        if (!far) { if (Math.hypot(q[0] - p[0], q[1] - p[1]) * this.stage.cam.z < 2) return; far = true; this.dragging = true; this.stage.hold(list.map(o => o.id)) }
        let to = was + angle(q) - from; const step = e.shiftKey ? 15 : 45, near = Math.round(to / step) * step; if (e.shiftKey || (!e.altKey && Math.abs(to - near) < 3)) to = near
        now = this.#spun(list, c, to - was); this.stage.shift(Object.entries(now)); const b = this.box(this.picked())!; this.#label = { text: `${Math.round(round360(to)) % 360}°`, x: b.x + b.w / 2, y: b.y + b.h }
        if (performance.now() - this.#sent > 50) { this.#sent = performance.now(); this.s.step({ patch: now }) }
      },
      up: () => { if (!far) return; this.s.step({ patch: this.#whole(now) }); this.#settle(Object.keys(now)); this.s.commit(); this.#release(list.map(o => o.id)) },
      cancel: () => { if (!far) return; this.s.step({ patch: Object.fromEntries(list.filter(o => now[o.id]).map(o => [o.id, o.type === 'connector' ? { x: o.x, y: o.y, w: o.w, h: o.h } : { x: o.x, y: o.y, turn: o.turn ?? null }])) as Patch }); this.s.commit(); this.#release(list.map(o => o.id)) },
    }
  }
  /** Turns the selection by so many degrees; without a number, everything in it stands upright again. */
  rotate(d?: number) {
    const l = this.picked().filter(o => o.type !== 'frame' && !o.style?.locked), b = this.box(l); if (!b || !this.s.canEdit || !l.some(shape)) return
    this.stopEdit(); this.s.edit({ patch: d === undefined ? Object.fromEntries(l.filter(turnOf).map(o => [o.id, { turn: 0 }])) : this.#whole(this.#spun(l, centre(b), d)) })
  }

  /* ---------- connectors ---------- */
  /** The shape under the pointer, and which of its four anchors is meant. In the middle the best side is picked, and keeps being picked as shapes move. */
  #aim(p: Pt, not?: string): { id: string; side?: string } | null {
    const m = 14 / this.stage.cam.z, o = this.stage.within({ x: p[0] - m, y: p[1] - m, w: 2 * m, h: 2 * m }).filter(o => { const [x, y] = upright(o, p); return joins(o) && o.id !== not && x > o.x - m && x < o.x + o.w + m && y > o.y - m && y < o.y + o.h + m }).pop(); if (!o) return null
    const side = SIDES.find(s => { const [x, y] = anchor(o, s); return Math.hypot(x - p[0], y - p[1]) < m }); return { id: o.id, side: side ?? 'auto' }
  }
  #wiring(p: Pt, given?: End, side?: (typeof SIDES)[number]): Drag {
    const from = given ?? (this.#aim(p) as End | null), free = from ? (centre(this.stage.get(from.id)!) as Pt) : p; let to: Pt = p
    const wire = (q: Pt): ObjectJson => { const t = this.#aim(q, from?.id) as End | null; this.#target = t; return { type: 'connector', x: free[0], y: free[1], w: q[0] - free[0], h: q[1] - free[1], ...(from ? { from } : {}), ...(t ? { to: t } : {}), style: { arrow: 'end', route: this.kit.route } } }
    return {
      cursor: 'crosshair', move: (_, q) => { to = q; this.#wire = wire(q); this.dragging = true },
      up: () => { const w = wire(to); if (Math.hypot(to[0] - p[0], to[1] - p[1]) * this.stage.cam.z < 8) { if (given && side) this.grow(given.id, side); else if (this.tool === 'connector') toasts.show('Drag from one shape to another', { ms: 3000 }); return } const id = this.s.create({ ...w, x: Math.round(w.x!), y: Math.round(w.y!), w: Math.round(w.w!), h: Math.round(w.h!) }); this.s.commit(); this.sel = [id]; this.#used() },
    }
  }
  #rewire(o: BoardObject, end: 'from' | 'to'): Drag {
    const pts = connectorPoints(o, this.stage.get), a = pts[0], b = pts[pts.length - 1], other = end === 'from' ? o.to?.id : o.from?.id; let n: any = null
    return {
      cursor: 'crosshair',
      move: (_, q) => { const t = this.#aim(q, other), [p, r] = end === 'from' ? [q, b] : [a, q]; this.#target = t; this.dragging = true; n = { x: Math.round(p[0]), y: Math.round(p[1]), w: Math.round(r[0] - p[0]), h: Math.round(r[1] - p[1]), [end]: t }; this.stage.shift([[o.id, { ...n, [end]: t ?? undefined }]]) },
      up: () => { this.stage.shift([[o.id, null]]); if (n) this.s.edit({ patch: { [o.id]: n } }) }, cancel: () => this.stage.shift([[o.id, null]]),
    }
  }

  /** The next shape on that side, joined with a line: a flowchart grows without leaving the keyboard. */
  grow(id: string, side: (typeof SIDES)[number]) {
    const o = this.stage.get(id); if (!o || !joins(o) || !this.s.canEdit) return; this.stopEdit()
    const [dx, dy] = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[side], gap = 90, e = extent(o, this.stage.get), [cx, cy] = centre(o), b = { x: Math.round(cx - o.w / 2 + dx * ((e.w + o.w) / 2 + gap)), y: Math.round(cy - o.h / 2 + dy * ((e.h + o.h) / 2 + gap)), w: o.w, h: o.h }, type = ['image', 'text', 'table', 'embed', 'audio'].includes(o.type) ? 'rect' : o.type
    for (let i = 1; i < 60 && this.stage.within(b).some(x => shape(x) && overlaps(extent(x, this.stage.get), b)); i++) { const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1); if (dx) b.y = Math.round(o.y + k * (o.h + 30)); else b.x = Math.round(o.x + k * (o.w + 30)) } // beside the ones already there
    const { lineage, link, locked, group, ...style } = o.style ?? {}, n = this.s.create({ type, ...b, fill: type === o.type ? o.fill : 'white', ...(Object.keys(style).length && type === o.type ? { style } : {}), ...this.#in(centre(b)) })
    this.s.create({ type: 'connector', x: b.x, y: b.y, w: 0, h: 0, from: { id, side: 'auto' }, to: { id: n, side: 'auto' }, style: { arrow: 'end', route: this.kit.route } }); this.s.commit(); this.show({ x: b.x - 40, y: b.y - 40, w: b.w + 80, h: b.h + 80 }); this.begin(n)
  }

  /* ---------- pen, eraser and laser ---------- */
  #inking(p: Pt, marker: boolean): Drag {
    const ink: Ink = (this.#ink = { pts: [p], colour: marker ? this.kit.marker : this.kit.pen, size: (marker ? MARKER : PEN)[this.kit.width - 1], marker, shape: null }), id = newId('k'), px = () => 1 / this.stage.cam.z; let hold: any, rest = p, sent = 0, at = 0
    const share = () => { const n = Math.max(0, sent - 150), part = ink.pts.slice(n, n + 300); /* some that were sent before go again: servers pass on the newest message only */ this.s.share('ink', { id, c: ink.colour, w: this.kit.width, m: marker, n, p: part.flatMap(q => [+q[0].toFixed(1), +q[1].toFixed(1)]) }); sent = n + part.length; at = performance.now() }
    const wait = (q: Pt) => { clearTimeout(hold); rest = q; hold = setTimeout(() => { ink.shape = guess(ink.pts); if (ink.shape) { navigator.vibrate?.(8); this.stage.wake() } }, 550) } // hold still, and the stroke becomes the shape it was meant to be
    wait(p)
    return {
      cursor: this.#held(marker ? 'marker' : 'pen'),
      move: (e, q) => {
        this.dragging = true; if (Math.hypot(q[0] - rest[0], q[1] - rest[1]) > 5 * px()) { ink.shape = null; wait(q) } if (ink.shape) return
        if (e.shiftKey) { ink.pts = [p, q]; sent = 0 } else for (const v of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const w = this.#pt(v), l = ink.pts[ink.pts.length - 1]; if (Math.hypot(w[0] - l[0], w[1] - l[1]) > 0.6 * px()) ink.pts.push(w) }
        if (performance.now() - at > 50) share()
      },
      up: () => {
        clearTimeout(hold); const g = ink.shape, stroke = ink.colour === 'ink' ? {} : { stroke: ink.colour as any }, wide = this.kit.width === 1 ? {} : { width: this.kit.width }
        if (g?.kind === 'line') { const { x, y, w, h } = g.box, a = this.#aim([x, y]) as End | null, b = this.#aim([x + w, y + h], a?.id) as End | null; this.s.create({ type: 'connector', x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), ...(a ? { from: a } : {}), ...(b ? { to: b } : {}), style: { arrow: a && b ? 'end' : 'none', route: 'straight', stroke: ink.colour as any, ...wide } }) }
        else if (g) { const b = { x: Math.round(g.box.x), y: Math.round(g.box.y), w: Math.round(g.box.w), h: Math.round(g.box.h) }; this.s.create({ type: g.kind === 'ellipse' ? 'ellipse' : 'rect', ...b, fill: 'none', style: { ...stroke, ...wide, ...(g.kind === 'diamond' || g.kind === 'triangle' ? { shape: g.kind } : {}) }, ...this.#in(centre(b)) }) }
        else { const b = inkBox(ink.pts, 0.4 * px(), LIMITS.points); this.s.create({ type: 'draw', ...b, style: { ...stroke, ...wide, ...(marker ? { marker } : {}) }, ...this.#in(centre(b)) }) }
        this.s.commit(); if (at) setTimeout(() => this.s.share('ink', null), 150) // the finished stroke arrives first, so it does not blink
      },
      cancel: () => { clearTimeout(hold); this.s.share('ink', null) },
    }
  }
  #erasing(p: Pt): Drag {
    let last = p; const rub = (q: Pt) => { const n = Math.max(1, Math.ceil((Math.hypot(q[0] - last[0], q[1] - last[1]) * this.stage.cam.z) / 6)); for (let i = 0; i <= n; i++) { const o = this.stage.hit(last[0] + ((q[0] - last[0]) * i) / n, last[1] + ((q[1] - last[1]) * i) / n, this.stage.faint); if (o && o.type !== 'frame' && !o.style?.locked) { this.stage.faint.add(o.id); this.stage.touch(o.id) } } last = q }
    rub(p); return { cursor: this.#held('eraser'), move: (_, q) => rub(q), up: () => { const l = [...this.stage.faint]; this.stage.faint.clear(); if (l.length) this.remove(l) } }
  }
  #pointing(p: Pt): Drag {
    const trail: Beam = [], add = (q: Pt) => { trail.push({ x: q[0], y: q[1], t: performance.now() }); this.#beams.set(MINE, trail); this.#beamed.push(+q[0].toFixed(1), +q[1].toFixed(1)); this.stage.wake() }, end = () => { this.#beaming = false; if (this.#at) this.#shareCursor(this.#at) }; this.#beaming = true; this.#beamed = []; add(p); this.#shareCursor(p)
    return { cursor: this.#held('laser'), move: (_, q) => add(q), up: end, cancel: end }
  }
  /** Asks for a file and puts it where the pointer was. */
  pickFile(at?: Pt) { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*,.excalidraw'; i.multiple = true; i.onchange = () => void this.pictures([...i.files ?? []], at); i.click(); this.pick('select') }

  /* ---------- making things ---------- */
  #drawing(tool: Tool, p: Pt): Drag {
    const form = (SHAPES as readonly Tool[]).includes(tool) ? { style: { shape: tool as Shape } } : {}, type = ('style' in form ? 'rect' : tool) as ObjectType, [dw, dh] = tool === 'star' || tool === 'diamond' || tool === 'triangle' ? [160, 140] : tool === 'table' ? [this.kit.grid[0] * COLUMN, this.kit.grid[1] * ROW] : SIZE[type]; let b: Box | null = null; const lines = this.lines(new Set())
    return {
      cursor: 'crosshair',
      move: (e, q) => { this.#guides = []; let [x, y] = q; if (!e.altKey) { const s = this.#snap({ x, y, w: 0, h: 0 }, lines, [0], [0]); x += s[0]; y += s[1] } let w = x - p[0], h = y - p[1]; if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = m * Math.sign(w || 1); h = m * Math.sign(h || 1) } b = { x: Math.min(p[0], p[0] + w), y: Math.min(p[1], p[1] + h), w: Math.abs(w), h: Math.abs(h) }; this.#ghost = b; this.dragging = true; this.#label = { text: `${Math.round(b.w)} x ${Math.round(b.h)}`, x: b.x + b.w / 2, y: b.y + b.h } },
      up: () => {
        const at = b && b.w > 16 && b.h > 16 ? b : { x: p[0] - dw / 2, y: p[1] - dh / 2, w: dw, h: dh }, box = { x: Math.round(at.x), y: Math.round(at.y), w: Math.round(at.w), h: Math.round(at.h) }
        const id = this.s.create({ type, ...box, ...form, ...(type === 'table' ? tableOf(this.#blank()) : {}), ...(type === 'frame' ? { text: 'Frame' } : this.#in(centre(box))) })
        if (type === 'frame') this.s.step({ patch: Object.fromEntries(this.stage.within(box).filter(o => shape(o) && inside(extent(o, this.stage.get), box)).map(o => [o.id, { frame: id }])) })
        this.s.commit(); this.sel = [id]; this.#used(); this.begin(id) // a new shape takes its text at once
      },
    }
  }
  setFill(f: string) { this.fill = f; localStorage.setItem('mirro:fill', f); const l = this.picked().filter(o => FILLED.includes(o.type)); if (l.length) this.s.edit({ patch: Object.fromEntries(l.map(o => [o.id, { fill: f }])) }) }
  note(p: Pt, by: 'key' | 'click', text = '') { const [w, h] = SIZE.sticky; this.begin(this.s.create({ type: 'sticky', x: Math.round(p[0] - w / 2), y: Math.round(p[1] - h / 2), w, h, text, fill: this.fill, ...this.#in(p) }), by) }
  /** Tab: the next note goes beside this one, on a new row at the edge of its frame. */
  next(id: string) {
    const o = this.stage.get(id); this.stopEdit(); if (!o) return
    const g = 20, f = o.frame ? this.stage.get(o.frame) : undefined, left = f ? Math.min(...[...this.stage.objs.values()].filter(x => x.frame === f.id && x.type === 'sticky').map(x => x.x), o.x) : o.x, b = { x: o.x + o.w + g, y: o.y, w: SIZE.sticky[0], h: SIZE.sticky[1] }
    for (let i = 0; i < 200; i++) { if (f && b.x + b.w > f.x + f.w) { b.x = left; b.y += Math.max(o.h, b.h) + g } if (!this.stage.within(b).some(x => shape(x) && overlaps(extent(x, this.stage.get), b))) break; b.x += b.w + g }
    if (f && b.y + b.h + g > f.y + f.h) this.s.step({ patch: { [f.id]: { h: Math.round(b.y + b.h + g - f.y) } } })
    const n = this.s.create({ type: 'sticky', ...b, x: Math.round(b.x), y: Math.round(b.y), fill: o.type === 'sticky' ? o.fill : this.fill, ...(f ? { frame: f.id } : {}) }); this.begin(n, 'click'); if (!inside(b, this.stage.view())) this.travel({ z: this.stage.cam.z, x: b.x + b.w / 2 - this.stage.w / 2 / this.stage.cam.z, y: b.y + b.h / 2 - this.stage.h / 2 / this.stage.cam.z })
  }
  /** Lines of text become notes, in rows. */
  notes(lines: string[], at: Pt = this.middle()) {
    const n = lines.length, cols = Math.min(n, n <= 4 ? 4 : Math.ceil(Math.sqrt(n * 1.6))), [w, h] = SIZE.sticky, rows = Math.ceil(n / cols), W = cols * (w + 20) - 20, H = rows * (h + 20) - 20
    const spot = freeSpot({ x: Math.round(at[0] - W / 2), y: Math.round(at[1] - H / 2), w: W, h: H }, this.#solid()), create: Record<string, ObjectJson> = {}
    lines.forEach((t, i) => { const o: any = { type: 'sticky', x: spot.x + (i % cols) * (w + 20), y: spot.y + Math.floor(i / cols) * (h + 20), w, h, text: t.slice(0, LIMITS.text), fill: this.fill }; create[newId('o')] = o })
    this.s.edit({ create }); this.sel = Object.keys(create); this.reveal(this.sel, 0)
  }
  /* ---------- tables ---------- */
  #blank = () => Array.from({ length: this.kit.grid[1] }, () => Array<string>(this.kit.grid[0]).fill(''))
  /** A table with these words in it, each column about as wide as they are. Gives its id. */
  sheet(cells: string[][], at: Pt = this.middle()) {
    cells = cells.slice(0, LIMITS.rows).map(r => r.slice(0, LIMITS.cols)); const wide = (t: string) => Math.max(...t.split('\n').map(l => measure(l, CELL.size, true)))
    const parts = tableOf(cells, cells.some(r => r.some(Boolean)) ? cells[0].map((_, i) => Math.ceil(Math.min(280, Math.max(80, ...cells.map(r => wide(r[i] ?? '') + 2 * CELL.side + 4))))) : []), [w, h] = tableSize(parts)
    const o: ObjectJson = { type: 'table', x: 0, y: 0, w, h, text: '', fill: 'cobalt-soft', ...parts }; Object.assign(o, fitRows(o as BoardObject, measure)); const spot = freeSpot({ x: Math.round(at[0] - w / 2), y: Math.round(at[1] - o.h! / 2), w, h: Math.round(o.h!) }, this.#solid())
    const id = this.s.create({ ...o, ...spot, ...this.#in(centre(spot)) }); this.s.commit(); this.pick('select'); this.sel = [id]; this.cell = { id, r: '0', c: '0' }; this.show(spot); return id
  }
  /** The size chosen beside the toolbar: the table appears, ready to be written in. */
  table(cols: number, rows: number) { this.kit.grid = [cols, rows]; this.begin(this.sheet(this.#blank())) }
  /** The marked cell, while its table is all that is selected. */
  get active() { void this.rev; const c = this.cell, o = c && this.sel.length === 1 && this.sel[0] === c.id ? this.stage.get(c.id) : null; return o?.type === 'table' && o[`r:${c!.r}`] && o[`c:${c!.c}`] ? c : null }
  /** Adds, moves or removes a row or column, counted from the marked cell. */
  line(k: Kind, how: 'before' | 'after' | 'end' | 'back' | 'on' | 'drop') {
    this.stopEdit(); const o = this.picked()[0]; if (this.sel.length !== 1 || o?.type !== 'table' || !this.s.canEdit) return
    const g = gridOf(o), l = k === 'r' ? g.rows : g.cols, here = this.active ?? { id: o.id, r: g.rows[0]?.id ?? '', c: g.cols[0]?.id ?? '' }, i = l.findIndex(x => x.id === here[k]), id = newId('l').slice(2, 8), add = how === 'before' || how === 'after' || how === 'end'
    const patch = add ? addLine(o, k, how === 'end' ? l.length : i + Number(how === 'after'), id) : how === 'drop' ? removeLine(o, k, here[k]) : moveLine(o, k, here[k], how === 'on' ? 1 : -1)
    if (!patch) { if (add) toasts.show(k === 'r' ? `A table holds up to ${LIMITS.rows} rows` : `A table holds up to ${LIMITS.cols} columns`); return }
    this.s.edit({ patch: { [o.id]: patch } }); this.cell = { ...here, [k]: add ? id : how === 'drop' ? (l[i + 1] ?? l[i - 1]).id : here[k] }
  }
  /** To the next cell. Past the last one, Tab adds a row. */
  hop(dx: number, dy = 0) {
    const at = this.cell; this.stopEdit(); let o = at && this.s.object(at.id); if (!o) return
    const g = gridOf(o), n = g.cols.length; let i = g.cols.findIndex(x => x.id === at!.c) + dx, j = g.rows.findIndex(x => x.id === at!.r) + dy
    if (i < 0) { i = n - 1; j-- } else if (i >= n) { i = 0; j++ }
    if (j < 0 || (j >= g.rows.length && !dx)) return
    let r = g.rows[j]?.id; if (!r) { this.cell = { ...at!, c: g.cols[0].id }; this.line('r', 'end'); r = this.cell!.r; if (r === at!.r) return; o = this.s.object(o.id)! }
    this.begin(o.id, undefined, { r, c: g.cols[i].id }); const b = this.#cellBox(o, cellKey(r, g.cols[i].id)); if (b && !turnOf(o)) this.show(b)
  }
  /** Cells from a spreadsheet, written from the open cell on. The table grows when they need more room. */
  pour(cells: string[][]) {
    const at = this.cell; this.stopEdit(); let o = at && this.s.object(at.id); if (!o || !at) return
    const start = gridOf(o), i0 = start.cols.findIndex(x => x.id === at.c), j0 = start.rows.findIndex(x => x.id === at.r), all: ObjectJson = {}, put = (p: ObjectJson | null) => { if (p) { Object.assign(all, p); o = { ...o!, ...p } as BoardObject } return !!p }
    for (const [k, need] of [['r', j0 + cells.length], ['c', i0 + cells[0].length]] as const) for (let n = (k === 'r' ? start.rows : start.cols).length; n < need && put(addLine(o, k, n, newId('l').slice(2, 8))); n++);
    const g = gridOf(o), text: ObjectJson = {}; cells.forEach((row, j) => row.forEach((t, i) => { const r = g.rows[j0 + j], c = g.cols[i0 + i]; if (r && c) text[cellKey(r.id, c.id)] = t.slice(0, LIMITS.cell) })); put(text); put(fitRows(o, measure))
    this.s.edit({ patch: this.#whole({ [o.id]: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v === '' ? null : v])) }) }); this.sel = [o.id]
  }
  #cellBox(o: BoardObject, key: unknown): Box | null { if (o.type !== 'table' || typeof key !== 'string') return null; const [, r, c] = key.split(':'), g = gridOf(o), i = g.cols.findIndex(x => x.id === c), j = g.rows.findIndex(x => x.id === r); return i < 0 || j < 0 ? null : { x: g.xs[i], y: g.ys[j], w: g.xs[i + 1] - g.xs[i], h: g.ys[j + 1] - g.ys[j] } }

  /** Draws a flowchart that came as Mermaid text, with shapes and lines of our own. */
  async diagram(f: Flow, at: Pt = this.middle()) {
    const note = toasts.show('Drawing the diagram', { ms: 60_000 })
    try {
      const { arrange } = await import('@mirro/board/arrange'), size = (n: Flow['nodes'][number]) => { const l = n.text.split('\n'), w = Math.max(...l.map(t => measure(t, 16, true))), h = l.length * 21, k = n.shape === 'diamond' ? 1.9 : n.type === 'ellipse' || n.shape === 'hexagon' ? 1.45 : 1; return { width: Math.round(Math.min(300, Math.max(n.shape === 'diamond' ? 150 : 120, w * k + 40))), height: Math.round(Math.max(k > 1 ? 90 : 64, h * k + 36)) } }
      const boxes = await arrange(f.nodes.map(n => ({ id: n.id, ...size(n), group: n.group })), f.edges, f.direction, f.groups.map(g => g.id)), all = boundsOf([...boxes.values()])!, spot = freeSpot({ x: Math.round(at[0] - all.w / 2), y: Math.round(at[1] - all.h / 2), w: all.w, h: all.h }, this.#solid()), put = (b: Box) => ({ x: Math.round(spot.x + b.x - all.x), y: Math.round(spot.y + b.y - all.y), w: Math.round(b.w), h: Math.round(b.h) })
      const ids = new Map([...f.groups, ...f.nodes].map(x => [x, newId('o')])), of = (id: string) => ids.get(f.nodes.find(n => n.id === id)!)!, made: string[] = []
      for (const g of f.groups) made.push(this.s.create({ type: 'frame', text: g.text, ...put(boxes.get('g:' + g.id)!) }, ids.get(g)))
      for (const n of f.nodes) { const id = this.s.create({ type: n.type, text: n.text, ...put(boxes.get(n.id)!), ...(n.shape ? { style: { shape: n.shape } } : {}), ...(n.group ? { frame: ids.get(f.groups.find(g => g.id === n.group)!) } : {}) }, ids.get(n)); if (!n.group) made.push(id) }
      const back = (e: Flow['edges'][number]) => { const [p, q] = [boxes.get(e.from)!, boxes.get(e.to)!]; return f.direction === 'right' ? (q.x + q.w <= p.x ? 's' : 'auto') : q.y + q.h <= p.y ? 'e' : 'auto' } // a line that returns goes round the outside
      for (const e of f.edges) if (e.from !== e.to) this.s.create({ type: 'connector', x: 0, y: 0, w: 0, h: 0, text: e.text, from: { id: of(e.from), side: back(e) }, to: { id: of(e.to), side: back(e) }, style: { arrow: e.arrow, route: 'elbow', ...(e.dash ? { dash: true } : {}), ...(e.wide ? { width: 2 } : {}) } })
      this.s.commit(); this.pick('select'); this.sel = made; this.reveal(made, 0); toasts.show(`Drew ${plural(f.nodes.length, 'shape')} from Mermaid`)
    } catch (e) { toasts.fail(e) } toasts.drop(note)
  }

  /* ---------- pages from elsewhere ---------- */
  /** Puts a page on the board and opens it for the person who added it. False when it is no address. */
  embed(text: string, at?: Pt) {
    const link = address(text); if (!link || !this.s.canEdit) return false
    const { w, h } = siteOf(link, location.origin), p = at ?? this.middle(), spot = freeSpot({ x: Math.round(p[0] - w / 2), y: Math.round(p[1] - h / 2), w, h }, this.#solid())
    const id = this.s.create({ type: 'embed', ...spot, style: { link }, ...this.#in(centre(spot)) }); this.s.commit(); this.pick('select'); this.sel = [id]; if (this.shows(link)) void this.#reach(id, link).then(ok => { if (ok && this.stage.get(id)?.style?.link === link) this.live = [...this.live, id] }); this.show(spot); void this.preview(id); return true
  }
  /** The page's name and picture, for everybody. Not an entry in undo: it belongs to adding the page. */
  async preview(id: string) {
    const link = this.stage.get(id)?.style?.link; if (!link) return false
    const r = await api<{ title: string; src?: string }>('POST', `/boards/${this.s.id}/preview`, { url: link }).catch(() => null), o = this.stage.get(id); if (!r || !o || o.style?.link !== link) return false
    const now = { ...(r.title && !o.text ? { text: r.title } : {}), ...(r.src ? { src: r.src } : {}) }; if (Object.keys(now).length) this.s.write({ patch: { [id]: now } }); return !!r.src
  }
  /** Another address is another page: its name and picture go, and its own come. */
  readdress(id: string, link: string) { const o = this.stage.get(id); if (!o || o.style?.link === link) return; this.shut(id); if (this.web?.id === id) this.endWeb(); if (this.mirror?.id === id) this.endMirror(); this.s.edit({ patch: { [id]: { text: '', src: undefined, style: { ...o.style, link } } } }); void this.preview(id) }

  /** A site that refuses to be shown here still opens in a window of its own, and the card can show that window. */
  mirror = $state.raw<{ id: string; stream: MediaStream | null } | null>(null)
  canMirror = !!navigator.mediaDevices?.getDisplayMedia
  startMirror(id: string) { const link = this.stage.get(id)?.style?.link; if (!link) return; this.endMirror(); open(link, '_blank', 'popup,noopener,noreferrer,width=1200,height=760'); this.mirror = { id, stream: null } }
  /** The browser asks which window; nothing is seen before the person has chosen. */
  async chooseWindow() {
    const id = this.mirror?.id; if (!id) return
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'window' }, audio: false, selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'exclude' } as DisplayMediaStreamOptions)
      if (this.mirror?.id !== id) { stream.getTracks().forEach(t => t.stop()); return } // cancelled meanwhile
      stream.getVideoTracks()[0].onended = () => { if (this.mirror?.stream === stream) this.endMirror() }; this.mirror = { id, stream }
    } catch (e) { if ((e as DOMException).name !== 'NotAllowedError') toasts.fail(e) } // closing the browser's question is an answer too
  }
  endMirror() { this.mirror?.stream?.getTracks().forEach(t => t.stop()); this.mirror = null }

  /** A real page in a browser on our server, which everybody here sees and editors use together. One at a time for each person. */
  web = $state.raw<Remote | null>(null)
  /** Whether this deployment has such browsers: they need a server of their own. */
  readonly real = import.meta.env.VITE_NO_BROWSE !== '1'
  /** Who is in the shared page of a card. */
  inWeb(id: string) { return this.s.people.filter(p => p.web === id) }
  startWeb(id: string) {
    const o = this.stage.get(id); if (o?.type !== 'embed') return; if (this.web?.id === id) { this.using = id; return }
    const first = !this.inWeb(id).length; this.endWeb(); this.shut(id); if (this.mirror?.id === id) this.endMirror()
    const instead = this.canMirror ? { actions: [{ label: 'Show my own window instead', run: () => this.startMirror(id) }] } : {}
    this.web = new Remote(this.s.id, o, {
      note: text => toasts.show(text), copied: text => void navigator.clipboard.writeText(text).catch(() => toasts.show('Your browser did not allow copying')),
      end: why => { this.endWeb(); if (why === 'closed' || why === 'gone') return
        toasts.show({ idle: 'The page was closed, because nobody used it for a while', crashed: 'The page stopped working', nobody: 'Nobody has this page open any more', full: 'Too many shared pages are open', failed: 'The shared page did not start', lost: 'The shared page cannot be reached' }[why], why === 'idle' || why === 'nobody' ? {} : { tone: 'bad', ...(why === 'full' ? { detail: 'Close one first.' } : {}), ...instead }) },
    })
    this.s.share('web', id); this.stopEdit(); this.using = id; if (this.s.canEdit) this.sel = [id]
    if (first) toasts.show('Everyone on this board can see and use this page', { detail: 'Only sign in with an account you would share. It is forgotten when the last person leaves.', icon: 'users', ms: 9000 })
  }
  /** Back to the board with the keyboard; the page stays open. */
  leaveWeb() { this.using = null; this.#el?.focus({ preventScroll: true }) }
  endWeb() { if (!this.web) return; if (this.using === this.web.id) this.using = null; this.web.close(); this.web = null; this.s.share('web', null) }
  /** What the card shows now becomes its picture, for everybody. */
  async keepPicture(v: HTMLVideoElement | HTMLCanvasElement, id = this.mirror?.id) {
    const [W, H] = v instanceof HTMLVideoElement ? [v.videoWidth, v.videoHeight] : [v.width, v.height], k = Math.min(1, 1600 / Math.max(W, H)), c = document.createElement('canvas'); if (!id || !W) return
    c.width = Math.round(W * k); c.height = Math.round(H * k); c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    try { const data = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', 0.86)); if (!data) return; const src = await this.upload(data); this.s.edit({ patch: { [id]: { src } } }); toasts.show('Everyone on this board now sees this picture') } catch (e) { toasts.fail(e) }
  }
  /** Opens a page where it lies, and hands it the pointer. One that cannot be shown here opens in a tab. */
  async use(id: string) {
    const o = this.stage.get(id); if (o?.type !== 'embed') return; const link = o.style!.link!; if (this.web?.id === id) { this.using = id; return }
    if (!this.shows(link)) { open(link, '_blank', 'noopener,noreferrer'); return }
    if (!(await this.#reach(id, link)) || this.stage.get(id)?.style?.link !== link) return // the card now says so, and offers a tab
    this.stopEdit(); if (!this.live.includes(id)) this.live = [...this.live, id]; this.using = id; if (this.s.canEdit) this.sel = [id]
  }
  /** Copies of pages whose sites refuse to be framed, by card: our server fetched them, so nobody is signed in there. `trail` is the way back. */
  copies = $state.raw<Readonly<Record<string, { html: string; url: string; trail: string[] }>>>({})
  /** The card that waits for its page. */
  loading = $state<string | null>(null)
  /** Pages of which not even a copy shows anything. */
  hollow = $state.raw<ReadonlySet<string>>(new Set())
  async #reach(id: string, link: string) { if (this.copies[id] && this.live.includes(id)) return true; this.loading = id; try { return (await this.allows(link)) || (await this.turnTo(id, link)) } finally { if (this.loading === id) this.loading = null } }
  /** Shows a copy of the page at `url` on a card: its own page, one that a link in it leads to, or the one before. */
  async turnTo(id: string, url: string, back = false): Promise<boolean> {
    const was = this.copies[id], link = this.stage.get(id)?.style?.link, to = address(url); if (!to || !link) return false; this.loading = id
    try {
      const r = await api<{ html: string | null; url: string }>('GET', '/page?url=' + encodeURIComponent(to)); if (this.stage.get(id)?.style?.link !== link) return false
      if (r.html === null) { if (was) toasts.show('This page does not open on the board', { actions: [{ label: 'Open in a new tab', run: () => void open(to, '_blank', 'noopener,noreferrer') }] }); else this.#hollow(link); return false }
      this.copies = { ...this.copies, [id]: { html: r.html, url: r.url, trail: !was ? [] : back ? was.trail.slice(0, -1) : [...was.trail, was.url].slice(-30) } }; return true
    } catch (e) { toasts.fail(e); return false } finally { if (this.loading === id) this.loading = null }
  }
  /** The person sees that a page stays empty, though its site told our server otherwise. */
  refuse(id: string) { const link = this.stage.get(id)?.style?.link; if (!link) return; this.#asked.set(link, Promise.resolve(false)); this.shut(id); void this.use(id) }
  #hollow(link: string) { this.hollow = new Set([...this.hollow, link]) }
  /** What a copy says about itself. It is a stranger's page: nothing in here is trusted. */
  heard(id: string, m: unknown) {
    const c = this.copies[id], link = this.stage.get(id)?.style?.link; if (!c || !link || typeof m !== 'object' || !m) return
    if ('go' in m && typeof m.go === 'string') { if (this.loading !== id) void this.turnTo(id, m.go) }
    else if ('form' in m) toasts.show('This form only works on the site itself', { detail: 'Nothing was sent.', actions: [{ label: 'Open in a new tab', run: () => void open(c.url, '_blank', 'noopener,noreferrer') }] })
    else if ('seen' in m && typeof m.seen === 'number' && m.seen < 60 && !c.trail.length) { this.shut(id); this.#hollow(link) } // an empty shell, which its scripts would have filled
  }
  /** Whether a page can be shown here, as far as is known. */
  shows(link: string) { try { return new URL(link).origin !== location.origin && !this.hollow.has(link) } catch { return false } }
  /** Asks our server, because a browser does not tell a page why a frame stayed empty. */
  allows(link: string): Promise<boolean> {
    const { src, ask } = siteOf(link, location.origin); if (!src || !ask) return Promise.resolve(!!src)
    let p = this.#asked.get(link); if (!p) { p = api('GET', '/frame?url=' + encodeURIComponent(src)).then(r => r.ok, () => { this.#asked.delete(link); return true }); this.#asked.set(link, p) }
    return p
  }
  shut(id: string) { this.live = this.live.filter(i => i !== id); this.using = null; const { [id]: _, ...rest } = this.copies; this.copies = rest }

  /* ---------- voice notes ---------- */
  #player: HTMLAudioElement | null = null; #sounds = new Map<string, string>()
  /** Plays a voice note, or pauses it. Only this person hears it. */
  async play(id: string) {
    const o = this.stage.get(id); if (o?.type !== 'audio') return
    if (this.playing?.id === id && this.#player?.src) { void (this.#player.paused ? this.#player.play() : this.#player.pause()); return }
    this.silence(); const a = (this.#player = new Audio()), secs = o.style?.secs || 1; this.playing = { id, on: true, at: 0 }
    try {
      let url = this.#sounds.get(o.src!); if (!url) this.#sounds.set(o.src!, (url = URL.createObjectURL(await blob(`/boards/${this.s.id}/files/${o.src}`)))); if (this.#player !== a) return
      const tell = () => { if (this.#player !== a) return; this.playing = this.stage.heard = { id, on: !a.paused, at: Math.min(1, a.currentTime / secs) }; this.stage.touch(id) }
      const step = () => { if (this.#player !== a) return; if (!this.stage.get(id)) return this.silence(); tell(); if (!a.paused) requestAnimationFrame(step) }
      a.onplay = step; a.onpause = a.onseeked = tell; a.onended = () => this.#player === a && this.silence(); a.src = url; await a.play()
    } catch { if (this.#player === a) { this.silence(); toasts.show('This recording could not be played', { detail: 'Check your connection, then try again.', tone: 'bad' }) } }
  }
  silence() { const id = this.playing?.id; this.#player?.pause(); this.#player = this.playing = null; if (this.stage) { this.stage.heard = null; if (id) this.stage.touch(id) } }
  /** Jumps to a part of the note that plays, from 0 to 1. */
  seek(k: number) { const o = this.playing && this.stage.get(this.playing.id); if (o && this.#player) this.#player.currentTime = k * (o.style?.secs || 0) }
  /** Puts a recording on the board, for everybody to play. */
  async voiceNote(data: Blob, secs: number, pts: number[]) {
    const src = await this.upload(data), [w, h] = SIZE.audio, m = this.middle(), spot = freeSpot({ x: Math.round(m[0] - w / 2), y: Math.round(m[1] - h / 2), w, h }, this.#solid()); this.#sounds.set(src, URL.createObjectURL(data))
    const id = this.s.create({ type: 'audio', src, pts, style: { secs: Math.max(1, Math.round(secs)) }, ...spot, ...this.#in(centre(spot)) }); this.s.commit(); this.pick('select'); this.sel = [id]; this.show(spot)
  }
  /** Goes to the notes that were just spoken. */
  showSpoken() { const l = this.#spoken.filter(i => this.stage.get(i)); if (l.length) { this.pick('select'); this.sel = l; this.reveal(l, 1500) } }

  #spoken: string[] = []
  /** Spoken phrases go in a row of four, then the next row. */
  spoken(text: string, restart = false) {
    if (restart) this.#spoken = []
    const start = this.#spoken.length ? this.stage.get(this.#spoken[0]) : undefined, i = this.#spoken.length, [w, h] = SIZE.sticky, m = this.middle(), base = start ?? freeSpot({ x: Math.round(m[0] - 2 * (w + 20)), y: Math.round(m[1] - h / 2), w: 4 * (w + 20), h }, this.#solid())
    const x = base.x + (i % 4) * (w + 20), y = base.y + Math.floor(i / 4) * (h + 20), id = this.s.create({ type: 'sticky', x, y, w, h, text, fill: this.fill, ...this.#in([x + w / 2, y + h / 2]) }); this.s.commit(); this.#spoken.push(id)
  }

  /* ---------- typing ---------- */
  #from: BoardObject | null = null
  /** Opens the text of an object, or of one cell. */
  begin(id: string, by?: 'key' | 'click', at?: { r: string; c: string } | null) {
    if (this.stage.get(id)?.type === 'embed') return this.use(id); if (this.stage.get(id)?.type === 'audio') return this.play(id)
    if (!this.s.canEdit) return
    const last = this.cell, g = this.stage.get(id)?.type === 'table' ? gridOf(this.stage.get(id)!) : null, cell = g?.rows.length && g.cols.length ? { id, ...(at ?? (last?.id === id && this.stage.get(id)![`r:${last.r}`] && this.stage.get(id)![`c:${last.c}`] ? { r: last.r, c: last.c } : { r: g.rows[0].id, c: g.cols[0].id })) } : null
    if (this.editing && (this.editing !== id || (cell && (cell.r !== last?.r || cell.c !== last.c)))) this.stopEdit()
    const o = this.s.object(id); if (!o || o.type === 'draw' || o.type === 'image' || (g && !cell)) return
    if (cell) { if (this.editing === id) return; this.cell = cell } this.stage.cell = cell && cellKey(cell.r, cell.c)
    this.#fresh = by ? { id, by } : null; this.#from = o; this.sel = [id]; this.editing = this.stage.editing = id; this.stage.touch(id)
    flushSync() // the text box takes the very next key; without this the first letters would pick tools
  }
  type(id: string, text: string) { const o = this.s.object(id); if (!o) return; if (o.type === 'table') { const k = this.stage.cell as `t:${string}`, t = text.slice(0, LIMITS.cell); this.s.write({ patch: { [id]: { [k]: t || null, ...fitRows({ ...o, [k]: t }, measure) } } }); return } const patch: any = { text: text.slice(0, LIMITS.text) }, n = { ...o, text: patch.text }; if (o.type === 'sticky' || o.type === 'text') { const h = labelOf(n).height; if (o.type === 'text' ? h !== o.h : h > o.h) Object.assign(patch, taller(o, Math.ceil(h))) } this.s.write({ patch: { [id]: patch } }) }
  stopEdit(discard = false) {
    const id = this.editing, was: any = this.#from, fresh = this.#fresh?.id === id; if (!id || !was) return
    const cell = this.stage.cell; this.editing = this.stage.editing = this.stage.cell = null; this.#from = null; this.#fresh = null; const o: any = this.s.object(id)
    if (o && fresh && !o.text.trim() && (o.type === 'text' || discard)) { this.s.step({ remove: [id] }); this.s.dropGesture(); this.sel = []; return }
    if (o) { this.s.record({ by: this.me, created: [], patched: [cell ?? 'text', 'h', ...(cell ? ['r:' + cell.split(':')[1]] : []), ...(turnOf(o) ? ['x', 'y'] : [])].map(k => ({ id, k, before: was[k] ?? null, after: o[k] ?? null })).filter(p => JSON.stringify(p.before) !== JSON.stringify(p.after)), removed: {} }); this.stage.touch(id) }
    this.s.commit()
  }

  /* ---------- actions on the selection ---------- */
  remove(ids = this.sel) { if (!ids.length || !this.s.canEdit) return; const on = ids.filter(i => !this.stage.get(i)?.style?.locked); this.s.edit(removal(this.stage.objs.values(), this.stage.get, on)); this.sel = [] }
  restyle(style: Partial<Style>) { this.s.edit({ patch: Object.fromEntries(this.picked().map(o => { const n: any = { ...o.style, ...style }; for (const k in n) if (n[k] == null) delete n[k]; const patch: any = { style: n }; if (o.type === 'text') Object.assign(patch, taller(o, Math.ceil(labelOf({ ...o, style: n }).height))); return [o.id, patch] })) }) }
  #shift(moves: Map<string, Pt>) { const patch: Patch = {}; for (const [id, [dx, dy]] of moves) for (const o of this.#along([id])) if (!patch[o.id]) patch[o.id] = { x: Math.round(o.x + dx), y: Math.round(o.y + dy) }; return patch }
  /** Lines things up, spaces them out, or puts them in a grid. A group counts as one thing. */
  align(how: 'left' | 'middle' | 'right' | 'top' | 'level' | 'bottom' | 'row' | 'column' | 'grid') {
    const sets = new Map<string, BoardObject[]>(); for (const o of this.picked()) if (o.type !== 'connector' && !o.style?.locked) { const k = o.style?.group && o.style.group !== this.#entered ? 'g ' + o.style.group : o.id; sets.set(k, [...(sets.get(k) ?? []), o]) }
    const l = [...sets].map(([id, s]) => ({ id, ...boundsOf(s.map(o => boxOf(extent(o, this.stage.get))))! })), b = boundsOf(l), m = new Map<string, Pt>(); if (!b || l.length < 2) return
    if (how === 'row' || how === 'column') { const k = how === 'row' ? 'x' : 'y', s = how === 'row' ? 'w' : 'h', a = [...l].sort((p, q) => p[k] - q[k]), gap = (b[s] - a.reduce((n, o) => n + o[s], 0)) / (a.length - 1); let at = b[k]; for (const o of a) { m.set(o.id, how === 'row' ? [at - o.x, 0] : [0, at - o.y]); at += o[s] + gap } }
    else if (how === 'grid') { // in reading order, one cell as large as the largest
      const n = Math.ceil(Math.sqrt(l.length)), W = Math.max(...l.map(o => o.w)) + 24, H = Math.max(...l.map(o => o.h)) + 24, high = Math.max(...l.map(o => o.h)) / 2
      const rows: (typeof l)[] = []; for (const o of [...l].sort((p, q) => p.y - q.y)) { const r = rows.at(-1); r && o.y - r[0].y < high ? r.push(o) : rows.push([o]) }
      rows.flatMap(r => r.sort((p, q) => p.x - q.x)).forEach((o, i) => m.set(o.id, [b.x + (i % n) * W - o.x, b.y + Math.floor(i / n) * H - o.y]))
    } else for (const o of l) m.set(o.id, how === 'left' ? [b.x - o.x, 0] : how === 'right' ? [b.x + b.w - o.x - o.w, 0] : how === 'top' ? [0, b.y - o.y] : how === 'bottom' ? [0, b.y + b.h - o.y - o.h] : how === 'level' ? [0, b.y + b.h / 2 - o.y - o.h / 2] : [b.x + b.w / 2 - o.x - o.w / 2, 0])
    this.s.edit({ patch: this.#shift(new Map([...m].flatMap(([k, d]) => sets.get(k)!.map(o => [o.id, d] as [string, Pt])))) })
  }
  /** Keeps things together from now on. */
  group() { const l = this.picked().filter(o => !o.style?.locked); if (l.length < 2 || !this.s.canEdit) return; this.#entered = null; this.restyle({ group: newId('g') }) }
  ungroup() { if (!this.grouped) return; this.#entered = null; this.restyle({ group: undefined }) }
  get grouped() { return this.picked().some(o => o.style?.group) }
  /** As in a mirror: across, or upside down. */
  flip(k: 'x' | 'y') { const l = this.#along(this.sel), ids = new Set(l.map(o => o.id)); if (!l.length || !this.s.canEdit) return; this.stopEdit(); for (const o of this.stage.objs.values()) if (o.type === 'connector' && o.from && o.to && ids.has(o.from.id) && ids.has(o.to.id)) l.push(o); this.s.edit({ patch: mirrored(l, k, this.stage.get) }) }
  frameUp() { const l = this.picked().filter(shape), b = this.box(l); if (!b) return; const id = this.s.create({ type: 'frame', x: Math.round(b.x - 24), y: Math.round(b.y - 24), w: Math.round(b.w + 48), h: Math.round(b.h + 48), text: 'Group' }); this.s.step({ patch: Object.fromEntries(l.map(o => [o.id, { frame: id }])) }); this.s.commit(); this.sel = [id]; this.begin(id) }
  stack(front: boolean) { const l = this.picked(); if (!l.length) return; const patch: Patch = {}; if (front) { let z = topZ(this.s.doc); for (const o of l.sort((a, b) => (a.z < b.z ? -1 : 1))) patch[o.id] = { z: (z = nextZ(z)) } } else { let all: { z: string }[] = this.objects(); for (const o of l.sort((a, b) => (a.z > b.z ? -1 : 1))) { const z = lowZ(all); patch[o.id] = { z }; all = [{ z }] } } this.s.edit({ patch }) }
  nudge(dx: number, dy: number) { if (!this.sel.length) return; this.s.step({ patch: this.#shift(new Map(this.sel.map(i => [i, [dx, dy] as Pt]))) }); clearTimeout(this.#nudge); this.#nudge = setTimeout(() => { this.#settle(this.#along(this.sel).map(o => o.id)); this.s.commit() }, 400) }
  selectAll() { this.sel = this.objects().filter(o => !o.style?.locked).map(o => o.id) }

  /* ---------- copies ---------- */
  #carry() { const ids = new Set(this.#along(this.sel).map(o => o.id)); for (const i of this.sel) ids.add(i); for (const o of this.stage.objs.values()) if (o.type === 'connector' && o.from && o.to && ids.has(o.from.id) && ids.has(o.to.id)) ids.add(o.id); return [...ids].map(i => this.s.object(i)!).filter(Boolean).sort((a, b) => (a.z < b.z ? -1 : 1)) }
  #place(list: BoardObject[], dx: number, dy: number) {
    const id = new Map(list.map(o => [o.id, newId('o')])), sets = new Map<string, string>(), own = (s?: Style) => { if (!s?.group) return s; if (!sets.has(s.group)) sets.set(s.group, newId('g')); return { ...s, group: sets.get(s.group) } }, create: Record<string, ObjectJson> = {}, end = (e?: End) => (e && id.has(e.id) ? { ...e, id: id.get(e.id)! } : undefined)
    for (const o of list) { const { id: old, by, at, created_by, z, ...rest } = o, pts = o.type === 'connector' ? connectorPoints(o, i => list.find(x => x.id === i) ?? this.stage.get(i)) : null; create[id.get(old)!] = { ...rest, style: own(rest.style), ...(pts ? { x: pts[0][0], y: pts[0][1], w: pts[pts.length - 1][0] - pts[0][0], h: pts[pts.length - 1][1] - pts[0][1] } : {}), x: Math.round((pts ? pts[0][0] : o.x) + dx), y: Math.round((pts ? pts[0][1] : o.y) + dy), from: end(o.from), to: end(o.to), frame: o.frame ? id.get(o.frame) ?? (this.stage.objs.has(o.frame) ? o.frame : undefined) : undefined } }
    this.s.edit({ create }); this.sel = Object.keys(create).filter(i => !create[i].frame || !create[create[i].frame!]); return create
  }
  /** Colours and lines of one object, for others. */
  #manner: { fill: string; style: Partial<Style> } | null = null
  copyStyle() { const o = this.picked()[0]; if (!o) return; const { stroke, width, dash, bold, size, align, opacity } = o.style ?? {}; this.#manner = { fill: o.fill, style: { stroke, width, dash, bold, size, align, opacity } }; toasts.show('Style copied', { ms: 2000 }) }
  get hasStyle() { return !!this.#manner }
  pasteStyle() { const m = this.#manner; if (!m || !this.s.canEdit) return; this.s.edit({ patch: Object.fromEntries(this.picked().map(o => { const style: any = { ...o.style, ...m.style }; for (const k in style) if (style[k] == null) delete style[k]; return [o.id, { style, ...(FILLED.includes(o.type) && m.fill !== 'none' ? { fill: m.fill } : {}) }] })) }) }
  lock(on: boolean) { this.restyle({ locked: on || undefined }); if (on) this.sel = [] }
  #context = (e: MouseEvent) => {
    e.preventDefault(); if (this.#touch.size || !this.s.ready || this.slide !== null) return
    const r = this.#el.getBoundingClientRect(), key = !(e as PointerEvent).pointerType && !e.clientX && !e.clientY, b = this.box(this.picked()) // Shift F10 opens it at the selection
    if (key) { const [x, y] = b ? this.stage.toScreen(b.x + b.w / 2, b.y + b.h / 2) : [r.width / 2, r.height / 2]; this.menu = { x: r.left + x, y: r.top + y }; return }
    this.stopEdit(); const p = this.#pt(e), o = this.stage.hit(...p); this.#at = p; if (!o) this.sel = []; else if (!this.sel.includes(o.id)) this.sel = this.kin([o.id]); if (o?.type === 'table') { const at = cellAt(o, p); if (at) this.cell = { id: o.id, ...at } } this.menu = { x: e.clientX, y: e.clientY }
  }
  /** Copy and paste from a menu: the browser may ask first. */
  async copyNow() { if (!this.sel.length) return; const l = this.#carry(); this.#own = JSON.stringify(l); this.#clip = 0; await navigator.clipboard.writeText(l.map(wordsOf).filter(Boolean).join('\n')).catch(() => {}) }
  get canPaste() { return !!this.#own }
  pasteNow() { if (this.#own && this.s.canEdit) this.#paste1(this.#own) }
  #own = ''

  /* ---------- presenting: each frame is a slide, in reading order ---------- */
  slides = () => this.objects().filter(o => o.type === 'frame').sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x))
  present(n: number | null) {
    const l = this.slides(); if (n !== null && !l.length) { toasts.show('Add a frame first', { detail: 'When you present, each frame is a slide.' }); return }
    this.stopEdit(); this.sel = []; this.follow = null; if (n === null) { this.slide = null; this.pick('select'); this.stage.wake(); return }
    if (this.slide === null) this.pick('laser'); this.slide = Math.max(0, Math.min(l.length - 1, n)); this.frameSlide()
  }
  frameSlide() { if (this.slide === null) return; const f = this.slides()[this.slide]; if (f) this.travel(this.stage.fitTo(f, this.stage.w < 640 ? 12 : 48, 4)); else this.slide = null }

  duplicate() { if (this.sel.length && this.s.canEdit) this.#place(this.#carry(), 24, 24) }
  #free = () => !typing() && !document.querySelector('dialog[open]')
  #copy(e: ClipboardEvent) { if (!this.#free() || !this.sel.length || String(getSelection())) return false; const l = this.#carry(); e.clipboardData!.setData('application/x-mirro', (this.#own = JSON.stringify(l))); e.clipboardData!.setData('application/x-mirro-board', this.s.id); e.clipboardData!.setData('text/plain', l.map(wordsOf).filter(Boolean).join('\n')); e.preventDefault(); this.#clip = 0; return true }
  #paste = (e: ClipboardEvent) => {
    if (!this.#free() || !this.s.canEdit || !this.s.ready) return
    const cells = e.clipboardData!.types.includes('application/x-mirro') ? null : fromSheet(e.clipboardData!.getData('text/plain')); if (cells) { e.preventDefault(); this.sheet(cells, this.#at ?? undefined); return } // before pictures: a spreadsheet sends one of those too
    const files = [...e.clipboardData!.files]; if (files.some(f => f.type.startsWith('image/'))) { e.preventDefault(); void this.pictures(files, this.#at ?? this.middle()); return }
    const raw = e.clipboardData!.getData('application/x-mirro'), from = e.clipboardData!.getData('application/x-mirro-board'), text = e.clipboardData!.getData('text/plain'); if (!raw && !text.trim()) return
    e.preventDefault()
    if (raw) { this.#paste1(raw, from); return }
    if (text.startsWith('{') && /"excalidraw/.test(text.slice(0, 300))) { void this.excalidraw(text, this.#at ?? this.middle()); return }
    if (/^(```|graph|flowchart|---|%%)/i.test(text.trim())) { const f = fromMermaid(text); if (f) { void this.diagram(f, this.#at ?? undefined); return } }
    if (/^https?:\/\/\S+$/i.test(text.trim()) && this.embed(text, this.#at ?? undefined)) return
    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean), at = this.#at ?? this.middle(); lines.length > 10 ? (this.many = { lines: lines.slice(0, 1000), at }) : this.notes(lines, at)
  }
  #paste1(raw: string, from = '') {
    try { const l = (JSON.parse(raw) as BoardObject[]).filter(valid), b = this.box(l) ?? boundsOf(l); if (from && from !== this.s.id) for (const src of new Set(l.map(o => o.src).filter(Boolean))) void blob(`/boards/${from}/files/${src}`).then(this.upload).then(() => { this.#pics.drop(src!); this.stage.redraw() }, () => {}); if (l.length && b) { const at = this.#at, k = 24 * ++this.#clip, here = overlaps(b, this.stage.view()); this.#place(l, here ? k : (at ?? this.middle())[0] - b.x - b.w / 2, here ? k : (at ?? this.middle())[1] - b.y - b.h / 2) } } catch { /* not ours */ }
  }

  /* ---------- keys ---------- */
  #key = (e: KeyboardEvent) => {
    if (e.defaultPrevented || !this.#free() || !this.s.ready) return
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, edit = this.s.canEdit, one = this.sel.length === 1 ? this.sel[0] : null, inUi = (document.activeElement as HTMLElement)?.closest?.('.chrome'), go = (f: () => unknown) => { e.preventDefault(); f() }
    if (this.slide !== null) {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) return go(() => this.present(this.slide! + 1)); if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) return go(() => this.present(this.slide! - 1))
      if (e.key === 'Escape') return go(() => this.present(null)); if (!mod && k !== 'e' && k !== 'l') return
    }
    if (mod) {
      if (e.altKey && k === 'c') return go(() => this.copyStyle()); if (e.altKey && k === 'v') return go(() => this.pasteStyle())
      if (e.key.startsWith('Arrow') && one && edit) return go(() => this.grow(one, ({ ArrowLeft: 'w', ArrowRight: 'e', ArrowUp: 'n', ArrowDown: 's' } as const)[e.key as 'ArrowLeft']))
      if (k === 'z') return go(() => (e.shiftKey ? this.s.redo() : this.s.undo())); if (k === 'y') return go(() => this.s.redo())
      if (k === 'd') return go(() => this.duplicate()); if (k === 'a') return go(() => edit && this.selectAll()); if (k === 'g') return go(() => edit && (e.altKey ? this.frameUp() : e.shiftKey ? this.ungroup() : this.group()))
      if (k === '=' || k === '+') return go(() => this.zoom(1.25)); if (k === '-') return go(() => this.zoom(0.8)); if (k === '0') return go(() => this.zoomTo(1)); return
    }
    if (e.key === ' ') { if (inUi) return; return go(() => { this.#space = true; this.#look() }) }
    if (e.key === 'Escape') { if (this.#drag) { this.#drag.cancel?.(); this.#drag = null; this.#clear(); this.dragging = false } else if (this.comment) this.comment = null; else if (this.tool !== 'select') this.pick('select'); else if (this.follow) this.follow = null; else if (this.#entered && this.sel.length) { this.#entered = null; this.sel = this.kin(this.sel) } else { this.sel = []; this.#el.focus({ preventScroll: true }) } this.#look(); return }
    if (e.shiftKey && (e.code === 'Digit1' || k === '1' || k === '!')) return go(() => this.fitAll()); if (e.shiftKey && (e.code === 'Digit2' || k === '@')) return go(() => this.fitSel())
    if (inUi && (e.key === 'Enter' || e.key.startsWith('Arrow'))) return
    if (e.key.startsWith('Arrow')) { const n = e.shiftKey ? 64 : 8, d = ({ ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] } as any)[e.key]; return go(() => (this.sel.length && edit ? this.nudge(d[0], d[1]) : this.stage.pan(d[0] * 5, d[1] * 5))) }
    if (e.key === 'Enter' && one && edit) return go(() => this.begin(one)); if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel.length) return go(() => this.remove())
    if (e.altKey) return
    if (e.key === '/' && this.s.synced) return go(() => { this.spot = this.#at ? this.#atScreen : [this.stage.w / 2, this.stage.h / 2]; this.say('') })
    if (k === 'l') return go(() => this.pick('laser')); if (k === 'e') return go(() => this.pick('stamp'))
    if (k === 'm' && this.s.role !== 'viewer') return go(() => this.pick('comment')); if (k === 'h' && !(e.shiftKey && edit && this.sel.length)) return go(() => this.pick('hand'))
    if (!edit) return
    if (e.shiftKey && this.sel.length && (k === 'h' || k === 'v')) return go(() => this.flip(k === 'h' ? 'x' : 'y'))
    if (k === 'n') return go(() => { const v = this.stage.view(), p = this.#at; this.note(p && p[0] > v.x && p[0] < v.x + v.w && p[1] > v.y && p[1] < v.y + v.h ? p : this.middle(), 'key') })
    if (k === 'i') return go(() => this.pickFile(this.#at ?? undefined)); if (k === 'p' && e.shiftKey) return go(() => this.pick('marker')); if (k === 't' && e.shiftKey) return go(() => this.pick('table')); if (k === 'w') return go(() => this.pick('embed'))
    const t = ({ v: 'select', p: 'pen', x: 'eraser', d: 'diamond', r: 'rect', o: 'ellipse', t: 'text', c: 'connector', f: 'frame' } as Record<string, Tool>)[k]; if (t) return go(() => this.pick(t))
    if (this.sel.length && (k === '.' || k === ',')) return go(() => this.rotate(k === '.' ? 15 : -15))
    if (k === ']') return go(() => this.stack(true)); if (k === '[') return go(() => this.stack(false))
  }

  pinAt(o: BoardObject) { const e = extent(o, this.stage.get); return { x: e.x + e.w, y: e.y } }

  /* ---------- everything above the objects ---------- */
  #live(c: CanvasRenderingContext2D) {
    const st = this.stage, z = st.cam.z, px = 1 / z, now = performance.now(), seen = st.view(); let busy = false
    const P = st.pal, rim = (o: Box, colour: string, w = 2, pad = 0, dash: number[] = []) => { c.strokeStyle = colour; c.lineWidth = w * px; c.setLineDash(dash.map(d => d * px)); roundBox(c, { x: o.x - pad * px, y: o.y - pad * px, w: o.w + 2 * pad * px, h: o.h + 2 * pad * px }, 2 * px); c.stroke(); c.setLineDash([]) }
    const outline = (o: BoardObject, colour: string, w = 2, pad = 0, dash: number[] = []) => (o.type === 'connector' ? line(c, connectorPoints(o, st.get), colour, (w + 1) * px, dash.map(d => d * px)) : (c.save(), tilt(c, o), rim(o, colour, w, pad, dash), c.restore()))
    const tag = (text: string, x: number, y: number, bg: string, up = false) => { c.font = `600 ${11.5 * px}px ${SANS}`; const w = c.measureText(text).width + 12 * px, h = 19 * px, t = up ? y - h : y; c.fillStyle = bg; c.beginPath(); c.roundRect(x, t, w, h, 4 * px); c.fill(); c.fillStyle = inkOn(bg, P.ink); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(text, x + 6 * px, t + 13.5 * px); return w }
    if (!this.#opened) { for (const [x, y, w, h, k] of this.s.details?.layout ?? []) { if (k === -2) continue; c.fillStyle = k === -1 ? P.white : P.mist; c.fillRect(x, y, w, h); if (k === -1) { c.strokeStyle = P.line; c.lineWidth = px; c.strokeRect(x, y, w, h) } } return false }
    for (const j of this.s.jobs) if (['queued', 'running', 'applying'].includes(j.status)) { for (const i of j.object_ids) { const o = st.get(i); if (o && overlaps(o, seen)) outline(o, P.cobalt, 1.5, 4, [5, 4]) } if (j.at && !j.object_ids.length) rim({ x: j.at.x - 240, y: j.at.y - 150, w: 480, h: 300 }, P['cobalt-mid'], 1.5, 0, [6, 5]) }
    if (this.place) { rim(this.place, P.cobalt, 1.5, 0, [6, 5]); c.fillStyle = P.slate; c.font = `400 ${14 * px}px ${SANS}`; c.textAlign = 'center'; c.fillText('The diagram will be placed here', this.place.x + this.place.w / 2, this.place.y + this.place.h / 2) }
    for (const [i, f] of this.#flash) { const o = st.get(i); if (!o || f.until < now) { this.#flash.delete(i); continue } outline(o, f.colour, 3, 4) }
    if (this.s.phase !== 'live' && z > 0.25) for (const i of this.s.waiting.ids) { const o = st.get(i); if (!o || o.type === 'connector' || !overlaps(o, seen)) continue; const [x, y] = leaning(o, [o.x + o.w - 11, o.y + 11]); c.fillStyle = '#fff'; c.strokeStyle = P['canary-ink']; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 6.5, 0, 7); c.fill(); c.stroke(); c.beginPath(); c.moveTo(x, y - 3.5); c.lineTo(x, y); c.lineTo(x + 2.5, y + 1.5); c.stroke() }
    if (this.s.synced) for (const p of this.s.people) { const col = person(p.colour); if (p.editing) { const o = st.get(p.editing); if (o && overlaps(extent(o, st.get), seen)) { const cell = this.#cellBox(o, p.cell); if (cell) { c.save(); tilt(c, o); rim(cell, col, 2); c.restore() } else outline(o, col, 2); tag(`${first(p.name)} is typing`, extent(o, st.get).x, extent(o, st.get).y - 4 * px, col, true) } } else for (const i of p.selection ?? []) { const o = st.get(i); if (o && overlaps(extent(o, st.get), seen)) outline(o, col, 1, 2) } }

    const list = this.picked(), b = this.box(list)
    for (const o of list) if (list.length < 200 || overlaps(extent(o, st.get), seen)) outline(o, P.cobalt, list.length > 1 ? 1.5 : 2)
    const at = !this.dragging && this.s.canEdit ? this.active : null, cell = at && this.#cellBox(st.get(at.id)!, cellKey(at.r, at.c)); if (cell && !this.editing) { c.save(); tilt(c, st.get(at.id)!); c.globalAlpha = 0.1; c.fillStyle = P.cobalt; c.fillRect(cell.x, cell.y, cell.w, cell.h); c.globalAlpha = 1; rim(cell, P.cobalt, 1.5); c.restore() }
    if (b && !this.editing && this.s.canEdit && !this.#marquee) {
      if (list.length > 1) rim(b, P.cobalt, 1)
      const knob = (x: number, y: number) => { c.fillStyle = P.white; c.strokeStyle = P.cobalt; c.lineWidth = 1.5 * px; c.fillRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px); c.strokeRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px) }, ring = ([x, y]: Pt) => { c.fillStyle = P.white; c.strokeStyle = P.cobalt; c.lineWidth = 1.5 * px; c.beginPath(); c.arc(x, y, 4.5 * px, 0, 7); c.fill(); c.stroke() }
      if (list.length === 1 && list[0].type === 'connector') { const pts = connectorPoints(list[0], st.get); ring(pts[0]); ring(pts[pts.length - 1]) }
      else if (!list.some(o => o.style?.locked) && !this.dragging) {
        const solo = list.length === 1 ? list[0] : null, h: Box = solo ?? b; c.save(); if (solo) tilt(c, solo)
        for (const [hx, hy] of this.#corners(list)) if (h.w * z > 40 || (hx && hy)) knob(h.x + ((hx + 1) / 2) * h.w, h.y + ((hy + 1) / 2) * h.h)
        if (solo?.type === 'table') for (const s of ['e', 's'] as const) { const [x, y] = this.#dot(h, s), a = 4 * px; c.fillStyle = P.white; c.strokeStyle = P.cobalt; c.lineWidth = 1.5 * px; c.beginPath(); c.arc(x, y, 8 * px, 0, 7); c.fill(); c.moveTo(x - a, y); c.lineTo(x + a, y); c.moveTo(x, y - a); c.lineTo(x, y + a); c.stroke() }
        else if (solo && joins(solo) && solo.type !== 'text' && h.w * z > 40) for (const s of SIDES) ring(this.#dot(h, s))
        if (list.some(shape) && !list.some(o => o.type === 'frame')) { const [x, y] = this.#knob(h); c.translate(x, y); if (solo) c.rotate((-turnOf(solo) * Math.PI) / 180); c.scale(px, px); c.fillStyle = P.white; c.strokeStyle = P.cobalt; c.lineWidth = 1.5; c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fill(); c.stroke(); c.scale(0.55, 0.55); c.translate(-12, -12); c.lineWidth = 2.8; c.lineCap = c.lineJoin = 'round'; c.stroke(glyphPaths('turn')[0]) }
        c.restore()
      }
    }
    if (this.#target) { const o = st.get(this.#target.id); if (o) { outline(o, P.cobalt, 1.5); for (const s of SIDES) { const [x, y] = anchor(o, s); c.fillStyle = this.#target.side === s ? P.cobalt : P.white; c.strokeStyle = P.cobalt; c.lineWidth = 1.5 * px; c.beginPath(); c.arc(x, y, 5 * px, 0, 7); c.fill(); c.stroke() } } }
    if (this.#wire) line(c, connectorPoints(this.#wire as BoardObject, st.get), P.cobalt, 2 * px, [3 * px, 4 * px])
    for (const r of [this.#marquee, this.#ghost]) if (r) { c.save(); c.globalAlpha = 0.09; c.fillStyle = P.cobalt; c.fillRect(r.x, r.y, r.w, r.h); c.restore(); rim(r, P.cobalt, 1.5, 0, r === this.#ghost ? [3, 3] : []) }
    c.strokeStyle = P.cobalt; c.lineWidth = px; c.setLineDash([4 * px, 3 * px]); for (const g of this.#guides) { c.beginPath(); g.x !== undefined ? (c.moveTo(g.x, g.a - 12 * px), c.lineTo(g.x, g.b + 12 * px)) : (c.moveTo(g.a - 12 * px, g.y!), c.lineTo(g.b + 12 * px, g.y!)); c.stroke() } c.setLineDash([])
    if (this.#label && this.dragging) { c.font = `600 ${11.5 * px}px ${SANS}`; const w = c.measureText(this.#label.text).width + 12 * px; tag(this.#label.text, this.#label.x - w / 2, this.#label.y + 9 * px, P.cobalt) }
    // the note that a click would leave
    if (this.mode === 'sticky' && this.#at && !this.#drag && this.#el.matches(':hover')) { const [w, h] = SIZE.sticky; c.save(); c.globalAlpha = 0.45; c.fillStyle = P[this.fill] ?? P.canary; c.fillRect(this.#at[0] - w / 2, this.#at[1] - h / 2, w, h); c.restore() }
    const stroke = (pts: Pt[], colour: string, size: number, marker: boolean) => { c.save(); c.fillStyle = P[colour] ?? P.ink; if (marker) c.globalAlpha = 0.4; c.fill(new Path2D(inkPath(pts, size, marker, false))); c.restore() }
    for (const i of this.#inks.values()) stroke(i.pts, i.c, (i.m ? MARKER : PEN)[i.w - 1], i.m)
    const ink = this.#ink; if (ink) {
      if (ink.shape) { const { kind, box: g } = ink.shape; if (kind === 'line') line(c, [[g.x, g.y], [g.x + g.w, g.y + g.h]], P[ink.colour], 2.5); else st.draw(c, { id: 'draft', type: kind === 'ellipse' ? 'ellipse' : 'rect', ...g, text: '', fill: 'none', style: { stroke: ink.colour, width: this.kit.width, ...(kind === 'diamond' || kind === 'triangle' ? { shape: kind } : {}) } } as BoardObject) }
      else stroke(ink.pts, ink.colour, ink.size, ink.marker)
    }
    if (this.slide !== null) { const f = this.slides()[this.slide]; if (f) { c.save(); c.globalAlpha = 0.94; c.fillStyle = P.canvas; c.beginPath(); c.rect(seen.x, seen.y, seen.w, seen.h); c.rect(f.x, f.y, f.w, f.h); c.fill('evenodd'); c.restore() } }
    for (const [i, l] of this.#beams) { while (l.length && now - l[0].t > 900) l.shift(); if (!l.length) { this.#beams.delete(i); continue } busy = true; const pts = l.map(q => [q.x, q.y, Math.min(1, 1.4 * (1 - (now - q.t) / 900))] as [number, number, number]); c.save(); c.shadowColor = P.red; c.shadowBlur = 10 * st.dpr; c.fillStyle = P.red; c.fill(new Path2D(beamPath(pts, 9 * px))); c.shadowBlur = 0; c.fillStyle = '#fff'; c.fill(new Path2D(beamPath(pts, 3 * px))); c.restore() }
    this.#pops = this.#pops.filter(p => now - p.t < 1500); for (const p of this.#pops) { busy = true; const t = (now - p.t) / 1500, n = calm() ? 1 : 6; for (let i = 0; i < n; i++) { const s = n === 1 ? 0 : t, turn = i * 2.4; c.save(); c.globalAlpha = Math.min(1, (1 - t) * 2); c.translate(p.x + Math.sin(turn + s * 5) * (14 + i * 6) * px * (0.3 + s), p.y - (1 - (1 - s) ** 2) * (60 + i * 17) * px); c.rotate(Math.sin(turn + s * 6) * 0.3); c.font = `${(20 + (i % 3) * 7) * px}px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(p.e, 0, 0); c.restore() } }
    if (this.s.synced) for (const k of this.#cur.values()) {
      if (this.#chase(k, now)) busy = true
      const col = person(k.p.colour), light = k.p.colour === 'canary', tool = String(k.p.tool ?? 'select'), g = Object.hasOwn(GLYPHS, tool) ? GLYPHS[tool] : undefined, emoji = !g && STAMPS.includes(tool), said = typeof k.p.chat === 'string' ? k.p.chat.slice(0, 120) : '', name = first(k.p.name), age = now - k.t, off = k.p.cursor?.off ? 0.45 : 1
      c.save(); c.globalAlpha = off; c.translate(k.sx, k.sy); c.scale(px, px)
      // the tool they are holding, with its working end exactly where they point
      const rimmed = light ? FIXED.ink : '#fff', [body, more] = glyphPaths(g ? tool : 'select'), at = (g ?? GLYPHS.select).at; c.lineJoin = c.lineCap = 'round'; c.shadowColor = 'rgba(23,26,33,.3)'; c.shadowBlur = 5 * st.dpr; c.shadowOffsetY = 1.5 * st.dpr
      if (emoji) { c.font = `26px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(tool, 0, 0); c.shadowColor = 'transparent' }
      else { c.save(); c.translate(-at[0], -at[1]); c.strokeStyle = rimmed; c.lineWidth = g?.line ? 6 : 3.6; c.stroke(body); c.shadowColor = 'transparent'; if (g?.line) { c.strokeStyle = col; c.lineWidth = 2.8; c.stroke(body) } else { c.fillStyle = col; c.fill(body) } if (more && tool === 'laser') { c.strokeStyle = rimmed; c.lineWidth = 4.5; c.stroke(more); c.strokeStyle = col; c.lineWidth = 2; c.stroke(more) } else if (more) { c.strokeStyle = rimmed; c.lineWidth = 1.5; c.stroke(more) } c.restore() }
      // names stay beside a few people; in a crowd they fade four seconds after the last movement
      const a = this.#cur.size <= 8 || said ? 1 : Math.min(1, Math.max(0, (4300 - age) / 300))
      if (a > 0) {
        c.globalAlpha = a * off; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; const [tx, ty] = tagAt(emoji ? null : (g ?? GLYPHS.select).at), text = light ? FIXED.ink : '#fff'
        c.font = `600 12px ${SANS}`; const nw = c.measureText(name).width; c.font = `500 14px ${SANS}`; const lines = said ? wrapped(said, t => c.measureText(t).width, 220) : [], w = Math.max(nw, ...lines.map(t => c.measureText(t).width)) + (said ? 24 : 16), h = said ? 24 + lines.length * 19 : 22
        c.fillStyle = col; c.beginPath(); c.roundRect(tx, ty, w, h, said ? [4, 14, 14, 14] : [3, 11, 11, 11]); c.fill(); c.fillStyle = text; if (said) c.globalAlpha *= 0.8; c.font = `600 ${said ? 11 : 12}px ${SANS}`; c.fillText(name, tx + (said ? 12 : 8), ty + (said ? 16 : 15.2)); if (said) { c.globalAlpha = off; c.font = `500 14px ${SANS}`; lines.forEach((t, i) => c.fillText(t, tx + 12, ty + 34 + i * 19)) }
        if (a < 1 || this.#cur.size > 8) { if (age > 4000) busy = true; else { clearTimeout(this.#fade); this.#fade = setTimeout(() => st.wake(), 4010 - age) } }
      }
      c.restore()
    }
    return busy
  }
  #fade: any
}
/** The arrows of a resize handle, turned with its object. */
const resizer = (hx: number, hy: number, lean = 0) => ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][(((Math.round(((Math.atan2(hy, hx) * 180) / Math.PI + lean) / 45) % 4) + 4) % 4)]
const boxOf = ({ x, y, w, h }: Box): Box => ({ x, y, w, h })
/** People keep their own colour whatever the board looks like. */
const person = (c: string) => FIXED[c] ?? FIXED.slate
/** Below and to the right of the tool, wherever its working end is. */
const tagAt = (at: [number, number] | null): Pt => (at ? [Math.min(16, 25 - at[0]), Math.max(8, 25 - at[1])] : [12, 14])
function wrapped(t: string, w: (s: string) => number, most: number) { const out: string[] = []; let l = ''; for (const c of t.split(/(?<=\s)/)) { if (l && w(l + c) > most) { out.push(l); l = '' } l += c; while (w(l) > most) { let n = l.length - 1; while (n > 1 && w(l.slice(0, n)) > most) n--; out.push(l.slice(0, n)); l = l.slice(n) } } return [...out, l].slice(0, 5) }
/** Letters are shortcuts only when nobody is typing. */
export const typing = () => { const a = document.activeElement as HTMLElement | null; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) }
export const describe = (o: BoardObject, b: Board) => { const kind = { sticky: 'Sticky note', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', connector: 'Connector', frame: 'Frame', draw: 'Drawing', image: 'Picture', table: 'Table', embed: 'Web page', audio: 'Voice note' }[o.type], f = o.frame && b.stage.get(o.frame)?.text, end = (e?: End) => (e && b.stage.get(e.id)?.text) || 'a point'; return o.type === 'connector' ? `${kind} from ${end(o.from)} to ${end(o.to)}${o.text ? ', ' + o.text : ''}` : `${kind}, ${o.type === 'table' ? `${gridOf(o).rows.length} rows, ${gridOf(o).cols.length} columns: ${wordsOf(o).replace(/\s+/g, ' ').trim().slice(0, 200) || 'empty'}` : o.type === 'embed' ? o.text || siteOf(o.style!.link!).name : o.text || 'empty'}${f ? `, in ${f}` : ''}` }
export { plural, objectsOf }
