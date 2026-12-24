import { z } from 'zod'
export { z }

/* ---------- roles: one table for the client, the API and the sync service ---------- */
export const ROLES = ['viewer', 'commenter', 'editor', 'owner'] as const
export type Role = (typeof ROLES)[number]
export const RANK = { viewer: 1, commenter: 2, editor: 3, owner: 4 } as const
export const NEEDS = {
  'board.read': 'viewer', 'comment.write': 'commenter', 'object.write': 'editor', 'ai.run': 'editor',
  'version.read': 'editor', 'version.restore': 'editor', 'board.update': 'editor', 'board.share': 'owner', 'board.delete': 'owner',
} as const
export type Action = keyof typeof NEEDS
export const can = (role: Role | null | undefined, action: Action) => !!role && RANK[role] >= RANK[NEEDS[action]]
export const ROLE_WORDS: Record<Role, { name: string; short: string; can: string[] }> = {
  owner: { name: 'Owner', short: 'Full control', can: ['Create and edit boards', 'Invite people and change roles', 'Run the facilitator'] },
  editor: { name: 'Editor', short: 'Create and edit boards', can: ['Create and edit boards', 'Comment and mention people', 'Run the facilitator'] },
  commenter: { name: 'Commenter', short: 'View and comment', can: ['Open boards and export them', 'Comment and mention people'] },
  viewer: { name: 'Viewer', short: 'View only', can: ['Open boards and export them', 'Read comments'] },
}

/* ---------- colours ---------- */
export const PALETTE: Record<string, string> = {
  ink: '#171A21', body: '#2A2F38', slate: '#565E6C', muted: '#6E7685', edge: '#D5D9E0', line: '#E8EAEF', mist: '#E4E8F0', paper: '#F5F6F8', canvas: '#FAFAFB', white: '#FFFFFF',
  'cobalt-deep': '#1A37A8', cobalt: '#2348D6', 'cobalt-mid': '#AFC0FA', 'cobalt-soft': '#EDF1FE', canary: '#FFE07A', 'canary-soft': '#FFF6D6', 'canary-ink': '#6B5200',
  rose: '#FFC7CE', peach: '#FFD0A8', mint: '#BCEACD', lilac: '#DACBFA', red: '#D22F3A', orange: '#C9640A', green: '#1B8048', purple: '#7A3FD1',
}
export const FILLS = ['canary', 'cobalt-soft', 'mist', 'white', 'paper', 'none', 'rose', 'peach', 'mint', 'lilac'] as const // saved outlines refer to these by place: add at the end
export const STROKES = ['ink', 'slate', 'cobalt', 'red', 'orange', 'green', 'purple'] as const
export const COLOUR_WORDS: Record<string, string> = { canary: 'Yellow', 'cobalt-soft': 'Light blue', mist: 'Grey', white: 'White', paper: 'Pale', none: 'No fill', rose: 'Pink', peach: 'Orange', mint: 'Green', lilac: 'Purple', ink: 'Black', slate: 'Grey', cobalt: 'Blue', red: 'Red', orange: 'Orange', green: 'Green', purple: 'Purple', 'cobalt-deep': 'Dark blue' }
export const USER_COLOURS = ['canary', 'cobalt', 'ink', 'slate', 'cobalt-deep'] as const

