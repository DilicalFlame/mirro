import { expect, type Browser, type Page } from '@playwright/test'
import type { BoardObject } from '@mirro/contracts'

/* Shared by the browser tests: a person is a tab with an evaluation token. */
export type S = { board_id: string; owner_token: string; editor_token: string; commenter_token: string; viewer_token: string }
export const base = process.env.BASE ?? 'http://localhost:5173'
export async function rest(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(base + '/api' + path, { method, headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), t = await r.text()
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${t}`); return t ? JSON.parse(t) : null
}
export const session = () => rest('', 'POST', '/eval/session') as Promise<S>
export const objects = async (s: S) => (await rest(s.owner_token, 'GET', `/boards/${s.board_id}/objects`)).objects as BoardObject[]
export const add = (s: S, o: object) => rest(s.editor_token, 'POST', `/boards/${s.board_id}/objects`, o) as Promise<BoardObject>
export async function open(browser: Browser, s: S, role: 'owner' | 'editor' | 'commenter' | 'viewer', query = '') {
  const context = await browser.newContext(), page = await context.newPage(); page.on('pageerror', e => { throw e })
  await page.route('**/api/boards/*/preview', r => r.fulfill({ json: { title: '' } })) // no test asks a real site
  await page.goto(`/b/${s.board_id}?token=${s[`${role}_token`]}${query}`); await ready(page); return page
}
export const ready = (p: Page) => expect(p.getByText(/^(Saved|Live)$/)).toBeVisible({ timeout: 10_000 })
/** What the page itself holds, as its list for screen readers tells it. */
export const list = (p: Page) => p.getByRole('list', { name: 'Objects on the board' })
/** Where a point of the board is on the screen. The view is kept on the device shortly after it stops. */
export async function at(p: Page, o: { x: number; y: number; w?: number; h?: number }) {
  await p.waitForTimeout(700)
  return p.evaluate(o => { const k = Object.keys(localStorage).find(k => k.startsWith('mirro:cam:'))!, c = JSON.parse(localStorage.getItem(k)!), r = document.querySelector('.cv')!.getBoundingClientRect(); return { x: r.left + (o.x + (o.w ?? 0) / 2 - c.x) * c.z, y: r.top + (o.y + (o.h ?? 0) / 2 - c.y) * c.z, z: c.z } }, o)
}
export async function drag(p: Page, from: { x: number; y: number }, dx: number, dy: number) { await p.mouse.move(from.x, from.y); await p.mouse.down(); await p.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 }); await p.mouse.move(from.x + dx, from.y + dy, { steps: 4 }); await p.mouse.up() }
export const soon = (f: () => Promise<unknown>) => expect.poll(f, { timeout: 10_000 })
