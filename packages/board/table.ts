import { LIMITS, type BoardObject, type Line } from '@mirro/contracts'
import { generateKeyBetween } from 'fractional-indexing'
import { byZ, type ObjectJson } from './doc.ts'
import { reboxed, turnOf, upright, type Pt } from './geometry.ts'
import { fit, type Measure } from './svg.ts'

/* A table keeps every row, column and cell under a key of its own, so people who add rows or fill cells at the same time never overwrite each other:
   `r:<row>` and `c:<column>` hold a place in the order and a share of the size, `t:<row>:<column>` holds text. */
type Kind = 'r' | 'c'
type Named = Line & { id: string }
/** `xs` and `ys` are the edges, one more than there are columns and rows. A cell is a piece of text with room around it. */
export type Grid = { rows: Named[]; cols: Named[]; xs: number[]; ys: number[]; cells: BoardObject[][] }
export const ROW = 40, COLUMN = 140, CELL = { size: 14, side: 10, top: 7 }
export const cellKey = (r: string, c: string) => `t:${r}:${c}` as const
const linesOf = (o: any, k: Kind): Named[] => Object.keys(o).filter(x => x.startsWith(k + ':') && o[x]).map(x => ({ ...o[x], id: x.slice(2) })).sort(byZ)
const total = (l: Named[]) => l.reduce((n, x) => n + x.s, 0)
const edges = (from: number, size: number, l: Named[]) => { const k = size / (total(l) || 1); let at = from; return [from, ...l.map(x => (at += x.s * k))] }
export const headed = (o: BoardObject) => o.style?.head !== false

const made = new WeakMap<object, Grid>()
export function gridOf(o: BoardObject): Grid {
  let g = made.get(o); if (g) return g
  const rows = linesOf(o, 'r'), cols = linesOf(o, 'c'), xs = edges(o.x, o.w, cols), ys = edges(o.y, o.h, rows)
  const cells = rows.map((r, j) => cols.map((c, i): BoardObject => { const head = !j && headed(o); return { ...EMPTY, x: xs[i] + CELL.side - 2, y: ys[j], w: Math.max(8, xs[i + 1] - xs[i] - 2 * CELL.side + 4), h: ys[j + 1] - ys[j], text: o[cellKey(r.id, c.id)] ?? '', fill: head ? o.fill : 'white', style: { size: CELL.size, bold: head } } }))
  made.set(o, (g = { rows, cols, xs, ys, cells })); return g
}
const EMPTY = { id: '', type: 'text' as const, z: 'a0', by: '', at: '', created_by: '' }

/** The parts of a new table. Its rows are as high as its text needs. */
export function tableOf(cells: string[][], widths: number[] = []): ObjectJson {
  const o: ObjectJson = {}, n = Math.max(...cells.map(r => r.length)); let z: string | null = null
  cells.forEach((row, j) => { o['r:' + j] = { z: (z = generateKeyBetween(z, null)), s: ROW }; row.forEach((t, i) => { if (t) o[cellKey(String(j), String(i))] = t.slice(0, LIMITS.cell) }) })
  z = null; for (let i = 0; i < n; i++) o['c:' + i] = { z: (z = generateKeyBetween(z, null)), s: widths[i] ?? COLUMN }
  return o
}
/** The size at which every row and column is as it was made. */
export const tableSize = (o: ObjectJson): [number, number] => [total(linesOf(o, 'c')), total(linesOf(o, 'r'))]

/** Checked wherever a table arrives. People who add rows at the same moment can pass the limit, so there is room above it. */
export function soundTable(o: any) {
  let r = 0, c = 0
  for (const k in o) {
    const v = o[k]; if (k[1] !== ':' || v == null) continue
    if (k[0] === 't') { if (typeof v !== 'string' || v.length > LIMITS.cell) return false }
    else if (k[0] === 'r' || k[0] === 'c') { if (typeof v.z !== 'string' || !/^[0-9A-Za-z]{1,200}$/.test(v.z) || !(v.s > 0 && v.s <= LIMITS.coord)) return false; k[0] === 'r' ? r++ : c++ }
  }
  return r <= 2 * LIMITS.rows && c <= 2 * LIMITS.cols
}

