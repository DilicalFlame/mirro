import RBush from 'rbush'
import { HAND, RIM, STRIP, arrowHead, byZ, cardOf, cellKey, centre, connectorPoints, distanceToLine, edgeOf, extent, fit, gridOf, headed, inkPath, inkPoints, insideOutline, lineWidth, middle, outline, rough, shapePath, shorten, soundOf, strokeOf, turnOf, upright, type Box, type Label, type Pt } from '@mirro/board'
import { PLAIN, inkOn, paletteOf, type BoardObject, type Look } from '@mirro/contracts'

/* The document is the truth. This is a cache shaped for drawing: plain objects, a spatial index, and two canvases. */
export type Camera = { x: number; y: number; z: number }
type Item = { minX: number; minY: number; maxX: number; maxY: number; id: string }
export const ZMIN = 0.05, ZMAX = 4, SANS = "'IBM Plex Sans', system-ui, sans-serif"

/* ---------- text is measured once per word ---------- */
const pen = document.createElement('canvas').getContext('2d')!, widths = [new Map<string, number>(), new Map<string, number>()]
/** The typeface of the board's notes: neat, or by hand. */
export let face = SANS
let gaps: number[] = []
export function measure(text: string, size: number, bold = false) {
  const b = bold ? 1 : 0, m = widths[b]; let w = 0, n = 0; if (!gaps[b]) { pen.font = `${bold ? 600 : 400} 100px ${face}`; gaps[b] = pen.measureText('a a').width - pen.measureText('aa').width }
  for (const word of text.split(' ')) { let k = m.get(word); if (k === undefined) { pen.font = `${bold ? 600 : 400} 100px ${face}`; k = pen.measureText(word).width; if (m.size > 50_000) m.clear(); m.set(word, k) } w += k; n++ }
  return ((w + (n - 1) * gaps[b]) * size) / 100
}
let labels = new WeakMap<BoardObject, Label & { w: number; h: number }>()
export function labelOf(o: BoardObject): Label { const c = labels.get(o); if (c && c.w === o.w && c.h === o.h) return c; const l = { ...fit(o, measure), w: o.w, h: o.h }; labels.set(o, l); return l }
export const fontsChanged = () => { widths.forEach(w => w.clear()); gaps = []; labels = new WeakMap() }

type Paths = { hand: boolean; fill: Path2D; line: Path2D }
const paths = new WeakMap<BoardObject, Paths>()
function pathsOf(o: BoardObject, hand: boolean, make: () => { fill: string; line: string }) { let p = paths.get(o); if (!p || p.hand !== hand) { const m = make(); paths.set(o, (p = { hand, fill: new Path2D(m.fill), line: new Path2D(m.line) })) } return p }

export class Stage {
  look: Look = PLAIN
  pal = paletteOf(PLAIN)
  /** Pictures that have arrived. */
  picture: (src: string) => CanvasImageSource | null = () => null
  /** About to be erased. */
  faint = new Set<string>()
  cam: Camera = { x: 0, y: 0, z: 1 }
  w = 0; h = 0; dpr = 1
  objs = new Map<string, BoardObject>()
  /** Where something is right now on this screen, ahead of the document: a drag, or a result gliding into place. */
  over = new Map<string, Partial<BoardObject>>()
  /** Drawn on the live layer in place of the base one. */
  held = new Set<string>()
  editing: string | null = null
  /** The cell of a table that is open, by its key. */
  cell: string | null = null
  onCamera: () => void = () => {}
  drawLive: (c: CanvasRenderingContext2D) => boolean = () => false
  frames: number[] = []

  #base: HTMLCanvasElement; #live: HTMLCanvasElement; #b: CanvasRenderingContext2D; #l: CanvasRenderingContext2D
  #tree = new RBush<Item>(16); #items = new Map<string, Item>(); #links = new Map<string, Set<string>>()
  #dirty: Box | null = null; #all = true; #drawn: Camera = { x: 0, y: 0, z: 1 }; #raf = 0

