import { STRIP, RIM } from '@mirro/board'
import type { BoardObject, WebInput, WebNews, WebState } from '@mirro/contracts'
import { api } from '../lib/api.ts'

/* A real page that runs in a browser on our server, for everybody on the board at once. This is one person's line to it. */
type End = Exclude<Extract<WebNews, { why: string }>['why'], 'ticket'> | 'lost'
type Hear = { note: (text: string) => void; copied: (text: string) => void; end: (why: End) => void }
/** Plays the packets as they come, a little late, so that an uneven line is not heard. */
class Speaker {
  #ctx = new AudioContext({ sampleRate: 48_000 }); #at = 0; #n = 0; #dec: AudioDecoder
  constructor() { this.#dec = new AudioDecoder({ output: d => this.#play(d), error: () => {} }); this.#dec.configure({ codec: 'opus', sampleRate: 48_000, numberOfChannels: 2 }) }
  get asleep() { return this.#ctx.state !== 'running' }
  wake() { return this.#ctx.resume() }
  put(packet: Uint8Array) { if (this.#dec.state === 'configured') this.#dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: this.#n++ * 20_000, data: packet as BufferSource })) }
  #play(d: AudioData) {
    const now = this.#ctx.currentTime; if (this.#at < now + 0.01) this.#at = now + 0.1; if (this.asleep || this.#at > now + 0.3) return d.close() // after a jam, some of it is left out instead of staying behind the picture
    const b = this.#ctx.createBuffer(d.numberOfChannels, d.numberOfFrames, d.sampleRate), s = this.#ctx.createBufferSource(); for (let i = 0; i < d.numberOfChannels; i++) d.copyTo(b.getChannelData(i), { planeIndex: i, format: 'f32-planar' }); d.close()
    s.buffer = b; s.connect(this.#ctx.destination); s.start(this.#at); this.#at += b.duration
  }
  close() { if (this.#dec.state !== 'closed') this.#dec.close(); void this.#ctx.close() }
}
export class Remote {
  readonly id: string; state = $state.raw<WebState | null>(null); /** the first picture is there */ shown = $state(false); /** the line is broken, and tried again */ away = $state(false)
  /** this person hears the page */ loud = $state(true); #speaker: Speaker | null = null
  screen: HTMLCanvasElement | null = null; #board: string; #ws: WebSocket | null = null; #tries = 0; #over = false; #next: Blob | null = null; #drawing = false; #size: WebInput | null = null
  #hear: Hear
  constructor(board: string, o: BoardObject, hear: Hear) { this.#board = board; this.id = o.id; this.#hear = hear; this.fit(o); try { this.#speaker = new Speaker() } catch { /* a browser that cannot unpack it shows the page without sound */ } void this.#connect() }
  async #connect() {
    let ticket: string; try { ticket = (await api('POST', `/boards/${this.#board}/ticket`)).ticket } catch { return this.#again() } if (this.#over) return
    const ws = (this.#ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/browse')); ws.binaryType = 'arraybuffer'
    ws.onopen = () => ws.send(JSON.stringify({ ticket, object: this.id }))
    ws.onmessage = e => { if (typeof e.data === 'string') this.#news(JSON.parse(e.data)); else { const b = new Uint8Array(e.data); if (b[0] === 1) return this.#hearing(b.subarray(1)); this.#next = new Blob([b]); void this.#draw() } }
    ws.onclose = () => { if (this.#ws === ws) this.#again() }
  }
  get sounds() { return !!this.#speaker && !!this.state?.sound }
  /** A browser may keep quiet until the person has pressed something: then the button says so. */
  #hearing(packet: Uint8Array) { const s = this.#speaker; if (!s || !this.loud) return; if (s.asleep) void s.wake(); s.put(packet) }
  hear(on: boolean) { this.loud = on; if (on) void this.#speaker?.wake() }
  #again() { if (this.#over) return; this.away = true; if (++this.#tries > 5) return this.#end('lost'); setTimeout(() => !this.#over && this.#connect(), this.#tries === 1 ? 100 : 700 * this.#tries) }
  #end(why: End) { if (this.#over) return; this.close(); this.#hear.end(why) }
  #news(m: WebNews) {
    if (m.t === 'state') { if (!this.state && m.drives && this.#size) this.send(this.#size); this.state = m; this.away = false; this.#tries = 0 }
    else if (m.t === 'note') this.#hear.note(m.text); else if (m.t === 'copied') this.#hear.copied(m.text)
    else if (m.t === 'no' && m.why === 'ticket') this.#ws?.close(); else this.#end(m.why as End)
  }
  /** Only the newest picture counts: one that comes while another is unpacked takes the place of those before it. */
  async #draw() {
    if (this.#drawing) return; this.#drawing = true
    try { while (this.#next && !this.#over) { const b: Blob = this.#next; this.#next = null; const p = await createImageBitmap(b).catch(() => null), c = this.screen; if (p && c) { if (c.width !== p.width || c.height !== p.height) { c.width = p.width; c.height = p.height } c.getContext('2d')!.drawImage(p, 0, 0); this.shown = true } p?.close() } } finally { this.#drawing = false }
  }
  send(m: WebInput) { if (this.#ws?.readyState === 1 && (this.#ws.bufferedAmount < 100_000 || m.t !== 'mouse' || m.k !== 'move')) this.#ws.send(JSON.stringify(m)) }
  /** The page is as wide as a small laptop's at least, so a site does not take a card for a phone. */
  fit(o: BoardObject) {
    const w = o.w - 2 * RIM, h = o.h - STRIP - RIM, k = Math.min(Math.max(1, 1024 / w), 1920 / w, 1440 / h), m = { t: 'size', w: Math.max(320, Math.round(w * k)), h: Math.max(200, Math.round(h * k)) } as const
    if (this.#size?.t === 'size' && this.#size.w === m.w && this.#size.h === m.h) return; this.#size = m; if (this.state?.drives) this.send(m)
  }
  close() { if (this.#over) return; this.send({ t: 'bye' }); this.#over = true; this.#speaker?.close(); const ws = this.#ws; this.#ws = null; ws?.close() }
}