/* ---------- themes: objects store the names of colours, a theme says what the names look like ---------- */
type Theme = { name: string; dark?: boolean; grid: Grid; pal: Record<string, string> }
export const GRIDS = ['dots', 'grid', 'lines', 'none'] as const
export type Grid = (typeof GRIDS)[number]
const NIGHT = {
  ink: '#ECEEF3', body: '#D5D9E0', slate: '#A9B1C0', muted: '#8A93A3', edge: '#454D5C', line: '#2B313C', mist: '#343C4A', paper: '#232933', canvas: '#14171D', white: '#1D222B', cobalt: '#8AA4FF', 'cobalt-mid': '#4A5FAE', 'cobalt-soft': '#26355F', 'cobalt-deep': '#A9BCFF',
  canary: '#F0CD58', 'canary-soft': '#3A331B', 'canary-ink': '#F0CD58', rose: '#E89BA6', peach: '#E9AE7E', mint: '#8DD0A8', lilac: '#B9A4EA', red: '#FF7F85', orange: '#FFA552', green: '#62D08E', purple: '#BB9AFF',
}
export const THEMES = {
  paper: { name: 'Paper', grid: 'dots', pal: {} },
  kraft: { name: 'Kraft', grid: 'dots', pal: { ink: '#33261A', body: '#4A3A29', slate: '#6B563D', muted: '#7F6A4F', edge: '#C7B18B', line: '#DCCBAE', mist: '#DBCAAD', paper: '#F3E8D4', canvas: '#ECDFC8', white: '#FCF7EC', cobalt: '#2A54A6', 'cobalt-mid': '#9DB3D8', 'cobalt-soft': '#D3DEEA', canary: '#F7D26B', rose: '#F0B4A6', peach: '#F2C092', mint: '#C4D8AA', lilac: '#D6C2DC', red: '#B4332B', orange: '#A95409', green: '#3F6B2E', purple: '#6B3F8E' } },
  blossom: { name: 'Blossom', grid: 'none', pal: { ink: '#3D1D29', body: '#542F3C', slate: '#85556A', muted: '#96667A', edge: '#EFC1CE', line: '#F8DCE4', mist: '#FADFE7', paper: '#FFF7F9', canvas: '#FFF1F4', canary: '#FFE7A6', rose: '#FFB9C7', 'cobalt-soft': '#E6E9FF' } },
  chalk: { name: 'Chalkboard', dark: true, grid: 'none', pal: { ...NIGHT, ink: '#F3F5EE', body: '#E2E8E0', slate: '#C5D1CA', muted: '#A3B4AB', edge: '#6B867B', line: '#3A5249', mist: '#446056', paper: '#354C43', canvas: '#24352F', white: '#2C4039', cobalt: '#9CCBFF', 'cobalt-mid': '#5A83AB', 'cobalt-soft': '#38596F', canary: '#F5E08B', rose: '#F2AEB5', peach: '#F4C49D', mint: '#ACDFBC', lilac: '#CBBAEE', red: '#FF9F97', orange: '#FFC07D', green: '#92E2AD', purple: '#D3B9FF' } },
  blueprint: { name: 'Blueprint', dark: true, grid: 'grid', pal: { ...NIGHT, ink: '#F1F6FF', body: '#DCE7FB', slate: '#C3D4F4', muted: '#A2BAE4', edge: '#7A9CDA', line: '#2F569E', mist: '#33609F', paper: '#25508F', canvas: '#17386F', white: '#1D4483', cobalt: '#A6C8FF', 'cobalt-mid': '#5F88CC', 'cobalt-soft': '#2C5CA6', canary: '#FFE07A', rose: '#FFB3C0', peach: '#FFC79A', mint: '#A5E3C0', lilac: '#CDBDFF', red: '#FF9AA0', orange: '#FFBC78', green: '#8BE5AE', purple: '#D2BCFF' } },
} satisfies Record<string, Theme>
export type ThemeId = keyof typeof THEMES
/** How a board looks. It belongs to the board, so everybody sees the same. */
export type Look = { theme: ThemeId; grid: Grid; hand: boolean }
export const PLAIN: Look = { theme: 'paper', grid: 'dots', hand: false }
/** Paper follows each person's own light or dark setting; the others look the same to all. */
export const isDark = (l: Look, mine = false) => (l.theme === 'paper' ? mine : !!(THEMES[l.theme] as Theme).dark)
const made = new Map<string, Record<string, string>>()
export function paletteOf(l: Look, mine = false) { const k = l.theme + (l.theme === 'paper' && mine ? '*' : ''); let p = made.get(k); if (!p) made.set(k, (p = { ...PALETTE, ...(k === 'paper*' ? NIGHT : THEMES[l.theme].pal) })); return p }
const bright = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a: string, b: string) => { const [x, y] = [bright(a), bright(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const inks = new Map<string, string>()
/** The colour of text on a background: the board's own ink, or its opposite where that would be hard to read. */
export function inkOn(bg: string | undefined, ink: string) { if (!bg) return ink; const k = bg + ink; let c = inks.get(k); if (!c) inks.set(k, (c = contrast(bg, ink) >= 4.5 ? ink : contrast(bg, '#171A21') >= contrast(bg, '#FFFFFF') ? '#171A21' : '#FFFFFF')); return c }

/* ---------- limits ---------- */
export const LIMITS = { objects: 10_000, message: 2 * 1024 * 1024, coord: 1e7, text: 5000, people: 100, perSecond: 60, burst: 200, aiObjects: 1000, aiChars: 60_000, aiPerDay: 100, points: 4000, rows: 100, cols: 30, cell: 1000, file: 5 * 1024 * 1024, files: 300 }

const ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
/** A letter and 16 random characters: 95 bits, made anywhere, so creation works offline and a retry is harmless. */
export function newId(prefix: string) {
  let s = ''
  while (s.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 248 && s.length < 16) s += ALPHA[b % 62]
  return `${prefix}_${s}`
}

/* ---------- shapes that travel ---------- */
export const OBJECT_TYPES = ['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame', 'draw', 'image', 'table', 'embed', 'audio'] as const
export type ObjectType = (typeof OBJECT_TYPES)[number]
export type End = { id: string; side?: 'auto' | 'n' | 'e' | 's' | 'w' }
export const SHAPES = ['diamond', 'triangle', 'hexagon', 'pill', 'cylinder', 'star', 'bubble'] as const
export type Shape = (typeof SHAPES)[number]
export type Style = { /** a rectangle drawn as something else */ shape?: Shape; stroke?: (typeof STROKES)[number]; width?: 1 | 2 | 3; marker?: boolean; arrow?: 'end' | 'both' | 'none'; route?: 'elbow' | 'straight' | 'curve'; dash?: boolean; bold?: boolean; align?: 'left' | 'center'; size?: number; link?: string; /** how long a recording is */ secs?: number; /** objects with the same mark are selected and moved together */ group?: string; /** a picture seen in a mirror */ flip?: 'x' | 'y' | 'xy'; /** percent */ opacity?: number; locked?: boolean; /** the first row of a table is a header unless this is false */ head?: boolean; lineage?: string[] }
/** A row or a column of a table: its place in the order, and its share of the size. */
export type Line = { z: string; s: number }
export type BoardObject = {
  id: string; type: ObjectType; x: number; y: number; w: number; h: number; text: string; fill: string; z: string
  frame?: string; from?: End; to?: End; style?: Style; /** a drawing: x, y, x, y … in ten-thousandths of its box; a recording: how loud it is from start to end */ pts?: number[]; /** a picture, a recording, or the preview of a web page: the id of its file */ src?: string; /** degrees clockwise, about its middle; lines and frames stay upright */ turn?: number; by: string; at: string; created_by: string
  /** a table: rows, columns and cells, each on its own (see packages/board/table.ts) */ [line: `r:${string}` | `c:${string}`]: Line; [cell: `t:${string}`]: string
}
export type Person = { id: string; name: string; colour: string; role: Role }
export type JobKind = 'cluster' | 'diagram' | 'summary' | 'critique'
export type JobStatus = 'queued' | 'running' | 'applying' | 'done' | 'failed' | 'cancelled'
export type Job = {
  id: string; board_id: string; kind: JobKind; status: JobStatus; stage: string | null; progress: number; result: any; error: string | null
  by: string; by_name: string; object_ids: string[]; at?: { x: number; y: number; w: number; h: number } | null; undone?: boolean; created_at: string; input?: any
}
export type Comment = { id: string; author: { id: string; name: string; colour: string } | null; body: string; mentions: string[]; created_at: string; edited_at: string | null }
export type Thread = { id: string; board_id: string; object_id: string | null; x: number; y: number; source: 'person' | 'facilitator'; job_id: string | null; resolved_at: string | null; comments: Comment[] }
/** Voting on what is on the board. `totals` stays empty until the round has ended. */
export type Round = { id: string; each: number; open: boolean; voters: number; totals: Record<string, number> | null }
export type BoardEvent =
  | { t: 'vote'; round: Round | null }
  | { t: 'job'; job: Job } | { t: 'thread'; thread: Thread } | { t: 'thread.deleted'; id: string } | { t: 'comment.deleted'; id: string }
  | { t: 'board'; title?: string; trashed?: boolean } | { t: 'refused'; reason: 'invalid_object' | 'board_full' | 'too_large' }
export type Ticket = { u: string; name: string; colour: string; role: Role; b: string; exp: number }

/* ---------- request bodies ---------- */
const num = z.number().finite().min(-LIMITS.coord).max(LIMITS.coord)
const end = z.object({ id: z.string().max(64), side: z.enum(['auto', 'n', 'e', 's', 'w']).optional() }).nullable()
const role = z.enum(ROLES), given = z.enum(['viewer', 'commenter', 'editor'])
const name = z.string().trim().min(1, 'Enter a name').max(80, 'Use 80 characters or fewer')
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a full email address'))
const mentions = z.array(z.string().max(64)).max(20).optional()
// a style value that is not known is left out, like an unknown field
const maybe = <T extends z.ZodType>(t: T) => t.optional().catch(undefined)
const turn = z.number().min(-360).max(360)
const style = z.object({ shape: maybe(z.enum(SHAPES)), stroke: maybe(z.enum(STROKES)), width: maybe(z.union([z.literal(1), z.literal(2), z.literal(3)])), marker: maybe(z.boolean()), arrow: maybe(z.enum(['end', 'both', 'none'])), route: maybe(z.enum(['elbow', 'straight', 'curve'])), dash: maybe(z.boolean()), bold: maybe(z.boolean()), align: maybe(z.enum(['left', 'center'])), size: maybe(z.number().min(8).max(200)), link: maybe(z.string().max(2000).regex(/^https?:\/\//i)), locked: maybe(z.boolean()), head: maybe(z.boolean()), secs: maybe(z.number().min(0).max(3600)), group: maybe(z.string().regex(/^[\w-]{1,64}$/)), flip: maybe(z.enum(['x', 'y', 'xy'])), opacity: maybe(z.number().min(10).max(100)) })
const pts = z.array(z.number().int().min(0).max(10_000)).min(4).max(LIMITS.points), src = z.string().regex(/^f_[0-9a-f]{32}$/)
export const http = {
  signup: z.object({ name, email, password: z.string().min(10, 'Use at least 10 characters').max(200) }),
  login: z.object({ email: z.string().trim().toLowerCase(), password: z.string().max(200) }),
  me: z.object({ name: name.optional(), colour: z.enum(USER_COLOURS).optional(), notify: z.object({ mention: z.boolean(), reply: z.boolean(), job: z.boolean() }).partial().optional() }),
  workspace: z.object({ name, slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use small letters, numbers and dashes').min(2).max(40).optional() }),
  workspacePatch: z.object({ name: name.optional(), default_access: given.nullable().optional(), links_allowed: z.boolean().optional() }),
  confirm: z.object({ confirm: z.string() }),
  role: z.object({ role }),
  invites: z.object({ emails: z.array(email).max(50).optional(), role: given }),
  boardInvites: z.object({ emails: z.array(email).min(1).max(50), role: given }),
  board: z.object({ id: z.string().regex(/^b_[0-9A-Za-z]{16}$/).optional(), title: name.optional(), template: z.enum(['blank', 'retro', 'journey', 'system', 'brainstorm', 'decision']).optional(), workspace_access: given.nullable().optional(), objects: z.array(z.any()).max(LIMITS.objects).optional() }),
  boardPatch: z.object({ title: name.optional(), workspace_access: given.nullable().optional(), trashed: z.boolean().optional() }),
  title: z.object({ title: name.optional() }),
  star: z.object({ starred: z.boolean() }),
  round: z.object({ each: z.number().int().min(1).max(20) }),
  vote: z.object({ object_id: z.string().regex(/^[\w-]{1,64}$/), n: z.number().int().min(0).max(20) }),
  access: z.object({ role: given, message: z.string().max(500).optional() }),
  // unknown fields are dropped, sizes default by type: a create never fails on a harmless difference
  object: z.object({ id: z.string().regex(/^[\w-]{1,64}$/).optional(), type: z.enum(OBJECT_TYPES), x: num, y: num, w: num.optional(), h: num.optional(), text: z.string().max(LIMITS.text).optional(), fill: z.enum(FILLS).optional(), frame: z.string().max(64).nullable().optional(), from: end.optional(), to: end.optional(), style: style.optional(), pts: pts.optional(), src: src.optional(), turn: turn.optional(), /** a table, as rows of text */ cells: z.array(z.array(z.string().max(LIMITS.cell)).min(1).max(LIMITS.cols)).min(1).max(LIMITS.rows).optional() }),
  objectPatch: z.object({ x: num, y: num, w: num, h: num, text: z.string().max(LIMITS.text), fill: z.enum(FILLS), z: z.string().regex(/^[0-9A-Za-z]{1,200}$/), frame: z.string().max(64).nullable(), from: end, to: end, style, turn }).partial(),
  preview: z.object({ url: z.string().max(2000) }),
  link: z.object({ role: given, expires_at: z.iso.datetime().nullable().optional() }),
  join: z.object({ name: name.optional() }),
  named: z.object({ name }),
  thread: z.object({ id: z.string().regex(/^t_[0-9A-Za-z]{16}$/).optional(), object_id: z.string().max(64).nullable().optional(), x: num, y: num, body: z.string().trim().min(1).max(4000), mentions }),
  comment: z.object({ body: z.string().trim().min(1, 'Write something first').max(4000), mentions }),
  resolved: z.object({ resolved: z.boolean() }),
  read: z.object({ ids: z.array(z.string()).optional() }),
  job: z.object({
    kind: z.enum(['cluster', 'diagram', 'summary', 'critique']), object_ids: z.array(z.string()).max(LIMITS.aiObjects).optional(),
    prompt: z.string().trim().max(2000).optional(), diagram_kind: z.enum(['architecture', 'flowchart', 'mindmap']).optional(), direction: z.enum(['right', 'down']).optional(),
    at: z.object({ x: num, y: num }).optional(), replaces: z.string().optional(), tidy: z.boolean().optional(),
  }),
}

/* ---------- a real page on a board: what goes to the browser service, and what comes back beside its pictures ---------- */
const part = z.number().min(0).max(1), mods = z.number().int().min(0).max(15), pace = z.number().min(-5000).max(5000)
export const webHello = z.object({ ticket: z.string().max(4000), object: z.string().regex(/^[\w-]{1,64}$/) })
export const webInput = z.discriminatedUnion('t', [
  z.object({ t: z.literal('mouse'), k: z.enum(['move', 'down', 'up']), /** across and down, as parts of the page */ x: part, y: part, b: z.number().int().min(0).max(2), held: z.number().int().min(0).max(7), n: z.number().int().min(0).max(3), m: mods }),
  z.object({ t: z.literal('wheel'), x: part, y: part, dx: pace, dy: pace, m: mods }),
  z.object({ t: z.literal('key'), k: z.enum(['down', 'up']), key: z.string().max(40), code: z.string().max(40), vk: z.number().int().min(0).max(255), text: z.string().max(4).optional(), m: mods }),
  z.object({ t: z.literal('text'), text: z.string().max(20_000) }), z.object({ t: z.literal('go'), url: z.string().max(2000) }), z.object({ t: z.literal('step'), by: z.literal([-1, 0, 1]) }),
  z.object({ t: z.literal('size'), w: z.number().int().min(320).max(1920), h: z.number().int().min(200).max(1440) }), z.object({ t: z.literal('copy') }), z.object({ t: z.literal('bye') }),
])
export type WebInput = z.infer<typeof webInput>
export type WebState = { t: 'state'; url: string; back: boolean; forward: boolean; busy: boolean; /** what the page plays can be heard */ sound: boolean; people: string[]; /** whether you may use it, or only watch */ drives: boolean }
export type WebNews = WebState | { t: 'note'; text: string } | { t: 'copied'; text: string } | { t: 'end'; why: 'closed' | 'idle' | 'crashed' } | { t: 'no'; why: 'ticket' | 'gone' | 'nobody' | 'full' | 'failed' }
