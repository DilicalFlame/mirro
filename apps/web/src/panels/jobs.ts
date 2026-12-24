import type { Job } from '@mirro/contracts'
import { api } from '../lib/api.ts'
import { toasts } from '../lib/app.svelte.ts'
import type { Session } from '../sync/session.svelte.ts'
/** Asks the facilitator. The board's own events carry everything that follows. */
export async function start(s: Session, body: object): Promise<Job | null> {
  try { const j = await api<Job>('POST', `/boards/${s.id}/ai/jobs`, body); if (!s.jobs.some(x => x.id === j.id)) s.jobs = [j, ...s.jobs]; return j } catch (e) { toasts.fail(e); return null }
}
