import * as Y from 'yjs'
import { generateKeyBetween } from 'fractional-indexing'
import { FILLS, GRIDS, LIMITS, OBJECT_TYPES, PLAIN, THEMES, type Look, type BoardObject, type ObjectType } from '@mirro/contracts'

import { roughly } from './svg.ts'
import { fitRows, soundTable, tableOf, tableSize } from './table.ts'

/* One Y.Doc per board: `objects` by id, `runs` by run id, `meta`. */
export const objectsOf = (d: Y.Doc) => d.getMap('objects') as Y.Map<Y.Map<any>>
export const runsOf = (d: Y.Doc) => d.getMap('runs') as Y.Map<Run>

/** How the board looks lives beside its objects. Anything unknown falls back to the plain look. */
export function lookOf(d: Y.Doc): Look { const m = d.getMap('meta'), t = m.get('theme') as any, g = m.get('grid') as any; return { theme: Object.hasOwn(THEMES, t ?? '') ? t : PLAIN.theme, grid: GRIDS.includes(g) ? g : PLAIN.grid, hand: m.get('hand') === true } }

export type ObjectJson = Partial<BoardObject> & Record<string, any>
export type Patch = Record<string, Record<string, any>>
export type Ops = { create?: Record<string, ObjectJson>; patch?: Patch; remove?: string[] }
export type Changeset = {
  by: string; created: string[]
  patched: { id: string; k: string; before: any; after: any }[]
  removed: Record<string, ObjectJson>
}
export type Run = { id: string; kind: string; label: string; who: string; name: string; at: string; state: 'applied' | 'undone'; cs?: Changeset; version?: string }

export const SIZE: Record<ObjectType, [number, number]> = { sticky: [160, 160], rect: [160, 90], ellipse: [160, 100], text: [240, 40], connector: [160, 0], frame: [480, 360], draw: [80, 80], image: [320, 240], table: [420, 120], embed: [560, 400], audio: [300, 64] }
const FILL: Record<ObjectType, string> = { sticky: 'canary', rect: 'white', ellipse: 'white', text: 'none', connector: 'none', frame: 'white', draw: 'none', image: 'none', table: 'cobalt-soft', embed: 'white', audio: 'white' }

