import type { BoardObject, End } from '@mirro/contracts'
import type { ObjectJson, Ops, Patch } from './doc.ts'
import { rim } from './shapes.ts'

export type Box = { x: number; y: number; w: number; h: number }
export type Pt = [number, number]
type Side = 'n' | 'e' | 's' | 'w'
type Get = (id: string) => Box | undefined

/* ---------- turning: x, y, w and h are the box as it stands upright, and `turn` spins it about its middle ---------- */
type Turned = Box & Partial<Pick<BoardObject, 'type' | 'style' | 'turn'>>
export const turnOf = (o: Turned) => (o.turn && o.type !== 'connector' && o.type !== 'frame' ? o.turn : 0)
export function spin([x, y]: Pt, [cx, cy]: Pt, degrees: number): Pt { if (!degrees) return [x, y]; const r = (degrees * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), dx = x - cx, dy = y - cy; return [cx + dx * c - dy * s, cy + dx * s + dy * c] }
/** A point on the board, as if the object stood upright; and the other way round. */
export const upright = (o: Turned, p: Pt) => spin(p, centre(o), -turnOf(o))
export const leaning = (o: Turned, p: Pt) => spin(p, centre(o), turnOf(o))
/** The object's box becomes `b`, measured while it stands upright: gives the box to store, so the edges that did not move stay where they are seen. */
export function reboxed(o: Turned, b: Box): Box { const [x, y] = leaning(o, centre(b)); return turnOf(o) ? { x: x - b.w / 2, y: y - b.h / 2, w: b.w, h: b.h } : { x: b.x, y: b.y, w: b.w, h: b.h } }
const hull = (o: Turned): Box => (turnOf(o) ? boundsOf(([[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]] as Pt[]).map(p => { const [x, y] = leaning(o, p); return { x, y, w: 0, h: 0 } }))! : o)

export const boundsOf = (list: Box[]): Box | null => {
  if (!list.length) return null
  let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity
  for (const o of list) { x = Math.min(x, o.x, o.x + o.w); y = Math.min(y, o.y, o.y + o.h); r = Math.max(r, o.x, o.x + o.w); b = Math.max(b, o.y, o.y + o.h) }
  return { x, y, w: r - x, h: b - y }
}
/** The list as in a mirror: across (x) or down (y), about the middle of the whole. Words stay readable; drawings and pictures are mirrored themselves. */
export function mirrored(list: BoardObject[], k: 'x' | 'y', get: Get): Patch {
  const b = boundsOf(list.map(o => extent(o, get))), out: Patch = {}; if (!b) return out
  const s = k === 'x' ? 'w' : 'h', sum = 2 * b[k] + b[s], swap = k === 'x' ? { e: 'w', w: 'e' } : { n: 's', s: 'n' }, end = (e?: End) => (e?.side && e.side in swap ? { ...e, side: (swap as any)[e.side] as Side } : e)
  for (const o of list) {
    const n: Record<string, any> = { [k]: Math.round(o.type === 'connector' ? sum - o[k] : sum - o[k] - o[s]) }
    if (o.type === 'connector') { n[s] = -o[s]; if (o.from) n.from = end(o.from); if (o.to) n.to = end(o.to) }
    if (o.type === 'draw') n.pts = o.pts!.map((v, i) => (i % 2 === (k === 'x' ? 0 : 1) ? 10_000 - v : v))
    if (o.type === 'image') { const had = o.style?.flip ?? '', now = (['x', 'y'] as const).filter(a => had.includes(a) !== (a === k)).join('') as 'x' | 'y' | 'xy' | '', { flip, ...rest } = o.style ?? {}; n.style = now ? { ...rest, flip: now } : rest }
    if (turnOf(o)) n.turn = -turnOf(o)
    out[o.id] = n
  }
  return out
}
export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
export const centre = (o: Box): Pt => [o.x + o.w / 2, o.y + o.h / 2]
/** Where a line joins. On a turned object, n is the side that faces up now. */
export const anchor = (o: Turned, s: Side): Pt => (turnOf(o) ? leaning(o, rim(o, spin(OUT[s], [0, 0], -turnOf(o)))) : o.style?.shape && o.type === 'rect' ? rim(o, OUT[s]) : s === 'n' ? [o.x + o.w / 2, o.y] : s === 's' ? [o.x + o.w / 2, o.y + o.h] : s === 'w' ? [o.x, o.y + o.h / 2] : [o.x + o.w, o.y + o.h / 2])
const OUT: Record<Side, Pt> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }

/** The side that faces a point; "auto" keeps choosing it as shapes move. */
function facing(turned: Box, [x, y]: Pt): Side {
  const o = hull(turned)
  const [cx, cy] = centre(o), dx = x - cx, dy = y - cy
  // compare the gaps, not the angles, so wide shapes still join side to side
  return Math.abs(dx) - o.w / 2 >= Math.abs(dy) - o.h / 2 ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 's' : 'n'
}
const pick = (e: End | undefined, o: Box, towards: Pt): Side => (!e?.side || e.side === 'auto' ? facing(o, towards) : e.side)

