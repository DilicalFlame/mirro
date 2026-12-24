import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import WebSocket from 'ws'
import * as Y from 'yjs'

/* Shared by the contract tests and the storm. BASE may be a deployed address. */
export const BASE = (process.env.BASE ?? 'http://localhost:3000').replace(/\/$/, ''), ORIGIN = process.env.ORIGIN ?? (process.env.BASE ? BASE : 'http://localhost:5173')
export type Reply = { status: number; body: any; headers: Headers }
export async function call(token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const r = await fetch(BASE + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t) } catch { j = t || null }
  return { status: r.status, body: j, headers: r.headers }
}
export type Session = { board_id: string; owner_token: string; editor_token: string; commenter_token: string; viewer_token: string }
export const evalSession = async (): Promise<Session> => (await call(null, 'POST', '/api/eval/session')).body
export const until = async (ok: () => unknown, ms = 8000, what = 'condition') => { const end = Date.now() + ms; for (;;) { const v = await ok(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for ' + what); await new Promise(r => setTimeout(r, 40)) } }

/** A raw editor: the same provider the browser uses, without the browser. */
export async function join(token: string, board: string, pick?: (urls: string) => string) {
  const doc = new Y.Doc(), events: any[] = [], closes: number[] = [], failed: string[] = []
  const t = async () => { const r = await call(token, 'POST', `/api/boards/${board}/ticket`); if (r.status !== 200) throw new Error('ticket ' + r.status); return r.body }
  const first = await t(), url = pick ? pick(first.sync_url) : first.sync_url
  const socket = new HocuspocusProviderWebsocket({ url, WebSocketPolyfill: WebSocket, delay: 300, maxDelay: 1000, factor: 1, minDelay: 100 })
  socket.on('close', ({ event }: any) => closes.push(event?.code))
  const provider = new HocuspocusProvider({ websocketProvider: socket, name: board, document: doc, token: async () => { const n = await t().catch(() => null); if (n && !pick) socket.configuration.url = n.sync_url; return n?.ticket ?? '' }, onStateless: ({ payload }: any) => events.push(JSON.parse(payload)), onAuthenticationFailed: ({ reason }: any) => failed.push(reason) } as any)
  provider.attach()
  await until(() => provider.isSynced || failed.length, 8000, 'sync')
  return { doc, provider, socket, events, closes, failed, close() { provider.destroy(); socket.destroy(); doc.destroy() } }
}
