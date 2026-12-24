// After a release: docker compose exec -T api-1 node db/smoke.ts. Makes a throwaway board, writes a note through sync, reads it back.
const url = process.argv[2] ?? 'http://localhost:3000'
async function call(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(url + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
  return r.json() as Promise<any>
}
await call('GET', '/readyz')
if (process.env.EVAL_HOOKS !== '1' && !process.argv[2]) console.log('ready (EVAL_HOOKS is off, so no board was made)')
else {
  const s = await call('POST', '/api/eval/session'), path = `/api/boards/${s.board_id}/objects`, note = await call('POST', path, s.editor_token, { type: 'sticky', x: 0, y: 0, text: 'smoke' })
  if (!(await call('GET', path, s.viewer_token)).objects.some((o: any) => o.id === note.id && o.text === 'smoke')) throw new Error('the note was not there when read back')
  console.log('ready, and a note was written and read back')
}
