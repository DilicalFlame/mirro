import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core'
import type { WebSocket } from 'ws'
import { address } from '@mirro/board'
import type { WebInput, WebState } from '@mirro/contracts'
import { HOME, listen } from './sound.ts'

/* One page that a board uses together: a closed-off profile of its own, whose screen goes to everybody and whose keys and pointer come from those who may edit. Nothing of it is kept. */
export type Watcher = { ws: WebSocket; u: string; name: string; drives: boolean; stale?: boolean }
const GRACE = 45_000, IDLE = 20 * 60_000, FILM = 3 * 3600_000, FRAME = 33, FULL = 750_000 // bytes waiting for one person before their pictures are skipped
const BUTTONS = ['left', 'middle', 'right'] as const
const tell = (w: Watcher, m: object) => { if (w.ws.readyState === 1) w.ws.send(JSON.stringify(m)) }

export class Room {
  readonly key: string; readonly board: string; link: string; watchers = new Set<Watcher>(); #ctx!: BrowserContext; #pages: Page[] = []; #cdp: CDPSession | null = null
  #size = { width: 1024, height: 720 }; #last: Buffer | null = null; #used = Date.now(); #heard = 0; #sound = false; #left = Date.now(); #timer: NodeJS.Timeout; #state = ''; #busy = false; #over = false; #turn = Promise.resolve(); #done: () => void
  constructor(key: string, board: string, link: string, done: () => void) { this.key = key; this.board = board; this.link = link; this.#done = done; this.#timer = setInterval(() => this.#tick(), 250) }
  async open(browser: Browser) {
    this.#ctx = await browser.newContext({ viewport: this.#size, acceptDownloads: false, serviceWorkers: 'allow' })
    // calls would look for ways around the proxy, and only our own page may record a tab
    await this.#ctx.addInitScript(home => { for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) delete (window as any)[k]; if (location.origin !== home && window.MediaDevices) delete (MediaDevices.prototype as any).getDisplayMedia }, HOME)
    const p = await this.#ctx.newPage(); this.#sound = await listen(this.#ctx, p, b => this.#play(b)); if (this.#over) return
    this.#ctx.on('page', x => this.#add(x)); this.#add(p); this.go(this.link)
  }
  get #page() { return this.#pages.at(-1) }
  #add(p: Page) {
    if (this.#pages.length >= 6) { void p.close().catch(() => {}); return }
    this.#pages.push(p); this.#show()
    p.on('close', () => { const top = p === this.#page; this.#pages = this.#pages.filter(x => x !== p); if (!this.#pages.length) return this.end('closed'); if (top) this.#show() })
    p.on('crash', () => this.end('crashed'))
    p.on('dialog', d => { this.#note(d.message().slice(0, 300)); void (d.type() === 'alert' || d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}) })
    p.on('filechooser', () => this.#note('Files cannot be sent from here.')); p.on('download', d => { this.#note('Files cannot be saved from here.'); void d.cancel().catch(() => {}) })
    // another site means another renderer, and pictures asked of the one before may never come
    p.on('framenavigated', f => { if (f !== p.mainFrame()) return; void this.#say(); if (p === this.#page) void this.#cdp?.send('Page.stopScreencast').then(() => this.#cast()).catch(() => {}) }); p.on('load', () => this.#say()); p.on('domcontentloaded', () => this.#say())
  }
  /** A page that opens another one, to sign in for example, steps back until that one closes. */
  #show() {
    const p = this.#page; if (!p) return
    this.#turn = this.#turn.then(async () => {
      if (p !== this.#page || this.#over) return; const old = this.#cdp; this.#cdp = null; await old?.detach().catch(() => {}); await p.setViewportSize(this.#size)
      const c = await this.#ctx.newCDPSession(p); this.#cdp = c
      c.on('Page.screencastFrame', f => { this.#paint(Buffer.from(f.data, 'base64')); setTimeout(() => c.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}), FRAME) })
      await this.#cast(); await this.#say()
    }).catch(() => {})
  }
  #cast() { return this.#cdp?.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: this.#size.width, maxHeight: this.#size.height, everyNthFrame: 1 }) }
  #paint(b: Buffer) { this.#last = b; for (const w of this.watchers) this.#send(w) }
  /** Sound goes before pictures: it is small, and a gap in it is worse. A one in front tells it from a picture. */
  #play(b: Buffer) { this.#heard = Date.now(); const m = Buffer.concat([Buffer.of(1), b]); for (const w of this.watchers) if (w.ws.readyState === 1 && w.ws.bufferedAmount < 2 * FULL) w.ws.send(m) }
  /** Somebody on a slow line gets fewer pictures, and always the last one. */
  #send(w: Watcher) { if (!this.#last || w.ws.readyState !== 1) return; w.stale = w.ws.bufferedAmount > FULL; if (!w.stale) w.ws.send(this.#last) }
  #note(text: string) { for (const w of this.watchers) tell(w, { t: 'note', text }) }
  async #say(to?: Watcher) {
    const p = this.#page, c = this.#cdp; if (!p || !c || this.#over) return
    const h = await c.send('Page.getNavigationHistory').catch(() => null), url = p.url(), s: Omit<WebState, 'drives'> = { t: 'state', url: /^https?:/.test(url) ? url : '', back: !!h && h.currentIndex > 0 && h.entries[h.currentIndex - 1].url !== 'about:blank' || this.#pages.length > 1, forward: !!h && h.currentIndex < h.entries.length - 1, busy: this.#busy, sound: this.#sound, people: [...new Map([...this.watchers].map(w => [w.u, w.name])).values()] }
    const now = JSON.stringify(s); if (!to) { if (now === this.#state) return; this.#state = now }
    for (const w of to ? [to] : this.watchers) tell(w, { ...s, drives: w.drives })
  }
  join(w: Watcher) { this.watchers.add(w); this.#send(w); void this.#say(w); void this.#say() }
  /** `bye`: they closed the page themselves. A lost connection gets a while to come back. */
  leave(w: Watcher, bye: boolean) { if (!this.watchers.delete(w)) return; this.#left = Date.now(); if (this.watchers.size) void this.#say(); else if (bye) this.end('closed') }
  #tick() {
    for (const w of this.watchers) if (w.stale) this.#send(w)
    if (!this.watchers.size && Date.now() - this.#left > GRACE) this.end('closed'); else if (Date.now() - Math.max(this.#used, this.#heard) > IDLE || Date.now() - this.#used > FILM) this.end('idle') // a film keeps itself open
  }
  go(url: string) {
    const to = address(url), p = this.#page; if (!to || !p) return; this.#used = Date.now(); this.#busy = true; void this.#say()
    p.goto(to, { waitUntil: 'commit', timeout: 20_000 }).catch(e => { if (!/interrupted|ERR_ABORTED|closed/i.test(e.message)) this.#note('This address did not answer.') }).finally(() => { this.#busy = false; void this.#say() })
  }
  async take(w: Watcher, m: WebInput) {
    const p = this.#page, c = this.#cdp; if (!w.drives || !p || !c) return; this.#used = Date.now()
    const { width, height } = this.#size, at = (q: { x: number; y: number }) => ({ x: q.x * width, y: q.y * height })
    if (m.t === 'mouse') await c.send('Input.dispatchMouseEvent', { type: ({ move: 'mouseMoved', down: 'mousePressed', up: 'mouseReleased' } as const)[m.k], ...at(m), button: m.k === 'move' && !m.held ? 'none' : BUTTONS[m.b], buttons: m.held, clickCount: m.n, modifiers: m.m })
    else if (m.t === 'wheel') await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at(m), deltaX: m.dx, deltaY: m.dy, modifiers: m.m })
    else if (m.t === 'key') await c.send('Input.dispatchKeyEvent', { type: m.k === 'up' ? 'keyUp' : m.text ? 'keyDown' : 'rawKeyDown', key: m.key, code: m.code, windowsVirtualKeyCode: m.vk, modifiers: m.m, ...(m.text && m.k === 'down' ? { text: m.text } : {}) })
    else if (m.t === 'text') await c.send('Input.insertText', { text: m.text })
    else if (m.t === 'copy') { const text = await this.#picked(p); if (text) tell(w, { t: 'copied', text: text.slice(0, 100_000) }) }
    else if (m.t === 'go') this.go(m.url)
    else if (m.t === 'size') { if (m.w === width && m.h === height) return; this.#size = { width: m.w, height: m.h }; await p.setViewportSize(this.#size); await c.send('Page.stopScreencast'); await this.#cast() }
    else if (m.t === 'step') { if (m.by === 0) await p.reload({ waitUntil: 'commit' }); else if (m.by === 1) await p.goForward({ waitUntil: 'commit' }); else if (!(await p.goBack({ waitUntil: 'commit' })) && this.#pages.length > 1) await p.close() }
  }
  async #picked(p: Page) {
    for (const f of p.frames()) { const t = await f.evaluate(() => { const a = document.activeElement as HTMLInputElement | null; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'password' && a.selectionStart !== a.selectionEnd) return a.value.slice(a.selectionStart!, a.selectionEnd!); return String(getSelection() ?? '') }).catch(() => ''); if (t) return t }
    return ''
  }
  end(why: 'closed' | 'idle' | 'crashed') {
    if (this.#over) return; this.#over = true; clearInterval(this.#timer); for (const w of this.watchers) { tell(w, { t: 'end', why }); w.ws.close(1000) } this.watchers.clear(); this.#done(); void this.#ctx?.close().catch(() => {})
  }
}
