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
}
export const FILLS = ['canary', 'cobalt-soft', 'mist', 'white', 'paper', 'none'] as const
export const USER_COLOURS = ['canary', 'cobalt', 'ink', 'slate', 'cobalt-deep'] as const

/* ---------- limits ---------- */
export const LIMITS = { objects: 10_000, message: 2 * 1024 * 1024, coord: 1e7, text: 5000, people: 100, perSecond: 60, burst: 200, aiObjects: 1000, aiChars: 60_000, aiPerDay: 100 }

const ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
/** A letter and 16 random characters: 95 bits, made anywhere, so creation works offline and a retry is harmless. */
export function newId(prefix: string) {
  let s = ''
  while (s.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 248 && s.length < 16) s += ALPHA[b % 62]
  return `${prefix}_${s}`
}

/* ---------- shapes that travel ---------- */
export const OBJECT_TYPES = ['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame'] as const
export type ObjectType = (typeof OBJECT_TYPES)[number]
export type End = { id: string; side?: 'auto' | 'n' | 'e' | 's' | 'w' }
export type Style = { arrow?: 'end' | 'both' | 'none'; route?: 'elbow' | 'straight'; dash?: boolean; bold?: boolean; align?: 'left' | 'center'; size?: number; link?: string; locked?: boolean; lineage?: string[] }
export type BoardObject = {
  id: string; type: ObjectType; x: number; y: number; w: number; h: number; text: string; fill: string; z: string
  frame?: string; from?: End; to?: End; style?: Style; by: string; at: string; created_by: string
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
export type BoardEvent =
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
  access: z.object({ role: given, message: z.string().max(500).optional() }),
  // unknown fields are dropped, sizes default by type: a create never fails on a harmless difference
  object: z.object({ id: z.string().regex(/^[\w-]{1,64}$/).optional(), type: z.enum(OBJECT_TYPES), x: num, y: num, w: num.optional(), h: num.optional(), text: z.string().max(LIMITS.text).optional(), fill: z.enum(FILLS).optional(), frame: z.string().max(64).nullable().optional(), from: end.optional(), to: end.optional() }),
  objectPatch: z.object({ x: num, y: num, w: num, h: num, text: z.string().max(LIMITS.text), fill: z.enum(FILLS), z: z.string().regex(/^[0-9A-Za-z]{1,200}$/), frame: z.string().max(64).nullable(), from: end, to: end }).partial(),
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
