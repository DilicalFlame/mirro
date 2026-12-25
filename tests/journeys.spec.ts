import AxeBuilder from '@axe-core/playwright'
import { standalone } from '../apps/api/frame.ts'
import { expect, test, type Page } from '@playwright/test'
import { gridOf, wordsOf } from '@mirro/board'
import { add, at, base, drag, list, objects, open, ready, rest, session, soon } from './browser.ts'
import { join } from './kit.ts'

test('J1 share link: a guest writes a note with the keyboard alone, and leaves when the link is turned off', async ({ browser }) => {
  const s = await session(), link = await rest(s.owner_token, 'POST', `/boards/${s.board_id}/links`, { role: 'editor' }), p = await (await browser.newContext()).newPage()
  await p.goto(new URL(link.url).pathname); await expect(p.getByLabel('Your name')).toBeFocused()
  await p.keyboard.type('Tom'); await p.keyboard.press('Enter'); await ready(p)
  await p.keyboard.press('n'); await p.keyboard.type('First thought'); await p.keyboard.press('Escape')
  await soon(async () => (await objects(s)).map(o => o.text)).toEqual(['First thought'])
  await rest(s.owner_token, 'DELETE', '/links/' + link.id)
  await expect(p.getByText('You cannot open this board')).toBeVisible({ timeout: 5000 })
})

test('J2 retro: notes are clustered while someone types, and one undo restores every position', async ({ browser }) => {
  const s = await session(), words = ['CI takes 40 minutes', 'Flaky login test', 'Staging is often broken', 'Specs change mid sprint', 'No owner for docs', 'Freeze specs on Monday', 'Release shipped on time', 'Pairing on the parser', 'New on-call rota works']
  const notes = await Promise.all(words.map((text, i) => add(s, { type: 'sticky', x: (i % 3) * 200, y: Math.floor(i / 3) * 200, text })))
  const [ana, ben] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'editor')])
  await ana.keyboard.press('Control+a'); await ana.getByRole('button', { name: 'Cluster notes' }).click()
  await ben.keyboard.press('n'); await ben.keyboard.type('Typed while it runs, all of it', { delay: 40 }); await ben.keyboard.press('Escape')
  await expect(ana.getByText(/9 notes in \d themes?/)).toBeVisible({ timeout: 15_000 })
  const after = await objects(s), frames = after.filter(o => o.type === 'frame'); expect(frames.length).toBeGreaterThan(1)
  for (const n of notes) expect(frames.filter(f => f.id === after.find(o => o.id === n.id)!.frame), n.text).toHaveLength(1)
  expect(after.map(o => o.text)).toContain('Typed while it runs, all of it'); await expect(list(ben).getByText(/^Frame/)).toHaveCount(frames.length)
  await ben.getByRole('button', { name: 'Facilitator' }).click(); await ben.getByRole('button', { name: /Clustered 9 notes/ }).click(); await ben.getByRole('button', { name: 'Undo', exact: true }).last().click() // a different person than the one who asked
  await soon(async () => (await objects(s)).filter(o => notes.some(n => n.id === o.id)).map(o => [o.id, o.x, o.y, o.frame ?? null]).sort()).toEqual(notes.map(n => [n.id, n.x, n.y, null]).sort())
  for (const p of [ana, ben]) await expect(list(p).getByText(/^Frame/)).toHaveCount(0)
})

test('J3 offline: edits survive closing the page, and both sides are there afterwards', async ({ browser }) => {
  const s = await session(), n = await add(s, { type: 'sticky', x: 0, y: 0, text: 'Moved on the train' }), ben = await open(browser, s, 'editor'), c = ben.context()
  await ben.evaluate(() => navigator.serviceWorker.ready); await ben.waitForTimeout(1500) // the app itself is on the device now
  await c.setOffline(true); await expect(ben.getByText('You are offline')).toBeVisible()
  const o = await at(ben, n); await drag(ben, o, 240, 120)
  for (const t of ['Offline one', 'Offline two']) { await ben.keyboard.press('n'); await ben.keyboard.type(t); await ben.keyboard.press('Escape') }
  await expect(ben.getByText(/Offline, \d edits? waiting/)).toBeVisible(); await ben.waitForTimeout(600); await ben.close()
  await add(s, { type: 'sticky', x: 900, y: 0, text: 'Written by the others' })
  const back = await c.newPage(); await back.goto(`/b/${s.board_id}?token=${s.editor_token}`); await expect(list(back).getByText('Offline two')).toBeAttached({ timeout: 10_000 })
  await c.setOffline(false); await expect(back.getByText('Back online')).toBeVisible({ timeout: 15_000 }); await expect(list(back).getByText('Written by the others')).toBeAttached()
  await soon(async () => (await objects(s)).map(o => o.text).sort()).toEqual(['Moved on the train', 'Offline one', 'Offline two', 'Written by the others'])
  expect((await objects(s)).find(x => x.id === n.id)!.x).toBeGreaterThan(100)
})

test('J4 diagram: connectors follow shapes, and undo keeps the shape someone renamed', async ({ browser }) => {
  const s = await session(), [ana, ben] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'editor')])
  await ana.keyboard.press('Control+j'); await ana.getByRole('button', { name: /Draw a diagram/ }).click(); await ana.getByLabel('Describe it').fill('Draw the architecture of a URL shortener'); await ana.getByRole('button', { name: 'Draw it' }).click()
  await expect(ana.getByText('7 shapes and 6 connectors')).toBeVisible({ timeout: 15_000 }); await expect(list(ben).getByText(/^Connector/)).toHaveCount(6)
  const l = await objects(s), wire = l.find(o => o.type === 'connector')!, a = l.find(o => o.id === wire.from!.id)!
  await ben.keyboard.press('Shift+1'); let p = await at(ben, a); await drag(ben, p, -60, 90)
  await soon(async () => { const o = (await objects(s)).find(o => o.id === a.id)!; return Math.hypot(o.x - a.x, o.y - a.y) > 40 }).toBe(true)
  expect((await objects(s)).find(o => o.id === wire.id)!.from!.id).toBe(a.id)
  const other = l.find(o => o.type === 'rect' && o.id !== a.id && o.id !== wire.to!.id)!; p = await at(ben, other); await ben.keyboard.press('Escape'); await ben.mouse.dblclick(p.x, p.y); await ben.keyboard.press('Control+a'); await ben.keyboard.type('Renamed by Ben'); await ben.keyboard.press('Escape')
  await soon(async () => (await objects(s)).map(o => o.text)).toContain('Renamed by Ben')
  await ana.getByRole('complementary').getByRole('button', { name: 'Undo' }).click()
  await soon(async () => (await objects(s)).filter(o => o.type !== 'connector').map(o => o.text)).toContain('Renamed by Ben'); await soon(async () => (await objects(s)).length).toBeLessThan(4)
})

test('J5 restore: a note written offline appears on the restored board', async ({ browser }) => {
  const s = await session(); await add(s, { type: 'sticky', x: 0, y: 0, text: 'Agreed' }); await rest(s.owner_token, 'POST', `/boards/${s.board_id}/versions`, { name: 'Agreed design' })
  const [ana, ben] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'editor')]); await add(s, { type: 'sticky', x: 300, y: 0, text: 'A mistake' })
  await expect(list(ben).getByText('A mistake')).toBeAttached(); await ben.context().setOffline(true); await ben.keyboard.press('n'); await ben.keyboard.type('Late idea'); await ben.keyboard.press('Escape')
  await ana.getByRole('link', { name: 'Version history' }).click(); await ana.getByRole('button', { name: /Agreed design/ }).click(); await ana.getByRole('button', { name: 'Restore this version' }).click(); await ana.getByRole('button', { name: 'Restore', exact: true }).click(); await ready(ana)
  await soon(async () => (await objects(s)).map(o => o.text)).toEqual(['Agreed']); await ben.context().setOffline(false)
  await soon(async () => (await objects(s)).map(o => o.text).sort()).toEqual(['Agreed', 'Late idea']); await expect(list(ana).getByText('Late idea')).toBeAttached(); await expect(list(ben).getByText('A mistake')).toHaveCount(0)
})

