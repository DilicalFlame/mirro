import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { apply, applyRun, boundsOf, clusterLayout, combine, connectorPoints, difference, docFrom, flipRun, listObjects, objectsOf, overlaps, removal, revert, template, toSvg, valid } from '@mirro/board'

const sync = (...ds: Y.Doc[]) => { for (let i = 0; i < 2; i++) for (const a of ds) for (const b of ds) if (a !== b) Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b))) }
const get = (d: Y.Doc, id: string) => listObjects(d).find(o => o.id === id)
const note = (x = 0, text = '') => ({ type: 'sticky' as const, x, y: 0, text })
const pair = () => [new Y.Doc(), new Y.Doc()]
let n = 0; const id = () => 'o_' + n++

test('undo keeps what somebody else has changed since', () => {
  const [a, b] = pair()
  const c1 = apply(a, 'ana', { create: { s: note(0, 'plan') } }), c2 = apply(a, 'ana', { patch: { s: { x: 7 } } }); sync(a, b)
  apply(b, 'ben', { patch: { s: { x: 8 } } }); sync(a, b)
  expect(revert(a, 'ana', c2).kept).toEqual(['s'])
  expect(revert(a, 'ana', c1).kept).toEqual(['s'])
  sync(a, b); expect(get(b, 's')!.x).toBe(8)
})
test('a run is undone by anyone, by two people at once, and redone', () => {
  const [a, b] = pair(); apply(a, 'ana', { create: { s: note(0) } }); sync(a, b)
  const run = { id: 'j1', kind: 'cluster', label: '', who: 'ana', name: 'Ana' }, ops = { create: { f: { type: 'frame' as const, x: 1, y: 0, text: 'T' }, g: { type: 'frame' as const, x: 2, y: 0 } }, patch: { s: { x: 500 } } }
  expect(applyRun(a, run, ops)).toBe(true); expect(applyRun(a, run, ops)).toBe(false); sync(a, b)
  apply(b, 'ben', { patch: { g: { x: 3 } } }); sync(a, b)
  expect(flipRun(a, 'j1', 'ana', 'undone')!.kept).toEqual(['g']); flipRun(b, 'j1', 'ben', 'undone'); sync(a, b)
  expect(a.toJSON()).toEqual(b.toJSON()); expect(get(a, 'f')).toBeUndefined(); expect(get(a, 'g')!.x).toBe(3); expect(get(a, 's')!.x).toBe(0)
  flipRun(b, 'j1', 'ben', 'applied'); sync(a, b); expect(get(a, 'f')!.text).toBe('T'); expect(get(a, 's')!.x).toBe(500)
})
test('two concurrent drags end at one person’s position', () => {
  for (let i = 0; i < 200; i++) {
    const [a, b] = pair(); apply(a, 'a', { create: { s: note() } }); sync(a, b)
    for (let k = 0; k <= i % 6; k++) { apply(a, 'a', { patch: { s: { x: 100 + k, y: 40 + k } } }); apply(b, 'b', { patch: { s: { x: 200 + k, y: 90 + k } } }) }
    sync(a, b); const s = get(a, 's')!; expect(s).toEqual(get(b, 's')); expect(s.x - s.y === 60 || s.x - s.y === 110).toBe(true)
  }
})
test('six replicas with partial exchanges converge and lose nothing', () => {
  const seed = Date.now() % 1e6; let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647
  const ds = Array.from({ length: 6 }, () => new Y.Doc()), made = new Set<string>(), gone = new Set<string>()
  for (let i = 0; i < 1200; i++) {
    const k = Math.floor(rnd() * 6), d = ds[k], ids = [...objectsOf(d).keys()], p = rnd(), t = ids[Math.floor(rnd() * ids.length)]
    if (p < 0.5 || !t) { const x = id(); made.add(x); apply(d, 'u' + k, { create: { [x]: note(rnd() * 99, 'n') } }) }
    else if (p < 0.75) apply(d, 'u' + k, { patch: { [t]: { x: rnd() * 99, y: rnd() * 99 } } })
    else if (p < 0.95) apply(d, 'u' + k, { patch: { [t]: { text: 'n' + rnd() } } })
    else { gone.add(t); apply(d, 'u' + k, { remove: [t] }) }
    if (rnd() < 0.1) Y.applyUpdate(ds[Math.floor(rnd() * 6)], Y.encodeStateAsUpdate(d))
  }
  sync(...ds); const all = ds.map(d => JSON.stringify(listObjects(d)))
  expect(new Set(all).size, 'seed ' + seed).toBe(1); expect(new Set(listObjects(ds[0]).map(o => o.id)), 'seed ' + seed).toEqual(new Set([...made].filter(x => !gone.has(x))))
})
test('text patches keep the letters someone else is typing', () => {
  const [a, b] = pair(); apply(a, 'a', { create: { s: note(0, 'CI is slow') } }); sync(a, b)
  apply(a, 'a', { patch: { s: { text: 'CI is very slow' } } }); apply(b, 'b', { patch: { s: { text: 'CI is slow today' } } }); sync(a, b)
  expect(get(a, 's')!.text).toBe('CI is very slow today')
})
test('restore gives exactly the old objects, undoing it gives the present back', () => {
  const d = new Y.Doc(); apply(d, 'a', { create: { p: note(1, 'one'), q: { ...note(2), frame: 'f' } } }); const v = docFrom(Y.encodeStateAsUpdate(d)), strip = (d: Y.Doc) => listObjects(d).map(({ by, at, ...o }) => o)
  apply(d, 'b', { patch: { p: { x: 50, text: 'two', from: { id: 'q' } }, q: { frame: null } }, remove: [], create: { z: note(9) } }); const now = strip(d)
  const cs = apply(d, 'a', difference(listObjects(d), listObjects(v))); expect(strip(d)).toEqual(strip(v))
  revert(d, 'a', cs); expect(strip(d)).toEqual(now)
})
test('one gesture is one entry', () => {
  const d = new Y.Doc(); apply(d, 'a', { create: { s: note(0) } }); let cs = null
  for (const x of [5, 9, 20]) cs = combine(cs, apply(d, 'a', { patch: { s: { x, y: x } } }))
  expect(cs!.patched).toHaveLength(2); revert(d, 'a', cs!); expect(get(d, 's')!.x).toBe(0)
  let made = combine(apply(d, 'a', { create: { t: note(0) } }), apply(d, 'a', { patch: { t: { text: 'hi' } } })); revert(d, 'a', made); expect(get(d, 't')).toBeUndefined()
})
test('connectors stay after a shape is deleted, with a free end where it was', () => {
  const d = new Y.Doc(); apply(d, 'a', { create: { p: { ...note(0), type: 'rect' }, q: { ...note(400), type: 'rect' }, c: { type: 'connector', x: 0, y: 0, from: { id: 'p' }, to: { id: 'q' } } } })
  const all = listObjects(d), g = (l: any[]) => (i: string) => l.find(o => o.id === i), before = connectorPoints(get(d, 'c')!, g(all)); expect(before[0]).toEqual([160, 45])
  apply(d, 'a', removal(all, g(all), ['q'])); const c = get(d, 'c')!; expect(c.to).toBeUndefined(); const after = connectorPoints(c, g(listObjects(d))); expect(after.at(-1)).toEqual(before.at(-1))
})
test('clusters never overlap and place every note once', () => {
  for (const count of [3, 10, 37, 120]) {
    const notes = Array.from({ length: count }, (_, i) => ({ id: 'n' + i, type: 'sticky', x: (i * 37) % 900, y: (i * 91) % 700, w: 160, h: 140, text: '', fill: 'canary', z: 'a0' })) as any[]
    const themes = [0, 1, 2].map(t => ({ title: 'T' + t, ids: notes.filter((_, i) => i % 3 === t).map(o => o.id) })), wall = [{ x: 0, y: 0, w: 500, h: 500 }]
    const { ops } = clusterLayout(notes, themes, wall, id), frames = Object.values(ops.create) as any[]
    expect(Object.keys(ops.patch)).toHaveLength(count)
    const placed = Object.values(ops.patch).map((p: any) => ({ x: p.x, y: p.y, w: 160, h: 140 }))
    for (const set of [frames, placed]) set.forEach((a, i) => set.slice(i + 1).forEach(b => expect(overlaps(a, b)).toBe(false)))
    expect(overlaps(boundsOf(frames)!, wall[0])).toBe(false)
  }
})
test('templates are valid boards and svg escapes text', () => {
  for (const k of ['retro', 'journey', 'system', 'brainstorm', 'decision'] as const) { const d = new Y.Doc(), t = template(k, id); apply(d, 'a', { create: t }); expect(listObjects(d)).toHaveLength(Object.keys(t).length) }
  const d = new Y.Doc(); apply(d, 'a', { create: { s: note(0, '<script>alert("x")</script>') } }); expect(toSvg(listObjects(d))).not.toContain('<script')
  expect(valid({ ...get(d, 's'), x: NaN })).toBe(false); expect(valid({ ...get(d, 's'), fill: 'url(javascript:1)' })).toBe(false)
})