  constructor(base: HTMLCanvasElement, live: HTMLCanvasElement) { this.#base = base; this.#live = live; this.#b = base.getContext('2d')!; this.#l = live.getContext('2d')! }
  setLook(look: Look, dark: boolean) { this.look = look; this.pal = paletteOf(look, dark); const f = look.hand ? `${HAND}, ${SANS}` : SANS; if (f !== face) { face = f; fontsChanged() } this.redraw() }
  get = (id: string): BoardObject | undefined => { const o = this.objs.get(id), v = this.over.get(id); return o && v ? ({ ...o, ...v } as BoardObject) : o }

  /* ---------- the scene ---------- */
  #span(o: BoardObject): Item { const e = extent(o, this.get), p = o.type === 'connector' ? 16 + Math.min(140, o.text.length * 4) : 10 + (o.type === 'draw' ? lineWidth(o) / 2 : 0); return { id: o.id, minX: e.x - p, minY: e.y - (o.type === 'frame' ? 32 : p), maxX: e.x + e.w + p, maxY: e.y + e.h + p } }
  #link(o: BoardObject | undefined, on: boolean) { if (o?.type === 'connector') for (const e of [o.from, o.to]) if (e) { let s = this.#links.get(e.id); if (!s) this.#links.set(e.id, (s = new Set())); on ? s.add(o.id) : s.delete(o.id) } }
  linked = (id: string) => this.#links.get(id) ?? []
  #place(id: string) {
    const old = this.#items.get(id), o = this.get(id)
    if (old) { this.#tree.remove(old); this.#items.delete(id); this.#mark(old) }
    if (o) { const i = this.#span(o); this.#items.set(id, i); this.#tree.insert(i); this.#mark(i) }
  }
  reset(list: Iterable<BoardObject>) {
    this.objs.clear(); this.#items.clear(); this.#links.clear(); this.#tree.clear(); this.over.clear(); this.held.clear()
    for (const o of list) { this.objs.set(o.id, o); this.#link(o, true) }
    const all = [...this.objs.values()].map(o => this.#span(o)); for (const i of all) this.#items.set(i.id, i)
    this.#tree.load(all); this.redraw()
  }
  update(changes: Iterable<[string, BoardObject | null]>) {
    const move = new Set<string>()
    for (const [id, o] of changes) { this.#link(this.objs.get(id), false); if (o) { this.objs.set(id, o); this.#link(o, true) } else { this.objs.delete(id); this.over.delete(id); this.held.delete(id) } move.add(id); for (const l of this.linked(id)) move.add(l) }
    for (const id of move) this.#place(id); this.wake()
  }
  /** Moves things on screen only. Connectors joined to them come along. */
  shift(changes: Iterable<[string, Partial<BoardObject> | null]>) {
    const move = new Set<string>()
    for (const [id, v] of changes) { v ? this.over.set(id, v) : this.over.delete(id); move.add(id); for (const l of this.linked(id)) move.add(l) }
    for (const id of move) this.#place(id); this.wake()
  }
  hold(ids: Iterable<string>) { const s = new Set<string>(); for (const id of ids) { s.add(id); for (const l of this.linked(id)) s.add(l) } for (const id of new Set([...this.held, ...s])) { const i = this.#items.get(id); if (i) this.#mark(i) } this.held = s; this.wake() }
  touch(id: string) { const i = this.#items.get(id); if (i) this.#mark(i); this.wake() }
  within(b: Box) { return this.#tree.search({ minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h }).map(i => this.get(i.id)!).filter(Boolean) }
  view(): Box { return { x: this.cam.x, y: this.cam.y, w: this.w / this.cam.z, h: this.h / this.cam.z } }
  bounds(): Box | null { if (!this.#items.size) return null; const d = (this.#tree as any).data; return { x: d.minX, y: d.minY, w: d.maxX - d.minX, h: d.maxY - d.minY } }
  /** Asks the index first, then checks exact geometry from the top object down. */
  hit(x: number, y: number, skip?: Set<string>): BoardObject | null {
    const m = 6 / this.cam.z, list = this.within({ x: x - m, y: y - m, w: 2 * m, h: 2 * m }).filter(o => !skip?.has(o.id)).sort(order).reverse(), at: Pt = [x, y]
    for (const o of list) {
      const [x, y] = upright(o, at)
      if (o.type === 'connector') { if (distanceToLine(connectorPoints(o, this.get), x, y) <= m || (o.text && near(middle(connectorPoints(o, this.get)), x, y, measure(o.text, 13) / 2 + 6, 11))) return o; continue }
      if (o.type === 'frame') { if (onTitle(o, x, y) || (!o.style?.locked && x >= o.x - m && x <= o.x + o.w + m && y >= o.y - m && y <= o.y + o.h + m)) return o; continue }
      if (o.type === 'draw') { if (distanceToLine(inkPoints(o), x, y) <= Math.max(m, lineWidth(o) / 2)) return o; continue }
      if (x < o.x || y < o.y || x > o.x + o.w || y > o.y + o.h) continue
      if ((o.type === 'ellipse' || o.style?.shape) && !insideOutline(outline(o).pts, x, y)) continue
      return o
    }
    return null
  }

  /* ---------- the camera: screen = (world - origin) * zoom ---------- */
  toWorld = (sx: number, sy: number): Pt => [this.cam.x + sx / this.cam.z, this.cam.y + sy / this.cam.z]
  toScreen = (x: number, y: number): Pt => [(x - this.cam.x) * this.cam.z, (y - this.cam.y) * this.cam.z]
  setCamera(c: Camera) { const z = Math.min(ZMAX, Math.max(ZMIN, c.z)), k = z * this.dpr; this.cam = { x: Math.round(c.x * k) / k, y: Math.round(c.y * k) / k, z }; this.onCamera(); this.wake() } // whole device pixels, so a pan can move the picture it has
  pan(dx: number, dy: number) { this.setCamera({ ...this.cam, x: this.cam.x + dx / this.cam.z, y: this.cam.y + dy / this.cam.z }) }
  /** The point under the pointer stays still. */
  zoomAt(sx: number, sy: number, z: number) { z = Math.min(ZMAX, Math.max(ZMIN, z)); const [x, y] = this.toWorld(sx, sy); this.setCamera({ x: x - sx / z, y: y - sy / z, z }) }
  fitTo(b: Box, pad = 64, max = 1): Camera { const z = Math.min(max, Math.max(ZMIN, Math.min((this.w - 2 * pad) / Math.max(b.w, 1), (this.h - 2 * pad) / Math.max(b.h, 1)))); return { z, x: b.x + b.w / 2 - this.w / z / 2, y: b.y + b.h / 2 - this.h / z / 2 } }
  resize(w: number, h: number) {
    this.w = w; this.h = h; this.dpr = Math.min(3, devicePixelRatio || 1)
    for (const c of [this.#base, this.#live]) { c.width = Math.round(w * this.dpr); c.height = Math.round(h * this.dpr) }
    this.setCamera(this.cam); this.redraw(); this.#paint() // drawn at once: a resized canvas is blank
  }

  /* ---------- one frame, one draw ---------- */
  redraw() { this.#all = true; this.wake() }
  #mark(i: Item) { const b = this.#dirty; if (!b) { this.#dirty = { x: i.minX, y: i.minY, w: i.maxX - i.minX, h: i.maxY - i.minY }; return } const x = Math.min(b.x, i.minX), y = Math.min(b.y, i.minY); this.#dirty = { x, y, w: Math.max(b.x + b.w, i.maxX) - x, h: Math.max(b.y + b.h, i.maxY) - y } }
  wake() { this.#raf ||= requestAnimationFrame(() => { this.#raf = 0; this.#paint() }) }
  #paint() {
    if (!this.w) return
    const c = this.#b, { x, y, z } = this.cam, d = this.#drawn, W = this.#base.width, H = this.#base.height, k = z * this.dpr
    if (this.#all || z !== d.z) this.#region(0, 0, W, H)
    else {
      const dx = Math.round((d.x - x) * k), dy = Math.round((d.y - y) * k)
      if (Math.abs(dx) >= W || Math.abs(dy) >= H) this.#region(0, 0, W, H)
      else {
        if (dx || dy) { // move the picture and draw only the new strips
          c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'copy'; c.drawImage(this.#base, dx, dy); c.globalCompositeOperation = 'source-over'
          if (dx) this.#region(dx > 0 ? 0 : W + dx, 0, Math.abs(dx), H)
          if (dy) this.#region(0, dy > 0 ? 0 : H + dy, W, Math.abs(dy))
        }
        if (this.#dirty) { const b = this.#dirty, l = Math.max(0, Math.floor((b.x - x) * k) - 2), t = Math.max(0, Math.floor((b.y - y) * k) - 2), r = Math.min(W, Math.ceil((b.x + b.w - x) * k) + 2), e = Math.min(H, Math.ceil((b.y + b.h - y) * k) + 2); if (r > l && e > t) this.#region(l, t, r - l, e - t) }
      }
    }
    this.#all = false; this.#dirty = null; this.#drawn = { x, y, z }
    const l = this.#l; l.setTransform(1, 0, 0, 1, 0, 0); l.clearRect(0, 0, W, H); l.setTransform(k, 0, 0, k, -x * k, -y * k)
    if (this.held.size) for (const o of [...this.held].map(i => this.get(i)!).filter(Boolean).sort(order)) this.draw(l, o)
    if (this.drawLive(l)) this.wake()
  }
  #region(l: number, t: number, w: number, h: number) {
    const c = this.#b, k = this.cam.z * this.dpr
    c.setTransform(1, 0, 0, 1, 0, 0); c.save(); c.beginPath(); c.rect(l, t, w, h); c.clip(); c.clearRect(l, t, w, h); c.setTransform(k, 0, 0, k, -this.cam.x * k, -this.cam.y * k)
    for (const o of this.within({ x: this.cam.x + l / k, y: this.cam.y + t / k, w: w / k, h: h / k }).sort(order)) if (!this.held.has(o.id)) this.draw(c, o)
    c.restore()
  }
  #text(c: CanvasRenderingContext2D, o: BoardObject) {
    if (!o.text || this.editing === o.id) return
    const z = this.cam.z; if (z < 0.15) return
    const t = labelOf(this.objs.get(o.id) && !this.over.has(o.id) ? this.objs.get(o.id)! : o), top = o.type === 'text' ? o.y + t.pad : o.y + t.dy + (o.h - t.lines.length * t.line) / 2
    const P = this.pal; this.#words(c, o, t, top, o.type === 'text' ? P[strokeOf(o)] : inkOn(P[o.fill], P.ink), t.height > o.h && o.type !== 'text') // cut off only until the note has grown
  }
  #words(c: CanvasRenderingContext2D, o: BoardObject, t: Label, top: number, ink: string, cut: boolean) {
    const z = this.cam.z, left = t.align === 'left', x = left ? o.x + t.pad : o.x + o.w / 2
    if (z < 0.3) { c.save(); c.globalAlpha *= 0.4; c.fillStyle = ink; t.lines.forEach((s, i) => { const w = measure(s, t.size, t.bold); if (w) c.fillRect(left ? x : x - w / 2, top + i * t.line + t.line * 0.3, w, t.size * 0.45) }); c.restore(); return }
    c.save(); if (cut) { c.beginPath(); c.rect(o.x, o.y, o.w, o.h); c.clip() }
    c.fillStyle = ink; c.font = `${t.bold ? 600 : 400} ${t.size}px ${face}`; c.textAlign = left ? 'left' : 'center'; c.textBaseline = 'alphabetic'
    t.lines.forEach((s, i) => c.fillText(s, x, top + i * t.line + t.size * 1.02)); c.restore()
  }
  #table(c: CanvasRenderingContext2D, o: BoardObject) {
    const z = this.cam.z, P = this.pal, g = gridOf(o), v = this.view(), open = this.editing === o.id ? this.cell : null
    c.setLineDash([]); c.fillStyle = P.white; box(c, o, z < 0.15 ? 0 : 6); c.fill()
    if (headed(o) && g.rows.length && P[o.fill]) { c.fillStyle = P[o.fill]; c.beginPath(); c.roundRect(o.x, o.y, o.w, g.ys[1] - o.y, z < 0.15 ? 0 : g.rows.length > 1 ? [6, 6, 0, 0] : 6); c.fill() }
    c.strokeStyle = P.edge; c.lineWidth = Math.max(1, 0.75 / z)
    if (z > 0.1) { c.beginPath(); for (const x of g.xs.slice(1, -1)) { c.moveTo(x, o.y); c.lineTo(x, o.y + o.h) } for (const y of g.ys.slice(1, -1)) { c.moveTo(o.x, y); c.lineTo(o.x + o.w, y) } c.stroke() }
    c.lineWidth = Math.max(1.5, 1 / z); box(c, o, z < 0.15 ? 0 : 6); c.stroke()
    if (z >= 0.15) g.cells.forEach((row, j) => { if (!turnOf(o) && (g.ys[j] > v.y + v.h || g.ys[j + 1] < v.y)) return; row.forEach((cell, i) => { if (!cell.text || open === cellKey(g.rows[j].id, g.cols[i].id)) return; const t = labelOf(cell), high = t.lines.length * t.line; this.#words(c, cell, t, Math.max(cell.y + 2, cell.y + (cell.h - high) / 2), inkOn(P[cell.fill], P.ink), high > cell.h) }) })
  }
  /** A page from elsewhere: a card that names it. The page itself lies on top once somebody opens it. */
  #card(c: CanvasRenderingContext2D, o: BoardObject) {
    const z = this.cam.z, P = this.pal, h = o.h - STRIP - RIM; c.setLineDash([]); c.fillStyle = P.white; box(c, o, z < 0.15 ? 0 : 8); c.fill(); c.strokeStyle = P.edge; c.lineWidth = Math.max(1.5, 1 / z); c.stroke()
    if (h > 0 && o.w > 3 * RIM) { c.fillStyle = P.mist; box(c, { x: o.x + RIM, y: o.y + STRIP, w: o.w - 2 * RIM, h }, 4); c.fill() }
    if (z < 0.2) return
    const { title, from } = cardOf(o), room = o.w - 28; c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.fillStyle = P.ink; c.font = `600 13px ${face}`; c.fillText(shorten(title, room, 13, measure, true), o.x + 14, o.y + 22)
    const i = (o.src && h > 8 ? this.picture(o.src) : null) as ImageBitmap | null
    if (i) { // whole, never larger than it is; a logo goes above the button
      const W = o.w - 2 * RIM, logo = i.width < W / 2 && i.height < h / 2, k = logo ? Math.min(1, 56 / Math.max(i.width, i.height)) : Math.min(W / i.width, h / i.height), w = i.width * k, t = i.height * k; c.imageSmoothingQuality = 'high'
      if (!logo) { c.drawImage(i, o.x + (o.w - w) / 2, o.y + STRIP + (h - t) / 2, w, t); return } if (h > 260) c.drawImage(i, o.x + (o.w - w) / 2, o.y + STRIP + h / 2 - 82 - t / 2, w, t)
    }
    if (h > 110) { c.textAlign = 'center'; c.fillStyle = P.slate; c.font = `400 12px ${face}`; c.fillText(shorten(from, room, 12, measure), o.x + o.w / 2, o.y + STRIP + h / 2 + 44) }
  }
  /** The voice note that plays, and how far it is, from 0 to 1. */
  heard: { id: string; at: number; on: boolean } | null = null
  #sound(c: CanvasRenderingContext2D, o: BoardObject) {
    const z = this.cam.z, P = this.pal, { play: p, bars, from, room, time, up } = soundOf(o), h = this.heard?.id === o.id ? this.heard : null
    c.setLineDash([]); c.fillStyle = P.white; box(c, o, z < 0.15 ? 0 : 10); c.fill(); c.strokeStyle = P.edge; c.lineWidth = Math.max(1.5, 1 / z); c.stroke(); c.fillStyle = P.cobalt; c.beginPath(); c.arc(p.x, p.y, Math.max(1, p.r), 0, 7); c.fill(); if (z < 0.2) return
    c.fillStyle = P.white; c.beginPath(); if (h?.on) { c.rect(p.x - 6, p.y - 7, 4, 14); c.rect(p.x + 2, p.y - 7, 4, 14) } else { c.moveTo(p.x - 5, p.y - 7); c.lineTo(p.x + 7, p.y); c.lineTo(p.x - 5, p.y + 7) } c.fill()
    for (const [done, colour] of [[true, P.cobalt], [false, P.muted]] as const) { c.fillStyle = colour; c.beginPath(); bars.forEach((b, i) => { if ((!!h && i / bars.length < h.at) === done) c.roundRect(b.x, b.y, b.w, b.h, 1.5) }); c.fill() }
    c.fillStyle = P.slate; c.font = `400 12px ${face}`; c.textBaseline = 'alphabetic'; c.textAlign = 'right'; c.fillText(time, o.x + o.w - 12, o.y + o.h / 2 - up + 4); if (o.text && o.h > 50) { c.textAlign = 'left'; c.fillText(shorten(o.text, room + 40, 12, measure), from, o.y + o.h - 9) }
  }
  draw(c: CanvasRenderingContext2D, o: BoardObject) {
    const faint = this.faint.has(o.id), a = (o.style?.opacity ?? 100) / 100; if (!faint && a === 1 && !turnOf(o)) return this.#draw(c, o)
    c.save(); c.globalAlpha *= faint ? 0.25 * a : a; tilt(c, o); this.#draw(c, o); c.restore()
  }
  #draw(c: CanvasRenderingContext2D, o: BoardObject) {
    const z = this.cam.z, P = this.pal, fill = P[o.fill], hand = this.look.hand, lw = lineWidth(o), dash = o.style?.dash ? [3.5 * lw, 2.5 * lw] : []
    if (o.type === 'connector') {
      const pts = connectorPoints(o, this.get), n = pts.length, tone = P[strokeOf(o, 'slate')]
      if (hand && z >= 0.15) { c.strokeStyle = tone; c.lineWidth = lw; c.lineCap = 'round'; c.setLineDash(dash); c.stroke(new Path2D(rough(pts, o.id, false, o.style?.route === 'curve'))); c.lineCap = 'butt' } else line(c, pts, tone, lw, dash)
      if (z > 0.1) { c.fillStyle = tone; for (const [p, q] of [o.style?.arrow === 'none' ? null : [pts[n - 2], pts[n - 1]], o.style?.arrow === 'both' ? [pts[1], pts[0]] : null].filter(Boolean) as [Pt, Pt][]) { const a = arrowHead(p, q, 7 + 2 * lw); c.beginPath(); c.moveTo(...a[0]); c.lineTo(...a[1]); c.lineTo(...a[2]); c.fill() } }
      if (o.text && z >= 0.3 && this.editing !== o.id) { const [x, y] = middle(pts), w = measure(o.text, 13) + 12; c.fillStyle = P.canvas; c.fillRect(x - w / 2, y - 10, w, 20); c.fillStyle = P.slate; c.font = `400 13px ${face}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(o.text, x, y + 4.5) }
      return
    }
    if (o.type === 'frame') {
      if (fill) { c.fillStyle = fill; box(c, o, z < 0.15 ? 0 : 6); c.fill() } else box(c, o, 6)
      c.strokeStyle = P.edge; c.lineWidth = Math.max(1.5, 1 / z); c.setLineDash([]); c.stroke()
      if (o.text && z >= 0.12 && this.editing !== o.id) { c.save(); c.beginPath(); c.rect(o.x, o.y - 32, Math.max(o.w, 60), 32); c.clip(); c.fillStyle = P.slate; c.font = `600 16px ${face}`; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(o.text.split('\n')[0], o.x + 2, o.y - 10); c.restore() }
      return
    }
    if (o.type === 'draw') { c.fillStyle = P[strokeOf(o)]; if (o.style?.marker) { c.save(); c.globalAlpha *= 0.4 } c.fill(pathsOf(o, false, () => ({ fill: inkPath(inkPoints(o), lw, o.style?.marker), line: '' })).fill); if (o.style?.marker) c.restore(); return }
    if (o.type === 'table') return this.#table(c, o); if (o.type === 'embed') return this.#card(c, o); if (o.type === 'audio') return this.#sound(c, o)
    if (o.type === 'image') { const i = this.picture(o.src!); if (i) { const m = o.style?.flip, [cx, cy] = centre(o); c.save(); if (m) { c.translate(cx, cy); c.scale(m.includes('x') ? -1 : 1, m.includes('y') ? -1 : 1); c.translate(-cx, -cy) } c.imageSmoothingQuality = 'high'; c.drawImage(i, o.x, o.y, o.w, o.h); c.restore() } else { c.fillStyle = P.mist; box(c, o, 4); c.fill() } return }
    if (o.type === 'sticky') {
      if (z >= 0.15) { c.fillStyle = 'rgba(23,26,33,.09)'; c.fillRect(o.x + 3, o.y + 5, o.w - 6, o.h) }
      if (fill) { c.fillStyle = fill; c.fillRect(o.x, o.y, o.w, o.h) }
      if (o.fill === 'white' || o.fill === 'none') { c.strokeStyle = P.edge; c.lineWidth = 1; c.setLineDash([]); c.strokeRect(o.x, o.y, o.w, o.h) }
    } else if (o.type !== 'text') {
      const own = (hand && z >= 0.15) || o.style?.shape ? pathsOf(o, hand, () => shapePath(o, hand)) : null
      c.strokeStyle = P[edgeOf(o)]; c.lineWidth = lw; c.lineJoin = 'round'; c.setLineDash(dash)
      if (own) { if (fill) { c.fillStyle = fill; c.fill(own.fill) } c.lineCap = 'round'; c.stroke(own.line); c.lineCap = 'butt' } else {
      o.type === 'ellipse' ? (c.beginPath(), c.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, 7)) : box(c, o, z < 0.15 ? 0 : 8)
      if (fill) { c.fillStyle = fill; c.fill() }
      c.stroke() }
    }
    this.#text(c, o)
    if (o.style?.link && z >= 0.3) { c.strokeStyle = P.cobalt; c.lineWidth = 1.8; c.setLineDash([]); const x = o.x + o.w - 20, y = o.y + o.h - 14; c.beginPath(); c.moveTo(x, y + 4); c.lineTo(x + 9, y - 5); c.moveTo(x + 3, y - 5); c.lineTo(x + 9, y - 5); c.lineTo(x + 9, y + 1); c.stroke() }
  }
}
/** From here on, everything is drawn as the object stands. */
export function tilt(c: CanvasRenderingContext2D, o: BoardObject) { const t = turnOf(o); if (!t) return; const [x, y] = centre(o); c.translate(x, y); c.rotate((t * Math.PI) / 180); c.translate(-x, -y) }
export const order = (a: BoardObject, b: BoardObject) => Number(b.type === 'frame') - Number(a.type === 'frame') || byZ(a, b)
export const onTitle = (o: Box, x: number, y: number) => y < o.y && y > o.y - 30 && x > o.x - 4 && x < o.x + Math.min(o.w, 320)
const near = ([a, b]: Pt, x: number, y: number, w: number, h: number) => Math.abs(a - x) < w && Math.abs(b - y) < h
export function box(c: CanvasRenderingContext2D, o: Box, r: number) { c.beginPath(); r ? c.roundRect(o.x, o.y, o.w, o.h, r) : c.rect(o.x, o.y, o.w, o.h) }
export function line(c: CanvasRenderingContext2D, pts: Pt[], colour: string, width: number, dash: number[] = []) {
  c.strokeStyle = colour; c.lineWidth = width; c.setLineDash(dash); c.lineJoin = 'round'; c.beginPath(); c.moveTo(...pts[0])
  for (let i = 1; i < pts.length - 1; i++) { const [p, q, n] = [pts[i - 1], pts[i], pts[i + 1]]; c.arcTo(q[0], q[1], n[0], n[1], Math.min(8, Math.hypot(q[0] - p[0], q[1] - p[1]) / 2, Math.hypot(n[0] - q[0], n[1] - q[1]) / 2)) }
  c.lineTo(...pts[pts.length - 1]); c.stroke()
}
/** Wheel scrolls, Ctrl+wheel and trackpad pinch zoom about the pointer. */
export function wheel(el: HTMLElement, stage: () => Stage, moved: () => void) {
  const on = (e: WheelEvent) => {
    e.preventDefault(); const s = stage(), r = el.getBoundingClientRect(), k = e.deltaMode ? 24 : 1; moved()
    if (e.ctrlKey || e.metaKey) s.zoomAt(e.clientX - r.left, e.clientY - r.top, s.cam.z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * k)) * 0.008))
    else s.pan((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k)
  }
  el.addEventListener('wheel', on, { passive: false }); return () => el.removeEventListener('wheel', on)
}
