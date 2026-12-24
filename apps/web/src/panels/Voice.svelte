<script lang="ts">
  import { onMount } from 'svelte'
  import { plural, toasts } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  let { b, onclose }: { b: Board; onclose: () => void } = $props()
  /* Words are recognised on this device where the browser can do that. Its online service is used only by somebody who agreed to it: "1" is that, "local" is not. */
  const R = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition, KEY = 'mirro_voice', names = new Intl.DisplayNames(navigator.language, { type: 'language' })
  const langs = [...new Set(navigator.languages)].filter((l, _, all) => l.includes('-') || !all.some(x => x.startsWith(l + '-')))
  /* What is said is always recorded as well, here in the browser: when no words come, nothing is lost, and it leaves this device only when somebody puts it on the board. */
  const LONGEST = 600
  let phase = $state<'ask' | 'wait' | 'on' | 'kept' | 'silent'>('wait'), only = $state(!R), said = $state<{ data: Blob; secs: number; pts: number[]; url: string } | null>(null), hearing = $state(false), busy = $state(false), status = $state(''), online = $state(false), broken = $state(false), draft = $state(''), hint = $state(''), secs = $state(0), level = $state<number[]>(Array(18).fill(0.1))
  let mics = $state.raw<MediaDeviceInfo[]>([]), mic = $state(localStorage.getItem('mirro_mic') ?? ''), lang = $state(langs.find(l => l === localStorage.getItem('mirro_lang')) ?? langs[0] ?? 'en-US')
  let run = 0, n = 0, over = false, rec: any = null, stream: MediaStream | null = null, ctx: AudioContext | null = null, tick: any, raf = 0, loud = false, spoke = 0, taper: MediaRecorder | null = null, tape: Blob[] = [], peaks: number[] = [], began = 0, player: HTMLAudioElement

  const on = (state: string) => state === 'available' || state === 'downloadable' || state === 'downloading', o = () => ({ langs: [lang], processLocally: true })
  const local = async (): Promise<string> => (broken ? 'unavailable' : (await R.available?.(o()).catch(() => null)) ?? 'unavailable')
  function add(text: string) { text = text.trim(); draft = ''; if (text) b.spoken(text[0].toUpperCase() + text.slice(1), !n++) }
  function release() { clearInterval(tick); if (taper && taper.state !== 'inactive') { taper.ondataavailable = null; taper.stop() } taper = null; cancelAnimationFrame(raf); if (rec) { rec.onend = rec.onerror = rec.onresult = null; try { rec.abort() } catch { /* it had stopped */ } } stream?.getTracks().forEach(t => t.stop()); void ctx?.close().catch(() => {}); rec = stream = ctx = null }
  function fail(text: string, detail: string) { toasts.show(text, { detail, tone: 'bad' }); close() }
  function close() { if (over) return; over = true; run++; add(draft); release(); if (said) URL.revokeObjectURL(said.url); onclose() }
  /** The recording as one file, with its loudness in 60 steps. */
  async function wrap() {
    const t = taper, secs = (performance.now() - began) / 1000; if (!t || t.state === 'inactive') return null
    await new Promise<void>(done => { t.onstop = () => done(); t.stop() }); const data = new Blob(tape, { type: t.mimeType.split(';')[0] }), top = Math.max(0.05, ...peaks), n = 60; if (data.size < 100) return null
    return { data, secs, pts: Array.from({ length: n }, (_, i) => Math.round((Math.max(0, ...peaks.slice(Math.floor((i / n) * peaks.length), Math.ceil(((i + 1) / n) * peaks.length))) / top) * 10_000)) }
  }
  /** Notes were made: goes to them. No words came: offers the recording. Not a sound: says so. It never just goes away. */
  async function finish() {
    if (over || phase === 'kept') return; add(draft); const heard = loud, r = await wrap(); if (over) return; release()
    if (n) { const add = b, m = n; b.showSpoken(); over = true; onclose(); toasts.show(`Added ${plural(m, 'note')}`, r ? { actions: [{ label: 'Keep the recording too', run: () => void add.voiceNote(r.data, r.secs, r.pts).catch(e => toasts.fail(e)) }] } : {}); return }
    if (r && heard) { said = { ...r, url: URL.createObjectURL(r.data) }; phase = 'kept' } else phase = 'silent'
  }
  async function keep() { if (!said || busy) return; busy = true; try { await b.voiceNote(said.data, said.secs, said.pts); close() } catch (e) { toasts.fail(e) } busy = false }
  /** The last words are often still on their way when somebody stops. */
  function stop() { if (phase !== 'on') return close(); run++; clearInterval(tick); phase = 'wait'; status = 'One moment'; if (!rec) return void finish(); let once = false; const go = () => { if (!once) { once = true; void finish() } }; rec.onend = rec.onerror = go; rec.stop(); setTimeout(go, 2500) }

  async function begin() {
    const me = ++run; add(draft); release(); hint = ''; phase = 'wait'; status = 'Waiting for the microphone'
    if (!navigator.mediaDevices) return fail('The microphone cannot be used here', 'Browsers allow it only on secure (https) addresses.')
    let s: MediaStream
    try { s = await navigator.mediaDevices.getUserMedia({ audio: mic ? { deviceId: { ideal: mic } } : true }) } catch (e: any) {
      if (me !== run) return
      return e.name === 'NotAllowedError' ? fail('The microphone is blocked for this site', 'Allow it in the browser’s address bar, then try again.') : e.name === 'NotFoundError' ? fail('No microphone was found', 'Connect one, then try again.') : fail('The microphone could not be opened', 'Another program may be using it.')
    }
    if (me !== run) return s.getTracks().forEach(t => t.stop())
    stream = s; meter(s); mics = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications'); if (me !== run) return
    let here = only ? 'available' : await local(); if (me !== run) return
    if (on(here) && here !== 'available') { // a download, once for each language
      status = `Getting ${names.of(lang)} ready. This happens once and can take a minute.`
      const done = await Promise.race([R.install(o()).catch(() => false), new Promise(r => setTimeout(r, 120_000, false))]); if (me !== run) return; here = done ? 'available' : 'unavailable'; broken = !done
    }
    if (here !== 'available' && localStorage.getItem(KEY) !== '1') { release(); online = true; phase = 'ask'; return }
    phase = 'on'; status = only ? 'Recording' : 'Listening'; secs = spoke = 0; loud = ctx?.state !== 'running'; record(s); if (!only) hear(me, here === 'available'); tick = setInterval(watch, 1000)
  }
  function record(s: MediaStream) {
    tape = []; peaks = []; began = performance.now(); const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t))
    taper = new MediaRecorder(s, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 }); taper.ondataavailable = e => { if (e.data.size) tape.push(e.data) }; taper.start(1000)
  }
  /** The recogniser gave up: the recording goes on without it. */
  function alone(why: string) { if (rec) { rec.onend = rec.onerror = rec.onresult = null; try { rec.abort() } catch { /* it had stopped */ } } rec = null; add(draft); status = 'Recording'; hint = why + ' You are still being recorded.' }
  function hear(me: number, here: boolean, quick = 0) {
    const at = performance.now(); rec = new R(); rec.continuous = rec.interimResults = true; rec.lang = lang; if (here) rec.processLocally = true
    rec.onspeechstart = () => (spoke ||= Date.now())
    rec.onresult = (e: any) => { let d = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript.trim(); if (!t) continue; spoke = 0; hint = ''; if (e.results[i].isFinal) add(t); else d += t + ' ' } draft = d.trim() }
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted' || me !== run) return // onend begins again
      if (e.error === 'language-not-supported' && here) { broken = true; void begin(); return }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') alone('This browser does not allow speech recognition here.'); else if (e.error === 'language-not-supported') alone(`Your browser does not recognise ${names.of(lang)}.`); else alone('The browser’s speech service does not answer.')
    }
    rec.onend = () => { if (me !== run) return; add(draft); quick = performance.now() - at < 1000 ? quick + 1 : 0; if (quick > 3) alone('Speech recognition keeps stopping.'); else hear(me, here, quick) } // browsers stop after a silence
    try { rec.start(stream!.getAudioTracks()[0]) } catch { alone('Speech cannot be recognised here.') } // the microphone the bars show; older browsers use their own choice
  }
  /** Says why nothing appears, which the recogniser does not. */
  function watch() {
    secs++; if (secs >= LONGEST) return stop(); const name = mics.find(m => m.deviceId === stream?.getAudioTracks()[0]?.getSettings().deviceId)?.label
    if (!loud && secs >= 4) hint = `No sound comes from ${name ? `“${name}”` : 'the microphone'}. Is it muted?`; else if (rec && spoke && Date.now() - spoke > 8000) hint = rec.processLocally ? `No words made out. Are you speaking ${names.of(lang)}? You are being recorded, so nothing is lost.` : 'The browser’s speech service sends no words back. You are being recorded, so nothing is lost.'; else if (loud && hint.startsWith('No sound')) hint = ''
  }
  function meter(s: MediaStream) {
    ctx = new AudioContext(); const a = ctx.createAnalyser(); a.fftSize = 64; ctx.createMediaStreamSource(s).connect(a); const d = new Uint8Array(a.frequencyBinCount)
    const draw = () => { a.getByteFrequencyData(d); const m = Math.max(...d); if (m > 10) loud = true; if (taper && performance.now() - began > peaks.length * 100) peaks.push(m / 255); level = level.map((_, i) => Math.max(0.1, d[i + 1] / 255)); raf = requestAnimationFrame(draw) }; draw()
  }
  function agree() { localStorage.setItem(KEY, online ? '1' : localStorage.getItem(KEY) ?? 'local'); void begin() }
  const just = () => { only = true; void begin() }
  const again = () => { if (said) URL.revokeObjectURL(said.url); said = null; void begin() }
  const choose = (k: string, v: string) => { localStorage.setItem(k, v); void begin() }
  onMount(() => { if (only) void begin(); else void local().then(s => { if (over) return; online = !on(s); const ok = localStorage.getItem(KEY); if (ok === '1' || (ok && !online)) void begin(); else phase = 'ask' }); return close })