/** A connector stores the ids it joins; its path is worked out when drawn. A missing shape leaves a free end at the box corner. */
export function connectorPoints(c: Pick<BoardObject, 'x' | 'y' | 'w' | 'h' | 'from' | 'to' | 'style'>, get: Get): Pt[] {
  const a = c.from ? get(c.from.id) : undefined, b = c.to ? get(c.to.id) : undefined
  const freeA: Pt = [c.x, c.y], freeB: Pt = [c.x + c.w, c.y + c.h]
  const sa = a && pick(c.from, a, b ? centre(b) : freeB), sb = b && pick(c.to, b, a ? centre(a) : freeA)
  const p = a ? anchor(a, sa!) : freeA, q = b ? anchor(b, sb!) : freeB
  if (c.style?.route === 'straight' || (!a && !b)) return [p, q]
  if (c.style?.route === 'curve') return curve(p, sa ? OUT[sa] : null, q, sb ? OUT[sb] : null)
  const flat = Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1])
  const da = sa ? OUT[sa] : flat ? ([Math.sign(q[0] - p[0]) || 1, 0] as Pt) : ([0, Math.sign(q[1] - p[1]) || 1] as Pt)
  const db = sb ? OUT[sb] : ([-da[0], -da[1]] as Pt)
  return elbow(p, da, q, db)
}
/** Leaves and arrives square to the shapes, and swings through between them. */
function curve(p: Pt, da: Pt | null, q: Pt, db: Pt | null): Pt[] {
  const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1, k = Math.min(240, Math.max(30, len * 0.45)), u: Pt = [dx / len, dy / len], a = da ?? u, b = db ?? ([-u[0], -u[1]] as Pt), c: Pt = [p[0] + a[0] * k, p[1] + a[1] * k], d: Pt = [q[0] + b[0] * k, q[1] + b[1] * k]
  return tidy(Array.from({ length: 25 }, (_, i) => { const t = i / 24, s = 1 - t, m = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]; return [m[0] * p[0] + m[1] * c[0] + m[2] * d[0] + m[3] * q[0], m[0] * p[1] + m[1] * c[1] + m[2] * d[1] + m[3] * q[1]] as Pt }))
}
function elbow(p: Pt, da: Pt, q: Pt, db: Pt): Pt[] {
  const S = 20, ha = da[0] !== 0, hb = db[0] !== 0
  if (ha && hb) {
    if ((q[0] - p[0]) * da[0] > 0 && da[0] !== db[0]) { const m = (p[0] + q[0]) / 2; return tidy([p, [m, p[1]], [m, q[1]], q]) }
    if (da[0] === db[0]) { const m = da[0] > 0 ? Math.max(p[0], q[0]) + S : Math.min(p[0], q[0]) - S; return tidy([p, [m, p[1]], [m, q[1]], q]) }
    const a = p[0] + da[0] * S, b = q[0] + db[0] * S, m = (p[1] + q[1]) / 2; return tidy([p, [a, p[1]], [a, m], [b, m], [b, q[1]], q])
  }
  if (!ha && !hb) return elbow([p[1], p[0]], [da[1], 0], [q[1], q[0]], [db[1], 0]).map(([y, x]) => [x, y] as Pt)
  const c: Pt = ha ? [q[0], p[1]] : [p[0], q[1]]
  const ok = ha ? (q[0] - p[0]) * da[0] >= 0 && (p[1] - q[1]) * db[1] >= 0 : (q[1] - p[1]) * da[1] >= 0 && (p[0] - q[0]) * db[0] >= 0
  if (ok) return tidy([p, c, q])
  const a: Pt = [p[0] + da[0] * S, p[1] + da[1] * S], b: Pt = [q[0] + db[0] * S, q[1] + db[1] * S]
  return tidy(ha ? [p, a, [a[0], b[1]], b, q] : [p, a, [b[0], a[1]], b, q])
}
const tidy = (pts: Pt[]) => pts.filter((p, i) => !i || Math.abs(p[0] - pts[i - 1][0]) + Math.abs(p[1] - pts[i - 1][1]) > 0.01)

/** Half way along the line: where its label sits. */
export function middle(pts: Pt[]): Pt {
  const len = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])); let left = len.reduce((a, b) => a + b, 0) / 2
  for (let i = 0; i < len.length; i++) { if (left <= len[i]) { const t = len[i] ? left / len[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t] } left -= len[i] }
  return pts[0]
}
export function distanceToLine(pts: Pt[], x: number, y: number) {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy))
  }
  return best
}
/** The box an object covers on the canvas. For a connector this follows its shapes. */
export function extent(o: BoardObject, get: Get): Box {
  if (o.type !== 'connector') return hull(o)
  return boundsOf(connectorPoints(o, get).map(([x, y]) => ({ x, y, w: 0, h: 0 })))!
}

/** Deleting shapes leaves the connectors of others in place, each with a free end where the shape was. Their own frame's contents stay too. */
export function removal(all: Iterable<BoardObject>, get: Get, ids: string[]): Ops {
  const gone = new Set(ids), patch: Patch = {}
  for (const o of all) {
    if (gone.has(o.id)) continue
    if (o.type === 'connector' && ((o.from && gone.has(o.from.id)) || (o.to && gone.has(o.to.id)))) {
      const pts = connectorPoints(o, get), p = pts[0], q = pts[pts.length - 1]
      patch[o.id] = { x: p[0], y: p[1], w: q[0] - p[0], h: q[1] - p[1], ...(o.from && gone.has(o.from.id) ? { from: null } : {}), ...(o.to && gone.has(o.to.id) ? { to: null } : {}) }
    }
    if (o.frame && gone.has(o.frame)) patch[o.id] = { ...patch[o.id], frame: null }
  }
  return { patch, remove: ids }
}
export type { ObjectJson }