/* ---------- changes: each gives a patch ---------- */
type Change = Record<string, any>
/** A new size, with the upper left corner where it is seen now. */
const sized = (o: BoardObject, w: number, h: number) => (turnOf(o) ? reboxed(o, { x: o.x, y: o.y, w, h }) : { w, h })
const between = (l: Named[], at: number) => { const lo = l[at - 1]?.z ?? null, hi = l.slice(at).find(x => lo === null || x.z > lo)?.z ?? null; try { return generateKeyBetween(lo, hi) } catch { return (lo ?? '') + 'V' } }
const pick = (o: BoardObject, k: Kind) => { const g = gridOf(o), l = k === 'r' ? g.rows : g.cols, size = k === 'r' ? o.h : o.w; return { g, l, unit: size / (total(l) || 1) } }
/** Sets how large a row or column is, in board units, and the table grows with it. */
export function sizeLine(o: BoardObject, k: Kind, id: string, px: number): Change {
  const { l, unit } = pick(o, k), { id: _, ...line } = l.find(x => x.id === id)!, d = px - line.s * unit
  return { [`${k}:${id}`]: { ...line, s: px / unit }, ...sized(o, k === 'c' ? o.w + d : o.w, k === 'r' ? o.h + d : o.h) }
}
/** A new row or column in front of the one that is `at` now. */
export function addLine(o: BoardObject, k: Kind, at: number, id: string): Change | null {
  const { l, unit } = pick(o, k); if (l.length >= (k === 'r' ? LIMITS.rows : LIMITS.cols)) return null
  const s = k === 'r' ? ROW / unit : l[Math.max(0, at - 1)]?.s ?? 1, d = l.length ? s * unit : 0
  return { [`${k}:${id}`]: { z: between(l, at), s }, ...sized(o, k === 'c' ? o.w + d : o.w, k === 'r' ? o.h + d : o.h) }
}
/** Null for the last one: then it is the table that should go. */
export function removeLine(o: BoardObject, k: Kind, id: string): Change | null {
  const { g, l, unit } = pick(o, k), gone = l.find(x => x.id === id); if (!gone || l.length < 2) return null
  const d = gone.s * unit, out: Change = { [`${k}:${id}`]: null, ...sized(o, Math.max(8, k === 'c' ? o.w - d : o.w), Math.max(8, k === 'r' ? o.h - d : o.h)) }
  for (const x of k === 'r' ? g.cols : g.rows) { const key = k === 'r' ? cellKey(id, x.id) : cellKey(x.id, id); if (o[key]) out[key] = null }
  return out
}
export function moveLine(o: BoardObject, k: Kind, id: string, by: number): Change | null {
  const { l } = pick(o, k), i = l.findIndex(x => x.id === id), to = i + by; if (i < 0 || to < 0 || to >= l.length) return null
  const { id: _, ...line } = l[i]; return { [`${k}:${id}`]: { ...line, z: between(l.filter(x => x.id !== id), to) } }
}
/** Makes rows higher where their text needs it. Never lower: somebody may have wanted them that way. */
export function fitRows(o: BoardObject, measure: Measure): Change {
  const { g, l, unit } = pick(o, 'r'), out: Change = {}; let more = 0
  l.forEach((r, j) => { const has = r.s * unit, need = Math.max(...g.cells[j].map(c => (c.text ? heightOf(c, measure) : 0)), 0); if (need > has + 0.5) { const { id, ...line } = r; out['r:' + id] = { ...line, s: need / unit }; more += need - has } })
  return more ? { ...out, ...sized(o, o.w, o.h + more) } : out
}
export const heightOf = (cell: BoardObject, measure: Measure) => { const t = fit(cell, measure); return t.lines.length * t.line + 2 * CELL.top }

/* ---------- reading ---------- */
export function cellAt(o: BoardObject, p: Pt): { r: string; c: string } | null {
  const [x, y] = upright(o, p), g = gridOf(o), i = g.xs.findIndex(v => v > x) - 1, j = g.ys.findIndex(v => v > y) - 1
  return i >= 0 && j >= 0 ? { r: g.rows[j].id, c: g.cols[i].id } : null
}
/** What an object says. A table reads as spreadsheets copy one: tabs between cells, a line for each row. */
export const wordsOf = (o: BoardObject): string => (o.type !== 'table' ? o.text : gridOf(o).cells.some(r => r.some(c => c.text)) ? gridOf(o).cells.map(r => r.map(c => (/[\t\n"]/.test(c.text) ? `"${c.text.replace(/"/g, '""')}"` : c.text)).join('\t')).join('\n') : '')
/** Rows from a spreadsheet. Null when the text is something else that has tabs in it, such as code. */
export function fromSheet(text: string): string[][] | null {
  if (!text.includes('\t')) return null
  const s = text.replace(/\r\n?/g, '\n').replace(/\n$/, ''), re = /"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*)/y, rows: string[][] = [[]]
  for (let i = 0; ; i++) { re.lastIndex = i; const m = re.exec(s)!; rows[rows.length - 1].push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]); i = re.lastIndex; if (i >= s.length) break; if (s[i] === '\n') rows.push([]) }
  return rows[0].length > 1 && rows.every(r => r.length === rows[0].length) && rows.some(r => r[0]) ? rows : null
}
