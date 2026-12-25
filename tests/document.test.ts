import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { isPublic } from '@mirro/contracts/server'
import { about, framed, mayFrame, standalone } from '../apps/api/frame.ts'
import { FILLS, GRIDS, PALETTE, PLAIN, SHAPES, STROKES, THEMES, contrast, inkOn, paletteOf, type BoardObject, type ThemeId } from '@mirro/contracts'
import { fromExcalidraw as excali, fromMermaid, mirrored, address, addLine, cellAt, fitRows, fromSheet, gridOf, moveLine, removeLine, roughly, siteOf, sizeLine, wordsOf, upright, reboxed, leaning, extent, anchor, apply, applyRun, boundsOf, clusterLayout, combine, complete, connectorPoints, difference, docFrom, flipRun, fromExcalidraw, guess, inkBox, inkPoints, insideOutline, listObjects, lookOf, objectsOf, outline, overlaps, removal, revert, template, toSvg, valid } from '@mirro/board'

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

/* ---------- looks, shapes and drawings ---------- */
test('every theme keeps text and lines readable on every colour', () => {
  for (const theme of Object.keys(THEMES) as ThemeId[]) for (const mine of theme === 'paper' ? [false, true] : [false]) {
    const P = paletteOf({ ...PLAIN, theme }, mine), at = `${theme}${mine ? ' at night' : ''}`; for (const v of Object.values(P)) expect(v, at).toMatch(/^#[0-9A-F]{6}$/i)
    for (const f of FILLS) if (P[f]) expect(contrast(P[f], inkOn(P[f], P.ink)), `${at}: text on ${f}`).toBeGreaterThanOrEqual(4.5)
    for (const k of ['ink', 'slate', 'cobalt', 'red', 'orange', 'green', 'purple']) expect(contrast(P[k], P.canvas), `${at}: ${k} on the board`).toBeGreaterThanOrEqual(k === 'orange' ? 3 : 4)
  }
  for (const c of [...FILLS, ...STROKES]) if (c !== 'none') expect(PALETTE[c], c).toBeTruthy()
})
test('a look from a stranger falls back to the plain one', () => {
  const d = new Y.Doc(), m = d.getMap('meta'); expect(lookOf(d)).toEqual(PLAIN)
  m.set('theme', 'constructor'); m.set('grid', { a: 1 }); m.set('hand', 'yes'); expect(lookOf(d)).toEqual(PLAIN)
  m.set('theme', 'chalk'); m.set('grid', GRIDS[1]); m.set('hand', true); expect(lookOf(d)).toEqual({ theme: 'chalk', grid: 'grid', hand: true })
})
test('drawings and pictures are checked like everything else', () => {
  const o = { id: 'a', x: 0, y: 0, w: 80, h: 80, text: '', fill: 'none', z: 'a0' }, draw = (pts: any) => valid({ ...o, type: 'draw', pts })
  expect(draw([0, 0, 10000, 10000])).toBe(true); for (const bad of [undefined, [], [1, 2, 3], [0, 0, 1, 10001], [0, 0, 1.5, 2], [0, 0, NaN, 1], Array(4002).fill(1)]) expect(draw(bad)).toBe(false)
  expect(valid({ ...o, type: 'image', src: 'f_' + 'a'.repeat(32) })).toBe(true); for (const src of [undefined, 'https://example.test/x.png', 'f_../../me']) expect(valid({ ...o, type: 'image', src })).toBe(false)
})
test('a stroke keeps its place and size, however long it is', () => {
  const l = Array.from({ length: 9000 }, (_, i): [number, number] => [100 + i / 10, 50 + 40 * Math.sin(i / 7)]), b = inkBox(l, 0.1, 4000); expect(b.pts.length).toBeLessThanOrEqual(4000); expect(b.x).toBeCloseTo(100); expect(b.w).toBeCloseTo(899.9, 0)
  const back = inkPoints(b); expect(back[0][0]).toBeCloseTo(100, 0); expect(back.at(-1)![0]).toBeCloseTo(999.9, 0); for (const one of [[[5, 5]], [[0, 0], [90, 0]]] as [number, number][][]) expect(valid({ id: 'a', type: 'draw', text: '', fill: 'none', z: 'a0', ...inkBox(one, 1, 4000) })).toBe(true)
})
test('a held stroke becomes the shape it was meant to be', () => {
  const round = (pts: [number, number][]) => pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length]; return Array.from({ length: 20 }, (_, k): [number, number] => [p[0] + ((q[0] - p[0]) * k) / 20 + Math.sin(k * 5 + i) * 2, p[1] + ((q[1] - p[1]) * k) / 20 + Math.cos(k * 3 + i) * 2]) })
  const kind = (pts: [number, number][]) => guess(pts)?.kind
  expect(kind(round([[0, 0], [200, 4], [196, 120], [2, 118]]))).toBe('rect'); expect(kind(round([[100, 0], [200, 60], [100, 120], [0, 60]]))).toBe('diamond'); expect(kind(round([[100, 0], [200, 120], [0, 120]]))).toBe('triangle')
  expect(kind(Array.from({ length: 60 }, (_, i) => [100 + 100 * Math.cos(i / 9.6), 60 + 60 * Math.sin(i / 9.6)]))).toBe('ellipse'); expect(kind(Array.from({ length: 30 }, (_, i) => [i * 8, i * 3 + Math.sin(i)]))).toBe('line')
  expect(kind(Array.from({ length: 80 }, (_, i) => [i * 4, 40 * Math.sin(i / 5)]))).toBeUndefined() // a wave stays a wave
})
test('lines join a shape at its edge, not at its box', () => {
  const box = { x: 0, y: 0, w: 200, h: 100, type: 'rect' as const }, get = (o: any) => (i: string) => (i === 'a' ? o : { x: 400, y: 0, w: 100, h: 100 }) as any
  expect(anchor({ ...box, style: { shape: 'triangle' } }, 'e')[0]).toBeCloseTo(150); expect(anchor(box, 'e')).toEqual([200, 50])
  for (const shape of SHAPES) { const o = { ...box, style: { shape } }, { pts } = outline(o); expect(insideOutline(pts, 100, 50), shape).toBe(true); expect(insideOutline(pts, 1, 1) && shape !== 'bubble', shape).toBe(false); for (const p of pts) { expect(p[0]).toBeGreaterThan(-0.5); expect(p[0]).toBeLessThan(200.5); expect(p[1]).toBeGreaterThan(-0.5); expect(p[1]).toBeLessThan(100.5) } }
  const c = connectorPoints({ x: 0, y: 0, w: 0, h: 0, from: { id: 'a' }, to: { id: 'b' }, style: { route: 'curve' } }, get({ ...box, style: { shape: 'diamond' } })); expect(c[0]).toEqual([200, 50]); expect(c.at(-1)).toEqual([400, 50])
})
test('both looks export every kind of object, the same way each time', () => {
  const list = [...SHAPES.map((shape, i) => ({ type: 'rect', style: { shape, stroke: 'red', width: 2 }, x: i * 200 })), { type: 'ellipse', x: 0 }, { type: 'sticky', x: 0, fill: 'mint' }, { type: 'draw', x: 0, pts: [0, 0, 5000, 9000, 10000, 0] }, { type: 'image', x: 0, src: 'f_' + 'b'.repeat(32) }, { type: 'connector', x: 0, w: 90, h: 40, style: { route: 'curve', dash: true } }].map((o, i) => ({ id: 'o' + i, y: 0, w: 160, h: 90, text: 'a & b', fill: 'white', z: 'a' + i, ...o })) as unknown as BoardObject[]
  for (const hand of [false, true]) for (const theme of ['paper', 'chalk'] as const) { const svg = () => toSvg(list, { look: { ...PLAIN, theme, hand }, image: () => 'data:image/png;base64,AA==' }); expect(svg()).toBe(svg()); expect(svg()).not.toMatch(/NaN|undefined|Infinity/) }
})

