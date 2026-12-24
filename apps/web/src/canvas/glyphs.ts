import { SHAPES, type Shape } from '@mirro/contracts'
import { outline } from '@mirro/board'

/* One picture for each tool, on a 24 by 24 grid. The toolbar, your own pointer and other people's cursors all use it,
   so a cursor always shows what its owner is holding. `at` is the point that does the work. */
export type Glyph = { d: string; at: [number, number]; /** drawn as a line, not filled */ line?: boolean; /** thin lines on top, in the opposite colour */ more?: string }
const hand = 'M7.8 12V6.200a1.450 1.450 0 0 1 2.900 0V4.800a1.450 1.450 0 0 1 2.900 0V6.200a1.450 1.450 0 0 1 2.900 0V8a1.400 1.400 0 0 1 2.800 0v6c0 4-2.300 6.600-6 6.600-2.900 0-4.400-1.300-5.700-4L4.600 12.800a1.500 1.500 0 0 1 2.500-1.500z'
const BOX: Partial<Record<Shape, [number, number, number, number]>> = { pill: [2, 7, 20, 10], hexagon: [2, 4, 20, 16], cylinder: [5, 3, 14, 18], diamond: [2.5, 2.5, 19, 19], star: [2.5, 2.5, 19, 19], triangle: [3, 4, 18, 16] }
const path = (pts: [number, number][]) => 'M' + pts.map(p => p.map(n => +n.toFixed(2)).join(' ')).join('L')
const shape = (s: Shape): Glyph => { const [x, y, w, h] = BOX[s] ?? [4, 4, 16, 16], { pts, inner } = outline({ x, y, w, h, type: 'rect', style: { shape: s } }); return { d: path(pts) + 'Z', at: [x, y], ...(inner ? { more: path(inner) } : {}) } }
export const GLYPHS: Record<string, Glyph> = {
  select: { d: 'M4 2.500L9.800 22l3.800-8.100 8.200-3.200z', at: [4, 2.5] },
  hand: { d: hand, at: [12, 12], more: 'M10.700 11V6.200M13.600 11V5.800M16.500 11.500V7' },
  zoom: { d: 'M10 4a6 6 0 1 0 .01 0M14.500 14.500L20.500 20.500M7.500 10h5M10 7.500v5', at: [10, 10], line: true },
  pen: { d: 'M2 22l1.600-6.400L16.200 3a2.600 2.600 0 0 1 3.700 0L21 4.100a2.600 2.600 0 0 1 0 3.700L8.400 20.400z', at: [2, 22], more: 'M13.900 5.300l4.800 4.800M3.800 15.900l4.300 4.300' },
  marker: { d: 'M2 22l1.200-5 3.300-3.600 4.200 4.200L7 21zM7.700 12.200l7.700-8.800a2.300 2.300 0 0 1 3.400-.1l2 2a2.300 2.300 0 0 1-.1 3.400l-8.800 7.700z', at: [2, 22] },
  eraser: { d: 'M3 16L13.200 4.600a2 2 0 0 1 2.900 0l4.700 4.700a2 2 0 0 1 0 2.900L12.200 21H7.500L3 17.200z', at: [7, 18], more: 'M8.700 9.700l7 7.200' },
  laser: { d: 'M12 7.500a4.500 4.500 0 1 0 .01 0z', at: [12, 12], more: 'M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22' },
  sticky: { d: 'M3.500 3.500h17V14l-6.500 6.500H3.500z', at: [12, 12], more: 'M14 20.500V14h6.500' },
  text: { d: 'M7 3h3.600l1.400 1 1.400-1H17v2.700h-3.600v12.600H17V21h-3.600L12 20l-1.400 1H7v-2.700h3.600V5.700H7z', at: [12, 12] },
  connector: { d: 'M4 3.500V15h14M14 10.500l4.700 4.500-4.700 4.500', at: [4, 3.5], line: true },
  frame: { d: 'M7 2.500v19M17 2.500v19M2.500 7h19M2.500 17h19', at: [7, 7], line: true },
  image: { d: 'M4.500 4h15A1.500 1.500 0 0 1 21 5.500v13a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500v-13A1.500 1.500 0 0 1 4.500 4z', at: [12, 12], more: 'M4.500 17l4.500-5 3.500 4 2.500-2.500 4.500 4M15.500 8.500h.1' },
  table: { d: 'M5 4h14a1.500 1.500 0 0 1 1.500 1.500v13A1.500 1.500 0 0 1 19 20H5a1.500 1.500 0 0 1-1.500-1.500v-13A1.500 1.500 0 0 1 5 4z', at: [3.5, 4], more: 'M3.500 9.300h17M3.500 14.600h17M10 9.300V20' },
  embed: { d: 'M12 2.800a9.200 9.200 0 1 0 .01 0z', at: [12, 12], more: 'M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18' },
  stamp: { d: 'M12 2.500a9.500 9.500 0 1 0 .01 0z', at: [12, 12], more: 'M8.500 9.500h.1M15.500 9.500h.1M7.800 14c1 1.700 2.500 2.500 4.200 2.500s3.200-.8 4.200-2.500' },
  comment: { d: 'M5.500 3h14a2 2 0 0 1 2 2v9.500a2 2 0 0 1-2 2h-10l-6 5V5a2 2 0 0 1 2-2z', at: [3.5, 21.5], more: 'M8 8h9M8 11.500h6' },
  turn: { d: 'M19.500 12a7.500 7.500 0 1 1-2.200-5.300M17.800 2.500v4.500h-4.500', at: [12, 12], line: true },
  voice: { d: 'M12 2.500a3.300 3.300 0 0 1 3.300 3.300v5.400a3.300 3.300 0 0 1-6.600 0V5.800A3.300 3.300 0 0 1 12 2.500zM5.500 11h1.900a4.600 4.600 0 0 0 9.200 0h1.900a6.500 6.500 0 0 1-5.500 6.400V21h-2v-3.600A6.500 6.500 0 0 1 5.500 11z', at: [12, 12] },
  rect: { d: 'M5.500 4h13A1.500 1.500 0 0 1 20 5.500v13a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18.500v-13A1.500 1.500 0 0 1 5.500 4z', at: [4, 4] },
  ellipse: { d: 'M12 4.500a9.500 7.500 0 1 0 .01 0z', at: [2.5, 4.5] },
  ...Object.fromEntries(SHAPES.map(s => [s, shape(s)])),
}
/** Reactions and stamps. Only these travel between people. */
export const STAMPS = ['👍', '❤️', '🎉', '🔥', '😂', '👀', '❓', '✅', '⭐', '🚀', '💡', '👎']

