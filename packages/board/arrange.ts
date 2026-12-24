import ELK, { type ElkNode } from 'elkjs/lib/elk.bundled.js'
import type { Box } from './geometry.ts'
/* Kept out of index.ts: the layout engine is large, and the browser fetches it only for a diagram. */
const elk = new (ELK as any)() as { layout(g: ElkNode): Promise<ElkNode> }
/** Layered layout: 72 units between layers, 40 between nodes. Returns boxes from (0, 0). */
export async function arrange(nodes: { id: string; width: number; height: number; group?: string | null }[], edges: { from: string; to: string }[], direction: 'right' | 'down', groups: string[] = []) {
  const o = { 'elk.algorithm': 'layered', 'elk.direction': direction === 'down' ? 'DOWN' : 'RIGHT', 'elk.layered.spacing.nodeNodeBetweenLayers': '72', 'elk.spacing.nodeNode': '40', 'elk.edgeRouting': 'ORTHOGONAL', 'elk.hierarchyHandling': 'INCLUDE_CHILDREN', 'elk.spacing.componentComponent': '60', 'elk.layered.cycleBreaking.strategy': 'DEPTH_FIRST' } // a loop begins at the first thing named
  const child = (g: string | null) => nodes.filter(n => (n.group ?? null) === g).map(n => ({ id: n.id, width: n.width, height: n.height }))
  const r = await elk.layout({ id: 'root', layoutOptions: o, children: [...child(null), ...groups.map(g => ({ id: 'g:' + g, layoutOptions: { ...o, 'elk.padding': '[top=52,left=28,bottom=28,right=28]' }, children: child(g) }))], edges: edges.map((e, i) => ({ id: 'e' + i, sources: [e.from], targets: [e.to] })) })
  const out = new Map<string, Box>(), walk = (n: ElkNode, x: number, y: number) => n.children?.forEach(k => { const b = { x: x + (k.x ?? 0), y: y + (k.y ?? 0), w: k.width!, h: k.height! }; out.set(k.id, b); walk(k, b.x, b.y) }); walk(r, 0, 0)
  return out
}
