import { FILLS, LIMITS, PALETTE, STROKES } from '@mirro/contracts'
import type { ObjectJson } from './doc.ts'
import { address } from './embed.ts'
import { boundsOf, centre, spin, type Pt } from './geometry.ts'
import { inkBox } from './shapes.ts'

const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const vivid = (c: number[]) => Math.max(...c) - Math.min(...c), hue = ([r, g, b]: number[]) => { const m = Math.max(r, g, b), d = m - Math.min(r, g, b) || 1; return 60 * (m === r ? ((g - b) / d + 6) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4) }
/** The colour of ours that people would call the same: by hue, and greys by how light they are. */
function near(hex: unknown, names: readonly string[], greys: readonly string[]) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})\b/i.exec(String(hex)); if (!m) return null
  const a = rgb('#' + (m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1])), grey = vivid(a) < 26, far = (n: string) => { const c = rgb(PALETTE[n]), d = Math.abs(hue(c) - hue(a)); return grey ? Math.abs(c[1] - a[1]) : Math.min(d, 360 - d) }
  return (grey ? greys : names.filter(n => !greys.includes(n))).reduce((best, n) => (far(n) < far(best) ? n : best))
}
const SOLID = FILLS.filter(f => f !== 'none' && f !== 'paper'), n = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-LIMITS.coord, Math.min(LIMITS.coord, v)) : or), words = (v: unknown) => (typeof v === 'string' ? v.slice(0, LIMITS.text) : '')
/**
 * What an Excalidraw file or clipboard holds, as objects of ours. Ids are its own; pictures keep their file in `file`, to be uploaded first.
 * Null when it is something else.
 */
