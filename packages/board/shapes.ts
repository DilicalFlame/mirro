import { getStroke } from 'perfect-freehand'
import { SHAPES, type BoardObject } from '@mirro/contracts'
import type { Box, Pt } from './geometry.ts'

/* Outlines: one list of points for each shape, used to draw it, to hit it and to join lines to it. */
type Shaped = Box & Partial<Pick<BoardObject, 'type' | 'style'>>
export const shapeOf = (o: Shaped) => (o.type === 'ellipse' ? 'ellipse' : o.style?.shape && SHAPES.includes(o.style.shape) ? o.style.shape : 'rect')
const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const t = a + ((b - a) * i) / n; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)] })
export function outline(o: Shaped): { pts: Pt[]; curved?: boolean; /** a line inside the shape */ inner?: Pt[] } {
  const { x, y, w, h } = o, r = x + w, b = y + h, cx = x + w / 2, cy = y + h / 2, PI = Math.PI
  switch (shapeOf(o)) {
    case 'ellipse': return { pts: arc(cx, cy, w / 2, h / 2, 0, 2 * PI, 48).slice(0, -1), curved: true }
    case 'diamond': return { pts: [[cx, y], [r, cy], [cx, b], [x, cy]] }
    case 'triangle': return { pts: [[cx, y], [r, b], [x, b]] }
    case 'hexagon': { const k = Math.min(w * 0.22, h * 0.5); return { pts: [[x + k, y], [r - k, y], [r, cy], [r - k, b], [x + k, b], [x, cy]] } }
    case 'pill': { const k = Math.min(w, h) / 2; return { pts: w > h ? [...arc(r - k, cy, k, k, -PI / 2, PI / 2, 16), ...arc(x + k, cy, k, k, PI / 2, 1.5 * PI, 16)] : [...arc(cx, y + k, k, k, PI, 2 * PI, 16), ...arc(cx, b - k, k, k, 0, PI, 16)], curved: true } }
    case 'cylinder': { const k = Math.min(h * 0.14, w * 0.2); return { pts: [...arc(cx, y + k, w / 2, k, PI, 2 * PI, 20), ...arc(cx, b - k, w / 2, k, 0, PI, 20)], curved: true, inner: arc(cx, y + k, w / 2, k, PI, 0, 20) } }
    case 'star': return { pts: Array.from({ length: 10 }, (_, i) => { const a = -PI / 2 + (i * PI) / 5, k = i % 2 ? 0.46 : 1; return [cx + (w / 2 / 0.951) * k * Math.cos(a), y + (h / 1.809) * (1 + k * Math.sin(a))] as Pt }) }
    case 'bubble': { const t = b - h * 0.18; return { pts: [[x, y], [r, y], [r, t], [x + w * 0.42, t], [x + w * 0.2, b], [x + w * 0.22, t], [x, t]] } }
    default: return { pts: [[x, y], [r, y], [r, b], [x, b]] }
  }
}
export function within(pts: Pt[], x: number, y: number) { let hit = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit } return hit }
/** Where the outline is, going straight out from the middle. */
export function rim(o: Shaped, [dx, dy]: Pt): Pt {
  const { pts } = outline(o), cx = o.x + o.w / 2, cy = o.y + o.h / 2; let far = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ax, ay] = pts[j], ex = pts[i][0] - ax, ey = pts[i][1] - ay, k = dx * ey - dy * ex; if (!k) continue; const t = ((ax - cx) * ey - (ay - cy) * ex) / k, u = ((ax - cx) * dy - (ay - cy) * dx) / k; if (u >= 0 && u <= 1) far = Math.max(far, t) }
  return [cx + dx * far, cy + dy * far]
}

