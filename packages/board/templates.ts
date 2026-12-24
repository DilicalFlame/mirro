import type { ObjectJson } from './doc.ts'

/* A template is a list of objects applied as the board's first edit, so everything on it can be changed. */
export type Template = 'blank' | 'retro' | 'journey' | 'system' | 'brainstorm' | 'decision'
export const TEMPLATES: { id: Template; name: string; about: string }[] = [
  { id: 'blank', name: 'Blank', about: 'An empty canvas' }, { id: 'retro', name: 'Retro', about: 'Went well, to improve, ideas' },
  { id: 'journey', name: 'User journey', about: 'Stages, actions, feelings' }, { id: 'system', name: 'System design', about: 'Boxes, arrows, open questions' },
  { id: 'brainstorm', name: 'Brainstorm', about: 'A question and twelve notes' }, { id: 'decision', name: 'Decision log', about: 'Options, for, against' },
]
export function template(kind: Template, newId: () => string): Record<string, ObjectJson> {
  const out: Record<string, ObjectJson> = {}, add = (o: ObjectJson) => { const id = newId(); out[id] = o; return id }
  const frame = (x: number, y: number, w: number, h: number, text: string) => add({ type: 'frame', x, y, w, h, text })
  const note = (x: number, y: number, text: string, frame?: string, fill = 'canary', w = 160, h = 140) => add({ type: 'sticky', x, y, w, h, text, fill, frame })
  const line = (from: string, to: string, text = '') => add({ type: 'connector', x: 0, y: 0, w: 0, h: 0, text, from: { id: from, side: 'auto' }, to: { id: to, side: 'auto' }, style: { arrow: 'end', route: 'elbow' } })
  if (kind === 'retro') {
    ;[['Went well', 'What should we keep doing?'], ['To improve', 'What slowed us down?'], ['Ideas', 'What could we try next?']].forEach(([t, q], i) => { const f = frame(i * 424, 0, 384, 560, t); note(i * 424 + 20, 20, q, f, 'cobalt-soft') })
    frame(0, 640, 1232, 220, 'Actions')
  } else if (kind === 'journey') {
    const f = frame(-20, -20, 1220, 740, 'User journey')
    ;['Discover', 'Sign up', 'First use', 'Return', 'Recommend'].forEach((t, i) => add({ type: 'rect', x: 160 + i * 204, y: 20, w: 180, h: 64, text: t, fill: 'mist', frame: f }))
    ;[['Actions', 'Reads a post about it'], ['Thoughts', 'Is this for a team like mine?'], ['Feelings', 'Curious, a little wary']].forEach(([t, eg], r) => { add({ type: 'text', x: 10, y: 170 + r * 196, w: 130, h: 32, text: t, style: { bold: true, size: 18 }, frame: f }); note(170, 116 + r * 196, eg, f) })
  } else if (kind === 'system') {
    const r = frame(0, 0, 384, 560, 'Requirements'), d = frame(424, 0, 760, 560, 'Diagram'), q = frame(1224, 0, 384, 560, 'Open questions')
    note(20, 20, 'What must it do?', r, 'cobalt-soft'); note(1244, 20, 'What do we not know yet?', q, 'cobalt-soft')
    const box = (x: number, text: string, fill = 'white') => add({ type: 'rect', x, y: 230, w: 160, h: 80, text, fill, frame: d }), a = box(464, 'Client'), b = box(724, 'Service'), c = box(984, 'Database', 'paper')
    line(a, b); line(b, c)
  } else if (kind === 'brainstorm') {
    add({ type: 'text', x: 0, y: -110, w: 1080, h: 60, text: 'What should we build first?', style: { bold: true, size: 40 } })
    for (let i = 0; i < 12; i++) note((i % 6) * 184, Math.floor(i / 6) * 184, '', undefined, 'canary', 160, 160)
  } else if (kind === 'decision') {
    const f = frame(0, 0, 1120, 620, 'Decision log')
    ;['Option', 'For', 'Against', 'Decision'].forEach((t, i) => add({ type: 'rect', x: 20 + i * 272, y: 20, w: 256, h: 56, text: t, fill: 'mist', frame: f }))
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) add({ type: 'rect', x: 20 + i * 272, y: 92 + r * 170, w: 256, h: 154, text: '', frame: f, style: { bold: false } })
  }
  return out
}