export function toJson(id: string, m: Y.Map<any>): BoardObject {
  const j: any = { id }
  for (const [k, v] of m) j[k] = v instanceof Y.Text ? v.toString() : v
  return j
}
export const byZ = (a: { z: string; id: string }, b: { z: string; id: string }) => (a.z < b.z ? -1 : a.z > b.z ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
export const listObjects = (d: Y.Doc) => [...objectsOf(d)].map(([id, m]) => toJson(id, m)).filter(valid).sort(byZ)

/** Known type, finite numbers in range, text within limits, known colour. Used by the server to refuse and by the renderer to skip. */
export function valid(o: any): o is BoardObject {
  if (!o || !OBJECT_TYPES.includes(o.type) || typeof o.text !== 'string' || o.text.length > LIMITS.text) return false
  if (typeof o.z !== 'string' || o.z.length > 200 || !(FILLS as readonly string[]).includes(o.fill)) return false
  if (![o.x, o.y, o.w, o.h].every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= LIMITS.coord)) return false
  if (o.type !== 'connector' && (o.w < 8 || o.h < 8)) return false
  if ((o.type === 'draw' || (o.type === 'audio' && o.pts != null)) && !(Array.isArray(o.pts) && o.pts.length >= 4 && o.pts.length <= LIMITS.points && o.pts.length % 2 === 0 && o.pts.every((n: any) => Number.isInteger(n) && n >= 0 && n <= 10_000))) return false
  if ((o.type === 'image' || o.type === 'audio' || (o.type === 'embed' && o.src != null)) && !/^f_[0-9a-f]{32}$/.test(o.src)) return false
  if (o.type === 'table' && !soundTable(o)) return false
  // an address that is no web address could run as a script when somebody opens it
  if (o.style?.link == null ? o.type === 'embed' : typeof o.style.link !== 'string' || !/^https?:\/\//i.test(o.style.link)) return false
  if (o.turn != null && !(Number.isFinite(o.turn) && Math.abs(o.turn) <= 360)) return false
  for (const e of [o.from, o.to]) if (e != null && typeof e.id !== 'string') return false
  return (o.style == null || typeof o.style === 'object') && (o.frame == null || typeof o.frame === 'string')
}

/** Changes only the part that differs, so someone typing elsewhere in the text keeps their letters. */
export function setText(t: Y.Text, s: string) {
  const a = t.toString(); let i = 0, j = 0
  while (i < a.length && i < s.length && a[i] === s[i]) i++
  while (j < a.length - i && j < s.length - i && a[a.length - 1 - j] === s[s.length - 1 - j]) j++
  if (a.length - i - j) t.delete(i, a.length - i - j)
  if (s.length - i - j) t.insert(i, s.slice(i, s.length - j))
}

const plain = (v: any) => (v instanceof Y.Text ? v.toString() : v ?? null)
const same = (a: any, b: any) => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b))
function make(j: ObjectJson) {
  const m = new Y.Map<any>()
  for (const k in j) if (k !== 'id' && j[k] != null) m.set(k, k === 'text' ? new Y.Text(j[k]) : j[k])
  if (j.text == null) m.set('text', new Y.Text(''))
  return m
}
/** Fills in what a caller may leave out. */
export function complete(o: ObjectJson, by: string, z: string): ObjectJson {
  const type = o.type as ObjectType, table = type === 'table' ? partsOf(o) : null, [w, h] = table ? tableSize(table) : SIZE[type], line = type === 'connector'
  const whole: ObjectJson = { type, x: o.x ?? 0, y: o.y ?? 0, w: line ? o.w ?? w : Math.max(8, o.w ?? w), h: line ? o.h ?? h : Math.max(8, o.h ?? h), text: o.text ?? '', fill: o.fill ?? FILL[type], z: o.z ?? z, frame: o.frame, from: o.from, to: o.to, style: o.style, pts: o.pts, src: o.src, turn: o.turn || undefined, created_by: o.created_by ?? by, ...table }
  return table && o.cells ? { ...whole, ...fitRows(whole as BoardObject, roughly) } : whole
}
const partsOf = (o: ObjectJson): ObjectJson => (Object.keys(o).some(k => k.startsWith('r:')) ? Object.fromEntries(Object.entries(o).filter(([k]) => /^[rct]:/.test(k))) : tableOf(o.cells ?? [['', '', ''], ['', '', ''], ['', '', '']]))
export function topZ(d: Y.Doc) { let top: string | null = null; for (const m of objectsOf(d).values()) { const z = m.get('z'); if (typeof z === 'string' && (top === null || z > top)) top = z } return top }
export const nextZ = (z: string | null) => { try { return generateKeyBetween(z, null) } catch { return generateKeyBetween(null, null) } }
export function lowZ(list: { z: string }[]) { const z = list.reduce<string | null>((m, o) => (m === null || o.z < m ? o.z : m), null); return generateKeyBetween(null, z) }

/** Every action, whoever makes it, goes through here as one transaction and leaves a record of what it changed. */
export function apply(d: Y.Doc, by: string, { create = {}, patch = {}, remove = [] }: Ops, origin: any = by): Changeset {
  const cs: Changeset = { by, created: [], patched: [], removed: {} }, at = new Date().toISOString()
  d.transact(() => {
    const O = objectsOf(d); let z: string | null | undefined
    for (const id in create) {
      if (O.has(id)) continue // a repeat returns the first result
      const j = create[id]
      if (!j.z) { if (z === undefined) z = topZ(d); z = nextZ(z) }
      O.set(id, make({ ...complete(j, by, z ?? 'a0'), by, at })); cs.created.push(id)
    }
    for (const id in patch) {
      const o = O.get(id); if (!o) continue
      let changed = false
      for (const k in patch[id]) {
        const cur = o.get(k), before = plain(cur), after = patch[id][k] ?? null
        if (same(before, after)) continue
        cs.patched.push({ id, k, before, after }); changed = true
        if (cur instanceof Y.Text) setText(cur, after ?? ''); else if (after === null) o.delete(k); else o.set(k, after)
      }
      if (changed) { o.set('by', by); o.set('at', at) }
    }
    for (const id of remove) { const o = O.get(id); if (o) { const { id: _, ...j } = toJson(id, o); cs.removed[id] = j; O.delete(id) } }
  }, origin)
  return cs
}