test('a turned object is measured, joined and resized as it is seen', () => {
  const o = { x: 0, y: 0, w: 200, h: 100, type: 'rect' as const, turn: 90 }, near = (a: number[], b: number[]) => a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 4)), get = (i: string) => (i === 'a' ? o : { x: 400, y: 0, w: 100, h: 100 }) as any
  const e = extent(o as any, get); near([e.x, e.y, e.w, e.h], [50, -50, 100, 200]); expect(extent({ ...o, type: 'frame' } as any, get)).toMatchObject({ w: 200, h: 100 })
  near(anchor(o, 'n'), [100, -50]); near(anchor(o, 'e'), [150, 50]); near(connectorPoints({ x: 0, y: 0, w: 0, h: 0, from: { id: 'a' }, to: { id: 'b' } }, get)[0], [150, 50])
  for (const turn of [0, 30, 200, -75]) { const a = { ...o, turn }, b = { ...a, ...reboxed(a, { x: 0, y: 0, w: 320, h: 170 }) }; near(leaning(b, [b.x, b.y]), leaning(a, [0, 0])); near(upright(a, leaning(a, [3, 7])), [3, 7]) } // the corner that was not pulled stays
  const whole = { id: 'a', text: 'Hi', fill: 'mint', z: 'a0', ...o }; for (const [turn, ok] of [[45.5, true], [undefined, true], [361, false], [NaN, false], ['9', false]]) expect(valid({ ...whole, turn }), String(turn)).toBe(ok)
  expect(toSvg([{ ...whole, turn: 30 } as any])).toContain('<g transform="rotate(30 100 50)">'); expect(toSvg([{ ...whole, turn: undefined } as any])).not.toContain('rotate')
})

