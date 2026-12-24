import { flushSync } from 'svelte'
import { SIZE, anchor, boundsOf, centre, connectorPoints, extent, freeSpot, inside, lowZ, nextZ, objectsOf, overlaps, removal, topZ, valid, type Box, type ObjectJson, type Patch, type Pt } from '@mirro/board'
import { LIMITS, PALETTE as P, newId, type BoardObject, type End, type ObjectType, type Style } from '@mirro/contracts'
import { calm, first, localKey, plural, toasts, who } from '../lib/app.svelte.ts'
import type { Peer, Session } from '../sync/session.svelte.ts'
import { SANS, Stage, box as roundBox, labelOf, line, measure, wheel, type Camera } from './stage.ts'

export type Tool = 'select' | 'hand' | 'zoom' | 'sticky' | 'rect' | 'ellipse' | 'text' | 'connector' | 'frame' | 'comment' | 'voice'
type Drag = { move(e: PointerEvent, p: Pt): void; up(e: PointerEvent, p: Pt): void; cancel?(): void; cursor?: string }
type Guide = { x?: number; y?: number; a: number; b: number }
const SNAP = 6, SIDES = ['n', 'e', 's', 'w'] as const, HANDLES: Pt[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const shape = (o?: BoardObject | null) => !!o && o.type !== 'connector' && o.type !== 'frame'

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
  comment = $state.raw<{ object_id: string | null; x: number; y: number } | null>(null)
  dragging = $state(false)
  many = $state.raw<{ lines: string[]; at: Pt } | null>(null)
  merged = $state.raw<{ sent: number; received: number; lost: { id: string; object: BoardObject }[] } | null>(null)
  hover = $state.raw<BoardObject | null>(null)
  cursor = $state('')
  /** Where a diagram that is being described would go. */
  place = $state.raw<Box | null>(null)
  openThread: (id: string) => void = () => {}

  #el!: HTMLElement; #keep = false; #opened = false; #offs: (() => void)[] = []; #drag: Drag | null = null; #space = false; #at: Pt | null = null; #atScreen: Pt = [0, 0]
  #touch = new Map<number, Pt>(); #pinch: { d: number; z: number } | null = null; #press: any
  #marquee: Box | null = null; #guides: Guide[] = []; #label: { text: string; x: number; y: number } | null = null; #ghost: Box | null = null; #wire: ObjectJson | null = null; #target: { id: string; side?: string } | null = null
  #flash = new Map<string, { until: number; colour: string }>(); #cur = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; f: number; p: Peer }>(); #glide = new Map<string, { fx: number; fy: number; t: number; ms: number }>()
  #fresh: { id: string; by: 'key' | 'click' } | null = null; #sent = 0; #nudge: any; #cam: any; #last = { cursor: 0, view: 0 }; #move: { to: Camera; from: Camera; t: number } | null = null; #clip = 0

  constructor(s: Session) {
    this.s = s; s.onObjects = this.#changed
    s.onReport = (r, got) => { this.merged = r; this.flash(got, 3000, P['cobalt-mid']) }
    s.onKept = ids => this.flash(ids, 4000)
  }
  get me() { return who.me!.user.id }
  /** Without the right to edit there are two tools: move the view, and zoom. */
  get mode(): Tool { return this.s.canEdit || this.tool === 'comment' || this.tool === 'zoom' ? this.tool : 'hand' }
  objects = () => [...this.stage.objs.values()]
  picked = (): BoardObject[] => this.sel.map(i => this.stage.get(i)!).filter(Boolean)

  attach(el: HTMLElement, base: HTMLCanvasElement, live: HTMLCanvasElement) {
    this.#el = el; const st = (this.stage = new Stage(base, live)); st.drawLive = c => this.#live(c)
    st.onCamera = () => { this.view = { ...st.cam, w: st.w, h: st.h }; clearTimeout(this.#cam); this.#cam = setTimeout(() => localStorage.setItem('mirro:cam:' + localKey(this.me, this.s.id), JSON.stringify(st.cam)), 400); this.#shareView(); if (this.#at) this.#shareCursor((this.#at = st.toWorld(...this.#atScreen))) }
    const on = (t: EventTarget, n: string, f: (e: any) => void, o?: AddEventListenerOptions) => { t.addEventListener(n, f, o); this.#offs.push(() => t.removeEventListener(n, f, o)) }
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(), before = st.w; st.resize(r.width, r.height); if (!before) this.#home() }); ro.observe(el); this.#offs.push(() => ro.disconnect())
    this.#offs.push(wheel(el, () => st, () => { this.follow = null; this.#move = null }))
    // a press would move focus to the canvas after a text box has just opened under it
    on(el, 'mousedown', e => { if (e.target !== el && e.target !== live && e.target !== base) return; e.preventDefault(); if (!this.editing && !this.comment) el.focus({ preventScroll: true }) })
    on(el, 'pointerdown', this.#down); on(el, 'pointermove', this.#moveTo); on(el, 'pointerup', this.#up); on(el, 'pointercancel', this.#cancel)
    on(el, 'pointerleave', () => { this.#at = null; this.hover = null; if (!this.#drag) this.#shareCursor(null) }); on(document, 'visibilitychange', () => { if (document.hidden) this.#shareCursor(null) }); on(el, 'dblclick', this.#double); on(el, 'contextmenu', e => { if (this.#touch.size) e.preventDefault() })
    on(window, 'keydown', this.#key); on(window, 'keyup', e => { if (e.key === ' ') { this.#space = false; this.#look() } }); on(window, 'blur', () => { this.#space = false })
    on(window, 'copy', e => this.#copy(e)); on(window, 'cut', e => { if (this.#copy(e)) this.remove() }); on(window, 'paste', this.#paste)
    this.#offs.push($effect.root(() => { $effect(() => { this.#peers(this.s.people) }); $effect(() => { void [this.s.jobs, this.s.waiting, this.s.phase, this.sel, this.editing, this.place]; st.wake() }); $effect(() => { this.s.share('selection', this.sel.slice(0, 50)) }); $effect(() => { this.s.share('editing', this.editing) }) }))
    if (this.s.ready) this.#open()
    return () => { this.stopEdit(); this.#offs.forEach(f => f()); clearTimeout(this.#cam) }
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
      else if (!how.local && was && was.type !== 'connector' && (was.x !== ok.x || was.y !== ok.y) && !this.stage.held.has(id) && !calm() && !document.hidden) { this.#glide.set(id, { fx: was.x, fy: was.y, t: now, ms: how.run ? 240 : 80 }); glide.push([id, { x: was.x, y: was.y }]) }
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
      for (const [id, g] of this.#glide) { const o = this.stage.objs.get(id), t = Math.min(1, (now - g.t) / g.ms), k = 1 - (1 - t) ** 3; if (!o || t >= 1) { this.#glide.delete(id); if (!this.stage.held.has(id)) out.push([id, null]) } else out.push([id, { x: g.fx + (o.x - g.fx) * k, y: g.fy + (o.y - g.fy) * k }]) }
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
  zoom(k: number) { this.follow = null; const z = this.stage.cam.z * k; this.travel(this.#about(z)) }
  zoomTo(z: number) { this.travel(this.#about(z)) }
  #about(z: number): Camera { const { cam, w, h } = this.stage; z = Math.min(4, Math.max(0.05, z)); return { z, x: cam.x + w / 2 / cam.z - w / 2 / z, y: cam.y + h / 2 / cam.z - h / 2 / z } }
  /** Brings objects into view and outlines them for a moment. */
  reveal(ids: string[], ms = 2000) { const l = ids.map(i => this.stage.get(i)!).filter(Boolean), b = this.box(l); if (!b) return false; this.follow = null; if (!inside(b, this.stage.view())) this.travel(this.stage.fitTo(b, 120, Math.max(this.stage.cam.z, 0.8))); if (ms) this.flash(ids, ms); return true }
  flash(ids: string[], ms: number, colour = P.cobalt) { for (const i of ids) this.#flash.set(i, { until: performance.now() + ms, colour }); this.stage?.wake(); setTimeout(() => this.stage?.wake(), ms + 20) }
  box(list: BoardObject[]): Box | null { return boundsOf(list.map(o => extent(o, this.stage.get))) }
  /** The nearest empty space to the middle of the view. */
  roomFor(w: number, h: number) { const [x, y] = this.middle(); return freeSpot({ x: Math.round(x - w / 2), y: Math.round(y - h / 2), w, h }, this.objects().filter(o => o.type !== 'connector')) }
  middle(): Pt { return centre(this.stage.view()) }

  /* ---------- others ---------- */
  #peers(list: Peer[]) {
    const now = performance.now(), here = new Set(list.map(p => p.client))
    for (const id of this.#cur.keys()) if (!here.has(id)) this.#cur.delete(id)
    for (const p of list) {
      const c = this.#cur.get(p.client); if (!p.cursor) { this.#cur.delete(p.client); continue }
      const { x, y } = p.cursor
      if (!c) this.#cur.set(p.client, { x, y, sx: x, sy: y, t: now, f: now, p })
      else { if (c.x !== x || c.y !== y || (c.p.cursor?.off && !p.cursor.off)) Object.assign(c, { x, y, t: now }); c.p = p }
    }
    const f = this.follow && list.find(p => p.id === this.follow); if (f && f.view) { const { x, y, z } = f.view; this.travel({ z, x: x - this.stage.w / 2 / z, y: y - this.stage.h / 2 / z }) } else if (this.follow && !f) this.follow = null
    this.stage.wake()
  }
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
  #shareCursor(p: Pt | null) {
    if (!p && !this.#mine) return
    this.#mine = p ? { x: Math.round(p[0]), y: Math.round(p[1]) } : { x: this.#mine!.x, y: this.#mine!.y, off: true }
    const send = () => { this.#cursorLate = undefined; this.#last.cursor = performance.now(); this.s.share('cursor', this.#mine) }, wait = 50 - (performance.now() - this.#last.cursor)
    if (wait <= 0) { clearTimeout(this.#cursorLate); send() } else this.#cursorLate ??= setTimeout(send, wait)
  }
  #mine: Peer['cursor'] = null; #cursorLate: any

  /* ---------- the pointer ---------- */
  #pt(e: { clientX: number; clientY: number }): Pt { const r = this.#el.getBoundingClientRect(); this.#atScreen = [e.clientX - r.left, e.clientY - r.top]; return this.stage.toWorld(...this.#atScreen) }
  #look() { const m = this.mode; this.cursor = this.#drag?.cursor ?? (this.#space || m === 'hand' ? 'grab' : m === 'zoom' ? 'zoom-in' : m === 'select' ? '' : m === 'text' ? 'text' : 'crosshair') }
  pick(t: Tool, keep = false) { this.stopEdit(); this.tool = t; this.#keep = keep; if (t !== 'select') this.sel = []; if (t !== 'comment') this.comment = null; this.#look() }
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
    this.stopEdit(); this.dragging = false
    if (e.button === 1 || this.#space || m === 'hand') this.#drag = this.#panning(e)
    else if (m === 'zoom') { this.stage.zoomAt(...this.#atScreen, this.stage.cam.z * (e.altKey ? 0.5 : 2)); return }
    else if (m === 'select') this.#drag = this.#select(e, p, touch)
    else if (m === 'connector') this.#drag = this.#wiring(p)
    else if (m === 'comment') { const o = this.stage.hit(...p); this.comment = o ? { object_id: o.id, ...this.pinAt(o) } : { object_id: null, x: p[0], y: p[1] }; this.#used() }
    else if (m === 'sticky') { e.preventDefault(); this.note(p, 'click'); this.#used() }
    else if (m === 'text') { e.preventDefault(); this.begin(this.s.create({ type: 'text', x: Math.round(p[0]), y: Math.round(p[1] - 16), w: 240, h: 32, ...this.#in(p) }), 'click'); this.#used() }
    else if (m !== 'voice') this.#drag = this.#drawing(m as ObjectType, p)
    this.#look()
  }
  #moveTo = (e: PointerEvent) => {
    if (this.#touch.has(e.pointerId)) {
      this.#touch.set(e.pointerId, [e.clientX, e.clientY])
      if (this.#pinch && this.#touch.size === 2) { const [a, b] = [...this.#touch.values()], r = this.#el.getBoundingClientRect(), mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top; this.follow = null; if (this.#mid) this.stage.pan(this.#mid[0] - mx, this.#mid[1] - my); this.#mid = [mx, my]; this.stage.zoomAt(mx, my, (this.#pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / this.#pinch.d); return }
    }
    const p = this.#pt(e); this.#at = p; this.#shareCursor(p)
    if (this.#drag) { this.#drag.move(e, p); this.stage.wake(); return }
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
  #clear() { this.#marquee = this.#ghost = this.#wire = this.#label = this.#target = null; this.#guides = []; this.stage.wake() }
  #double = (e: MouseEvent) => {
    if (!this.s.canEdit || this.mode !== 'select' || (e.target !== this.#el && !(e.target instanceof HTMLCanvasElement))) return
    const p = this.#pt(e), o = this.stage.hit(...p); o ? this.begin(o.id) : this.note(p, 'click')
  }

  #panning(e: PointerEvent): Drag {
    let x = e.clientX, y = e.clientY, far = false; const o = this.stage.hit(...this.#pt(e)); this.follow = null
    return { cursor: 'grabbing', move: v => { if (!far && Math.hypot(v.clientX - x, v.clientY - y) < 4) return; far = true; this.stage.pan(x - v.clientX, y - v.clientY); x = v.clientX; y = v.clientY }, up: () => { if (!far && o?.style?.link && !this.s.canEdit) open(o.style.link, '_blank', 'noopener,noreferrer') } }
  }
  #select(e: PointerEvent, p: Pt, touch: boolean): Drag | null {
    const h = this.#handle(p, touch ? 18 : 0); if (h) return h.start(p)
    const o = this.stage.hit(...p), add = e.shiftKey || e.ctrlKey || e.metaKey
    if (touch && !(o && this.sel.includes(o.id))) { // one finger pans, a long press or a tap selects
      const pan = this.#panning(e), x = e.clientX, y = e.clientY; let far = false
      this.#press = setTimeout(() => { if (!far && o) { navigator.vibrate?.(8); this.sel = [...new Set([...this.sel, o.id])]; this.#drag = this.#moving(p, o.id, false) } }, 420)
      return { move: (v, q) => { if (Math.hypot(v.clientX - x, v.clientY - y) > 8) { far = true; clearTimeout(this.#press) } pan.move(v, q) }, up: () => { if (!far) this.sel = o ? [o.id] : [] } }
    }
    if (!o) {
      const had = add ? this.sel : []; this.sel = had
      return { move: (_, q) => { const b = (this.#marquee = { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(q[0] - p[0]), h: Math.abs(q[1] - p[1]) }); this.dragging = true; const inBox = this.stage.within(b).filter(o => (o.type === 'frame' ? inside(o, b) && !o.style?.locked : o.type === 'connector' ? inside(extent(o, this.stage.get), b) : overlaps(o, b))).map(o => o.id); this.sel = [...new Set([...had, ...inBox])] }, up: () => {} }
    }
    if (add) { this.sel = this.sel.includes(o.id) ? this.sel.filter(i => i !== o.id) : [...this.sel, o.id]; return null }
    const was = this.sel.includes(o.id); if (!was) this.sel = [o.id]
    return this.#moving(p, o.id, was)
  }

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
      up: () => { if (!far) { if (was && this.sel.length > 1) this.sel = [id]; return } write(true); this.#settle([...from.keys()]); this.s.commit(); this.#release(from.keys()) },
      cancel: () => { if (!far) return; at = [0, 0]; write(); this.s.commit(); this.#release(from.keys()) },
    }
  }
  #release(ids: Iterable<string>) { const l = [...ids]; this.stage.hold([]); this.stage.shift(l.map(i => [i, null])) }
  /** Dropping an object in a frame puts it there. */
  #settle(ids: string[]) { const moved = new Set(ids), patch: Patch = {}; for (const id of ids) { const o = this.s.object(id); if (!shape(o) || (o!.frame && moved.has(o!.frame))) continue; const f = this.frameAt(centre(o!), moved)?.id ?? null; if (f !== (o!.frame ?? null)) patch[id] = { frame: f } } this.s.step({ patch }) }
  frameAt([x, y]: Pt, not?: Set<string>) { return this.stage.within({ x, y, w: 0, h: 0 }).filter(o => o.type === 'frame' && !not?.has(o.id) && x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h).sort((a, b) => a.w * a.h - b.w * b.h)[0] }
  #in(p: Pt) { const f = this.frameAt(p); return f ? { frame: f.id } : {} }

  /* ---------- snapping ---------- */
  lines(not: Set<string>) { const xs: [number, Box][] = [], ys: [number, Box][] = []; for (const o of this.stage.within(this.stage.view()).slice(0, 500)) if (o.type !== 'connector' && !not.has(o.id)) for (const k of [0, 0.5, 1]) { xs.push([o.x + o.w * k, o]); ys.push([o.y + o.h * k, o]) } return { xs, ys } }
  #snap(b: Box, l: ReturnType<Board['lines']>, kx: number[], ky: number[]): Pt {
    const m = SNAP / this.stage.cam.z, near = (list: [number, Box][], at: number[]) => { let best = m, d = 0, hit: [number, Box] | null = null; for (const [v, o] of list) for (const a of at) if (Math.abs(v - a) < best) { best = Math.abs(v - a); d = v - a; hit = [v, o] } return { d, hit } }
    const x = near(l.xs, kx.map(k => b.x + b.w * k)), y = near(l.ys, ky.map(k => b.y + b.h * k))
    if (x.hit) this.#guides.push({ x: x.hit[0], a: Math.min(b.y, x.hit[1].y), b: Math.max(b.y + b.h, x.hit[1].y + x.hit[1].h) }); if (y.hit) this.#guides.push({ y: y.hit[0], a: Math.min(b.x, y.hit[1].x), b: Math.max(b.x + b.w, y.hit[1].x + y.hit[1].w) })
    return [x.d, y.d]
  }

  /* ---------- handles ---------- */
  #handle(p: Pt, more = 0): { cursor: string; start: (p: Pt) => Drag } | null {
    const list = this.picked(), z = this.stage.cam.z, r = (7 + more) / z, near = (x: number, y: number, k = r) => Math.abs(p[0] - x) <= k && Math.abs(p[1] - y) <= k
    if (!list.length || this.editing || !this.s.canEdit) return null
    if (list.length === 1 && list[0].type === 'connector') { const pts = connectorPoints(list[0], this.stage.get); for (const [end, q] of [['from', pts[0]], ['to', pts[pts.length - 1]]] as const) if (near(...q, r * 1.3)) return { cursor: 'crosshair', start: () => this.#rewire(list[0], end) }; return null }
    if (list.some(o => o.style?.locked)) return null
    const b = this.box(list)!
    if (list.length === 1 && shape(list[0]) && list[0].type !== 'text') for (const s of SIDES) { const q = this.#dot(b, s); if (near(...q, r)) return { cursor: 'crosshair', start: () => this.#wiring(q, { id: list[0].id, side: 'auto' }) } }
    for (const [hx, hy] of HANDLES) { if (list.length === 1 && list[0].type === 'text' && hy) continue; if (near(b.x + ((hx + 1) / 2) * b.w, b.y + ((hy + 1) / 2) * b.h)) return { cursor: !hx ? 'ns-resize' : !hy ? 'ew-resize' : hx === hy ? 'nwse-resize' : 'nesw-resize', start: q => this.#sizing(list, b, hx, hy, q) } }
    return null
  }
  #dot(b: Box, s: (typeof SIDES)[number]): Pt { const g = 20 / this.stage.cam.z; return anchor({ x: b.x - g, y: b.y - g, w: b.w + 2 * g, h: b.h + 2 * g }, s) }
  #sizing(list: BoardObject[], b: Box, hx: number, hy: number, p: Pt): Drag {
    const movable = list.filter(o => !(o.type === 'connector' && o.from && o.to)), ids = movable.map(o => o.id), solid = movable.filter(o => o.type !== 'connector'), minX = Math.max(...solid.map(o => 24 / o.w), 0.01), minY = Math.max(...solid.map(o => 24 / o.h), 0.01), lines = this.lines(new Set(ids)); let now: Patch = {}, far = false
    return {
      cursor: !hx ? 'ns-resize' : !hy ? 'ew-resize' : hx === hy ? 'nwse-resize' : 'nesw-resize',
      move: (e, q) => {
        let dx = q[0] - p[0], dy = q[1] - p[1]; if (!far) { if (Math.hypot(dx, dy) * this.stage.cam.z < 2) return; far = true; this.dragging = true; this.stage.hold(ids) }
        this.#guides = []; const raw = (): Box => ({ x: hx < 0 ? b.x + dx : b.x, y: hy < 0 ? b.y + dy : b.y, w: b.w + hx * dx, h: b.h + hy * dy })
        if (!e.altKey && !e.shiftKey) { const s = this.#snap(raw(), lines, hx ? [(hx + 1) / 2] : [], hy ? [(hy + 1) / 2] : []); dx += s[0]; dy += s[1] }
        let kx = Math.max(minX, (b.w + hx * dx) / b.w), ky = Math.max(minY, (b.h + hy * dy) / b.h); if (e.shiftKey && hx && hy) kx = ky = Math.max(kx, ky, minX, minY)
        const ox = hx < 0 ? b.x + b.w * (1 - kx) : b.x, oy = hy < 0 ? b.y + b.h * (1 - ky) : b.y; now = {}
        for (const o of movable) { const n: any = { x: ox + (o.x - b.x) * kx, y: oy + (o.y - b.y) * ky, w: o.w * kx, h: o.h * ky }; if (o.type === 'text') n.h = labelOf({ ...o, ...n }).height; now[o.id] = n }
        this.#label = { text: `${Math.round(b.w * kx)} x ${Math.round(b.h * ky)}`, x: ox + (b.w * kx) / 2, y: oy + b.h * ky }
        this.stage.shift(Object.entries(now)); if (performance.now() - this.#sent > 50) { this.#sent = performance.now(); this.s.step({ patch: now }) }
      },
      up: () => { if (!far) return; for (const id in now) { const n = now[id], o = { ...this.stage.objs.get(id)!, ...n }; for (const k in n) n[k] = Math.round(n[k]); if (o.type === 'sticky') n.h = Math.max(n.h, labelOf(o as BoardObject).height) } this.s.step({ patch: now }); this.s.commit(); this.#release(ids) },
      cancel: () => { if (!far) return; this.s.step({ patch: Object.fromEntries(movable.map(o => [o.id, { x: o.x, y: o.y, w: o.w, h: o.h }])) }); this.s.commit(); this.#release(ids) },
    }
  }

  /* ---------- connectors ---------- */
  /** The shape under the pointer, and which of its four anchors is meant. In the middle the best side is picked, and keeps being picked as shapes move. */
  #aim(p: Pt, not?: string): { id: string; side?: string } | null {
    const m = 14 / this.stage.cam.z, o = this.stage.within({ x: p[0] - m, y: p[1] - m, w: 2 * m, h: 2 * m }).filter(o => shape(o) && o.id !== not && p[0] > o.x - m && p[0] < o.x + o.w + m && p[1] > o.y - m && p[1] < o.y + o.h + m).pop(); if (!o) return null
    const side = SIDES.find(s => { const [x, y] = anchor(o, s); return Math.hypot(x - p[0], y - p[1]) < m }); return { id: o.id, side: side ?? 'auto' }
  }
  #wiring(p: Pt, given?: End): Drag {
    const from = given ?? (this.#aim(p) as End | null), free = from ? (centre(this.stage.get(from.id)!) as Pt) : p; let to: Pt = p
    const wire = (q: Pt): ObjectJson => { const t = this.#aim(q, from?.id) as End | null; this.#target = t; return { type: 'connector', x: free[0], y: free[1], w: q[0] - free[0], h: q[1] - free[1], ...(from ? { from } : {}), ...(t ? { to: t } : {}), style: { arrow: 'end', route: 'elbow' } } }
    return {
      cursor: 'crosshair', move: (_, q) => { to = q; this.#wire = wire(q); this.dragging = true },
      up: () => { const w = wire(to); if (Math.hypot(to[0] - p[0], to[1] - p[1]) * this.stage.cam.z < 8) { if (this.tool === 'connector' && !given) toasts.show('Drag from one shape to another', { ms: 3000 }); return } const id = this.s.create({ ...w, x: Math.round(w.x!), y: Math.round(w.y!), w: Math.round(w.w!), h: Math.round(w.h!) }); this.s.commit(); this.sel = [id]; this.#used() },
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

  /* ---------- making things ---------- */
  #drawing(type: ObjectType, p: Pt): Drag {
    const [dw, dh] = SIZE[type]; let b: Box | null = null; const lines = this.lines(new Set())
    return {
      cursor: 'crosshair',
      move: (e, q) => { this.#guides = []; let [x, y] = q; if (!e.altKey) { const s = this.#snap({ x, y, w: 0, h: 0 }, lines, [0], [0]); x += s[0]; y += s[1] } let w = x - p[0], h = y - p[1]; if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = m * Math.sign(w || 1); h = m * Math.sign(h || 1) } b = { x: Math.min(p[0], p[0] + w), y: Math.min(p[1], p[1] + h), w: Math.abs(w), h: Math.abs(h) }; this.#ghost = b; this.dragging = true; this.#label = { text: `${Math.round(b.w)} x ${Math.round(b.h)}`, x: b.x + b.w / 2, y: b.y + b.h } },
      up: () => {
        const at = b && b.w > 16 && b.h > 16 ? b : { x: p[0] - dw / 2, y: p[1] - dh / 2, w: dw, h: dh }, box = { x: Math.round(at.x), y: Math.round(at.y), w: Math.round(at.w), h: Math.round(at.h) }
        const id = this.s.create({ type, ...box, ...(type === 'frame' ? { text: 'Frame' } : this.#in(centre(box))) })
        if (type === 'frame') this.s.step({ patch: Object.fromEntries(this.stage.within(box).filter(o => shape(o) && inside(o, box)).map(o => [o.id, { frame: id }])) })
        this.s.commit(); this.sel = [id]; this.#used(); this.begin(id) // a new shape takes its text at once
      },
    }
  }
  setFill(f: string) { this.fill = f; localStorage.setItem('mirro:fill', f); const l = this.picked().filter(o => o.type !== 'connector' && o.type !== 'text'); if (l.length) this.s.edit({ patch: Object.fromEntries(l.map(o => [o.id, { fill: f }])) }) }
  note(p: Pt, by: 'key' | 'click', text = '') { const [w, h] = SIZE.sticky; this.begin(this.s.create({ type: 'sticky', x: Math.round(p[0] - w / 2), y: Math.round(p[1] - h / 2), w, h, text, fill: this.fill, ...this.#in(p) }), by) }
  /** Tab: the next note goes beside this one, on a new row at the edge of its frame. */
  next(id: string) {
    const o = this.stage.get(id); this.stopEdit(); if (!o) return
    const g = 20, f = o.frame ? this.stage.get(o.frame) : undefined, left = f ? Math.min(...[...this.stage.objs.values()].filter(x => x.frame === f.id && x.type === 'sticky').map(x => x.x), o.x) : o.x, b = { x: o.x + o.w + g, y: o.y, w: SIZE.sticky[0], h: SIZE.sticky[1] }
    for (let i = 0; i < 200; i++) { if (f && b.x + b.w > f.x + f.w) { b.x = left; b.y += Math.max(o.h, b.h) + g } if (!this.stage.within(b).some(x => shape(x) && overlaps(x, b))) break; b.x += b.w + g }
    if (f && b.y + b.h + g > f.y + f.h) this.s.step({ patch: { [f.id]: { h: Math.round(b.y + b.h + g - f.y) } } })
    const n = this.s.create({ type: 'sticky', ...b, x: Math.round(b.x), y: Math.round(b.y), fill: o.type === 'sticky' ? o.fill : this.fill, ...(f ? { frame: f.id } : {}) }); this.begin(n, 'click'); if (!inside(b, this.stage.view())) this.travel({ z: this.stage.cam.z, x: b.x + b.w / 2 - this.stage.w / 2 / this.stage.cam.z, y: b.y + b.h / 2 - this.stage.h / 2 / this.stage.cam.z })
  }
  /** Lines of text become notes, in rows. */
  notes(lines: string[], at: Pt = this.middle()) {
    const n = lines.length, cols = Math.min(n, n <= 4 ? 4 : Math.ceil(Math.sqrt(n * 1.6))), [w, h] = SIZE.sticky, rows = Math.ceil(n / cols), W = cols * (w + 20) - 20, H = rows * (h + 20) - 20
    const spot = freeSpot({ x: Math.round(at[0] - W / 2), y: Math.round(at[1] - H / 2), w: W, h: H }, this.objects().filter(o => o.type !== 'connector')), create: Record<string, ObjectJson> = {}
    lines.forEach((t, i) => { const o: any = { type: 'sticky', x: spot.x + (i % cols) * (w + 20), y: spot.y + Math.floor(i / cols) * (h + 20), w, h, text: t.slice(0, LIMITS.text), fill: this.fill }; create[newId('o')] = o })
    this.s.edit({ create }); this.sel = Object.keys(create); this.reveal(this.sel, 0)
  }
  #spoken: string[] = []
  /** Spoken phrases go in a row of four, then the next row. */
  spoken(text: string, restart = false) {
    if (restart) this.#spoken = []
    const start = this.#spoken.length ? this.stage.get(this.#spoken[0]) : undefined, i = this.#spoken.length, [w, h] = SIZE.sticky, m = this.middle(), base = start ?? freeSpot({ x: Math.round(m[0] - 2 * (w + 20)), y: Math.round(m[1] - h / 2), w: 4 * (w + 20), h }, this.objects().filter(o => o.type !== 'connector'))
    const x = base.x + (i % 4) * (w + 20), y = base.y + Math.floor(i / 4) * (h + 20), id = this.s.create({ type: 'sticky', x, y, w, h, text, fill: this.fill, ...this.#in([x + w / 2, y + h / 2]) }); this.s.commit(); this.#spoken.push(id)
  }

  /* ---------- typing ---------- */
  #from: { text: string; h: number } | null = null
  begin(id: string, by?: 'key' | 'click') {
    if (!this.s.canEdit) return
    if (this.editing && this.editing !== id) this.stopEdit()
    const o = this.s.object(id); if (!o) return
    this.#fresh = by ? { id, by } : null; this.#from = { text: o.text, h: o.h }; this.sel = [id]; this.editing = this.stage.editing = id; this.stage.touch(id)
    flushSync() // the text box takes the very next key; without this the first letters would pick tools
  }
  type(id: string, text: string) { const o = this.s.object(id); if (!o) return; const patch: any = { text: text.slice(0, LIMITS.text) }, n = { ...o, text: patch.text }; if (o.type === 'sticky' || o.type === 'text') { const h = labelOf(n).height; if (o.type === 'text' ? h !== o.h : h > o.h) patch.h = Math.ceil(h) } this.s.write({ patch: { [id]: patch } }) }
  stopEdit(discard = false) {
    const id = this.editing, was = this.#from, fresh = this.#fresh?.id === id; if (!id || !was) return
    this.editing = this.stage.editing = null; this.#from = null; this.#fresh = null; const o = this.s.object(id)
    if (o && fresh && !o.text.trim() && (o.type === 'text' || discard)) { this.s.step({ remove: [id] }); this.s.dropGesture(); this.sel = []; return }
    if (o) { this.s.record({ by: this.me, created: [], patched: [{ id, k: 'text', before: was.text, after: o.text }, { id, k: 'h', before: was.h, after: o.h }].filter(p => p.before !== p.after), removed: {} }); this.stage.touch(id) }
    this.s.commit()
  }

  /* ---------- actions on the selection ---------- */
  remove(ids = this.sel) { if (!ids.length || !this.s.canEdit) return; const on = ids.filter(i => !this.stage.get(i)?.style?.locked); this.s.edit(removal(this.stage.objs.values(), this.stage.get, on)); this.sel = [] }
  restyle(style: Partial<Style>) { this.s.edit({ patch: Object.fromEntries(this.picked().map(o => { const n: any = { ...o.style, ...style }; for (const k in n) if (n[k] == null) delete n[k]; const patch: any = { style: n }; if (o.type === 'text') patch.h = Math.ceil(labelOf({ ...o, style: n }).height); return [o.id, patch] })) }) }
  #shift(moves: Map<string, Pt>) { const patch: Patch = {}; for (const [id, [dx, dy]] of moves) for (const o of this.#along([id])) if (!patch[o.id]) patch[o.id] = { x: Math.round(o.x + dx), y: Math.round(o.y + dy) }; return patch }
  align(how: 'left' | 'middle' | 'top' | 'row' | 'column') {
    const l = this.picked().filter(o => o.type !== 'connector' && !o.style?.locked), b = boundsOf(l), m = new Map<string, Pt>(); if (!b || l.length < 2) return
    if (how === 'row' || how === 'column') { const k = how === 'row' ? 'x' : 'y', s = how === 'row' ? 'w' : 'h', a = [...l].sort((p, q) => p[k] - q[k]), gap = (b[s] - a.reduce((n, o) => n + o[s], 0)) / (a.length - 1); let at = b[k]; for (const o of a) { m.set(o.id, how === 'row' ? [at - o.x, 0] : [0, at - o.y]); at += o[s] + gap } }
    else for (const o of l) m.set(o.id, how === 'left' ? [b.x - o.x, 0] : how === 'top' ? [0, b.y - o.y] : [b.x + b.w / 2 - o.x - o.w / 2, 0])
    this.s.edit({ patch: this.#shift(m) })
  }
  group() { const l = this.picked().filter(shape), b = boundsOf(l); if (!b) return; const id = this.s.create({ type: 'frame', x: Math.round(b.x - 24), y: Math.round(b.y - 24), w: Math.round(b.w + 48), h: Math.round(b.h + 48), text: 'Group' }); this.s.step({ patch: Object.fromEntries(l.map(o => [o.id, { frame: id }])) }); this.s.commit(); this.sel = [id]; this.begin(id) }
  stack(front: boolean) { const l = this.picked(); if (!l.length) return; const patch: Patch = {}; if (front) { let z = topZ(this.s.doc); for (const o of l.sort((a, b) => (a.z < b.z ? -1 : 1))) patch[o.id] = { z: (z = nextZ(z)) } } else { let all: { z: string }[] = this.objects(); for (const o of l.sort((a, b) => (a.z > b.z ? -1 : 1))) { const z = lowZ(all); patch[o.id] = { z }; all = [{ z }] } } this.s.edit({ patch }) }
  nudge(dx: number, dy: number) { if (!this.sel.length) return; this.s.step({ patch: this.#shift(new Map(this.sel.map(i => [i, [dx, dy] as Pt]))) }); clearTimeout(this.#nudge); this.#nudge = setTimeout(() => { this.#settle(this.#along(this.sel).map(o => o.id)); this.s.commit() }, 400) }
  selectAll() { this.sel = this.objects().filter(o => !o.style?.locked).map(o => o.id) }

  /* ---------- copies ---------- */
  #carry() { const ids = new Set(this.#along(this.sel).map(o => o.id)); for (const i of this.sel) ids.add(i); for (const o of this.stage.objs.values()) if (o.type === 'connector' && o.from && o.to && ids.has(o.from.id) && ids.has(o.to.id)) ids.add(o.id); return [...ids].map(i => this.s.object(i)!).filter(Boolean).sort((a, b) => (a.z < b.z ? -1 : 1)) }
  #place(list: BoardObject[], dx: number, dy: number) {
    const id = new Map(list.map(o => [o.id, newId('o')])), create: Record<string, ObjectJson> = {}, end = (e?: End) => (e && id.has(e.id) ? { ...e, id: id.get(e.id)! } : undefined)
    for (const o of list) { const { id: old, by, at, created_by, z, ...rest } = o, pts = o.type === 'connector' ? connectorPoints(o, i => list.find(x => x.id === i) ?? this.stage.get(i)) : null; create[id.get(old)!] = { ...rest, ...(pts ? { x: pts[0][0], y: pts[0][1], w: pts[pts.length - 1][0] - pts[0][0], h: pts[pts.length - 1][1] - pts[0][1] } : {}), x: Math.round((pts ? pts[0][0] : o.x) + dx), y: Math.round((pts ? pts[0][1] : o.y) + dy), from: end(o.from), to: end(o.to), frame: o.frame ? id.get(o.frame) ?? (this.stage.objs.has(o.frame) ? o.frame : undefined) : undefined } }
    this.s.edit({ create }); this.sel = Object.keys(create).filter(i => !create[i].frame || !create[create[i].frame!]); return create
  }
  duplicate() { if (this.sel.length && this.s.canEdit) this.#place(this.#carry(), 24, 24) }
  #free = () => !typing() && !document.querySelector('dialog[open]')
  #copy(e: ClipboardEvent) { if (!this.#free() || !this.sel.length || String(getSelection())) return false; const l = this.#carry(); e.clipboardData!.setData('application/x-mirro', JSON.stringify(l)); e.clipboardData!.setData('text/plain', l.map(o => o.text).filter(Boolean).join('\n')); e.preventDefault(); this.#clip = 0; return true }
  #paste = (e: ClipboardEvent) => {
    if (!this.#free() || !this.s.canEdit || !this.s.ready) return
    const raw = e.clipboardData!.getData('application/x-mirro'), text = e.clipboardData!.getData('text/plain'); if (!raw && !text.trim()) return
    e.preventDefault()
    if (raw) { try { const l = (JSON.parse(raw) as BoardObject[]).filter(valid), b = this.box(l) ?? boundsOf(l); if (l.length && b) { const at = this.#at, k = 24 * ++this.#clip, here = overlaps(b, this.stage.view()); this.#place(l, here ? k : (at ?? this.middle())[0] - b.x - b.w / 2, here ? k : (at ?? this.middle())[1] - b.y - b.h / 2) } } catch { /* not ours */ } return }
    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean), at = this.#at ?? this.middle(); lines.length > 10 ? (this.many = { lines: lines.slice(0, 1000), at }) : this.notes(lines, at)
  }

  /* ---------- keys ---------- */
  #key = (e: KeyboardEvent) => {
    if (e.defaultPrevented || !this.#free() || !this.s.ready) return
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, edit = this.s.canEdit, one = this.sel.length === 1 ? this.sel[0] : null, inUi = (document.activeElement as HTMLElement)?.closest?.('.chrome'), go = (f: () => unknown) => { e.preventDefault(); f() }
    if (mod) {
      if (k === 'z') return go(() => (e.shiftKey ? this.s.redo() : this.s.undo())); if (k === 'y') return go(() => this.s.redo())
      if (k === 'd') return go(() => this.duplicate()); if (k === 'a') return go(() => edit && this.selectAll()); if (k === 'g') return go(() => edit && this.group())
      if (k === '=' || k === '+') return go(() => this.zoom(1.25)); if (k === '-') return go(() => this.zoom(0.8)); if (k === '0') return go(() => this.zoomTo(1)); return
    }
    if (e.key === ' ') { if (inUi) return; return go(() => { this.#space = true; this.#look() }) }
    if (e.key === 'Escape') { if (this.#drag) { this.#drag.cancel?.(); this.#drag = null; this.#clear(); this.dragging = false } else if (this.comment) this.comment = null; else if (this.tool !== 'select') this.pick('select'); else if (this.follow) this.follow = null; else { this.sel = []; this.#el.focus({ preventScroll: true }) } this.#look(); return }
    if (e.shiftKey && (e.code === 'Digit1' || k === '1' || k === '!')) return go(() => this.fitAll()); if (e.shiftKey && (e.code === 'Digit2' || k === '@')) return go(() => this.fitSel())
    if (inUi && (e.key === 'Enter' || e.key.startsWith('Arrow'))) return
    if (e.key.startsWith('Arrow')) { const n = e.shiftKey ? 64 : 8, d = ({ ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] } as any)[e.key]; return go(() => (this.sel.length && edit ? this.nudge(d[0], d[1]) : this.stage.pan(d[0] * 5, d[1] * 5))) }
    if (e.key === 'Enter' && one && edit) return go(() => this.begin(one)); if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel.length) return go(() => this.remove())
    if (e.altKey) return
    if (k === 'm' && this.s.role !== 'viewer') return go(() => this.pick('comment')); if (k === 'h') return go(() => this.pick('hand'))
    if (!edit) return
    if (k === 'n') return go(() => { const v = this.stage.view(), p = this.#at; this.note(p && p[0] > v.x && p[0] < v.x + v.w && p[1] > v.y && p[1] < v.y + v.h ? p : this.middle(), 'key') })
    const t = ({ v: 'select', r: 'rect', o: 'ellipse', t: 'text', c: 'connector', f: 'frame' } as Record<string, Tool>)[k]; if (t) return go(() => this.pick(t))
    if (k === ']') return go(() => this.stack(true)); if (k === '[') return go(() => this.stack(false))
  }

  pinAt(o: BoardObject) { const e = extent(o, this.stage.get); return { x: e.x + e.w, y: e.y } }

  /* ---------- everything above the objects ---------- */
  #live(c: CanvasRenderingContext2D) {
    const st = this.stage, z = st.cam.z, px = 1 / z, now = performance.now(), seen = st.view(); let busy = false
    const rim = (o: Box, colour: string, w = 2, pad = 0, dash: number[] = []) => { c.strokeStyle = colour; c.lineWidth = w * px; c.setLineDash(dash.map(d => d * px)); roundBox(c, { x: o.x - pad * px, y: o.y - pad * px, w: o.w + 2 * pad * px, h: o.h + 2 * pad * px }, 2 * px); c.stroke(); c.setLineDash([]) }
    const outline = (o: BoardObject, colour: string, w = 2, pad = 0, dash: number[] = []) => (o.type === 'connector' ? line(c, connectorPoints(o, st.get), colour, (w + 1) * px, dash.map(d => d * px)) : rim(o, colour, w, pad, dash))
    const tag = (text: string, x: number, y: number, bg: string, up = false) => { c.font = `600 ${11.5 * px}px ${SANS}`; const w = measure(text, 11.5, true) * px + 12 * px, h = 19 * px, t = up ? y - h : y; c.fillStyle = bg; c.beginPath(); c.roundRect(x, t, w, h, 4 * px); c.fill(); c.fillStyle = bg === P.canary ? P.ink : '#fff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(text, x + 6 * px, t + 13.5 * px); return w }
    if (!this.#opened) { for (const [x, y, w, h, k] of this.s.details?.layout ?? []) { if (k === -2) continue; c.fillStyle = k === -1 ? '#fff' : P.mist; c.fillRect(x, y, w, h); if (k === -1) { c.strokeStyle = P.line; c.lineWidth = px; c.strokeRect(x, y, w, h) } } return false }
    for (const j of this.s.jobs) if (['queued', 'running', 'applying'].includes(j.status)) { for (const i of j.object_ids) { const o = st.get(i); if (o && overlaps(o, seen)) outline(o, P.cobalt, 1.5, 4, [5, 4]) } if (j.at && !j.object_ids.length) rim({ x: j.at.x - 240, y: j.at.y - 150, w: 480, h: 300 }, P['cobalt-mid'], 1.5, 0, [6, 5]) }
    if (this.place) { rim(this.place, P.cobalt, 1.5, 0, [6, 5]); c.fillStyle = P.slate; c.font = `400 ${14 * px}px ${SANS}`; c.textAlign = 'center'; c.fillText('The diagram will be placed here', this.place.x + this.place.w / 2, this.place.y + this.place.h / 2) }
    for (const [i, f] of this.#flash) { const o = st.get(i); if (!o || f.until < now) { this.#flash.delete(i); continue } outline(o, f.colour, 3, 4) }
    if (this.s.phase !== 'live' && z > 0.25) for (const i of this.s.waiting.ids) { const o = st.get(i); if (!o || o.type === 'connector' || !overlaps(o, seen)) continue; const x = o.x + o.w - 11, y = o.y + 11; c.fillStyle = '#fff'; c.strokeStyle = P['canary-ink']; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 6.5, 0, 7); c.fill(); c.stroke(); c.beginPath(); c.moveTo(x, y - 3.5); c.lineTo(x, y); c.lineTo(x + 2.5, y + 1.5); c.stroke() }
    if (this.s.synced) for (const p of this.s.people) { const col = P[p.colour] ?? P.slate; if (p.editing) { const o = st.get(p.editing); if (o && overlaps(extent(o, st.get), seen)) { outline(o, col, 2); tag(`${first(p.name)} is typing`, extent(o, st.get).x, extent(o, st.get).y - 4 * px, col, true) } } else for (const i of p.selection ?? []) { const o = st.get(i); if (o && overlaps(extent(o, st.get), seen)) outline(o, col, 1, 2) } }

    const list = this.picked(), b = this.box(list)
    for (const o of list) if (list.length < 200 || overlaps(o, seen)) outline(o, P.cobalt, list.length > 1 ? 1.5 : 2)
    if (b && !this.editing && this.s.canEdit && !this.#marquee) {
      if (list.length > 1) rim(b, P.cobalt, 1)
      const knob = (x: number, y: number) => { c.fillStyle = '#fff'; c.strokeStyle = P.cobalt; c.lineWidth = 1.5 * px; c.fillRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px); c.strokeRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px) }, ring = ([x, y]: Pt) => { c.fillStyle = '#fff'; c.strokeStyle = P.cobalt; c.lineWidth = 1.5 * px; c.beginPath(); c.arc(x, y, 4.5 * px, 0, 7); c.fill(); c.stroke() }
      if (list.length === 1 && list[0].type === 'connector') { const pts = connectorPoints(list[0], st.get); ring(pts[0]); ring(pts[pts.length - 1]) }
      else if (!list.some(o => o.style?.locked) && !this.dragging) { for (const [hx, hy] of HANDLES) if (!(list.length === 1 && list[0].type === 'text' && hy) && (b.w * z > 40 || (hx && hy))) knob(b.x + ((hx + 1) / 2) * b.w, b.y + ((hy + 1) / 2) * b.h); if (list.length === 1 && shape(list[0]) && list[0].type !== 'text' && b.w * z > 40) for (const s of SIDES) ring(this.#dot(b, s)) }
    }
    if (this.#target) { const o = st.get(this.#target.id); if (o) { rim(o, P.cobalt, 1.5); for (const s of SIDES) { const [x, y] = anchor(o, s); c.fillStyle = this.#target.side === s ? P.cobalt : '#fff'; c.strokeStyle = P.cobalt; c.lineWidth = 1.5 * px; c.beginPath(); c.arc(x, y, 5 * px, 0, 7); c.fill(); c.stroke() } } }
    if (this.#wire) line(c, connectorPoints(this.#wire as BoardObject, st.get), P.cobalt, 2 * px, [3 * px, 4 * px])
    for (const r of [this.#marquee, this.#ghost]) if (r) { c.fillStyle = 'rgba(35,72,214,.07)'; c.fillRect(r.x, r.y, r.w, r.h); rim(r, P.cobalt, 1.5, 0, r === this.#ghost ? [3, 3] : []) }
    c.strokeStyle = P.cobalt; c.lineWidth = px; c.setLineDash([4 * px, 3 * px]); for (const g of this.#guides) { c.beginPath(); g.x !== undefined ? (c.moveTo(g.x, g.a - 12 * px), c.lineTo(g.x, g.b + 12 * px)) : (c.moveTo(g.a - 12 * px, g.y!), c.lineTo(g.b + 12 * px, g.y!)); c.stroke() } c.setLineDash([])
    if (this.#label && this.dragging) { const w = measure(this.#label.text, 11.5, true) * px + 12 * px; tag(this.#label.text, this.#label.x - w / 2, this.#label.y + 9 * px, P.cobalt) }
    if (this.s.synced) for (const k of this.#cur.values()) {
      if (this.#chase(k, now)) busy = true
      const col = P[k.p.colour] ?? P.slate, light = k.p.colour === 'canary', name = first(k.p.name), age = now - k.t, off = k.p.cursor?.off ? 0.45 : 1
      c.save(); c.globalAlpha = off; c.translate(k.sx, k.sy); c.scale(px, px)
      c.fillStyle = col; c.strokeStyle = light ? P.ink : '#fff'; c.lineWidth = 2; c.lineJoin = 'round'; c.shadowColor = 'rgba(23,26,33,.28)'; c.shadowBlur = 5 * st.dpr; c.shadowOffsetY = 1.5 * st.dpr
      c.beginPath(); c.moveTo(0, 0); c.lineTo(5.8, 19.5); c.lineTo(9.6, 11.4); c.lineTo(17.8, 8.2); c.closePath(); c.fill(); c.shadowColor = 'transparent'; c.stroke()
      // names stay beside a few people; in a crowd they fade four seconds after the last movement
      const a = this.#cur.size <= 8 ? 1 : Math.min(1, Math.max(0, (4300 - age) / 300))
      if (a > 0) {
        c.globalAlpha = a * off; c.font = `600 12px ${SANS}`; c.fillStyle = col; c.beginPath(); c.roundRect(13, 18, measure(name, 12, true) + 16, 22, [3, 11, 11, 11]); c.fill()
        c.fillStyle = light ? P.ink : '#fff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(name, 21, 33.2)
        if (a < 1 || this.#cur.size > 8) { if (age > 4000) busy = true; else { clearTimeout(this.#fade); this.#fade = setTimeout(() => st.wake(), 4010 - age) } }
      }
      c.restore()
    }
    return busy
  }
  #fade: any
}
/** Letters are shortcuts only when nobody is typing. */
export const typing = () => { const a = document.activeElement as HTMLElement | null; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) }
export const describe = (o: BoardObject, b: Board) => { const kind = { sticky: 'Sticky note', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', connector: 'Connector', frame: 'Frame' }[o.type], f = o.frame && b.stage.get(o.frame)?.text, end = (e?: End) => (e && b.stage.get(e.id)?.text) || 'a point'; return o.type === 'connector' ? `${kind} from ${end(o.from)} to ${end(o.to)}${o.text ? ', ' + o.text : ''}` : `${kind}, ${o.text || 'empty'}${f ? `, in ${f}` : ''}` }
export { plural, objectsOf }