/** Undo is a new edit. It acts only where the board still holds what the action left behind. */
export function revert(d: Y.Doc, by: string, cs: Changeset, origin: any = by): { inverse: Changeset; kept: string[] } {
  const create: Record<string, ObjectJson> = {}, patch: Patch = {}, remove: string[] = [], kept = new Set<string>(), O = objectsOf(d)
  for (const id of cs.created) { const o = O.get(id); if (o) o.get('by') === cs.by ? remove.push(id) : kept.add(id) }
  for (const p of cs.patched) {
    const o = O.get(p.id); if (!o) continue
    same(plain(o.get(p.k)), p.after) ? ((patch[p.id] ??= {})[p.k] = p.before) : kept.add(p.id)
  }
  for (const id in cs.removed) if (!O.has(id)) create[id] = cs.removed[id]
  return { inverse: apply(d, by, { create, patch, remove }, origin), kept: [...kept] }
}

export const isEmpty = (c: Changeset) => !c.created.length && !c.patched.length && !Object.keys(c.removed).length

/** Joins the steps of one gesture (a drag writes many times) into one entry. */
export function combine(a: Changeset | null, b: Changeset): Changeset {
  if (!a) return b
  const at = new Map(a.patched.map(p => [p.id + '\0' + p.k, { ...p }]))
  for (const p of b.patched) { const q = at.get(p.id + '\0' + p.k); q ? (q.after = p.after) : at.set(p.id + '\0' + p.k, { ...p }) }
  const made = new Set([...a.created, ...b.created])
  return { by: b.by, created: [...made], patched: [...at.values()].filter(p => !made.has(p.id) && !same(p.before, p.after)), removed: { ...a.removed, ...b.removed } }
}

/* ---------- runs: results that belong to everyone, so their undo record travels in the document ---------- */
export function applyRun(d: Y.Doc, run: Omit<Run, 'state' | 'at'>, ops: Ops, origin: any = run.id) {
  const R = runsOf(d); if (R.has(run.id)) return false // delivered twice
  d.transact(() => {
    const cs = apply(d, 'run:' + run.id, ops, origin)
    R.set(run.id, { ...run, at: new Date().toISOString(), state: 'applied', ...(run.version ? {} : { cs }) })
    const old = [...R.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(20)
    for (const r of old) R.delete(r.id)
  }, origin)
  return true
}
export function flipRun(d: Y.Doc, id: string, by: string, to: 'undone' | 'applied', origin: any = by): { kept: string[] } | null {
  const run = runsOf(d).get(id); if (!run?.cs || run.state === to) return null
  let kept: string[] = []
  d.transact(() => {
    const r = revert(d, by, run.cs!, origin); kept = r.kept
    runsOf(d).set(id, { ...run, state: to, cs: r.inverse })
  }, origin)
  return { kept }
}

/* ---------- restore moves forward: the difference becomes a new edit ---------- */
export function difference(now: BoardObject[], then: BoardObject[]) {
  const a = new Map(now.map(o => [o.id, o])), b = new Map(then.map(o => [o.id, o])), ops = { create: {} as Record<string, ObjectJson>, patch: {} as Patch, remove: [] as string[] }
  for (const [id, o] of b) {
    const cur = a.get(id) as any; const { id: _, by, at, ...rest } = o as any
    if (!cur) { ops.create[id] = rest; continue }
    for (const k of new Set([...Object.keys(rest), ...Object.keys(cur)])) if (!['id', 'by', 'at'].includes(k) && !same(plain(cur[k]), plain(rest[k]))) (ops.patch[id] ??= {})[k] = rest[k] ?? null
  }
  for (const id of a.keys()) if (!b.has(id)) ops.remove.push(id)
  return ops
}
export function docFrom(...updates: Uint8Array[]) { const d = new Y.Doc(); d.transact(() => updates.forEach(u => Y.applyUpdate(d, u))); return d }
