import { expect, test } from '@playwright/test'
import { newId } from '@mirro/contracts'
import { open, rest, session } from './browser.ts'

test('2,000 objects: painted within 2 seconds, and smooth while panning for ten', async ({ browser }) => {
  const s = await session(), w = (await rest(s.owner_token, 'GET', '/boards/' + s.board_id)).workspace.id, ids = Array.from({ length: 2000 }, () => newId('o'))
  const list = ids.map((id, i) => i % 10 === 9 ? { id, type: 'connector', x: 0, y: 0, w: 0, h: 0, text: '', from: { id: ids[i - 1] }, to: { id: ids[i - 2] } } : { id, type: i % 7 ? 'sticky' : 'rect', x: (i % 50) * 190, y: Math.floor(i / 50) * 190, w: 160, h: 150, text: `Note ${i} with a few words`, fill: ['canary', 'white', 'mist', 'cobalt-soft'][i % 4] })
  const b = await rest(s.owner_token, 'POST', `/workspaces/${w}/boards`, { title: 'Two thousand', objects: list }), p = await open(browser, { ...s, board_id: b.id }, 'viewer')
  await p.waitForFunction(() => performance.getEntriesByName('mirro:load').length)
  const ms = await p.evaluate(() => performance.getEntriesByName('mirro:load')[0].duration)
  await p.evaluate(() => { const t = ((window as any).frames_ = [] as number[]); let last = performance.now(); const f = (n: number) => { t.push(n - last); last = n; requestAnimationFrame(f) }; requestAnimationFrame(f) })
  await p.mouse.move(640, 400); const end = Date.now() + 10_000; let i = 0; while (Date.now() < end) { await p.mouse.wheel(i % 120 < 60 ? 14 : -14, i % 160 < 80 ? 9 : -9); i++ }
  const frames = await p.evaluate(() => ((window as any).frames_ as number[]).slice(5).sort((a, b) => a - b)), p95 = frames[Math.floor(frames.length * 0.95)], work = await p.evaluate(() => performance.getEntriesByName('mirro:frame').map(e => e.duration).sort((a, b) => a - b))
  console.log(`first paint ${Math.round(ms)} ms, ${frames.length} frames, p95 ${p95.toFixed(1)} ms between frames, drawing p95 ${work.length ? work[Math.floor(work.length * 0.95)].toFixed(1) : '?'} ms`)
  expect(ms).toBeLessThan(2000); expect(p95).toBeLessThan(17.5) // 16.7 on a 60 Hz clock, which jitters by a fraction
})