test('Roles: lowering a role locks the open board, and each role sees only its own tools', async ({ browser }) => {
  const s = await session(), board = await rest(s.owner_token, 'GET', '/boards/' + s.board_id), ben = (await rest(s.editor_token, 'GET', '/me')).user.id
  const [p, v, c] = await Promise.all([open(browser, s, 'editor'), open(browser, s, 'viewer'), open(browser, s, 'commenter')]), tool = (q: typeof p, name: string) => q.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name })
  await expect(tool(p, 'Sticky note')).toBeVisible(); await expect(tool(v, 'Sticky note')).toHaveCount(0); await expect(tool(v, 'Comment')).toHaveCount(0); await expect(tool(c, 'Comment')).toBeVisible(); await expect(tool(c, 'Sticky note')).toHaveCount(0)
  await v.keyboard.press('n'); await v.keyboard.type('no'); await v.mouse.dblclick(500, 400); await v.waitForTimeout(400)
  await rest(s.owner_token, 'PATCH', `/workspaces/${board.workspace.id}/members/${ben}`, { role: 'viewer' }); await rest(s.owner_token, 'PATCH', '/boards/' + s.board_id, { workspace_access: 'viewer' })
  await expect(tool(p, 'Sticky note')).toHaveCount(0, { timeout: 2000 }); await expect(p.getByText('View only').first()).toBeVisible(); expect(await objects(s)).toEqual([])
})

test('Own undo: undo takes back my work and never somebody else’s', async ({ browser }) => {
  const s = await session(), [a, b] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'editor')])
  await a.keyboard.press('n'); await a.keyboard.type('By Ana'); await a.keyboard.press('Escape'); await expect(list(b).getByText('By Ana')).toBeAttached()
  await b.keyboard.press('t'); await b.mouse.click(300, 650); await b.keyboard.type('By Ben'); await b.keyboard.press('Escape'); await expect(list(a).getByText('By Ben')).toBeAttached()
  for (let i = 0; i < 4; i++) await a.keyboard.press('Control+z')
  await soon(async () => (await objects(s)).map(o => o.text)).toEqual(['By Ben']); await a.keyboard.press('Control+Shift+z'); await a.keyboard.press('Control+Shift+z')
  await soon(async () => (await objects(s)).map(o => o.text).sort()).toEqual(['By Ana', 'By Ben'])
})

test('Comments: a mention reaches the bell, and its link opens the thread', async ({ browser }) => {
  const s = await session(); await add(s, { type: 'sticky', x: 0, y: 0, text: 'Budget' }); const c = await open(browser, s, 'commenter'), a = await open(browser, s, 'owner'), n = await at(c, { x: 80, y: 80 })
  await c.keyboard.press('m'); await c.mouse.click(n.x, n.y); await c.keyboard.type('Is this final @Own'); await c.getByRole('option', { name: /Owner/ }).waitFor(); await c.keyboard.press('Enter'); await c.keyboard.type('?'); await c.keyboard.press('Enter')
  await expect(c.getByRole('complementary').getByText('Is this final')).toBeVisible(); await a.goto('/notifications'); await a.getByRole('link', { name: /mentioned you/ }).click()
  await expect(a.getByRole('complementary').getByText('Is this final')).toBeVisible(); await expect(a.getByRole('complementary').getByText('On “Budget”')).toBeVisible()
  await a.getByLabel('Reply', { exact: true }).first().fill('Yes'); await a.keyboard.press('Enter'); await expect(c.getByRole('complementary').getByText('Yes', { exact: true })).toBeVisible()
})

test('Export: PNG, SVG and PDF are made on the device', async ({ browser }) => {
  const s = await session(); await add(s, { type: 'sticky', x: 0, y: 0, text: 'Exported' }); const p = await open(browser, s, 'viewer')
  for (const [f, head] of [['PNG', '\x89PNG'], ['SVG', '<svg'], ['PDF', '%PDF']]) {
    await p.getByRole('button', { name: 'Export', exact: true }).click(); await p.getByRole('radio', { name: f }).click()
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export ' + f }).click()]), chunks: Buffer[] = []; for await (const c of await d.createReadStream()) chunks.push(c as Buffer)
    expect(d.suggestedFilename()).toMatch(new RegExp(`^Evaluation board, \\d{4}-\\d\\d-\\d\\d\\.${f.toLowerCase()}$`)); expect(Buffer.concat(chunks).subarray(0, 4).toString('latin1')).toBe(head)
  }
})

test('Slow connection: a first visit still opens on what is there, not on an empty corner', async ({ browser }) => {
  const s = await session(); await add(s, { type: 'sticky', x: 6000, y: 4000, text: 'Far out' }); const p = await (await browser.newContext()).newPage()
  await p.route('**/ticket', async r => { await new Promise(f => setTimeout(f, 1200)); await r.continue() }); await p.route(`**/api/boards/${s.board_id}`, async r => { await new Promise(f => setTimeout(f, 1500)); await r.continue() })
  await p.goto(`/b/${s.board_id}?token=${s.owner_token}`); await ready(p); await p.waitForTimeout(700)
  const cam = await p.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('mirro:cam:'))!)!)); expect(cam.x).toBeGreaterThan(5000); expect(cam.x).toBeLessThan(6080); expect(cam.y).toBeGreaterThan(3000)
})

test('Focus: a button that was clicked gives the keyboard back to the board, and one reached with Tab keeps it', async ({ browser }) => {
  const s = await session(); await add(s, { type: 'sticky', x: 0, y: 0, text: 'Here' }); const p = await open(browser, s, 'editor'), held = () => p.evaluate(() => document.activeElement!.closest('.chrome')?.tagName ?? null), cam = async () => { await p.waitForTimeout(600); return p.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('mirro:cam:'))!)!)) }
  await p.getByRole('button', { name: 'Zoom in' }).click(); const hundred = p.getByRole('button', { name: /back to 100%/ }); await hundred.click(); await expect(hundred).toHaveText('100%'); await p.getByRole('button', { name: 'Zoom in' }).click(); await hundred.click(); expect(await held()).toBeNull()
  await p.getByRole('button', { name: 'Zoom in' }).click(); await p.waitForTimeout(400); const was = await cam(); await p.mouse.move(700, 600); await p.keyboard.down(' '); await p.mouse.down(); await p.mouse.move(600, 560, { steps: 4 }); await p.mouse.up(); await p.keyboard.up(' '); const now = await cam()
  expect(now.z).toBeCloseTo(1.25); expect(now.x - was.x).toBeCloseTo(80, 0); expect(now.y - was.y).toBeCloseTo(32, 0) // moved, and not zoomed again
  // a menu opened with the mouse, closed either way; a dialog too
  const more = p.getByRole('button', { name: 'More', exact: true }); await more.click(); await p.keyboard.press('Escape'); expect(await held()).toBeNull(); await more.click(); await p.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click(); await expect(p.getByRole('dialog')).toBeVisible(); await p.keyboard.press('Escape'); await expect(p.getByRole('dialog')).toHaveCount(0); expect(await held()).toBeNull()
  // reached with the keyboard, Space presses it and it stays in hand
  await hundred.focus(); await p.keyboard.press(' '); await expect(hundred).toHaveText('100%'); expect(await held()).not.toBeNull()
  // a text field keeps what is typed, and the bar above an open note does not close it
  await p.getByRole('button', { name: 'Evaluation board' }).click(); await p.keyboard.type('A b'); await expect(p.getByLabel('Board name')).toHaveValue('A b'); await p.keyboard.press('Escape')
  const at0 = await at(p, { x: 0, y: 0, w: 160, h: 160 }); await p.mouse.dblclick(at0.x, at0.y); await p.getByRole('button', { name: 'Bold' }).click(); await p.keyboard.type(' too'); await expect(p.locator('.cv textarea')).toHaveValue('Here too')
})

test('Live cursors: they move with a person, stay when the pointer leaves, and lead to people outside the view', async ({ browser }) => {
  const s = await session(), [a, b] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'editor')])
  // how solid the cursor's middle is on the other screen; both start with the same view
  const ink = (x: number, y: number) => a.evaluate(([x, y]) => { const c = document.querySelectorAll<HTMLCanvasElement>('.cv canvas')[1], r = c.getBoundingClientRect(), d = c.width / r.width; return c.getContext('2d')!.getImageData((x + 6 - r.left) * d, (y + 9 - r.top) * d, 1, 1).data[3] }, [x, y])
  await b.mouse.move(400, 300); await soon(() => ink(400, 300)).toBe(255)
  await b.mouse.move(700, 500, { steps: 6 }); await soon(() => ink(700, 500)).toBe(255); expect(await ink(400, 300)).toBe(0) // the last place arrives, and nothing is left behind
  await b.mouse.move(700, 20); await soon(() => ink(700, 500)).toBeLessThan(200); await a.waitForTimeout(600); expect(await ink(700, 500)).toBeGreaterThan(60) // over the header: dimmed, still there
  const chip = a.getByRole('button', { name: /^Go to Editor/ }); await b.mouse.move(700, 500); for (let i = 0; i < 3; i++) await b.mouse.wheel(900, 0); await b.waitForTimeout(300); await chip.click(); // the last place they scrolled to has arrived
  await expect(chip).toHaveCount(0)
  await b.close(); await expect(a.getByRole('button', { name: '1 people here' })).toBeVisible()
})

