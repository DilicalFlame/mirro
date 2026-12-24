import { randomBytes } from 'node:crypto'
import type { BrowserContext, Page } from 'playwright-core'

/* What a page plays. Chromium gives the sound of a tab only to another page that asks to record it, and picks the tab by its title: so a page of our own asks, while the still empty tab is called something nobody can guess. The recording then stays with the tab, wherever it goes. */
export const MARK = 'mirro-' + randomBytes(16).toString('hex'), HOME = 'https://sound.invalid' // a name that can never exist
let turn: Promise<unknown> = Promise.resolve()
/** `tab` has to be empty still. Every packet is a fiftieth of a second in Opus; there are none while it is quiet. */
export function listen(ctx: BrowserContext, tab: Page, hear: (packet: Buffer) => void): Promise<boolean> {
  // one at a time: with two empty tabs of the same name, one board could hear the other
  const mine = turn.then(async () => {
    const h = await ctx.newPage(); let late: NodeJS.Timeout | undefined
    try {
      await h.route(HOME + '/', r => r.fulfill({ contentType: 'text/html', body: '<title>sound</title>' })); await h.exposeBinding('put', (_, s: string) => hear(Buffer.from(s, 'base64'))); await h.goto(HOME + '/'); await tab.evaluate(m => { document.title = m }, MARK)
      await Promise.race([h.evaluate(record), new Promise((_, no) => (late = setTimeout(() => no(new Error('no answer')), 5000)))]); return true
    } catch { await h.close().catch(() => {}); return false } // closed before the next one begins, or its question could still find another tab
    finally { clearTimeout(late); await tab.evaluate(() => { document.title = '' }).catch(() => {}) }
  })
  turn = mine.catch(() => {}); return mine
}
/** Runs in our own page. */
async function record() {
  const w = window as any, s: MediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: true } as any }), [track] = s.getAudioTracks()
  s.getVideoTracks()[0].stop(); if (!track) throw new Error('no sound'); w.kept = s
  const e = new w.AudioEncoder({ output: (c: any) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); w.put(btoa(String.fromCharCode(...d))) }, error: () => {} }), from = new w.MediaStreamTrackProcessor({ track }).readable.getReader()
  void (async () => {
    for (let ready = false, quiet = 12; ; ) {
      const { value: v, done } = await from.read(); if (done) return
      if (!ready) { ready = true; e.configure({ codec: 'opus', sampleRate: v.sampleRate, numberOfChannels: v.numberOfChannels, bitrate: 96_000 }) }
      const f = new Float32Array(v.numberOfFrames); let any = false; for (let i = 0; i < v.numberOfChannels && !any; i++) { v.copyTo(f, { planeIndex: i, format: 'f32-planar' }); any = f.some(x => x !== 0) }
      quiet = any ? 0 : quiet + 1; if (quiet < 12) e.encode(v); v.close()
    }
  })()
}
