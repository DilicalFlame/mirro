import { jsPDF } from 'jspdf'
import 'svg2pdf.js'
/** One page the size of the drawing. Text stays text, in a typeface every reader has. */
export async function pdf(svg: string, w: number, h: number): Promise<Blob> {
  const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement as unknown as SVGElement, k = Math.min(1, 14000 / Math.max(w, h)), box = document.createElement('div')
  el.querySelectorAll('[font-family]').forEach(e => e.setAttribute('font-family', 'helvetica')); el.setAttribute('font-family', 'helvetica'); el.querySelectorAll('[font-weight="600"]').forEach(e => e.setAttribute('font-weight', 'bold')) // ponytail: the built-in face covers Latin only; embed a TTF if boards in other scripts need PDF
  box.style.cssText = 'position:fixed;left:-99999px;top:0'; box.append(el); document.body.append(box)
  try { const d = new jsPDF({ orientation: w > h ? 'l' : 'p', unit: 'pt', format: [w * k, h * k], compress: true }); await (d as any).svg(el, { x: 0, y: 0, width: w * k, height: h * k }); return d.output('blob') } finally { box.remove() }
}