test('Tools: a live cursor is the tool in hand, strokes show while they are drawn, and holding still makes a shape', async ({ browser }) => {
  const s = await session(), [a, b] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'editor')]), draws = async () => (await objects(s)).filter(o => o.type === 'draw' || o.type === 'ellipse')
  const seen = (x: number, y: number) => a.evaluate(([x, y]) => { const c = document.querySelectorAll<HTMLCanvasElement>('.cv canvas')[1], r = c.getBoundingClientRect(), d = c.width / r.width; return c.getContext('2d')!.getImageData((x - r.left) * d, (y - r.top) * d, 1, 1).data[3] }, [x, y])
  await b.mouse.move(600, 300); await soon(() => seen(606, 309)).toBe(255) // the arrow points up and to the left
  await b.keyboard.press('p'); await soon(() => seen(606, 309)).toBeLessThan(120); expect(await seen(610, 290)).toBe(255) // the pen stands on its tip
  await b.mouse.down(); await b.mouse.move(800, 300, { steps: 12 }); await b.waitForTimeout(80); await b.mouse.move(804, 300); await soon(() => seen(700, 300)).toBeGreaterThan(100); expect(await draws()).toEqual([]) // on the other screen, and not on the board yet
  await b.mouse.move(812, 312); await b.mouse.up(); await soon(draws).toMatchObject([{ type: 'draw' }]) // moved on, or a slow connection makes it a pen held still
  await b.mouse.move(500, 500); await b.mouse.down(); for (let i = 1; i <= 40; i++) await b.mouse.move(600 - 100 * Math.cos(i / 6.4), 500 + 60 * Math.sin(i / 6.4)); await b.waitForTimeout(750); await b.mouse.up(); await soon(async () => (await draws()).map(o => o.type).sort()).toEqual(['draw', 'ellipse'])
  await b.keyboard.press('x'); await drag(b, { x: 700, y: 280 }, 0, 50); await soon(async () => (await draws()).map(o => o.type)).toEqual(['ellipse']); await b.keyboard.press('Control+z'); await soon(async () => (await draws()).length).toBe(2)
})

test('Laser: the trail shows on your own screen and on everybody else’s, also after holding still, and fades', async ({ browser }) => {
  const s = await session(), [a, b] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'viewer')])
  const trail = (p: typeof a) => p.evaluate(() => { const c = document.querySelectorAll<HTMLCanvasElement>('.cv canvas')[1], r = c.getBoundingClientRect(), d = c.width / r.width; return c.getContext('2d')!.getImageData((500 - r.left) * d, (396 - r.top) * d, 160 * d, 8 * d).data.filter((_, i) => i % 4 === 3).some(n => n > 200) })
  await a.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Laser pointer' }).click(); await a.mouse.move(400, 400); await a.mouse.down(); await a.waitForTimeout(1100) // longer than a trail lives
  let n = 0; const sweep = async () => { n++; await a.mouse.move(n % 2 ? 700 : 400, 400, { steps: 10 }) }
  await soon(async () => { await sweep(); return trail(a) }).toBe(true); await soon(async () => { await sweep(); return trail(b) }).toBe(true)
  await a.mouse.up(); await a.mouse.move(900, 300); await soon(() => trail(a)).toBe(false); await soon(() => trail(b)).toBe(false); expect(await objects(s)).toEqual([])
})

test('Turning: the handle catches at right angles, a turned note resizes from its own corner, lines hold on, and undo takes it back', async ({ browser }) => {
  const s = await session(), n = await add(s, { type: 'sticky', x: 0, y: 0, text: 'Turn me' }), t = await add(s, { type: 'rect', x: 500, y: 0, w: 160, h: 100 }); await add(s, { type: 'connector', x: 0, y: 0, from: { id: n.id }, to: { id: t.id } })
  const [a, b] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'editor')]), now = async () => (await objects(s)).find(o => o.id === n.id)!, mid = await at(a, { x: 80, y: 80 }), unit = (await at(a, { x: 180, y: 80 })).x - mid.x, k = unit / 100
  const go = async (from: { x: number; y: number }, to: { x: number; y: number }, key?: string) => { await a.mouse.move(from.x, from.y); await a.mouse.down(); if (key) await a.keyboard.down(key); await a.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 }); await a.mouse.move(to.x, to.y, { steps: 6 }); await a.mouse.up(); if (key) await a.keyboard.up(key) }
  const far = 80 * k + 17, knob = (deg: number) => { const r = ((135 + deg) * Math.PI) / 180, d = far * Math.SQRT2; return { x: mid.x + d * Math.cos(r), y: mid.y + d * Math.sin(r) } }
  await a.mouse.click(mid.x, mid.y); await go(knob(0), knob(91)); await soon(async () => (await now()).turn).toBe(90); await go(knob(90), knob(127), 'Shift'); await soon(async () => (await now()).turn).toBe(120); expect(await now()).toMatchObject({ x: 0, y: 0, w: 160, h: 160 })
  // pull the corner that was the lower right one; the upper left one stays where it is seen
  const seen = (o: { x: number; y: number; w: number; h: number; turn?: number }, sx: number, sy: number) => { const r = ((o.turn ?? 0) * Math.PI) / 180, x = (sx * o.w) / 2, y = (sy * o.h) / 2; return [o.x + o.w / 2 + x * Math.cos(r) - y * Math.sin(r), o.y + o.h / 2 + x * Math.sin(r) + y * Math.cos(r)] }
  const before = await now(), [cx, cy] = seen(before, 1, 1), [px, py] = seen(before, -1, -1), corner = await at(a, { x: cx, y: cy }); await go(corner, { x: corner.x - 70 * k, y: corner.y + 10 * k }); await soon(async () => (await now()).w).toBeGreaterThan(165)
  const after = await now(), [qx, qy] = seen(after, -1, -1); expect(Math.hypot(qx - px, qy - py)).toBeLessThan(1.5); expect(after.turn).toBe(120)
  await a.keyboard.press('.'); await soon(async () => (await now()).turn).toBe(135); await a.keyboard.press('Enter'); await a.keyboard.type(' again'); await expect(a.locator('.cv textarea')).toHaveCSS('rotate', '135deg'); await a.keyboard.press('Escape'); await expect(list(b).getByText(/^Sticky note, Turn me again/)).toBeAttached()
  await a.keyboard.press('Control+z'); await a.keyboard.press('Control+z'); await a.keyboard.press('Control+z'); await a.keyboard.press('Control+z'); await a.keyboard.press('Control+z'); await soon(async () => { const o = await now(); return { ...o, turn: o.turn ?? 0 } }).toMatchObject({ x: 0, y: 0, w: 160, h: 160, text: 'Turn me', turn: 0 })
  await a.keyboard.press('Control+a'); await a.keyboard.press('.'); await soon(async () => (await objects(s)).filter(o => o.turn === 15).length).toBe(2); expect((await objects(s)).find(o => o.type === 'connector')).toMatchObject({ from: { id: n.id }, to: { id: t.id } })
})