/* ---------- paths ---------- */
const f = (n: number) => +n.toFixed(2)
const poly = (pts: Pt[], closed = true) => 'M' + pts.map(p => `${f(p[0])} ${f(p[1])}`).join('L') + (closed ? 'Z' : '')
const soft = (pts: Pt[]) => { const m = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s = m(pts[0], pts[1]); let d = `M${f(s[0])} ${f(s[1])}`; for (let i = 1; i < pts.length; i++) { const e = m(pts[i], pts[(i + 1) % pts.length]); d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f(e[0])} ${f(e[1])}` } return d }
/** Always the same wobble for the same object, so nothing trembles when it is drawn again. */
function dice(seed: string) { let a = 2166136261; for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619); return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1 } }
/** The same line, drawn twice by a hand. */
export function rough(pts: Pt[], seed: string, closed = true, curved = false) {
  const r = dice(seed); let d = ''
  for (let pass = 0; pass < 2; pass++) {
    if (curved) { const k = Math.max(1, Math.round(pts.length / 12)), l = pts.filter((_, i) => i % k === 0 || (!closed && i === pts.length - 1)).map(([x, y]): Pt => [x + r() * 1.5, y + r() * 1.5]); if (closed) d += soft([...l, l[0], l[1]]); else d += `M${f(l[0][0])} ${f(l[0][1])}` + l.slice(1, -1).map((p, i) => `Q${f(p[0])} ${f(p[1])} ${f((p[0] + l[i + 2][0]) / 2)} ${f((p[1] + l[i + 2][1]) / 2)}`).join('') + `L${f(l.at(-1)![0])} ${f(l.at(-1)![1])}`; continue }
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), j = Math.min(1.8, len * 0.04), bow = Math.min(2.6, len * 0.016), nx = -(b[1] - a[1]) / (len || 1), ny = (b[0] - a[0]) / (len || 1), k = r() * bow; d += `M${f(a[0] + r() * j)} ${f(a[1] + r() * j)}Q${f((a[0] + b[0]) / 2 + nx * k * 2)} ${f((a[1] + b[1]) / 2 + ny * k * 2)} ${f(b[0] + r() * j)} ${f(b[1] + r() * j)}` }
  }
  return d
}
/** The outline of a rectangle, ellipse or other shape. `fill` closes neatly under a hand-drawn line. */
export function shapePath(o: BoardObject, hand: boolean) {
  const { pts, curved, inner } = outline(o), fill = poly(pts)
  return hand ? { fill, line: rough(pts, o.id, true, curved) + (inner ? rough(inner, o.id + 'i', false, true) : '') } : { fill, line: fill + (inner ? poly(inner, false) : '') }
}

/* ---------- pen and marker ---------- */
export const LINE = [2, 3.5, 6], PEN = [3.5, 6, 11], MARKER = [14, 24, 40]
export const lineWidth = (o: Pick<BoardObject, 'type' | 'style'>) => (o.type === 'draw' ? (o.style?.marker ? MARKER : PEN) : LINE)[(o.style?.width ?? 1) - 1] ?? 2
export const inkPoints = (o: Box & { pts?: number[] }): Pt[] => { const out: Pt[] = [], p = o.pts ?? []; for (let i = 0; i < p.length; i += 2) out.push([o.x + (p[i] / 10_000) * o.w, o.y + (p[i + 1] / 10_000) * o.h]); return out }
/** A pen line is a filled shape: thinner where the hand was fast. ponytail: speed stands in for pressure; keep a third number for each point if styluses matter. */
export function inkPath(pts: Pt[], size: number, marker = false, done = true) {
  const l = getStroke(pts, { size, thinning: marker ? 0 : 0.55, smoothing: 0.55, streamline: marker ? 0.6 : 0.45, simulatePressure: !marker, last: done }) as Pt[]
  return l.length < 3 ? '' : soft(l) + 'Z'
}
/** The trail of a laser. The third number of each point is how fresh it is, from 0 to 1: the old end is thin. */
export function beamPath(pts: [number, number, number][], size: number) { const l = getStroke(pts, { size, thinning: 1, simulatePressure: false, smoothing: 0.5, streamline: 0.3, last: true }) as Pt[]; return l.length < 3 ? '' : soft(l) + 'Z' }
/** Fewer points for the same line (Ramer, Douglas and Peucker). */
export function thin(pts: Pt[], eps: number): Pt[] {
  const keep = new Uint8Array(pts.length), todo: Pt[] = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1
  while (todo.length) { const [a, b] = todo.pop()!, [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, l = dx * dx + dy * dy; let far = eps, at = -1; for (let i = a + 1; i < b; i++) { const t = l ? Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / l)) : 0, d = Math.hypot(pts[i][0] - ax - t * dx, pts[i][1] - ay - t * dy); if (d > far) { far = d; at = i } } if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]) } }
  return pts.filter((_, i) => keep[i])
}
/** From points on the board to a box and whole numbers inside it. */
export function inkBox(raw: Pt[], eps: number, most: number) {
  let l = raw.length > 1 ? thin(raw, eps) : [raw[0], [raw[0][0] + 0.5, raw[0][1] + 0.5] as Pt]; while (l.length * 2 > most) l = thin(l, (eps = (eps || 0.5) * 2))
  let x = Math.min(...l.map(p => p[0])), y = Math.min(...l.map(p => p[1])), w = Math.max(...l.map(p => p[0])) - x, h = Math.max(...l.map(p => p[1])) - y
  if (w < 8) { x -= (8 - w) / 2; w = 8 } if (h < 8) { y -= (8 - h) / 2; h = 8 }
  return { x, y, w, h, pts: l.flatMap(p => [Math.round(((p[0] - x) / w) * 10_000), Math.round(((p[1] - y) / h) * 10_000)]) }
}

/** What a stroke was meant to be, when its hand stops and waits: a straight line or a plain shape. */
export function guess(pts: Pt[]): { kind: 'line' | 'rect' | 'ellipse' | 'diamond' | 'triangle'; box: Box } | null {
  if (pts.length < 3) return null
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y, box = { x, y, w, h }, a = pts[0], z = pts[pts.length - 1], len = pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0), gap = Math.hypot(a[0] - z[0], a[1] - z[1]), size = Math.hypot(w, h)
  if (size < 24) return null
  if (gap > len * 0.93) return { kind: 'line', box: { x: a[0], y: a[1], w: z[0] - a[0], h: z[1] - a[1] } }
  if (gap > size * 0.28 || w < 16 || h < 16) return null
  let area = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); const full = Math.abs(area / 2) / (w * h)
  // how near the stroke comes to each corner of its box, and to the middle of each side
  const near = (cx: number, cy: number) => Math.min(...pts.map(p => Math.hypot((p[0] - x) / w - cx, (p[1] - y) / h - cy))), corners = [near(0, 0), near(1, 0), near(1, 1), near(0, 1)].filter(d => d < 0.17).length
  if (corners === 4 && full > 0.72) return { kind: 'rect', box }
  if (full > 0.66 && full < 0.9 && !corners) return { kind: 'ellipse', box }
  if (full > 0.36 && full < 0.64) { if (corners <= 1 && near(0.5, 0) < 0.2 && near(1, 0.5) < 0.2 && near(0.5, 1) < 0.2 && near(0, 0.5) < 0.2) return { kind: 'diamond', box }; if (near(0, 1) < 0.17 && near(1, 1) < 0.17) return { kind: 'triangle', box } }
  return null
}