const paths = new Map<string, [Path2D, Path2D | null]>()
export function glyphPaths(name: string) { let p = paths.get(name); if (!p) { const g = GLYPHS[name]; paths.set(name, (p = [new Path2D(g.d), g.more ? new Path2D(g.more) : null])) } return p }

const svg = (inner: string, w: number) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}" viewBox="0 0 ${w} ${w}" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`)}")`
const draw = (g: Glyph, colour: string, rim: string) => (g.line ? `<path d="${g.d}" fill="none" stroke="${rim}" stroke-width="5.500"/><path d="${g.d}" fill="none" stroke="${colour}" stroke-width="2.400"/>` : `<path d="${g.d}" fill="${colour}" stroke="${rim}" stroke-width="3" paint-order="stroke"/>${g.more ? `<path d="${g.more}" fill="none" stroke="${rim}" stroke-width="1.400"/>` : ''}`)
const made = new Map<string, string>()
/** The pointer while a tool is in hand. Tools that draw a box keep a fine cross at the point, with the tool beside it. */
export function pointer(name: string, colour: string, rim: string) {
  const k = name + colour + rim; let c = made.get(k); if (c) return c
  const g = GLYPHS[name]
  if (!g) c = STAMPS.includes(name) ? svg(`<text x="16" y="25" font-size="25" text-anchor="middle">${name}</text>`, 32) + ' 16 16, pointer' : 'crosshair'
  else if (['pen', 'marker', 'eraser', 'comment', 'laser', 'turn'].includes(name)) c = svg(`<g transform="translate(3 3)">${draw(g, colour, rim)}</g>`, 30) + ` ${Math.round(g.at[0] + 3)} ${Math.round(g.at[1] + 3)}, crosshair`
  else c = svg(`<path d="M9 2v14M2 9h14" stroke="${rim}" stroke-width="4"/><path d="M9 2v14M2 9h14" stroke="${colour}" stroke-width="1.500"/><g transform="translate(14 14) scale(.68)">${draw(g, colour, rim)}</g>`, 32) + ' 9 9, crosshair'
  made.set(k, c); return c
}