test('Tables: written with the keyboard, filled by two people at once, sized and changed, and pasted from a spreadsheet', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), b = await open(browser, s, 'editor'), all = async () => (await objects(s)).filter(o => o.type === 'table'), one = async () => (await all())[0], words = async () => wordsOf(await one()), cell = (p: Page) => p.getByRole('textbox', { name: 'Cell' })
  const spot = async (p: Page, i: number, j: number) => { const o = await one(), g = gridOf(o); return at(p, { x: g.xs[i], y: g.ys[j], w: g.xs[i + 1] - g.xs[i], h: g.ys[j + 1] - g.ys[j] }) }
  await a.keyboard.press('Shift+T'); await a.getByRole('button', { name: '2 by 2' }).click(); await expect(cell(a)).toBeFocused()
  for (const t of ['Task', 'Who', 'Cache', 'Ana']) { await a.keyboard.type(t); await a.keyboard.press('Tab') } await a.keyboard.type('Deploy'); await soon(words).toBe('Task\tWho\nCache\tAna\nDeploy\t') // past the end, Tab made a row
  // a second person writes in another cell while the first one still types
  const q = await spot(b, 1, 2); await b.mouse.click(q.x, q.y); await b.mouse.click(q.x, q.y); await expect(cell(b)).toBeFocused(); await Promise.all([a.keyboard.type(' on Friday'), b.keyboard.type('Ben')]); await soon(words).toBe('Task\tWho\nCache\tAna\nDeploy on Friday\tBen')
  await b.keyboard.press('Escape'); await b.keyboard.press('Control+z'); await soon(words).toBe('Task\tWho\nCache\tAna\nDeploy on Friday\t'); await b.keyboard.press('Control+Shift+Z') // only my own cell
  // up, over an edge, down; and Shift Enter stays inside
  await a.keyboard.press('ArrowUp'); await expect(cell(a)).toHaveValue('Cache'); await a.keyboard.press('ArrowRight'); await expect(cell(a)).toHaveValue('Ana'); await a.keyboard.press('Shift+Enter'); await a.keyboard.type('and Tariq'); await a.keyboard.press('Enter'); await expect(cell(a)).toHaveValue('Ben'); await a.keyboard.press('Escape')
  await soon(words).toBe('Task\tWho\nCache\t"Ana\nand Tariq"\nDeploy on Friday\tBen'); expect((await one()).h).toBeGreaterThan(120) // the row grew
  // the line between the columns, the plus after the last one, and the menu
  const was = await one(), g = gridOf(was), line = await at(a, { x: g.xs[1], y: g.ys[0] + 20 }); await drag(a, line, 90, 0); await soon(async () => Math.round((await one()).w)).toBe(was.w + 90); expect(gridOf(await one()).xs[1] - g.xs[1]).toBeCloseTo(90, 0)
  const o = await one(), plus = await at(a, { x: o.x + o.w, y: o.y + o.h / 2 }); await a.mouse.click(plus.x + 20, plus.y); await soon(async () => gridOf(await one()).cols.length).toBe(3)
  await a.getByRole('button', { name: 'Column', exact: true }).click(); await a.getByRole('menuitem', { name: 'Move left' }).click(); await soon(words).toBe('Task\t\tWho\nCache\t\t"Ana\nand Tariq"\nDeploy on Friday\t\tBen')
  await a.getByRole('button', { name: 'Column', exact: true }).click(); await a.getByRole('menuitem', { name: 'Delete this column' }).click(); await a.getByRole('button', { name: 'Row' , exact: true }).click(); await a.getByRole('menuitem', { name: 'Delete this row' }).click(); await soon(async () => [gridOf(await one()).rows.length, gridOf(await one()).cols.length]).toEqual([2, 2]); for (let i = 0; i < 2; i++) await a.keyboard.press('Control+z'); await soon(async () => [gridOf(await one()).rows.length, gridOf(await one()).cols.length]).toEqual([3, 3])
  // cells copied in a spreadsheet: a table of their own, or into the open one, which grows
  const paste = (p: Page, text: string) => p.evaluate(t => { const d = new DataTransfer(); d.setData('text/plain', t); (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, text)
  await a.keyboard.press('Escape'); await paste(a, 'Month\tCost\nMay\t12\nJune\t9'); await soon(async () => (await all()).map(wordsOf)).toContain('Month\tCost\nMay\t12\nJune\t9'); await a.keyboard.press('Enter'); await paste(a, 'A\tB\tC\n1\t2\t3'); await soon(async () => (await all()).map(wordsOf)).toContain('A\tB\tC\n1\t2\t3\nJune\t9\t')
  await paste(a, 'https://nothing.test'); await expect(b.getByRole('button', { name: /^Table, 3 rows, 3 columns: A B C/ })).toHaveCount(1)
})

test('Web pages: a pasted link becomes a card, nothing is loaded before somebody opens it, and the board keeps its pointer', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), v = await open(browser, s, 'viewer'), asked: string[] = []
  for (const p of [a, v]) await p.route(/youtube-nocookie|example\.com/, r => { asked.push(p === a ? 'owner' : 'viewer'); return r.fulfill({ contentType: 'text/html', body: '<button onclick="this.textContent=`pressed`;try{parent.document.title=`taken`}catch{}">Page</button>' }) })
  await a.keyboard.press('w'); const field = a.getByLabel('Address of the page'); await expect(field).toBeFocused(); await field.fill('javascript:alert(1)'); await a.keyboard.press('Enter'); await expect(a.getByRole('alert')).toBeVisible(); await field.fill('youtube.com/watch?v=dQw4w9WgXcQ'); await a.keyboard.press('Enter')
  const o = async () => (await objects(s))[0]; await soon(async () => (await o())?.style?.link).toBe('https://youtube.com/watch?v=dQw4w9WgXcQ'); const mine = a.locator('iframe'); await expect(mine).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
  await v.keyboard.press('Shift+1'); const start = v.getByRole('button', { name: 'Open YouTube here' }); await expect(start).toBeVisible(); await v.waitForTimeout(500); expect(asked).not.toContain('viewer'); await start.click(); await v.frameLocator('iframe').getByRole('button').click(); await expect(v.frameLocator('iframe').getByRole('button')).toHaveText('pressed'); expect(await v.title()).not.toBe('taken')
  // the page takes the pointer only while it is in use: otherwise a press moves the card
  await a.keyboard.press('Escape'); const was = await o(), at0 = await at(a, was); await expect(mine).toHaveCSS('pointer-events', 'none'); await drag(a, at0, 120, 40); await soon(async () => (await o()).x).not.toBe(was.x); await a.waitForTimeout(300)
  const now = await at(a, await o()); await a.mouse.click(now.x, now.y); await expect(mine).toHaveCSS('pointer-events', 'auto'); await a.mouse.click(300, 700); await expect(mine).toHaveCSS('pointer-events', 'none')
  await a.mouse.click(now.x, now.y); await a.getByRole('button', { name: 'Close page' }).click(); await expect(mine).toHaveCount(0); await a.getByRole('button', { name: 'Rename' }).click(); await a.keyboard.type('Launch film'); await a.keyboard.press('Enter'); await soon(async () => (await o()).text).toBe('Launch film')
})

test('Web pages: a site that refuses to be framed shows as a copy, which can lead further and never reach the board', async ({ browser }) => {
  const s = await session(), v = await open(browser, s, 'viewer'), asked: string[] = []; await add(s, { type: 'embed', x: 0, y: 0, w: 560, h: 400, style: { link: 'https://refuses.test/' } }); await v.route('**/api/frame?*', r => r.fulfill({ json: { ok: false } })); await v.context().route('https://refuses.test/**', r => r.fulfill({ contentType: 'text/html', body: 'there' }))
  await v.route('**/api/page?*', r => { const url = new URL(r.request().url()).searchParams.get('url')!; asked.push(url); const long = 'A page with enough words on it to be worth looking at, all of them. '; return r.fulfill({ json: url.endsWith('/empty') ? { html: null } : { url, html: standalone(`<body>${long}<p id="p">${url}</p><script>document.body.textContent='ran'</script><img src=x onerror="document.body.textContent='ran'"><a href="/next">Next</a><a href="/empty">Empty</a><form action="/find"><input name="q" aria-label="Find"></form><form method="post"><input name="pw" aria-label="Password"></form>`, url) } }) })
  await v.keyboard.press('Shift+1'); expect(asked).toEqual([]); await v.getByRole('button', { name: 'Open refuses.test here' }).click(); const f = v.frameLocator('iframe'), p = f.locator('#p'); await expect(p).toHaveText('https://refuses.test/')
  expect(await v.locator('iframe').getAttribute('sandbox')).not.toContain('allow-same-origin'); expect(await p.evaluate(() => { try { return parent.document.title } catch { return 'closed' } })).toBe('closed')
  await f.getByRole('link', { name: 'Next' }).click(); await expect(p).toHaveText('https://refuses.test/next'); await f.getByLabel('Find').fill('a b'); await f.getByLabel('Find').press('Enter'); await expect(p).toHaveText('https://refuses.test/find?q=a+b'); await v.getByRole('button', { name: 'Back to the page before' }).click(); await expect(p).toHaveText('https://refuses.test/next')
  await f.getByLabel('Password').fill('secret'); await f.getByLabel('Password').press('Enter'); await expect(v.getByText('This form only works on the site itself')).toBeVisible(); await expect(p).toHaveText('https://refuses.test/next'); expect(asked.join()).not.toContain('secret')
  await f.getByRole('link', { name: 'Empty' }).click(); await expect(v.getByText('This page does not open on the board')).toBeVisible(); await expect(p).toHaveText('https://refuses.test/next')
  // a site that told our server yes and the browser no
  const w = await open(browser, s, 'viewer'); await w.route('**/api/frame?*', r => r.fulfill({ json: { ok: true } })); await w.route('https://refuses.test/**', r => r.fulfill({ contentType: 'text/html', headers: { 'x-frame-options': 'DENY' }, body: 'never' })); await w.route('**/api/page?*', r => r.fulfill({ json: { url: 'https://refuses.test/', html: standalone('<p>A copy with enough words on it to be worth looking at, all of them.</p>', 'https://refuses.test/') } }))
  await w.keyboard.press('Shift+1'); await w.getByRole('button', { name: 'Open refuses.test here' }).click(); await w.getByRole('button', { name: 'Not showing?' }).click(); await expect(w.frameLocator('iframe').getByText('A copy with enough words')).toBeVisible()
})