test('an Excalidraw file becomes objects of ours, and other files are refused', () => {
  const base = { x: 0, y: 0, width: 100, height: 60, strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 1, angle: 0 }, file = { type: 'excalidraw', elements: [
    { ...base, id: 'a', type: 'rectangle', backgroundColor: '#b2f2bb', strokeColor: '#e03131' }, { ...base, id: 't', type: 'text', containerId: 'a', text: 'Start' }, { ...base, id: 'b', type: 'diamond', x: 300, angle: 1 },
    { ...base, id: 'c', type: 'arrow', points: [[100, 30], [300, 30]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow' }, { ...base, id: 'd', type: 'freedraw', points: [[0, 0], [20, 30], [50, 10]] },
    { ...base, id: 'e', type: 'text', text: 'Alone', fontSize: 28, link: 'javascript:alert(1)' }, { ...base, id: 'f', type: 'image', fileId: 'p' }, { ...base, id: 'g', type: 'rectangle', isDeleted: true }, { id: 'h', type: 'rectangle', x: 'no', width: null }, null, 7], files: { p: { dataURL: 'data:image/png;base64,AA==' } } }
  const r = fromExcalidraw(JSON.stringify(file))!, by = Object.fromEntries(r.objects.map(o => [o.id, o])); expect(Object.keys(by)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'h']); expect(r.hand).toBe(true); expect(by.b.turn).toBeCloseTo(57.3)
  expect(by.a).toMatchObject({ type: 'rect', text: 'Start', fill: 'mint', style: { stroke: 'red' } }); expect(by.b.style).toEqual({ shape: 'diamond' }); expect(by.c).toMatchObject({ type: 'connector', from: { id: 'a' }, to: { id: 'b' }, style: { arrow: 'end', route: 'straight' } }); expect(by.e.style).toEqual({ size: 28, align: 'left' }); expect(by.f.file).toBe('p')
  const fill = (backgroundColor: string) => fromExcalidraw(JSON.stringify({ type: 'excalidraw/clipboard', elements: [{ ...base, id: 'a', type: 'ellipse', backgroundColor }] }))!.objects[0].fill; expect(['#a5d8ff', '#ffec99', '#ffc9c9', '#b2f2bb', '#d0bfff', '#e9ecef', '#fff', 'transparent'].map(fill)).toEqual(['cobalt-soft', 'canary', 'rose', 'mint', 'lilac', 'mist', 'white', 'none'])
  for (const { file, ...o } of r.objects) expect(valid({ ...complete({ ...o, ...(file ? { src: 'f_' + 'a'.repeat(32) } : {}) }, 'me', 'a0'), id: o.id }), o.id).toBe(true)
  for (const bad of ['', '{', '[]', '{"type":"excalidraw"}', '{"type":"other","elements":[]}', 'null']) expect(fromExcalidraw(bad)).toBeNull()
})
test('a table: people add rows, fill cells and move columns at the same time, and nothing is lost', () => {
  const [a, b] = pair(), T = (d: Y.Doc) => get(d, 't')!, say = (d: Y.Doc) => gridOf(T(d)).cells.map(r => r.map(c => c.text)); let k = 0
  const row = (d: Y.Doc, who: string, at: number) => { const id = 'n' + k++; apply(d, who, { patch: { t: addLine(T(d), 'r', at, id)! } }); return id }
  apply(a, 'ana', { create: { t: { type: 'table', x: 10, y: 20, cells: [['Task', 'Who'], ['Cache', 'Ana']] } } }); sync(a, b); expect(T(a)).toMatchObject({ w: 280, h: 80, fill: 'cobalt-soft' }); expect(wordsOf(T(b))).toBe('Task\tWho\nCache\tAna')
  const [x, y] = [row(a, 'ana', 1), row(b, 'ben', 1)], z = row(b, 'ben', 1), typed = apply(b, 'ben', { patch: { t: { [`t:${y}:0`]: 'Deploy', 't:1:1': 'Ben' } } }); apply(a, 'ana', { patch: { t: { [`t:${x}:1`]: 'Tariq' } } })
  apply(a, 'ana', { patch: { t: moveLine(T(a), 'c', '1', -1)! } }); sync(a, b); expect(say(a)).toEqual(say(b)); expect(gridOf(T(a)).rows.map(r => r.id).sort()).toEqual(['0', '1', x, y, z].sort())
  expect(say(a)[0]).toEqual(['Who', 'Task']); expect(say(a).at(-1)).toEqual(['Ben', 'Cache']); expect(say(a)).toContainEqual(['Tariq', '']); expect(say(a)).toContainEqual(['', 'Deploy'])
  // between two rows that were put in the same place, there is still room
  const mid = row(a, 'ana', 2), at = gridOf(T(a)).rows.findIndex(r => r.id === mid); expect(at).toBeGreaterThan(1); expect(at).toBeLessThan(5)
  // undo of one cell leaves what others wrote, and a removed row comes back with its words
  sync(a, b); expect(revert(b, 'ben', typed).kept).toEqual([]); sync(a, b); expect(say(a).flat()).toContain('Ana'); expect(say(a).flat()).toContain('Tariq'); expect(say(a).flat()).not.toContain('Deploy')
  const was = say(a), gone = apply(a, 'ana', { patch: { t: removeLine(T(a), 'r', x)! } }); expect(say(a).flat()).not.toContain('Tariq'); revert(a, 'ana', gone); expect(say(a)).toEqual(was)
  // down to nothing together: still a table that can be read and drawn, not one the server throws away
  const [c, d] = pair(); apply(c, 'c', { create: { t: { type: 'table', x: 0, y: 0, cells: [['a'], ['b']] } } }); sync(c, d); apply(c, 'c', { patch: { t: removeLine(T(c), 'r', '0')! } }); apply(d, 'd', { patch: { t: removeLine(T(d), 'r', '1')! } }); sync(c, d); expect(valid(T(c))).toBe(true); expect(toSvg([T(c)])).toContain('<svg'); expect(cellAt(T(c), [5, 5])).toBeNull()
})
test('a table: sizes, cells under a point when turned, and what a spreadsheet copies', () => {
  const o = (more: object = {}) => ({ ...complete({ type: 'table', x: 100, y: 100, cells: [['a', 'b', 'c'], ['d', 'e', 'f']], ...more }, 'x', 'a0'), id: 't' }) as BoardObject, t = o(), wide = { ...t, ...sizeLine(t, 'c', '0', 240) } as BoardObject
  expect(gridOf(t).xs).toEqual([100, 240, 380, 520]); expect(gridOf(wide).xs.map(Math.round)).toEqual([100, 340, 480, 620]); expect(wide.w).toBe(520)
  for (const turn of [0, 90, 217]) { const q = o({ turn }), g = gridOf(q); expect(cellAt(q, leaning(q, [g.xs[1] + 9, g.ys[1] + 9]))).toEqual({ r: '1', c: '1' }); const big = { ...q, ...sizeLine(q, 'c', '2', 400) } as BoardObject, near = leaning(big, [big.x, big.y]); leaning(q, [q.x, q.y]).forEach((n, i) => expect(near[i]).toBeCloseTo(n)) }
  const long = { ...t, 't:1:1': 'word '.repeat(60) } as BoardObject, tall = { ...long, ...fitRows(long, roughly) } as BoardObject; expect(tall.h).toBeGreaterThan(200); expect(gridOf(tall).ys[1]).toBeCloseTo(140); expect(fitRows(tall, roughly)).toEqual({})
  expect(fromSheet('a\tb\r\n"two\nlines"\t"say ""hi"""\r\n')).toEqual([['a', 'b'], ['two\nlines', 'say "hi"']]); expect(fromSheet('if (x) {\n\ty()\n}')).toBeNull(); expect(fromSheet('\tone\n\ttwo')).toBeNull()
  const odd = o({ cells: [['a\tb', 'x\ny'], ['"', '']] }); expect(fromSheet(wordsOf(odd))).toEqual([['a\tb', 'x\ny'], ['"', '']])
  expect(valid({ ...t, 'r:9': { z: 'a5', s: -1 } })).toBe(false); expect(valid({ ...t, 'c:9': 'no' })).toBe(false); expect(valid({ ...t, 't:0:0': 'x'.repeat(1001) })).toBe(false)
  expect(toSvg([o({ cells: [['<b>', '&']] })])).toContain('&lt;b&gt;')
})
test('web pages: the address to show, and none that could run a script', () => {
  const at = (u: string) => siteOf(u, 'https://mirro.example').src
  expect(at('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42'); expect(at('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'); expect(at('https://vimeo.com/76979871')).toBe('https://player.vimeo.com/video/76979871')
  expect(at('https://docs.google.com/spreadsheets/d/abc123/edit#gid=0')).toBe('https://docs.google.com/spreadsheets/d/abc123/preview'); expect(at('https://open.spotify.com/intl-de/track/abc')).toBe('https://open.spotify.com/embed/track/abc'); expect(at('https://www.figma.com/design/KEY/Name?node-id=1-2')).toBe('https://embed.figma.com/design/KEY/Name?node-id=1-2&embed-host=mirro')
  expect(at('https://example.com/a')).toBe('https://example.com/a'); expect(at('http://example.com/')).toBeNull(); expect(at('https://mirro.example/b/x')).toBeNull(); expect(at('https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ')).toBe('https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ')
  expect(address('example.com/x')).toBe('https://example.com/x'); for (const bad of ['', 'two words', 'javascript:alert(1)', 'data:text/html,x', 'https://user@bank.test', 'hello']) expect(address(bad), bad).toBeNull()
  const e = (link?: string, type = 'embed') => valid({ ...complete({ type: type as any, x: 0, y: 0, style: link ? { link } : undefined }, 'x', 'a0'), id: 'e' }); expect(e('https://example.com')).toBe(true); expect(e()).toBe(false); expect(e('javascript:alert(1)')).toBe(false); expect(e('javascript:alert(1)', 'sticky')).toBe(false); expect(e(undefined, 'sticky')).toBe(true)
})
test('web pages: who allows being shown, and no question ever goes into our own network', async () => {
  const own = 'https://mirro.example', csp = (v: string | string[]) => mayFrame({ 'content-security-policy': v, 'x-frame-options': 'DENY' }, own)
  for (const v of ['SAMEORIGIN', 'deny', 'SAMEORIGIN, SAMEORIGIN']) expect(mayFrame({ 'x-frame-options': v }, own), v).toBe(false); for (const v of [undefined, 'ALLOWALL', 'allow-from https://a.test']) expect(mayFrame({ 'x-frame-options': v }, own), v).toBe(true)
  for (const v of ['frame-ancestors *', "default-src 'none'; frame-ancestors https:", 'frame-ancestors a.test https://mirro.example', 'frame-ancestors mirro.example:443', 'frame-ancestors *.example']) expect(csp(v), v).toBe(true)
  for (const v of ["frame-ancestors 'none'", "frame-ancestors 'self'", 'frame-ancestors', 'frame-ancestors *.mirro.example', 'frame-ancestors https://mirro.example:8443', "frame-ancestors *, frame-ancestors 'self'", "default-src 'self'"]) expect(csp(v), v).toBe(false); expect(csp(['frame-ancestors *', "frame-ancestors 'none'"])).toBe(false)
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:1::1', 'x']) expect(isPublic(ip), ip).toBe(false)
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) expect(isPublic(ip), ip).toBe(true)
  let hits = 0; const { createServer } = await import('node:net'), s = createServer(c => { hits++; c.destroy() }); await new Promise<void>(r => s.on('error', () => r()).listen(443, '127.0.0.1', r)); try { for (const u of ['https://127.0.0.1/', 'https://localhost/', 'https://2130706433/', 'https://[::ffff:127.0.0.1]/']) expect(await framed(u, own), u).toBe(true); expect(hits).toBe(0) } finally { s.close() }
})
test('what a page says of itself, and a card that shows it', () => {
  const p = about(`<html><head><title>Plain &amp; simple</title><meta content='Shop &#39;24 &#x2014; news' property="og:title"><META property=og:image content="/pic.jpg?a=1&amp;b=2"><link rel="apple-touch-icon" href="http://cdn.test/i.png"><meta itemprop="image" content="javascript:alert(1)"></head>`, 'https://shop.test/x/y')
  expect(p.title).toBe("Shop '24 \u2014 news"); expect(p.pictures.slice(0, 1)).toEqual(['https://shop.test/pic.jpg?a=1&b=2']); expect(p.pictures).toContain('https://cdn.test/i.png'); expect(about('<title>\n Just  this </title>', 'https://a.test')).toEqual({ title: 'Just this', pictures: [] })
  const at = performance.now(); about('<meta '.repeat(100_000), 'https://a.test'); about('<title '.repeat(80_000), 'https://a.test'); expect(performance.now() - at).toBeLessThan(10_000) // under a second alone; this only catches time that grows with the square
  const src = 'f_' + 'a'.repeat(32), e = (src?: string) => ({ ...complete({ type: 'embed', x: 0, y: 0, src, style: { link: 'https://a.test/' } }, 'x', 'a0'), id: 'e' }) as BoardObject; expect(valid(e(src))).toBe(true); expect(valid(e())).toBe(true); expect(valid(e('https://evil.test/x.png'))).toBe(false)
  expect(toSvg([e(src)], { image: () => 'data:pic' })).toContain('href="data:pic"'); expect(toSvg([e(src)])).not.toContain('<image')
  const g = (u: string) => siteOf(u).src; expect(g('https://www.google.com/')).toBe('https://www.google.com/webhp?igu=1'); expect(g('https://google.co.in/search?q=a+b')).toBe('https://google.co.in/search?q=a+b&igu=1'); expect(siteOf('https://google.com').ask).toBe(true); for (const no of ['https://google.com.evil.test/', 'https://maps.google.com/', 'https://google.com/maps']) expect(g(no), no).not.toContain('igu')
})
test('a voice note: sound only with its file, and drawn with its length and caption', () => {
  const v = (j: object) => ({ ...complete({ type: 'audio', x: 0, y: 0, src: 'f_' + 'b'.repeat(32), pts: [0, 5000, 10000, 200], style: { secs: 65 }, text: 'Why we wait', ...j } as any, 'x', 'a0'), id: 'v' }) as BoardObject
  expect(valid(v({}))).toBe(true); for (const bad of [{ src: undefined }, { src: 'https://a.test/x.webm' }, { pts: [1, -2, 3, 4] }]) expect(valid(v(bad)), JSON.stringify(bad)).toBe(false); const svg = toSvg([v({})]); expect(svg).toContain('1:05'); expect(svg).toContain('Why we wait')
})
test('a mirror: twice is as before, words stay, and lines keep to their sides', () => {
  const o = (id: string, j: object) => ({ ...complete({ type: 'rect', x: 0, y: 0, ...j } as any, 'x', 'a0'), id }) as BoardObject, l = [o('a', { x: 0, y: 0, w: 100, h: 50, turn: 30, text: 'A' }), o('b', { x: 300, y: 100, w: 80, h: 80 }), o('d', { type: 'draw', x: 50, y: 200, w: 100, h: 100, pts: [0, 0, 10000, 2500] }), o('i', { type: 'image', x: 200, y: 300, w: 90, h: 60, src: 'f_' + '0'.repeat(32) }), o('l', { type: 'connector', x: 10, y: 20, w: 70, h: -30 }), o('c', { type: 'connector', from: { id: 'a', side: 'e' }, to: { id: 'b', side: 'n' } })]
  for (const k of ['x', 'y'] as const) {
    const once = (m: BoardObject[]) => { const at = new Map(m.map(o => [o.id, o])), p = mirrored(m, k, i => at.get(i)); return m.map(o => ({ ...o, ...p[o.id] }) as BoardObject) }, m = once(l), twice = once(m), at = Object.fromEntries(m.map(o => [o.id, o]))
    twice.forEach((o, i) => { for (const f of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(o[f] - l[i][f]), o.id + f).toBeLessThanOrEqual(1); expect(o.pts).toEqual(l[i].pts); expect(o.turn).toBe(l[i].turn); expect(o.style?.flip).toBeUndefined(); expect(valid(o)).toBe(true) })
    expect(at.a).toMatchObject({ turn: -30, text: 'A' }); expect(at.i.style!.flip).toBe(k); expect(at.d.pts).toEqual(k === 'x' ? [10000, 0, 0, 2500] : [0, 10000, 10000, 7500]); expect([at.c.from!.side, at.c.to!.side]).toEqual(k === 'x' ? ['w', 'n'] : ['e', 's'])
    expect(toSvg(m, { image: () => 'data:x' })).toContain(k === 'x' ? 'scale(-1 1)' : 'scale(1 -1)')
  }
  expect(toSvg([o('f', { style: { opacity: 50 } })])).toContain('<g opacity="0.5">')
})
test('Mermaid: a flowchart becomes shapes and lines; anything else is left alone', () => {
  const f = fromMermaid('```mermaid\nflowchart LR\n  %% note\n  user([User]):::x --> web["Web (app)"] & api\n  subgraph core [Core system]\n    api --> db[(Orders<br/>data)]\n    api -. async .-> q{{Queue}}\n  end\n  q ==> w{Ready?}; w <--> db\n  w -- No --> user\n  w -->|Yes; now| done((End))\n  classDef x fill:#fff\n```')!
  expect(f.direction).toBe('right'); expect(f.groups).toEqual([{ id: 'g0', text: 'Core system' }]); expect(Object.fromEntries(f.nodes.map(n => [n.id, [n.text, n.shape ?? n.type, n.group]]))).toMatchObject({ user: ['User', 'pill', undefined], web: ['Web (app)', 'rect', undefined], api: ['api', 'rect', 'g0'], db: ['Orders\ndata', 'cylinder', 'g0'], q: ['Queue', 'hexagon', 'g0'], w: ['Ready?', 'diamond', undefined] })
  expect(f.edges.map(e => [e.from, e.to, e.text, e.arrow, !!e.dash, !!e.wide])).toEqual(expect.arrayContaining([['user', 'web', '', 'end', false, false], ['user', 'api', '', 'end', false, false], ['api', 'q', 'async', 'end', true, false], ['q', 'w', '', 'end', false, true], ['w', 'db', '', 'both', false, false], ['w', 'user', 'No', 'end', false, false]]))
  expect(fromMermaid('graph TD\nA-->B-->C\nx---y')!.edges.map(e => e.from + e.to + e.arrow)).toEqual(['ABend', 'BCend', 'xynone'])
  for (const no of ['sequenceDiagram\nA->>B: hi', 'graph of the year\nwas nice', 'hello', '---\nlist', 'graph TD']) expect(fromMermaid(no), no).toBeNull()
  const at = performance.now(); fromMermaid('graph TD\n' + 'A -- ' + 'x '.repeat(25_000)); expect(performance.now() - at).toBeLessThan(2000)
})
test('Excalidraw: groups and opacity come along', () => { const e = (id: string) => ({ id, type: 'rectangle', x: 0, y: 0, width: 50, height: 50, groupIds: ['in', 'out'], opacity: 40 }); expect(excali(JSON.stringify({ type: 'excalidraw', elements: [e('a'), e('b')] }))!.objects.map(o => o.style)).toEqual([{ group: 'out', opacity: 40 }, { group: 'out', opacity: 40 }]) })

test('a copy of a page stands on its own: its addresses lead home, and only our own script may run', () => {
  const c = standalone('<!DOCTYPE html PUBLIC "x"><html lang="de"><head><META http-equiv="Refresh" content="0;url=/x"><meta http-equiv=Content-Security-Policy content="script-src *"><meta charset="utf-8"><base href="/sub/?a=1&amp;b=2"><script>stolen()</script></head><body>Hi</body></html>', 'https://a.test/page', 'NONCE')
  expect(c.startsWith(`<!doctype html><meta http-equiv="content-security-policy" content="script-src 'nonce-NONCE';`)).toBe(true); expect(c).toContain('<base href="https://a.test/sub/?a=1&amp;b=2">'); expect(c.match(/http-equiv/gi)).toHaveLength(1); expect(c).toContain('<meta charset="utf-8">'); expect(c.match(/<!doctype/gi)).toHaveLength(1)
  expect(standalone('<base href="javascript:alert(1)">', 'https://a.test/"><script>')).toContain('<base href="https://a.test/&quot;><script>">'); expect(standalone('', 'https://a.test/')).not.toBe(standalone('', 'https://a.test/'))
  const at = performance.now(); standalone('<meta '.repeat(600_000), 'https://a.test'); standalone('<base '.repeat(600_000), 'https://a.test'); expect(performance.now() - at).toBeLessThan(1500)
})
