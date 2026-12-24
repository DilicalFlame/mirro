import { createSocket } from 'node:dgram'
import { createServer } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { chromium, type Browser } from '@playwright/test'
import WebSocket from 'ws'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { closed, outlet } from '../apps/browser/proxy.ts'
import { Room, type Watcher } from '../apps/browser/room.ts'
import { ORIGIN, call, evalSession, until } from './kit.ts'

/* The shared browser: its way out, one page with several people, and who gets in. */
const PAGE = (p: string) => `<title>${p}</title><body style="margin:0"><input id="i" autofocus style="position:absolute;left:0;top:0;width:400px;height:100px"><a href="/two" style="position:absolute;left:500px;top:0;width:200px;height:100px;background:#0a7">two</a><a href="/pop" target="_blank" style="position:absolute;left:750px;top:0;width:200px;height:100px;background:#a07">pop</a><script>i.oninput=()=>fetch('/typed?'+i.value);if(location.pathname=='/pop')setTimeout(()=>close(),1500);if(location.pathname=='/tone')onmousedown=()=>{const c=new AudioContext,o=c.createOscillator();o.connect(c.destination);o.start()};fetch('/record?'+typeof navigator.mediaDevices?.getDisplayMedia)</script>`
const asked: string[] = [], site = createServer((q, a) => { asked.push(q.url!); a.writeHead(200, { 'content-type': 'text/html' }).end(PAGE(q.url!)) }); let base = '', browser: Browser
beforeAll(async () => { await new Promise<void>(r => site.listen(0, '127.0.0.1', r)); base = `http://localhost:${(site.address() as AddressInfo).port}`; const { proxy: _, ...o } = closed(''); browser = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome', ...o }) })
afterAll(async () => { await browser.close(); site.closeAllConnections(); site.close() })

test('the way out of the shared browser leads to the public internet only', async () => {
  const o = await outlet(), port = +new URL(o.url).port, ask = (line: string) => new Promise<string>(r => { const s = connect(port, '127.0.0.1', () => s.write(line + '\r\nHost: x\r\n\r\n')); s.on('data', d => { r(String(d).split('\r\n')[0]); s.destroy() }); s.on('close', () => r('')); s.on('error', () => r('')); setTimeout(() => s.destroy(), 3000) }), own = new URL(base).port
  await Promise.all(['127.0.0.1:443', '[::1]:443', '169.254.169.254:80', '10.0.0.1:443', '[::ffff:127.0.0.1]:443', `localhost:${own}`, 'example.com:22', 'example.com:6379', '0:443', '2130706433:443', 'localhost:443', 'nonsense'].map(async to => expect(await ask(`CONNECT ${to} HTTP/1.1`), to).not.toContain('200')))
  await Promise.all(['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', `${base}/secret`, 'http://localhost/', 'http://[::1]/', 'file:///etc/passwd'].map(async to => expect(await ask(`GET ${to} HTTP/1.1`), to).toMatch(/ (400|403|502) /)))
  expect(asked).not.toContain('/secret'); o.close()
})

test('a page in the shared browser cannot reach the machine it runs on, however it asks', async () => {
  const o = await outlet(), b = await chromium.launch({ channel: process.env.CI ? 'chromium' : 'chrome', ...closed(o.url) }), p = await (await b.newContext()).newPage(), port = +new URL(base).port, udp = createSocket('udp4'); let packets = 0; udp.on('message', () => packets++); await new Promise<void>(r => udp.bind(0, () => r()))
  try {
    await p.evaluate(async ([port, u]) => {
      await Promise.all([`localhost:${port}`, `127.0.0.1:${port}`].flatMap(h => [fetch(`http://${h}/inside-fetch`, { mode: 'no-cors' }).catch(() => {}), new Promise(r => { const i = new Image(); i.onload = i.onerror = r; i.src = `http://${h}/inside-img` }), new Promise(r => { const w = new window.WebSocket(`ws://${h}/inside-ws`); w.onclose = r })]))
      const c = new RTCPeerConnection({ iceServers: [{ urls: `stun:127.0.0.1:${u}` }] }); c.createDataChannel('x'); await c.setLocalDescription(await c.createOffer()); await new Promise(r => setTimeout(r, 1500))
    }, [port, udp.address().port] as const)
    await p.goto(`${base}/inside-page`).catch(() => {}); expect(asked.filter(x => x.startsWith('/inside'))).toEqual([]); expect(packets).toBe(0)
  } finally { await b.close(); udp.close(); o.close() }
})

test('one page for several people: pictures for all, keys only from those who may, another page and back, and an end', async () => {
  const person = (drives: boolean) => { const got: any[] = [], pics: Buffer[] = []; let closed = 0; const w = { u: 'u' + drives, name: drives ? 'Ana' : 'Ben', drives, ws: { readyState: 1, bufferedAmount: 0, send: (d: any) => (typeof d === 'string' ? got.push(JSON.parse(d)) : pics.push(d)), close: (c: number) => (closed = c) } as any } as Watcher; return { w, got, pics, closed: () => closed, state: () => got.filter(m => m.t === 'state').at(-1) } }
  let over = 0; const r = new Room('k', 'b', base + '/one', () => over++), ana = person(true), ben = person(false); const old = new Set(browser.contexts()); await r.open(browser); const mine = browser.contexts().find(c => !old.has(c) && c.pages().some(p => p.url().endsWith('/one')))!; r.join(ana.w); r.join(ben.w)
  await until(() => ana.state()?.url.endsWith('/one') && ben.pics.length, 8000, 'the first picture'); expect(ben.pics[0].subarray(0, 2).toString('hex')).toBe('ffd8'); expect(ana.state()).toMatchObject({ drives: true, people: ['Ana', 'Ben'], back: false }); expect(ben.state().drives).toBe(false)
  const click = async (p: typeof ana, x: number) => { for (const k of ['move', 'down', 'up'] as const) await r.take(p.w, { t: 'mouse', k, x: x / 1024, y: 0.05, b: 0, held: k === 'down' ? 1 : 0, n: k === 'move' ? 0 : 1, m: 0 }) }, type = async (p: typeof ana, c: string) => { for (const k of ['down', 'up'] as const) await r.take(p.w, { t: 'key', k, key: c, code: 'Key' + c.toUpperCase(), vk: c.toUpperCase().charCodeAt(0), ...(k === 'down' ? { text: c } : {}), m: 0 }) }
  await click(ana, 100); await type(ben, 'x'); await type(ana, 'h'); await type(ana, 'i'); await r.take(ana.w, { t: 'text', text: ' you' }); await until(() => asked.includes('/typed?hi%20you'), 4000, 'the typed words'); expect(asked.join()).not.toContain('?x')
  await click(ben, 600); await new Promise(f => setTimeout(f, 300)); expect(asked).not.toContain('/two'); await click(ana, 600); await until(() => ana.state().url.endsWith('/two') && ana.state().back, 5000, 'the second page'); await r.take(ana.w, { t: 'step', by: -1 }); await until(() => ana.state().url.endsWith('/one'), 5000, 'the way back')
  await click(ana, 800); await until(() => ben.state().url.endsWith('/pop'), 5000, 'the page in front'); await until(() => ben.state().url.endsWith('/one'), 5000, 'the page behind it')
  r.go('file:///C:/Windows/win.ini'); r.go('javascript:alert(1)'); await new Promise(f => setTimeout(f, 300)); expect(ana.state().url).toMatch(/one$/)
  r.leave(ana.w, true); expect(over).toBe(0); r.leave(ben.w, true); expect(over).toBe(1); await until(() => !browser.contexts().includes(mine), 4000, 'nothing left behind')
})

test('sound: everybody in a page hears it, nobody in another page does, and a page cannot record for itself', async () => {
  const person = () => { const packets: Buffer[] = [], got: any[] = []; return { packets, got, w: { u: 'u', name: 'Ana', drives: true, ws: { readyState: 1, bufferedAmount: 0, send: (d: any) => (typeof d === 'string' ? got.push(JSON.parse(d)) : d[0] === 1 && packets.push(d)), close: () => {} } as any } as Watcher } }
  // opened at the same moment, which is when they could be mixed up
  const rooms = await Promise.all(['/tone', '/calm'].map(async p => { const r = new Room(p, 'b', base + p, () => {}), a = person(); await r.open(browser); r.join(a.w); return { r, ...a } })), [tone, calm] = rooms
  for (const x of rooms) { await until(() => x.got.at(-1)?.url.includes(x.r.key), 8000, 'the page'); expect(x.got.at(-1).sound).toBe(true) } await new Promise(f => setTimeout(f, 400)); for (const k of ['down', 'up'] as const) for (const x of rooms) await x.r.take(x.w, { t: 'mouse', k, x: 0.1, y: 0.05, b: 0, held: k === 'down' ? 1 : 0, n: 1, m: 0 })
  await until(() => tone.packets.length > 40, 6000, 'the sound'); expect(Buffer.concat(tone.packets).length / tone.packets.length).toBeGreaterThan(60); expect(Math.max(0, ...calm.packets.map(p => p.length))).toBe(0); expect(asked).toContain('/record?undefined'); expect(asked.join()).not.toContain('/record?function')
  for (const x of rooms) x.r.end('closed')
})

test('the shared browser opens for editors, for pages that are on the board, and only from this application', async () => {
  const s = await evalSession(), url = (process.env.BASE ? ORIGIN : 'http://localhost:4100').replace(/^http/, 'ws') + '/browse', make = (type: string, style?: object) => call(s.editor_token, 'POST', `/api/boards/${s.board_id}/objects`, { type, x: 0, y: 0, w: 560, h: 400, style }), page = (await make('embed', { link: 'https://nothing.invalid/' })).body.id, note = (await make('sticky')).body.id
  const enter = async (token: string, object: string, headers: object = { origin: ORIGIN }, ticket?: string) => { const t = ticket ?? (await call(token, 'POST', `/api/boards/${s.board_id}/ticket`)).body.ticket; return new Promise<string>(r => { const ws = new WebSocket(url, { headers: headers as any }); ws.on('open', () => ws.send(JSON.stringify({ ticket: t, object }))); ws.on('message', (d, bin) => { if (bin) return; const m = JSON.parse(String(d)); if (m.t === 'note') return; if (m.t === 'state') ws.send('{"t":"bye"}'); r(m.t === 'no' ? m.why : m.t) }); ws.on('error', () => r('refused')) }) }
  expect(await enter(s.editor_token, page, { origin: 'https://evil.test' })).toBe('refused'); expect(await enter('', page, undefined, 'bad.ticket')).toBe('ticket'); expect(await enter(s.viewer_token, page)).toBe('nobody'); expect(await enter(s.commenter_token, page)).toBe('nobody'); expect(await enter(s.editor_token, note)).toBe('gone'); expect(await enter(s.editor_token, 'none')).toBe('gone'); expect(await enter(s.editor_token, page)).toBe('state')
})