test('Web pages: a site that gives no copy either, or an empty one, says so and opens in a tab', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), v = await open(browser, s, 'viewer'); for (const p of [a, v]) { await p.route('**/api/frame?*', r => r.fulfill({ json: { ok: false } })); await p.route('**/api/page?*', r => r.fulfill({ json: p === a ? { html: null } : { url: 'https://refuses.test/', html: standalone('<div id="root"></div><script>1</script>', 'https://refuses.test/') } })); await p.context().route('https://refuses.test/**', r => r.fulfill({ contentType: 'text/html', body: 'there' })) }
  await a.keyboard.press('w'); await a.getByLabel('Address of the page').fill('refuses.test'); await a.keyboard.press('Enter'); await expect(a.getByText('refuses.test only gives its page to a real browser')).toBeVisible(); await expect(a.locator('iframe')).toHaveCount(0); await expect(a.getByRole('button', { name: 'Open here' })).toHaveCount(0)
  await v.keyboard.press('Shift+1'); await v.getByRole('button', { name: 'Open refuses.test here' }).click(); const [tab] = await Promise.all([v.context().waitForEvent('page'), v.getByRole('button', { name: 'Open refuses.test in a new tab' }).click()]); await expect(tab).toHaveURL('https://refuses.test/'); await expect(v.locator('iframe')).toHaveCount(0)
})

test('Web pages: a card shows its page to everyone, and a site that refuses can be shown from its own window', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), v = await open(browser, s, 'viewer'), png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), src = (await (await fetch(`${base}/api/boards/${s.board_id}/files`, { method: 'POST', headers: { authorization: 'Bearer ' + s.owner_token }, body: png })).json()).id as string
  for (const p of [a, v]) { await p.route('**/api/frame?*', r => r.fulfill({ json: { ok: false } })); await p.route('**/api/page?*', r => r.fulfill({ json: { html: null } })); await p.context().route('https://refuses.test/**', r => r.fulfill({ contentType: 'text/html', body: 'there' })) } await a.route('**/preview', r => r.fulfill({ json: { title: 'The refusing site', src } }))
  // the browser's own question cannot be answered here: a drawn picture stands for the chosen window
  await a.evaluate(() => { navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 800; c.height = 500; const g = c.getContext('2d')!; setInterval(() => { g.fillStyle = '#0a7'; g.fillRect(0, 0, 800, 500) }, 50); return ((window as any).shown = c.captureStream(20)) } })
  const o = async () => (await objects(s))[0]; await a.keyboard.press('w'); await a.getByLabel('Address of the page').fill('refuses.test'); await a.keyboard.press('Enter'); await soon(async () => [(await o())?.text, (await o())?.src]).toEqual(['The refusing site', src]); await v.keyboard.press('Shift+1'); await v.getByRole('button', { name: 'Open The refusing site here' }).click(); await expect(v.getByRole('button', { name: 'Open The refusing site in a new tab' })).toBeVisible()
  const [own] = await Promise.all([a.context().waitForEvent('page'), a.getByRole('button', { name: 'Show my own window' }).click()]); await expect(own).toHaveURL('https://refuses.test/'); expect(await own.evaluate(() => window.opener)).toBeNull(); await a.bringToFront(); await a.getByRole('button', { name: 'Choose the window' }).click()
  await expect.poll(() => a.locator('video').evaluate((x: HTMLVideoElement) => x.videoWidth)).toBe(800); await a.getByRole('button', { name: 'Keep this picture' }).click(); await soon(async () => (await o()).src !== src).toBe(true)
  await a.getByRole('button', { name: 'Stop' }).click(); await expect(a.locator('video')).toHaveCount(0); expect(await a.evaluate(() => (window as any).shown.getTracks().every((t: MediaStreamTrack) => t.readyState === 'ended'))).toBe(true); await a.keyboard.press('Control+z'); await soon(async () => (await o()).src).toBe(src)
})

