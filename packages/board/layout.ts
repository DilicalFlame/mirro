import type { BoardObject } from '@mirro/contracts'
import type { ObjectJson, Ops, Patch } from './doc.ts'
import { boundsOf, overlaps, type Box } from './geometry.ts'

/* The model decides meaning, this code decides geometry. No coordinate ever comes from the model. */
const GAP = 24, PAD = 20, HEAD = 44

/** Each theme becomes a frame with a grid of about √n columns; frames sit in a row that wraps. */
export function clusterLayout(notes: BoardObject[], themes: { title: string; ids: string[] }[], others: Box[], newId: () => string) {
  const at = new Map(notes.map(n => [n.id, n])), area = boundsOf(notes)!
  const cw = Math.max(...notes.map(n => n.w)), ch = Math.max(...notes.map(n => n.h))
  const frames = themes.filter(t => t.ids.some(i => at.has(i))).map(t => {
    const ids = t.ids.filter(i => at.has(i)), cols = Math.ceil(Math.sqrt(ids.length)), rows = Math.ceil(ids.length / cols)
    return { id: newId(), title: t.title, ids, cols, w: Math.max(cols * cw + (cols - 1) * GAP + 2 * PAD, 260), h: rows * ch + (rows - 1) * GAP + 2 * PAD, x: 0, y: 0 }
  })
  const total = frames.reduce((s, f) => s + (f.w + 2 * GAP) * (f.h + HEAD), 0), wrap = Math.max(Math.sqrt(total * 1.9), ...frames.map(f => f.w))
  let x = 0, y = 0, row = 0
  for (const f of frames) { if (x && x + f.w > wrap) { x = 0; y += row + HEAD + GAP; row = 0 } f.x = x; f.y = y; x += f.w + 2 * GAP; row = Math.max(row, f.h) }
  const size = boundsOf(frames)!, spot = freeSpot({ x: area.x, y: area.y, w: size.w, h: size.h }, others, 'below')
  const create: Record<string, ObjectJson> = {}, patch: Patch = {}
  for (const f of frames) {
    create[f.id] = { type: 'frame', x: spot.x + f.x, y: spot.y + f.y, w: f.w, h: f.h, text: f.title }
    f.ids.forEach((id, i) => { const n = at.get(id)!; patch[id] = { x: spot.x + f.x + PAD + (i % f.cols) * (cw + GAP) + (cw - n.w) / 2, y: spot.y + f.y + PAD + Math.floor(i / f.cols) * (ch + GAP) + (ch - n.h) / 2, frame: f.id } })
  }
  return { ops: { create, patch } satisfies Ops, themes: frames.map(f => ({ title: f.title, frame: f.id, count: f.ids.length })) }
}

/** The wanted place if it is free. Otherwise the nearest free one: below what is in the way, or around it. */
export function freeSpot(want: Box, others: Box[], mode: 'below' | 'near' = 'near'): Box {
  const pad = 40, grow = (b: Box) => ({ x: b.x - pad, y: b.y - pad - HEAD, w: b.w + 2 * pad, h: b.h + 2 * pad + HEAD }), clash = (b: Box) => others.filter(o => overlaps(grow(b), o))
  if (!clash(want).length) return want
  if (mode === 'below') { let b = want; for (let i = 0; i < 200; i++) { const c = clash(b); if (!c.length) return b; b = { ...b, y: Math.max(...c.map(o => o.y + o.h)) + pad + HEAD + 1 } } return b }
  const all = boundsOf(others)!, tries: Box[] = []
  const step = Math.max(80, Math.min(want.w, want.h) / 3)
  for (let ring = 1; ring < 14; ring++) for (let a = 0; a < 16; a++) { const t = (a / 16) * Math.PI * 2; const b = { ...want, x: want.x + Math.cos(t) * ring * step, y: want.y + Math.sin(t) * ring * step }; if (!clash(b).length) tries.push(b) }
  if (tries.length) return tries.reduce((m, b) => (Math.hypot(b.x - want.x, b.y - want.y) < Math.hypot(m.x - want.x, m.y - want.y) ? b : m))
  return { ...want, x: all.x, y: all.y + all.h + pad + HEAD + 1 }
}