export function fromExcalidraw(raw: string): { objects: (ObjectJson & { id: string })[]; files: Map<string, string>; hand: boolean } | null {
  let d: any; try { d = JSON.parse(raw) } catch { return null }
  if (!d || !/^excalidraw(\/clipboard)?$/.test(d.type) || !Array.isArray(d.elements)) return null
  const list: any[] = d.elements.filter((e: any) => e && typeof e === 'object' && !e.isDeleted && typeof e.id === 'string').slice(0, LIMITS.objects), at = new Map(list.map(e => [e.id, e])), said = new Map<string, any>(), files = new Map<string, string>()
  for (const e of list) if (e.type === 'text' && at.has(e.containerId)) said.set(e.containerId, e) // text inside a shape or on an arrow belongs to it
  const objects: (ObjectJson & { id: string })[] = []
  for (const e of list) {
    const box = { x: Math.round(n(e.x)), y: Math.round(n(e.y)), w: Math.max(8, Math.round(Math.abs(n(e.width)))), h: Math.max(8, Math.round(Math.abs(n(e.height)))) }, ink = near(e.strokeColor, STROKES, ['ink', 'slate']) ?? 'ink', t = said.get(e.id), text = words(t?.originalText ?? t?.text), turn = Math.round((((n(e.angle) * 180) / Math.PI) % 360) * 10) / 10, lean = turn ? { turn } : {}
    const wide = n(e.strokeWidth, 1) >= 4 ? { width: 2 as const } : {}, style: any = { ...(ink === 'ink' ? {} : { stroke: ink }), ...wide, ...(e.strokeStyle === 'dashed' || e.strokeStyle === 'dotted' ? { dash: true } : {}), ...(typeof e.link === 'string' && /^https?:\/\//i.test(e.link) ? { link: e.link.slice(0, 2000) } : {}), ...(e.locked === true ? { locked: true } : {}) }
    const group = Array.isArray(e.groupIds) && typeof e.groupIds.at(-1) === 'string' ? { group: e.groupIds.at(-1).replace(/[^\w-]/g, '').slice(0, 64) || undefined } : null, fade = n(e.opacity, 100) < 100 ? { opacity: Math.max(10, Math.round(n(e.opacity))) } : null
    const add = ({ style: own = style, ...o }: ObjectJson) => objects.push({ id: e.id, ...o, ...(typeof e.frameId === 'string' && at.has(e.frameId) ? { frame: e.frameId } : {}), ...(Object.keys(own).length || group || fade ? { style: { ...own, ...group, ...fade } } : {}) })
    const path: Pt[] = Array.isArray(e.points) ? e.points.filter((p: any) => Array.isArray(p)).slice(0, 20_000).map((p: any): Pt => [n(e.x) + n(p[0]), n(e.y) + n(p[1])]) : [], drawn = (size: Record<string, unknown>) => { const { dash, ...rest } = style; add({ type: 'draw', ...inkBox(path, 0, LIMITS.points), style: { ...rest, ...size } }) }
    if (turn && path.length) { const c = centre(boundsOf(path.map(([x, y]) => ({ x, y, w: 0, h: 0 })))!); path.splice(0, path.length, ...path.map(p => spin(p, c, turn))) } // a line is turned by moving its points
    if (e.type === 'rectangle' || e.type === 'diamond' || e.type === 'ellipse') add({ type: e.type === 'ellipse' ? 'ellipse' : 'rect', ...box, ...lean, text, fill: e.backgroundColor === 'transparent' ? 'none' : near(e.backgroundColor, SOLID, ['white', 'mist']) ?? 'none', style: { ...style, ...(e.type === 'diamond' ? { shape: 'diamond' } : {}) } })
    else if (e.type === 'text') { if (!said.has(e.containerId) || said.get(e.containerId) !== e) add({ type: 'text', ...box, ...(turn ? { x: box.x - 6, y: box.y - 4 } : {}), w: box.w + 12, h: box.h + 8, ...lean, text: words(e.originalText ?? e.text), style: { ...style, dash: undefined, width: undefined, size: Math.min(200, Math.max(8, Math.round(n(e.fontSize, 20)))), ...(e.textAlign === 'center' ? { align: 'center' } : { align: 'left' }) } }) }
    else if (e.type === 'frame' || e.type === 'magicframe') add({ type: 'frame', ...box, text: words(e.name) || 'Frame', fill: 'white', style: {} })
    else if (e.type === 'image' && typeof d.files?.[e.fileId]?.dataURL === 'string') { files.set(e.fileId, d.files[e.fileId].dataURL); add({ type: 'image', ...box, ...lean, file: e.fileId, style: {} }) }
    else if (e.type === 'embeddable' && typeof e.link === 'string' && address(e.link)) add({ type: 'embed', ...box, ...lean, style: { link: address(e.link)! } })
    else if (e.type === 'freedraw' && path.length) drawn(n(e.strokeWidth, 1) >= 4 ? { width: 3 } : n(e.strokeWidth, 1) >= 2 ? { width: 2 } : {})
    else if ((e.type === 'arrow' || e.type === 'line') && path.length > 1) {
      if (e.type === 'line' && path.length > 2) { const all: Pt[] = [path[0]]; for (let i = 1; i < path.length; i++) { const [a, b] = [path[i - 1], path[i]], k = Math.min(50, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8))); for (let j = 1; j <= k; j++) all.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]) } path.splice(0, path.length, ...all); drawn({}); continue } // corners stay corners
      const a = path[0], z = path[path.length - 1], to = (b: any) => (typeof b?.elementId === 'string' && at.has(b.elementId) && !['arrow', 'line', 'freedraw'].includes(at.get(b.elementId).type) ? { id: b.elementId, side: 'auto' as const } : undefined), from = to(e.startBinding), end = to(e.endBinding)
      add({ type: 'connector', x: Math.round(a[0]), y: Math.round(a[1]), w: Math.round(z[0] - a[0]), h: Math.round(z[1] - a[1]), text, ...(from ? { from } : {}), ...(end ? { to: end } : {}), style: { ...style, stroke: ink, arrow: e.endArrowhead && e.startArrowhead ? 'both' : e.endArrowhead ? 'end' : 'none', route: e.elbowed ? 'elbow' : path.length > 2 ? 'curve' : 'straight' } })
    }
  }
  return { objects: JSON.parse(JSON.stringify(objects)), files, hand: list.some(e => n(e.roughness) > 0) }
}