test('Web pages: the real page is open for everyone; an editor clicks and types in it, a viewer watches, and the board keeps its own keys', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), v = await open(browser, s, 'viewer'), said: any[] = [], heard: any[] = [], png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  // a tone, packed as the service packs it, and a record of how loud it is when it comes out
  const tone = await a.evaluate(async () => {
    const l: string[] = [], e = new AudioEncoder({ output: c => { const d = new Uint8Array(c.byteLength); c.copyTo(d); l.push(btoa(String.fromCharCode(...d))) }, error: () => {} }), data = new Float32Array(96_000).map((_, i) => Math.sin(i % 48_000 / 17) / 100); e.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 2 }); e.encode(new AudioData({ format: 'f32-planar', sampleRate: 48_000, numberOfFrames: 48_000, numberOfChannels: 2, timestamp: 0, data })); await e.flush()
    const start = AudioBufferSourceNode.prototype.start; (window as any).out = []; AudioBufferSourceNode.prototype.start = function (at) { (window as any).out.push([at, Math.max(...this.buffer!.getChannelData(0))]); start.call(this, at) }; return l
  }), sing = () => tone.forEach((p, i) => setTimeout(() => line?.send(Buffer.concat([Buffer.of(1), Buffer.from(p, 'base64')])), i * 20)), out = () => a.evaluate(() => (window as any).out as number[][]); let line: { send: (d: Buffer) => void } | null = null
  // the service itself has its own tests; here it is played, so that no test opens a real site
  for (const [p, drives, list] of [[a, true, said], [v, false, heard]] as const) await p.routeWebSocket('**/browse', ws => ws.onMessage(d => { const m = JSON.parse(String(d)); list.push(m); if (drives) line = ws; if (m.ticket) { ws.send(png); ws.send(JSON.stringify({ t: 'state', url: 'https://refuses.test/', back: true, forward: false, busy: false, sound: true, people: ['Owner', 'Viewer'], drives })) } }))
  const o = await add(s, { type: 'embed', x: 0, y: 0, w: 560, h: 400, style: { link: 'https://refuses.test/' } }), last = (t: string) => said.filter(m => m.t === t).at(-1); await a.keyboard.press('Shift+1'); const c = await at(a, o); await a.mouse.click(c.x, c.y - c.z * 190); await a.getByRole('button', { name: 'Open the real page' }).click()
  await expect(a.getByText('Everyone on this board can see and use this page')).toBeVisible(); const page = a.getByRole('textbox', { name: /a page everyone here can use/ }); await expect(page).toBeFocused(); await soon(async () => last('size')).toEqual({ t: 'size', w: 1024, h: 673 }); expect(said[0]).toMatchObject({ object: o.id })
  const box = (await page.boundingBox())!; await a.mouse.click(box.x + box.width / 4, box.y + box.height / 2); await soon(async () => said.filter(m => m.t === 'mouse' && m.k !== 'move').map(m => [m.k, m.held, m.n])).toEqual([['down', 1, 1], ['up', 0, 1]]); expect(last('mouse').x).toBeCloseTo(0.25, 1); expect(last('mouse').y).toBeCloseTo(0.5, 1)
  sing(); await soon(async () => (await out()).length).toBeGreaterThan(40); const heard1 = await out(); expect(Math.max(...heard1.map(x => x[1]))).toBeGreaterThan(0.005); expect(heard1.every((x, i) => !i || x[0] > heard1[i - 1][0])).toBe(true)
  const button = a.getByRole('button', { name: 'Sound', exact: true }); await expect(button).toHaveAttribute('aria-pressed', 'true'); await button.click(); await a.waitForTimeout(150); const n = (await out()).length; sing(); await a.waitForTimeout(600); expect((await out()).length).toBe(n); await button.click(); await expect(button).toHaveAttribute('aria-pressed', 'true'); await page.focus()
  // letters and the space bar belong to the page now, and do not choose tools or move the board
  await a.keyboard.type('n p'); await a.keyboard.press('Enter'); await soon(async () => said.filter(m => m.t === 'key' && m.k === 'down').map(m => m.text)).toEqual(['n', ' ', 'p', '\r']); await a.mouse.move(box.x + 99, box.y + 99); await a.mouse.wheel(0, 120); await soon(async () => last('wheel')?.dy).toBe(120); expect(await objects(s)).toHaveLength(1); expect((await page.boundingBox())!.y).toBeCloseTo(box.y, 0)
  await page.evaluate(el => { const d = new DataTransfer(); d.setData('text/plain', 'pasted'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }); await soon(async () => last('text')?.text).toBe('pasted'); await a.getByRole('button', { name: 'Back', exact: true }).click(); expect(last('step').by).toBe(-1)
  await a.getByLabel('Address of this page').fill('example.com'); await a.keyboard.press('Enter'); await soon(async () => last('go')?.url).toBe('https://example.com/'); await expect(page).toBeFocused(); await a.keyboard.press('Shift+Escape'); await expect(page).not.toBeFocused(); await a.keyboard.press('h'); await expect(a.getByRole('button', { name: 'Move the view', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await v.keyboard.press('Shift+1'); await v.getByRole('button', { name: /^Join Owner/ }).click(); await expect(v.getByLabel('Address of this page')).toHaveValue('https://refuses.test/'); await expect(v.getByRole('textbox', { name: /a page everyone here can use/ })).toHaveCount(0); expect(heard).toHaveLength(1)
  await a.keyboard.press('v'); await a.getByRole('button', { name: 'Leave this page' }).click(); await soon(async () => said.at(-1)).toEqual({ t: 'bye' }); await expect(a.locator('canvas[aria-hidden]')).toHaveCount(await v.locator('canvas[aria-hidden]').count() - 1); await expect(a.getByRole('button', { name: /^Join Viewer/ })).toBeVisible()
})

test('Voice: spoken words become notes from the microphone that is shown, on the device, and silence is explained', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), v = (p: Page) => p.getByRole('region', { name: 'Voice' })
  await a.evaluate(() => {
    const w = window as any; w.quiet = false; w.has = 'downloadable'; w.recs = []
    navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), d = c.createMediaStreamDestination(); if (!w.quiet) { const o = c.createOscillator(); o.connect(d); o.start() } return (w.stream = d.stream) }
    w.SpeechRecognition = w.webkitSpeechRecognition = class { track: any; onend: any; static available = async () => w.has; static install = async () => { await new Promise(r => setTimeout(r, 1500)); return w.has !== 'fails' && ((w.has = 'available'), true) }; start(t: any) { this.track = t; w.recs.push(this) } stop() { setTimeout(() => this.onend?.(), 50) } abort() {} } as any
    w.say = (t: string, isFinal: boolean) => w.recs.at(-1).onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal })] })
  })
  await a.getByRole('button', { name: 'Voice', exact: true }).click(); await expect(v(a)).toContainText('recognised on this device'); await v(a).getByRole('button', { name: 'Start' }).click(); await expect(v(a)).toContainText('Getting'); await expect(v(a)).toContainText('Listening')
  expect(await a.evaluate(() => { const w = window as any, r = w.recs.at(-1); return [r.processLocally, r.track === w.stream.getAudioTracks()[0]] })).toEqual([true, true])
  const texts = async () => (await objects(s)).filter(o => o.type === 'sticky').map(o => o.text).sort(); await a.evaluate(() => (window as any).say('buy more', false)); await expect(v(a)).toContainText('buy more'); await a.evaluate(() => (window as any).say('buy more apples', true)); await soon(texts).toEqual(['Buy more apples'])
  await a.evaluate(() => { const w = window as any; w.recs.at(-1).onend() }); expect(await a.evaluate(() => (window as any).recs.length)).toBe(2) // it goes on after a silence
  await a.evaluate(() => (window as any).say('call the baker', false)); await v(a).getByRole('button', { name: 'Stop' }).click(); await expect(v(a)).toHaveCount(0); await soon(texts).toEqual(['Buy more apples', 'Call the baker']); await expect(a.getByText('Added 2 notes')).toBeVisible(); await a.getByRole('button', { name: 'Keep the recording too' }).click(); await soon(async () => (await objects(s)).filter(o => o.type === 'audio').length).toBe(1); expect(await a.evaluate(() => (window as any).stream.getAudioTracks()[0].readyState)).toBe('ended')
  await a.evaluate(() => ((window as any).quiet = true)); await a.getByRole('button', { name: 'Voice', exact: true }).click(); await expect(v(a).getByRole('alert')).toContainText('No sound comes from', { timeout: 8000 }); await a.keyboard.press('Escape'); await expect(v(a)).toContainText('Not a sound was heard'); await v(a).getByRole('button', { name: 'Close' }).click(); await expect(v(a)).toHaveCount(0)
  // no words come back: the recording is offered, and everybody can play it
  await a.evaluate(() => ((window as any).quiet = false)); await a.getByRole('button', { name: 'Voice', exact: true }).click(); await expect(v(a)).toContainText('Listening'); await a.waitForTimeout(1500); await v(a).getByRole('button', { name: 'Stop' }).click(); await expect(v(a)).toContainText('No words were recognised'); await v(a).getByRole('button', { name: 'Add to the board' }).click(); await expect(v(a)).toHaveCount(0)
  await soon(async () => (await objects(s)).filter(o => o.type === 'audio').length).toBe(2); const u = await open(browser, s, 'viewer'); await u.keyboard.press('Shift+1'); await u.getByRole('button', { name: /^Play voice note/ }).first().click(); await expect(u.getByRole('button', { name: /^Pause voice note/ })).toBeVisible(); await expect(u.getByRole('button', { name: /^Pause voice note/ })).toHaveCount(0, { timeout: 15_000 })
  // when the device cannot do it, nothing goes to an online service before somebody agrees to that
  await a.evaluate(() => ((window as any).has = 'unavailable')); const before = await a.evaluate(() => (window as any).recs.length); await a.getByRole('button', { name: 'Voice', exact: true }).click(); await expect(v(a)).toContainText('may send what you say'); expect(await a.evaluate(() => (window as any).recs.length)).toBe(before)
})

test('Groups and order: kept together, entered, copied, tidied, mirrored and made fainter', async ({ browser }) => {
  const s = await session(), [x, y, z] = await Promise.all([add(s, { type: 'rect', x: 0, y: 0, w: 100, h: 60, text: 'One' }), add(s, { type: 'rect', x: 160, y: 20, w: 100, h: 60, text: 'Two' }), add(s, { type: 'rect', x: 420, y: 200, w: 100, h: 60, text: 'Three' })]).then(l => l.map(o => o.id)), a = await open(browser, s, 'owner')
  const all = async () => Object.fromEntries((await objects(s)).map(o => [o.id, o])), bar = a.getByRole('toolbar', { name: 'Selection' }), hit = async (id: string, o: object = {}) => { const p = await at(a, (await all())[id]); await a.mouse.click(p.x, p.y, o) }
  await hit(x); await a.keyboard.down('Shift'); await hit(y); await a.keyboard.up('Shift'); await a.keyboard.press('Control+g'); await soon(async () => { const o = await all(); return !!o[x].style?.group && o[x].style!.group === o[y].style?.group }).toBe(true)
  await a.keyboard.press('Escape'); await hit(y); await expect(bar).toContainText('2 selected'); const from = await at(a, (await all())[x]); await drag(a, from, 0, 200); await soon(async () => { const o = await all(); return [o[x].y, o[y].y] }).toEqual([200, 220]) // where the drag ends: on its way there the notes are still moving
  // a double click goes in, Escape comes out again
  const p = await at(a, (await all())[y]); await a.mouse.dblclick(p.x, p.y); await expect(bar).not.toContainText('selected'); await a.keyboard.press('Escape'); await expect(bar).toContainText('2 selected')
  await a.keyboard.press('Control+d'); await soon(async () => new Set(Object.values(await all()).map(o => o.style?.group)).size).toBe(3); await a.keyboard.press('Control+z'); await soon(async () => Object.keys(await all()).length).toBe(3) // the copy is a group of its own
  await a.keyboard.press('Control+a'); await bar.getByRole('button', { name: 'Arrange' }).click(); await a.getByRole('menuitem', { name: 'Align right' }).click(); await soon(async () => { const o = await all(); return [o[y].x + 100, o[y].x - o[x].x] }).toEqual([(await all())[z].x + 100, 160]); await a.keyboard.press('Escape')
  const was = await all(); await a.keyboard.press('Shift+H'); await soon(async () => { const o = await all(); return Math.round(o[x].x - o[y].x) }).toBe(160); expect(was[x].x).toBeLessThan(was[y].x)
  await bar.getByRole('button', { name: 'Opacity' }).click(); await a.getByRole('menuitemradio', { name: '50 %' }).click(); await soon(async () => (await all())[z].style?.opacity).toBe(50)
  await a.keyboard.press('Escape'); await hit(x); await a.keyboard.press('Control+Shift+g'); await soon(async () => Object.values(await all()).some(o => o.style?.group)).toBe(false)
})

