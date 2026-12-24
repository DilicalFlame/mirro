import { PLAIN, SHAPES, STROKES, inkOn, paletteOf, type BoardObject, type Look, type Shape } from '@mirro/contracts'
import { byZ } from './doc.ts'
import { RIM, STRIP, siteOf } from './embed.ts'
import { inkPath, inkPoints, lineWidth, rough, shapePath } from './shapes.ts'
import { boundsOf, centre, connectorPoints, extent, middle, turnOf, type Box, type Pt } from './geometry.ts'

import { gridOf, headed } from './table.ts'

/* One description of how a board looks, for exports, thumbnails and (through wrap/fit/roundPath) the canvas itself. */
export type Measure = (text: string, size: number, bold?: boolean) => number
export const roughly: Measure = (t, size, bold) => t.length * size * (bold ? 0.58 : 0.54)

export function wrap(text: string, width: number, size: number, measure: Measure, bold = false): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (let word of para.split(' ')) {
      const next = line ? line + ' ' + word : word
      if (measure(next, size, bold) <= width) { line = next; continue }
      if (line) out.push(line)
      while (word.length > 1 && measure(word, size, bold) > width) { let n = word.length - 1; while (n > 1 && measure(word.slice(0, n), size, bold) > width) n--; out.push(word.slice(0, n)); word = word.slice(n) }
      line = word
    }
    out.push(line)
  }
  return out
}
/** One line of text, cut short to a width. */
export function shorten(text: string, width: number, size: number, measure: Measure, bold = false) { text = text.split('\n')[0]; if (measure(text, size, bold) <= width) return text; let n = text.length; while (n > 0 && measure(text.slice(0, n) + '…', size, bold) > width) n--; return n ? text.slice(0, n) + '…' : '' }
/** What a card for a web page says: its name, and where it comes from. */
export const cardOf = (o: BoardObject) => { const link = o.style?.link ?? '', name = siteOf(link).name; return { title: o.text.trim() || name, from: link.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') } }
/** Where the parts of a voice note are: its button, a bar for each moment, and its length in words. */
export function soundOf(o: BoardObject) {
  const r = Math.min(20, o.h / 2 - 6), x = o.x + 12 + r, y = o.y + o.h / 2, from = x + r + 12, room = o.x + o.w - 54 - from, n = Math.max(0, Math.floor(room / 5)), p = o.pts ?? [], s = Math.round(o.style?.secs ?? 0), up = o.text ? 8 : 0
  return { play: { x, y, r }, up, bars: Array.from({ length: n }, (_, i) => { const h = Math.max(3, ((p[Math.floor((i / n) * p.length)] ?? 0) / 10_000) * (o.h - 24 - 2 * up)); return { x: from + i * 5, y: y - up - h / 2, w: 3, h } }), from, room, time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
}
const STEPS = [24, 20, 18, 16, 14, 12]
export type Label = { size: number; line: number; bold: boolean; align: 'left' | 'center'; lines: string[]; pad: number; height: number; /** how far below the middle of the shape its text sits */ dy: number }
/** The room for text in a shape: from each side, of its height, and how far down. */
const ROOM: Record<Shape, [number, number, number]> = { diamond: [0.23, 0.56, 0], triangle: [0.25, 0.5, 0.18], hexagon: [0.14, 0.86, 0], pill: [0.1, 0.9, 0], cylinder: [0.05, 0.7, 0.08], star: [0.29, 0.38, 0.04], bubble: [0.05, 0.8, -0.09] }
/** Text shrinks in steps to fit its shape. When the last step does not fit, `height` tells the caller how far a note must grow. */
export function fit(o: BoardObject, measure: Measure): Label {
  const plainText = o.type === 'text', shape = o.type === 'rect' || o.type === 'ellipse', bold = o.style?.bold ?? shape
  const room = o.type === 'rect' && SHAPES.includes(o.style?.shape as Shape) ? ROOM[o.style!.shape!] : null, tall = room ? o.h * room[1] : o.h
  const pad = plainText ? 2 : room ? Math.max(6, o.w * room[0]) : o.type === 'ellipse' ? Math.min(o.w * 0.14, 40) : 12, align = o.style?.align ?? (plainText ? 'left' : 'center'), width = Math.max(8, o.w - 2 * pad)
  const sizes = plainText || o.style?.size ? [o.style?.size ?? 20] : shape ? STEPS.slice(3) : STEPS
  let last!: Label
  for (const size of sizes) {
    const lines = wrap(o.text, width, size, measure, bold), line = Math.round(size * 1.3)
    last = { size, line, bold, align, lines, pad, height: lines.length * line + 2 * Math.min(pad, 12), dy: room ? o.h * room[2] : 0 }
    const whole = !o.text.split(/\s/).some(w => measure(w, size, bold) > width) // a smaller size is better than a broken word
    if (last.height - (room ? 2 * Math.min(pad, 12) : 0) <= tall && whole) break
  }
  return last
}
export function roundPath(pts: Pt[], r = 8) {
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]], l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]), k = Math.min(r, l1 / 2, l2 / 2)
    d += `L${f(c[0] + ((p[0] - c[0]) / l1) * k)} ${f(c[1] + ((p[1] - c[1]) / l1) * k)}Q${f(c[0])} ${f(c[1])} ${f(c[0] + ((n[0] - c[0]) / l2) * k)} ${f(c[1] + ((n[1] - c[1]) / l2) * k)}`
  }
  const e = pts[pts.length - 1]; return d + `L${f(e[0])} ${f(e[1])}`
}
/** The colour somebody chose for a line or for text, or the usual one. */
export const strokeOf = (o: BoardObject, usual = 'ink') => { const s = o.style?.stroke; return s && STROKES.includes(s) ? s : usual }
/** A shape on a soft blue ground has a blue edge, unless somebody chose another. */
export const edgeOf = (o: BoardObject) => strokeOf(o, o.fill === 'cobalt-soft' ? 'cobalt' : 'ink')
export const HAND = "'Shantell Sans'", PLEX = "'IBM Plex Sans'"
/** The three corners of an arrow head that ends at q. */
export function arrowHead(p: Pt, q: Pt, s = 11): Pt[] {
  const a = Math.atan2(q[1] - p[1], q[0] - p[0]), at = (d: number): Pt => [q[0] - s * Math.cos(a - d), q[1] - s * Math.sin(a - d)]
  return [q, at(0.42), at(-0.42)]
}
const f = (n: number) => +n.toFixed(2)
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function toSvg(list: BoardObject[], opt: { box?: Box; background?: boolean; measure?: Measure; scale?: number; pad?: number; text?: boolean; all?: BoardObject[]; look?: Look; dark?: boolean; /** the address of a picture, for the file it is put in */ image?: (src: string) => string | undefined } = {}) {
  const look = opt.look ?? PLAIN, P = paletteOf(look, opt.dark), hand = look.hand, ground = P.canvas === paletteOf(PLAIN).canvas ? '#fff' : P.canvas, colour = (t: string) => P[t] ?? 'none'
  const measure = opt.measure ?? roughly, at = new Map((opt.all ?? list).map(o => [o.id, o])), get = (id: string) => at.get(id), pad = opt.pad ?? 32
  const b0 = opt.box ?? boundsOf(list.map(o => { const e = extent(o, get); return o.type === 'frame' ? { ...e, y: e.y - 30, h: e.h + 30 } : e })) ?? { x: 0, y: 0, w: 400, h: 260 }
  const box = opt.box ? b0 : { x: b0.x - pad, y: b0.y - pad, w: b0.w + 2 * pad, h: b0.h + 2 * pad }, k = opt.scale ?? 1
  const out: string[] = []
  const say = (o: BoardObject, cell = false) => {
    if (opt.text === false || !o.text) return
    const t = fit(o, measure), top = cell ? o.y + (o.h - t.lines.length * t.line) / 2 : o.type === 'text' ? o.y + t.pad : o.y + t.dy + (o.h - t.lines.length * t.line) / 2, ink = o.type === 'text' && !cell ? P[strokeOf(o)] : inkOn(P[o.fill], P.ink), x = t.align === 'left' ? o.x + t.pad : o.x + o.w / 2
    out.push(`<text font-size="${t.size}"${t.bold ? ' font-weight="600"' : ''}${t.align === 'left' ? '' : ' text-anchor="middle"'}${ink === P.ink ? '' : ` fill="${ink}"`}>${t.lines.map((l, i) => `<tspan x="${f(x)}" y="${f(top + i * t.line + t.size * 1.02)}">${esc(l) || ' '}</tspan>`).join('')}</text>`)
  }
  for (const o of [...list].sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame') || byZ(a, b))) {
    const lean = turnOf(o), faint = o.style?.opacity && o.style.opacity < 100; if (faint) out.push(`<g opacity="${o.style!.opacity! / 100}">`); if (lean) out.push(`<g transform="rotate(${f(lean)} ${centre(o).map(f).join(' ')})">`)
    const r = `x="${f(o.x)}" y="${f(o.y)}" width="${f(o.w)}" height="${f(o.h)}"`, lw = lineWidth(o), dash = o.style?.dash ? ` stroke-dasharray="${3.5 * lw} ${2.5 * lw}"` : '', edge = `stroke="${P[edgeOf(o)]}" stroke-width="${lw}" stroke-linejoin="round" stroke-linecap="round"${dash}`
    if (o.type === 'frame') { out.push(`<rect ${r} rx="6" fill="${colour(o.fill)}" stroke="${P.edge}" stroke-width="1.5"/>`); if (opt.text !== false && o.text) out.push(`<text x="${f(o.x + 2)}" y="${f(o.y - 10)}" font-size="16" font-weight="600" fill="${P.slate}">${esc(o.text.split('\n')[0])}</text>`) }
    else if (o.type === 'sticky') { out.push(`<rect x="${f(o.x + 3)}" y="${f(o.y + 5)}" width="${f(o.w - 6)}" height="${f(o.h)}" rx="2" fill="#171A21" fill-opacity=".08"/><rect ${r} rx="2" fill="${colour(o.fill)}"${o.fill === 'white' ? ` stroke="${P.edge}"` : ''}/>`); say(o) }
    else if (o.type === 'draw') out.push(`<path d="${inkPath(inkPoints(o), lw, o.style?.marker)}" fill="${P[strokeOf(o)]}"${o.style?.marker ? ' fill-opacity=".4"' : ''}/>`)
    else if (o.type === 'image') { const src = opt.image?.(o.src!); const m = o.style?.flip, [cx, cy] = centre(o), how = m ? ` transform="translate(${m.includes('x') ? f(2 * cx) : 0} ${m.includes('y') ? f(2 * cy) : 0}) scale(${m.includes('x') ? -1 : 1} ${m.includes('y') ? -1 : 1})"` : ''; out.push(src ? `<image ${r}${how} preserveAspectRatio="none" href="${esc(src)}"/>` : `<rect ${r} rx="4" fill="${P.mist}"/>`) }
    else if ((o.type === 'rect' || o.type === 'ellipse') && (hand || o.style?.shape)) { const s = shapePath(o, hand); if (o.fill !== 'none') out.push(`<path d="${s.fill}" fill="${colour(o.fill)}"/>`); out.push(`<path d="${s.line}" fill="none" ${edge}/>`); say(o) }
    else if (o.type === 'rect') { out.push(`<rect ${r} rx="8" fill="${colour(o.fill)}" ${edge}/>`); say(o) }
    else if (o.type === 'ellipse') { out.push(`<ellipse cx="${f(o.x + o.w / 2)}" cy="${f(o.y + o.h / 2)}" rx="${f(o.w / 2)}" ry="${f(o.h / 2)}" fill="${colour(o.fill)}" ${edge}/>`); say(o) }
    else if (o.type === 'text') say(o)
    else if (o.type === 'table') {
      const g = gridOf(o), h = (g.ys[1] ?? o.y) - o.y
      out.push(`<rect ${r} rx="6" fill="${P.white}"/>`); if (headed(o) && h && o.fill !== 'none') out.push(`<path d="M${f(o.x)} ${f(o.y + h)}V${f(o.y + 6)}Q${f(o.x)} ${f(o.y)} ${f(o.x + 6)} ${f(o.y)}H${f(o.x + o.w - 6)}Q${f(o.x + o.w)} ${f(o.y)} ${f(o.x + o.w)} ${f(o.y + 6)}V${f(o.y + h)}Z" fill="${colour(o.fill)}"/>`)
      out.push(`<path d="${g.xs.slice(1, -1).map(x => `M${f(x)} ${f(o.y)}V${f(o.y + o.h)}`).join('')}${g.ys.slice(1, -1).map(y => `M${f(o.x)} ${f(y)}H${f(o.x + o.w)}`).join('')}" fill="none" stroke="${P.edge}"/><rect ${r} rx="6" fill="none" stroke="${P.edge}" stroke-width="1.5"/>`); g.cells.forEach(row => row.forEach(c => say(c, true)))
    } else if (o.type === 'audio') {
      const { play: p, bars, from, room, time, up } = soundOf(o); out.push(`<rect ${r} rx="10" fill="${P.white}" stroke="${P.edge}" stroke-width="1.5"/><circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.r)}" fill="${P.cobalt}"/><path d="M${f(p.x - 5)} ${f(p.y - 7)}l12 7-12 7z" fill="${P.white}"/><path d="${bars.map(b => `M${f(b.x + 1.5)} ${f(b.y)}v${f(b.h)}`).join('')}" stroke="${P.muted}" stroke-width="3" stroke-linecap="round" fill="none"/>`)
      if (opt.text !== false) out.push(`<text x="${f(o.x + o.w - 12)}" y="${f(o.y + o.h / 2 - up + 4)}" font-size="12" text-anchor="end" fill="${P.slate}">${time}</text>${o.text ? `<text x="${f(from)}" y="${f(o.y + o.h - 9)}" font-size="12" fill="${P.slate}">${esc(shorten(o.text, room + 40, 12, measure))}</text>` : ''}`)
    } else if (o.type === 'embed') {
      const { title, from } = cardOf(o), room = o.w - 28, h = o.h - STRIP - RIM; out.push(`<rect ${r} rx="8" fill="${P.white}" stroke="${P.edge}" stroke-width="1.5"/>`); if (h > 0) out.push(`<rect x="${f(o.x + RIM)}" y="${f(o.y + STRIP)}" width="${f(o.w - 2 * RIM)}" height="${f(h)}" rx="4" fill="${P.mist}"/>`)
      const seen = h > 0 && o.src ? opt.image?.(o.src) : undefined; if (seen) out.push(`<image x="${f(o.x + RIM)}" y="${f(o.y + STRIP)}" width="${f(o.w - 2 * RIM)}" height="${f(h)}" href="${esc(seen)}"/>`)
      if (opt.text !== false) out.push(`<text x="${f(o.x + 14)}" y="${f(o.y + 22)}" font-size="13" font-weight="600">${esc(shorten(title, room, 13, measure, true))}</text>${h > 30 && !seen ? `<text x="${f(o.x + o.w / 2)}" y="${f(o.y + STRIP + h / 2 + 4)}" font-size="12" text-anchor="middle" fill="${P.slate}">${esc(shorten(from, room, 12, measure))}</text>` : ''}`)
    }
    else {
      const pts = connectorPoints(o, get), n = pts.length, tone = P[strokeOf(o, 'slate')], head = (p: Pt, q: Pt) => `<path d="M${arrowHead(p, q, 7 + 2 * lw).map(p => p.map(f).join(' ')).join('L')}Z" fill="${tone}"/>`
      out.push(`<path d="${hand ? rough(pts, o.id, false, o.style?.route === 'curve') : roundPath(pts)}" fill="none" stroke="${tone}" stroke-width="${lw}" stroke-linecap="round"${dash}/>`)
      if (o.style?.arrow !== 'none') out.push(head(pts[n - 2], pts[n - 1])); if (o.style?.arrow === 'both') out.push(head(pts[1], pts[0]))
      if (o.text && opt.text !== false) { const [x, y] = middle(pts), w = measure(o.text, 13) + 12; out.push(`<rect x="${f(x - w / 2)}" y="${f(y - 10)}" width="${f(w)}" height="20" fill="${opt.background === false ? '#fff' : ground}"/><text x="${f(x)}" y="${f(y + 4.5)}" font-size="13" text-anchor="middle" fill="${opt.background === false ? '#565E6C' : P.slate}">${esc(o.text)}</text>`) }
    }
    if (lean) out.push('</g>'); if (faint) out.push('</g>')
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(box.w * k)}" height="${f(box.h * k)}" viewBox="${f(box.x)} ${f(box.y)} ${f(box.w)} ${f(box.h)}" font-family="${hand ? HAND + ',' : ''}${PLEX},system-ui,sans-serif" fill="${P.ink}">${opt.background === false ? '' : `<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" fill="${ground}"/>`}${out.join('')}</svg>`
}
