import { jsPDF } from 'jspdf'
import 'svg2pdf.js'
/** What the built-in typeface cannot write: emoji, and scripts other than Latin. */
const BEYOND = /[^\t\n\r\x20-\x7e\xa0-\xff\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u20ac\u2122]/
/** Such a line goes in as a small sharp picture of itself, in the browser's own typefaces. */
function picture(t: SVGTextElement) {
  const at = getComputedStyle(t), px = parseFloat(at.fontSize), font = `${at.fontWeight} ${px}px 'IBM Plex Sans',system-ui,sans-serif`, c = document.createElement('canvas'), g = c.getContext('2d')!, k = 4, lines = t.querySelector('tspan') ? [...t.querySelectorAll('tspan')] : [t]
  for (const l of lines) {
    const text = l.textContent ?? '', x = +(l.getAttribute('x') ?? t.getAttribute('x') ?? 0), y = +(l.getAttribute('y') ?? t.getAttribute('y') ?? 0); if (!text.trim()) continue
    g.font = font; const w = Math.ceil(g.measureText(text).width) + 4, h = Math.ceil(px * 1.6), left = at.textAnchor === 'middle' ? x - w / 2 : at.textAnchor === 'end' ? x - w + 2 : x - 2; c.width = w * k; c.height = h * k
    g.scale(k, k); g.font = font; g.fillStyle = at.fill; g.fillText(text, 2, px * 1.15)
    const i = document.createElementNS('http://www.w3.org/2000/svg', 'image'); for (const [n, v] of Object.entries({ x: left, y: y - px * 1.15, width: w, height: h, href: c.toDataURL('image/png') })) i.setAttribute(n, String(v)); t.before(i)
  }
  t.remove()
}
/** One page the size of the drawing. Text stays text, in a typeface every reader has. */
export async function pdf(svg: string, w: number, h: number): Promise<Blob> {
  const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement as unknown as SVGElement, k = Math.min(1, 14000 / Math.max(w, h)), box = document.createElement('div')
  el.querySelectorAll('[font-family]').forEach(e => e.setAttribute('font-family', 'helvetica')); el.setAttribute('font-family', 'helvetica'); el.querySelectorAll('[font-weight="600"]').forEach(e => e.setAttribute('font-weight', 'bold'))
  box.style.cssText = 'position:fixed;left:-99999px;top:0'; box.append(el); document.body.append(box); el.querySelectorAll('text').forEach(t => { if (BEYOND.test(t.textContent ?? '')) picture(t) })
  try { const d = new jsPDF({ orientation: w > h ? 'l' : 'p', unit: 'pt', format: [w * k, h * k], compress: true }); await (d as any).svg(el, { x: 0, y: 0, width: w * k, height: h * k }); return d.output('blob') } finally { box.remove() }
}