test('Mermaid: a pasted flowchart is drawn with real shapes and lines', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'); await a.evaluate(t => { const d = new DataTransfer(); d.setData('text/plain', t); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, 'flowchart LR\n a[Order] --> b{Paid?}\n b -->|yes| c[(Store)]\n subgraph s [Back office]\n c --> d[Ship]\n end')
  await soon(async () => { const l = await objects(s); return ['rect', 'connector', 'frame'].map(t => l.filter(o => o.type === t).length) }).toEqual([4, 3, 1]); const l = await objects(s), of = (t: string) => l.find(o => o.text === t)!; expect(of('Paid?').style!.shape).toBe('diamond'); expect(of('Paid?').x).toBeGreaterThan(of('Order').x); expect(of('Ship').frame).toBe(of('Back office').id); expect(l.filter(o => o.type === 'connector').map(o => o.text)).toContain('yes'); await a.keyboard.press('Control+z'); await soon(async () => (await objects(s)).length).toBe(0)
})

test('Reactions: a viewer can stamp, point and talk without changing the board, and nonsense from a browser is ignored', async ({ browser }) => {
  const s = await session(), [a, v] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'viewer')]), wrong: string[] = []; a.on('pageerror', e => wrong.push(e.message))
  await v.keyboard.press('e'); await v.mouse.click(600, 300); await v.keyboard.press('l'); await drag(v, { x: 600, y: 400 }, 100, 20); await v.keyboard.press('/'); await v.keyboard.type('Why this one?'); await expect(v.getByLabel('Say something beside your cursor')).toHaveValue('Why this one?'); await v.keyboard.press('Escape'); expect(await objects(s)).toEqual([])
  await expect(v.getByRole('button', { name: 'Look of the board' })).toHaveCount(0); await expect(v.getByRole('button', { name: 'Pen', exact: true })).toHaveCount(0)
  await a.keyboard.press('e'); await a.mouse.click(500, 300); await soon(async () => (await objects(s)).map(o => o.type)).toEqual(['text'])
  const x = await join(s.viewer_token, s.board_id), cursor = { x: 300, y: 200 }; for (const bad of [{ tool: 'constructor' }, { tool: { a: 1 } }, { tool: 'pen', ink: { id: 'k', c: 'toString', w: 99, n: 0.5, p: [1, 2] } }, { ink: { id: 'k', n: null, p: [null, 'a'] } }, { chat: { a: 1 }, pop: { n: {}, e: 'x', x: 'y' } }, { tool: 'laser', cursor: { x: 1, y: 1, down: 'yes' }, pop: 7 }, { tool: 'laser', cursor: { x: 1, y: 1, down: true, n: 1, p: [null, 'a'] } }, { tool: 'laser', cursor: { x: 1, y: 1, down: true, n: 2, p: { length: 4 } } }]) { x.provider.awareness!.setLocalState({ cursor, ...bad }); await a.waitForTimeout(150) }
  x.close(); await a.mouse.click(700, 300); await soon(async () => (await objects(s)).length).toBe(2); expect(wrong).toEqual([])
})

test('Look: a theme is shared with everyone, dark boards darken the page, and dark mode is one person’s own', async ({ browser }) => {
  const s = await session(), [a, c] = await Promise.all([open(browser, s, 'owner'), open(browser, s, 'commenter')]), ground = (p: typeof a) => p.locator('.cv').evaluate(e => getComputedStyle(e).backgroundColor), tone = (p: typeof a) => p.evaluate(() => document.documentElement.dataset.tone)
  const plain = await ground(c); await a.getByRole('button', { name: 'Look of the board' }).click(); await a.getByRole('menuitemradio', { name: 'Kraft' }).click(); await soon(() => ground(c)).not.toBe(plain); expect(await tone(c)).toBe('light')
  await a.getByRole('menuitemradio', { name: 'Chalkboard' }).click(); await a.getByRole('menuitemcheckbox', { name: 'By hand' }).click(); await soon(() => tone(c)).toBe('dark'); await a.getByRole('menuitemradio', { name: 'Paper' }).click(); await soon(() => ground(c)).toBe(plain)
  await a.getByRole('menuitemradio', { name: 'Dark', exact: true }).click(); await soon(() => tone(a)).toBe('dark'); expect(await tone(c)).toBe('light'); await a.reload(); await ready(a); expect(await tone(a)).toBe('dark')
})

test('Pictures, the right-click menu and presenting', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), b = await open(browser, s, 'viewer'); for (const [i, text] of ['One', 'Two'].entries()) await add(s, { type: 'frame', x: i * 700, y: 0, w: 500, h: 300, text })
  const png = (await a.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } })).toString('base64'), asked = b.waitForResponse(r => /\/files\/f_/.test(r.url()) && r.ok())
  const files = await a.evaluateHandle(d => { const t = new DataTransfer(); t.items.add(new File([Uint8Array.from(atob(d), c => c.charCodeAt(0))], 'plan.png', { type: 'image/png' })); return t }, png)
  await a.locator('.cv').dispatchEvent('drop', { dataTransfer: files, clientX: 640, clientY: 600 }); await soon(async () => (await objects(s)).filter(o => o.type === 'image')).toMatchObject([{ w: 300, h: 200, text: 'plan' }]); await asked
  const [x, y] = [640, 600]; await a.keyboard.press('Escape'); await a.mouse.click(x, y, { button: 'right' }); await a.getByRole('menuitem', { name: 'Lock in place' }).click(); await drag(a, { x, y }, 90, 0); await a.waitForTimeout(300); const pic = (await objects(s)).find(o => o.type === 'image')!; expect(pic.style!.locked).toBe(true)
  await a.mouse.click(x, y, { button: 'right' }); await a.getByRole('menuitem', { name: 'Unlock' }).click(); await a.keyboard.press('Escape')
  await a.getByRole('button', { name: 'Present', exact: true }).click(); const deck = a.getByRole('toolbar', { name: 'Presenting' }); await expect(deck).toContainText('One 1 of 2'); await a.keyboard.press('ArrowRight'); await expect(deck).toContainText('Two 2 of 2'); await a.keyboard.press('Escape'); await expect(deck).toHaveCount(0)
})

test('Voting: commenters take part, nobody sees where others vote, and the ranking comes at the end', async ({ browser }) => {
  const s = await session(); for (const [i, text] of ['Search', 'Dark mode', 'Export'].entries()) await add(s, { type: 'sticky', x: i * 200, y: 0, text })
  const [a, c, v] = await Promise.all((['owner', 'commenter', 'viewer'] as const).map(r => open(browser, s, r))), vote = (p: typeof a, on: string) => p.getByRole('button', { name: new RegExp(`^Vote for .*${on}`) })
  await a.getByRole('button', { name: 'More', exact: true }).click(); await a.getByRole('menuitem', { name: 'Start a vote with 3 votes each' }).click()
  await vote(c, 'Dark mode').click(); await vote(c, 'Dark mode').click(); await vote(c, 'Export').click(); await expect(c.getByText('All votes used')).toBeVisible(); await expect(vote(c, 'Search')).toBeDisabled()
  await c.getByRole('button', { name: /^Take a vote back from .*Export/ }).click(); await expect(c.getByText('1 vote left')).toBeVisible(); await expect(vote(v, 'Search')).toHaveCount(0)
  await expect(a.getByText('1 person voted')).toBeVisible(); const at = (await vote(c, 'Search').boundingBox())!, drawn = () => a.evaluate(([x, y]) => { const e = document.querySelectorAll<HTMLCanvasElement>('.cv canvas')[1], r = e.getBoundingClientRect(), d = e.width / r.width; return e.getContext('2d')!.getImageData((x - r.left) * d, (y - r.top) * d, 40, 40).data.some(n => n) }, [at.x, at.y]); await a.mouse.move(5, 5); await vote(c, 'Search').hover(); await a.waitForTimeout(400); expect(await drawn(), 'no cursor over what somebody may vote for').toBe(false)
  await vote(a, 'Search').click(); await c.reload(); await expect(c.getByText('1 vote left')).toBeVisible(); await a.getByRole('button', { name: 'Show results' }).click()
  await expect(v.getByText('3 votes')).toBeVisible(); await v.getByRole('button', { name: 'Results of the vote' }).click(); await expect(v.getByRole('menuitem').first()).toContainText('Dark mode'); await v.keyboard.press('Escape')
  await a.getByRole('button', { name: 'Clear the vote' }).click(); await expect(v.getByRole('group', { name: 'Voting' })).toHaveCount(0)
})

