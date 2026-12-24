import type { Shape } from '@mirro/contracts'
/* Flowcharts written in Mermaid, as many tools and assistants give them. Other kinds of Mermaid diagram are left alone. */
export type Flow = {
  direction: 'right' | 'down'; groups: { id: string; text: string }[]
  nodes: { id: string; text: string; type: 'rect' | 'ellipse'; shape?: Shape; group?: string }[]
  edges: { from: string; to: string; text: string; arrow: 'end' | 'both' | 'none'; dash?: true; wide?: true }[]
}
// longer brackets first: "([" would also begin with "("
const NODES: [string, string, Partial<Flow['nodes'][number]>][] = [['([', '])', { shape: 'pill' }], ['[(', ')]', { shape: 'cylinder' }], ['(((', ')))', { type: 'ellipse' }], ['((', '))', { type: 'ellipse' }], ['{{', '}}', { shape: 'hexagon' }], ['[[', ']]', {}], ['[/', '/]', {}], ['[\\', '\\]', {}], ['[/', '\\]', {}], ['[\\', '/]', {}], ['(', ')', {}], ['[', ']', {}], ['{', '}', { shape: 'diamond' }], ['>', ']', {}]]
const say = (s: string) => s.trim().replace(/^(["`]+)([\s\S]*?)\1$/, '$2').replace(/<br\s*\/?>/gi, '\n').replace(/#quot;/g, '"').replace(/#amp;/g, '&').trim().slice(0, 500)
// "-- words -->", and "-->" or "-->|words|"
const SAID = /^\s*(<|[ox](?=[-=]))?(--|==|-\.)(?![-=.>])\s*((?:(?!--|==|-\.|\.-)[^|\n])+?)\s*(?:--+|==+|\.+-)([>ox])?\s*/, PLAIN = /^\s*(<|[ox](?=[-=]))?(--+|==+|-\.+-)([>ox])?(?:\s*\|([^|]*)\|)?\s*/

export function fromMermaid(raw: string): Flow | null {
  const text = raw.trim().replace(/^```\s*mermaid\s*\n([\s\S]*?)\n?```$/i, '$1').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^\s*%%.*$/gm, '').trim(), head = /^(?:graph|flowchart(?:-elk)?)(?:\s+(TB|TD|BT|LR|RL))?[ \t]*(?:;|\n)/i.exec(text)
  if (!head || text.length > 60_000) return null
  const nodes = new Map<string, Flow['nodes'][number]>(), edges: Flow['edges'] = [], groups: Flow['groups'] = [], open: string[] = []
  const inGroup = () => open.at(-1)
  /** One node at the start of `s`: an id, and perhaps its shape and words. */
  function node(s: string): [string, string] | null {
    const m = /^\s*([\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![-.>]))*)/u.exec(s); if (!m) return null
    const id = m[1]; let rest = s.slice(m[0].length), found: Partial<Flow['nodes'][number]> | null = null, words = ''
    for (const [a, z, o] of NODES) {
      if (!rest.startsWith(a)) continue
      const quoted = new RegExp('^\\s*"([^"]*)"\\s*').exec(rest.slice(a.length)), from = a.length + (quoted?.[0].length ?? 0), end = rest.indexOf(z, from); if (end < 0 || (quoted && end !== from)) continue
      found = o; words = quoted ? quoted[1] : rest.slice(a.length, end); rest = rest.slice(end + z.length); break
    }
    rest = rest.replace(/^:::[\w-]+/, ''); const had = nodes.get(id)
    if (!had) nodes.set(id, { id, type: 'rect', ...found, text: found ? say(words) || id : id, group: inGroup() }); else { if (found) Object.assign(had, { type: 'rect', shape: undefined, ...found, text: say(words) || id }); had.group ??= inGroup() }
    return [id, rest]
  }
  /** Nodes joined with "&". */
  function several(s: string): [string[], string] | null { const ids: string[] = []; for (;;) { const n = node(s); if (!n) return null; ids.push(n[0]); s = n[1]; const and = /^\s*&\s*/.exec(s); if (!and) return [ids, s]; s = s.slice(and[0].length) } }
  for (const line of text.slice(head[0].length).split(/\n|;(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    const s = line.trim(); if (!s || /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(s)) continue
    const sub = /^subgraph\s*(.*)$/.exec(s); if (sub) { const m = /^([^\s[("]+)\s*(?:\[(.+)\])?\s*$/.exec(sub[1]), id = 'g' + groups.length; groups.push({ id, text: say(m?.[2] ?? m?.[1] ?? sub[1]) || 'Group' }); open.push(id); continue }
    if (/^end$/.test(s)) { open.pop(); continue }
    let left = several(s); if (!left) continue
    while (left[1].trim()) {
      const a = SAID.exec(left[1]), p = a ? null : PLAIN.exec(left[1]); if (!a && !p) break; const [all, back, one] = (a ?? p)!, words = a ? a[3] : p![4], tip = a ? a[4] : p![3], right = several(left[1].slice(all.length)); if (!right) break
      for (const from of left[0]) for (const to of right[0]) edges.push({ from, to, text: say(words ?? ''), arrow: back && tip ? 'both' : tip ? 'end' : 'none', ...(one.includes('.') ? { dash: true as const } : {}), ...(one.startsWith('=') ? { wide: true as const } : {}) })
      left = right
    }
  }
  const list = [...nodes.values()].slice(0, 500), at = new Set(list.map(n => n.id)), used = new Set(list.map(n => n.group))
  return list.length ? { direction: /^(LR|RL)$/i.test(head[1] ?? '') ? 'right' : 'down', nodes: list, edges: edges.filter(e => at.has(e.from) && at.has(e.to)).slice(0, 1000), groups: groups.filter(g => used.has(g.id)) } : null
}