</script>
<svelte:window onkeydowncapture={e => { if (e.key === 'Escape') { e.preventDefault(); stop() } }} />
<div class="float v chrome" role="region" aria-label="Voice">{#if phase === 'kept' && said}<button class="sp go" aria-label={hearing ? 'Pause' : 'Play the recording'} onclick={() => (player.paused ? void player.play() : player.pause())}><Icon name={hearing ? 'stop' : 'start'} size={22} /></button><audio bind:this={player} src={said.url} onplay={() => (hearing = true)} onpause={() => (hearing = false)}></audio>
    <div class="grow"><b class="b" role="status">{only ? 'Your recording is ready' : 'No words were recognised, but you were recorded'}</b><p class="small dim">Put it on the board and everyone here can play it.</p></div><button class="btn" onclick={close}>Discard</button><button class="btn primary" disabled={busy} onclick={keep}>{busy ? 'Adding' : 'Add to the board'}</button>
  {:else if phase === 'silent'}<div class="grow"><b class="b" role="status">Not a sound was heard</b><p class="small dim">Check that the right microphone is chosen in your system and that it is not muted.</p></div><button class="btn" onclick={close}>Close</button><button class="btn primary" onclick={again}>Try again</button>
  {:else if phase === 'ask'}<div class="grow"><b class="b">Speak ideas onto the board</b><p class="small">{online ? `${broken ? 'This device could not be set up to recognise speech. ' : ''}Your browser may send what you say to its maker’s service to recognise it. Mirro receives only the finished notes.` : `Your words are recognised on this device and become notes. The first time, your browser downloads what it needs for ${names.of(lang)}.`}</p></div><button class="btn" onclick={close}>Cancel</button><button class="btn" onclick={just}>Only record</button><button class="btn primary" onclick={agree}>Start</button>
  {:else}<button class="sp" aria-label="Stop" title="Stop (Esc)" onclick={stop}><Icon name="stop" size={22} /></button><span class="lv" aria-hidden="true">{#each level as l}<i style="height:{Math.round(l * 30)}px"></i>{/each}</span><div class="grow"><b class="b" role="status">{status}</b>{#if phase === 'on'}<p class="small dim">{#if draft}<span class="d">{draft}</span>{:else if hint}<span class="h" role="alert">{hint}</span>{:else}{only ? 'Press stop when you are done' : 'Pause between ideas to start a new note'}{/if}</p>{/if}
    {#if phase === 'on' && (mics.length > 1 || (langs.length > 1 && !only))}<div class="pick">{#if mics.length > 1}<select aria-label="Microphone" value={mics.some(m => m.deviceId === mic) ? mic : mics[0].deviceId} onchange={e => choose('mirro_mic', (mic = e.currentTarget.value))}>{#each mics as m, i (m.deviceId)}<option value={m.deviceId}>{m.label || `Microphone ${i + 1}`}</option>{/each}</select>{/if}{#if langs.length > 1 && !only}<select aria-label="Language" value={lang} onchange={e => choose('mirro_lang', (lang = e.currentTarget.value))}>{#each langs as l (l)}<option value={l}>{names.of(l)}</option>{/each}</select>{/if}</div>{/if}</div>{#if phase === 'on'}<span class="small dim">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>{/if}{/if}</div>
<style>.v{position:absolute;left:50%;bottom:74px;transform:translateX(-50%);display:flex;align-items:center;gap:16px;padding:14px 18px;z-index:6;width:min(540px,calc(100vw - 24px))}.grow{min-width:0}.sp{width:42px;height:42px;border-radius:50%;background:var(--bad);color:var(--on);display:grid;place-items:center;flex:none}.go{background:var(--cobalt)}.v .btn{white-space:nowrap}.lv{display:flex;align-items:center;gap:2px;height:32px}.lv i{width:3px;border-radius:2px;background:var(--cobalt)}.d{background:var(--canary-soft);border:1px dashed var(--canary-ink);color:var(--ink);padding:2px 7px;border-radius:2px;display:inline-block;margin-top:3px}.h{color:var(--bad)}.pick{display:flex;gap:6px;margin-top:6px}.pick select{min-width:0;max-width:200px;height:28px;padding:0 6px;font-size:12.5px;border:1px solid var(--edge);border-radius:6px;background:var(--surface);color:var(--ink)}@media(max-width:639px){.lv{display:none}.v{flex-wrap:wrap}.pick select{height:40px}}</style>