test('Excalidraw: a dropped file becomes objects that can be edited, and one undo takes them away', async ({ browser }) => {
  const s = await session(), a = await open(browser, s, 'owner'), e = { x: 0, y: 0, width: 160, height: 80, strokeColor: '#1e1e1e', backgroundColor: '#a5d8ff', roughness: 1 }
  const drop = async (text: string) => { const d = await a.evaluateHandle(t => { const x = new DataTransfer(); x.items.add(new File([t], 'plan.excalidraw')); return x }, text); await a.locator('.cv').dispatchEvent('drop', { dataTransfer: d, clientX: 600, clientY: 400 }) }
  await drop('{"type":"something"}'); await expect(a.getByText('plan.excalidraw is not an Excalidraw file')).toBeVisible()
  await drop(JSON.stringify({ type: 'excalidraw', elements: [{ ...e, id: 'a', type: 'rectangle' }, { ...e, id: 't', type: 'text', containerId: 'a', text: 'Client' }, { ...e, id: 'b', type: 'ellipse', x: 300 }, { ...e, id: 'c', type: 'arrow', points: [[160, 40], [300, 40]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow' }] }))
  await soon(async () => (await objects(s)).map(o => o.type).sort()).toEqual(['connector', 'ellipse', 'rect']); const l = await objects(s), line = l.find(o => o.type === 'connector')!; expect(l.find(o => o.id === line.from!.id)).toMatchObject({ text: 'Client', fill: 'cobalt-soft' })
  await a.keyboard.press('Control+z'); await soon(() => objects(s)).toEqual([])
})

test('Sharing: a board owner lets people in by email and by request, without the workspace', async ({ browser }) => {
  const key = Math.random().toString(36).slice(2), person = async (name: string) => {
    const c = await browser.newContext(), p = await c.newPage(), email = `${name}.${key}@test.invalid`.toLowerCase(), post = async (path: string, data: object) => { const r = await c.request.post(base + '/api' + path, { headers: { origin: base }, data }); expect(r.ok(), path).toBe(true); return r.json() }
    await post('/auth/signup', { name, email, password: 'a fine long password' }); return { p, email, post }
  }
  const [ana, ben, cy] = await Promise.all(['Ana', 'Ben', 'Cy'].map(person)), w = await ana.post('/workspaces', { name: 'Studio ' + key }), board = await ana.post(`/workspaces/${w.id}/boards`, { title: 'Launch plan' }), dan = `dan.${key}@test.invalid`
  await cy.p.goto('/b/' + board.id); await cy.p.getByRole('button', { name: 'Ask for access' }).click(); await expect(cy.p.getByText('This page opens by itself')).toBeVisible()
  // from the list of boards, one person with an account and one without
  await ana.p.goto('/w/' + w.slug); await ana.p.getByRole('button', { name: 'More for Launch plan' }).click(); await ana.p.getByRole('menuitem', { name: 'Share' }).click()
  const box = ana.p.getByLabel('Add people by email or name'); await box.fill('Nobody'); await box.press('Enter'); await expect(ana.p.getByRole('alert')).toContainText('full email address')
  await box.fill(`${ben.email}, ${dan}`); await box.press('Enter'); const row = ana.p.getByRole('listitem').filter({ hasText: dan }); await expect(row).toContainText('has not joined yet'); await expect(ana.p.getByRole('dialog').getByText(ben.email)).toBeVisible()
  await ana.p.getByRole('button', { name: 'Allow', exact: true }).click(); await ready(cy.p) // let in while the page is open
  await ben.p.goto('/login'); await expect(ben.p).toHaveURL(/\/shared$/); await ben.p.getByRole('link', { name: 'Launch plan' }).last().click(); await ready(ben.p); await ben.p.keyboard.press('n'); await ben.p.keyboard.type('From Ben'); await ben.p.keyboard.press('Escape'); await expect(list(cy.p).getByText('From Ben')).toBeAttached()
  await row.getByRole('button', { name: 'Copy link' }).click(); await expect(ana.p.getByText(`Invite link for ${dan} copied`).first()).toBeVisible()
  const url = await ana.p.evaluate(() => navigator.clipboard.readText()), d = await (await browser.newContext()).newPage(); await d.goto(new URL(url).pathname); await d.getByRole('button', { name: 'Accept and continue' }).click(); await d.getByLabel('Your name').fill('Dan'); await expect(d.getByLabel('Email')).toHaveValue(dan); await d.locator('#pw').fill('a fine long password'); await d.getByRole('button', { name: 'Create account' }).click(); await ready(d); expect(new URL(d.url()).pathname).toBe('/b/' + board.id)
  // and out again
  await ana.p.getByRole('button', { name: 'Role of Ben' }).click(); await ana.p.getByRole('menuitem', { name: 'Remove from this board' }).click(); await expect(ben.p.getByText('You cannot open this board')).toBeVisible()
})

for (const [name, path] of Object.entries({ login: '/login', signup: '/signup', status: '/status', evaluation: '/eval', landing: '/', boards: 'w', members: 'w/members', settings: 'w/settings', notifications: '/notifications', shared: '/shared', account: '/account', 'boards, dark': 'w', 'settings, dark': 'w/settings', 'account, dark': '/account', 'login, dark': '/login', 'board, dark': 'b', 'facilitator, dark': 'b?panel=ai', 'share, dark': 'b?share=1', tools: 'b', look: 'b', voting: 'b', 'voting, dark': 'b', board: 'b', comments: 'b?panel=comments', facilitator: 'b?panel=ai', share: 'b?share=1', export: 'b?export=1', history: 'b/history' }))
  test(`Accessibility: ${name}`, async ({ browser }) => {
    const p = await (await browser.newContext({ reducedMotion: 'reduce', colorScheme: name.endsWith('dark') ? 'dark' : 'light' })).newPage()
    if (!['login', 'login, dark', 'signup', 'status', 'evaluation', 'landing'].includes(name)) {
      const s = await session(), w = (await rest(s.owner_token, 'GET', '/me')).workspaces[0].slug; await add(s, { type: 'sticky', x: 0, y: 0, text: 'A note' })
      await rest(s.commenter_token, 'POST', `/boards/${s.board_id}/threads`, { x: 0, y: 0, body: 'A comment' })
      const to = path.replace(/^w/, '/w/' + w).replace(/^b/, '/b/' + s.board_id); await p.goto(`/b/${s.board_id}?token=${s.owner_token}`); await ready(p); await p.goto(to) // a token is only taken from a board's address
      await p.waitForTimeout(1500); expect(new URL(p.url()).pathname, 'the page asked for, not the login page').toBe(to.split('?')[0]); await expect(p.getByLabel('Password')).toHaveCount(0)
    } else { await p.goto(path); await p.waitForTimeout(1500) }
    if (name.startsWith('voting')) { await p.getByRole('button', { name: 'More', exact: true }).click(); await p.getByRole('menuitem', { name: 'Start a vote with 1 vote each' }).click(); await p.getByRole('button', { name: /^Vote for/ }).click(); await p.waitForTimeout(400) }
    if (name === 'tools') { await p.keyboard.press('p'); await expect(p.getByRole('toolbar', { name: 'Options' })).toBeVisible() } if (name === 'look') await p.getByRole('button', { name: 'Look of the board' }).click()
    const r = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(' | ')}`)).toEqual([])
  })
