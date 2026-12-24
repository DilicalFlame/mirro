import type { Role } from '@mirro/contracts'

export class ApiError extends Error { status: number; code: string; fields: Record<string, string>; more: any; constructor(status: number, e: any) { super(e?.message ?? 'Mirro cannot be reached. Check your connection.'); this.status = status; this.code = e?.code ?? 'offline'; this.fields = e?.fields ?? {}; this.more = e ?? {} } }
/** A tab opened with an evaluation token is that person; every other tab uses the cookie. */
export const tabToken = () => sessionStorage.getItem('mirro_token')
const auth = (): Record<string, string> => { const t = tabToken(); return t ? { authorization: 'Bearer ' + t } : {} }
export async function read(r: Response) { const t = await r.text(); let j: any = null; try { j = t ? JSON.parse(t) : null } catch { /* a proxy's page */ } if (!r.ok) throw new ApiError(r.status, j?.error ?? { code: 'failed', message: 'Mirro is not answering properly. Try again.' }); return j }
export async function api<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let r: Response
  const raw = body instanceof Blob
  try { r = await fetch('/api' + path, { method, headers: { ...auth(), ...(body === undefined ? {} : { 'content-type': raw ? 'application/octet-stream' : 'application/json' }), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) }) } catch { throw new ApiError(0, null) }
  return read(r)
}
/** A file, for the person this tab belongs to. */
export async function blob(path: string) { const r = await fetch('/api' + path, { headers: auth() }); if (!r.ok) throw new ApiError(r.status, null); return r.blob() }
export type Early = { id: string; board: Promise<Response>; ticket: Promise<Response>; me: Promise<Response> }
/** What the inline script asked for before this code arrived. Each answer is used once. */
export function early(what: 'board' | 'ticket' | 'me', id?: string): Promise<any> | null {
  const e = (window as any).__early as Early | undefined; if (!e?.[what] || (id && e.id !== id)) return null
  const p = e[what]; delete (e as any)[what]; return p.then(read, () => { throw new ApiError(0, null) })
}
/** Server-sent events over fetch, so a tab's own token works too. A hidden tab lets go: without HTTP/2 a browser allows six connections per site. */
export function events(on: (e: any) => void) {
  const stop = new AbortController(); let cut: AbortController | null = null, first = true
  const seen = () => { if (document.hidden) cut?.abort() }; document.addEventListener('visibilitychange', seen)
  void (async () => {
    for (let wait = 1000; !stop.signal.aborted; wait = Math.min(wait * 2, 30_000)) {
      if (document.hidden) { await new Promise<void>(r => document.addEventListener('visibilitychange', () => r(), { once: true })); wait = 1000; continue }
      try {
        cut = new AbortController(); const r = await fetch('/api/events', { headers: auth(), signal: AbortSignal.any([stop.signal, cut.signal]) }); if (r.status === 401) return; if (!r.ok || !r.body) throw 0
        if (!first) on({ t: 'again' }); first = false // something may have been missed
        wait = 1000; let left = ''; const d = new TextDecoder(), reader = r.body.getReader()
        for (;;) { const { done, value } = await reader.read(); if (done) break; left += d.decode(value, { stream: true }); const lines = left.split('\n'); left = lines.pop()!; for (const l of lines) if (l.startsWith('data: ')) on(JSON.parse(l.slice(6))) }
      } catch { /* tries again below */ }
      if (!document.hidden) await new Promise(r => setTimeout(r, wait * (0.7 + Math.random() * 0.6)))
    }
  })()
  return () => { stop.abort(); document.removeEventListener('visibilitychange', seen) }
}
export type Me = { user: { id: string; name: string; email: string | null; colour: string; guest: boolean; notify: Record<string, boolean> }; workspaces: { id: string; slug: string; name: string; role: Role }[]; /** boards outside those workspaces */ shared?: boolean; unread: number }
