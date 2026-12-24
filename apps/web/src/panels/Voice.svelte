<script lang="ts">
  import { onMount } from 'svelte'
  import { plural, toasts } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  let { b, onclose }: { b: Board; onclose: () => void } = $props()
  /* Words are recognised on this device where the browser can do that. Its online service is used only by somebody who agreed to it: "1" is that, "local" is not. */
  const R = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition, KEY = 'mirro_voice', names = new Intl.DisplayNames(navigator.language, { type: 'language' })
  const langs = [...new Set(navigator.languages)].filter((l, _, all) => l.includes('-') || !all.some(x => x.startsWith(l + '-')))
  let phase = $state<'ask' | 'wait' | 'on'>('wait'), status = $state(''), online = $state(false), broken = $state(false), draft = $state(''), hint = $state(''), secs = $state(0), level = $state<number[]>(Array(18).fill(0.1))
  let mics = $state.raw<MediaDeviceInfo[]>([]), mic = $state(localStorage.getItem('mirro_mic') ?? ''), lang = $state(langs.find(l => l === localStorage.getItem('mirro_lang')) ?? langs[0] ?? 'en-US')
  let run = 0, n = 0, over = false, rec: any = null, stream: MediaStream | null = null, ctx: AudioContext | null = null, tick: any, raf = 0, loud = false, spoke = 0

  const on = (state: string) => state === 'available' || state === 'downloadable' || state === 'downloading', o = () => ({ langs: [lang], processLocally: true })
  const local = async (): Promise<string> => (broken ? 'unavailable' : (await R.available?.(o()).catch(() => null)) ?? 'unavailable')
  function add(text: string) { text = text.trim(); draft = ''; if (text) b.spoken(text[0].toUpperCase() + text.slice(1), !n++) }
  function release() { clearInterval(tick); cancelAnimationFrame(raf); if (rec) { rec.onend = rec.onerror = rec.onresult = null; try { rec.abort() } catch { /* it had stopped */ } } stream?.getTracks().forEach(t => t.stop()); void ctx?.close().catch(() => {}); rec = stream = ctx = null }
  function fail(text: string, detail: string) { toasts.show(text, { detail, tone: 'bad' }); close() }
  function close() { if (over) return; over = true; run++; add(draft); release(); if (n) toasts.show(`Added ${plural(n, 'note')}`); onclose() }
  /** The last words are often still on their way when somebody stops. */
  function stop() { if (phase !== 'on' || !rec) return close(); run++; phase = 'wait'; status = 'Writing down the last words'; rec.onend = rec.onerror = close; rec.stop(); setTimeout(close, 1500) }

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
    let here = await local(); if (me !== run) return
    if (on(here) && here !== 'available') { // a download, once for each language
      status = `Getting ${names.of(lang)} ready. This happens once and can take a minute.`
      const done = await Promise.race([R.install(o()).catch(() => false), new Promise(r => setTimeout(r, 120_000, false))]); if (me !== run) return; here = done ? 'available' : 'unavailable'; broken = !done
    }
    if (here !== 'available' && localStorage.getItem(KEY) !== '1') { release(); online = true; phase = 'ask'; return }
    phase = 'on'; status = 'Listening'; secs = spoke = 0; loud = ctx?.state !== 'running'; hear(me, here === 'available'); tick = setInterval(watch, 1000)
  }
  function hear(me: number, here: boolean, quick = 0) {
    const at = performance.now(); rec = new R(); rec.continuous = rec.interimResults = true; rec.lang = lang; if (here) rec.processLocally = true
    rec.onspeechstart = () => (spoke ||= Date.now())
    rec.onresult = (e: any) => { let d = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript.trim(); if (!t) continue; spoke = 0; hint = ''; if (e.results[i].isFinal) add(t); else d += t + ' ' } draft = d.trim() }
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted' || me !== run) return // onend begins again
      if (e.error === 'language-not-supported' && here) { broken = true; void begin(); return }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') fail('This browser does not allow speech recognition here', 'Check its microphone permission, or try Chrome.'); else if (e.error === 'language-not-supported') fail(`Your browser does not recognise ${names.of(lang)}`, 'Try another language or browser.'); else fail('Speech could not be recognised', 'The browser’s speech service did not answer. Check your connection, then try again.')
    }
    rec.onend = () => { if (me !== run) return; add(draft); quick = performance.now() - at < 1000 ? quick + 1 : 0; if (quick > 3) fail('Speech recognition keeps stopping', 'Close other tabs that listen, then try again.'); else hear(me, here, quick) } // browsers stop after a silence
    try { rec.start(stream!.getAudioTracks()[0]) } catch { fail('Speech could not be recognised', 'Try again, or use another browser.') } // the microphone the bars show; older browsers use their own choice
  }
  /** Says why nothing appears, which the recogniser does not. */
  function watch() {
    secs++; const name = mics.find(m => m.deviceId === stream?.getAudioTracks()[0]?.getSettings().deviceId)?.label
    if (!loud && secs >= 4) hint = `No sound comes from ${name ? `“${name}”` : 'the microphone'}. Is it muted?`; else if (spoke && Date.now() - spoke > 8000) hint = online || !rec?.processLocally ? 'The browser’s speech service hears you but sends no words back. Another browser may work.' : `No words made out. Are you speaking ${names.of(lang)}?`; else if (loud && hint.startsWith('No sound')) hint = ''
  }
  function meter(s: MediaStream) {
    ctx = new AudioContext(); const a = ctx.createAnalyser(); a.fftSize = 64; ctx.createMediaStreamSource(s).connect(a); const d = new Uint8Array(a.frequencyBinCount)
    const draw = () => { a.getByteFrequencyData(d); if (Math.max(...d) > 10) loud = true; level = level.map((_, i) => Math.max(0.1, d[i + 1] / 255)); raf = requestAnimationFrame(draw) }; draw()
  }
  function agree() { localStorage.setItem(KEY, online ? '1' : localStorage.getItem(KEY) ?? 'local'); void begin() }
  const keep = (k: string, v: string) => { localStorage.setItem(k, v); void begin() }
  onMount(() => { void local().then(s => { if (over) return; online = !on(s); const said = localStorage.getItem(KEY); if (said === '1' || (said && !online)) void begin(); else phase = 'ask' }); return close })
</script>
<svelte:window onkeydowncapture={e => { if (e.key === 'Escape') { e.preventDefault(); stop() } }} />
<div class="float v chrome" role="region" aria-label="Voice">{#if phase === 'ask'}<div class="grow"><b class="b">Speak ideas onto the board</b><p class="small">{online ? `${broken ? 'This device could not be set up to recognise speech. ' : ''}Your browser may send what you say to its maker’s service to recognise it. Mirro receives only the finished notes.` : `Your words are recognised on this device and become notes. The first time, your browser downloads what it needs for ${names.of(lang)}.`}</p></div><button class="btn" onclick={close}>Cancel</button><button class="btn primary" onclick={agree}>Start</button>
  {:else}<button class="sp" aria-label="Stop" title="Stop (Esc)" onclick={stop}><Icon name="stop" size={22} /></button><span class="lv" aria-hidden="true">{#each level as l}<i style="height:{Math.round(l * 30)}px"></i>{/each}</span><div class="grow"><b class="b" role="status">{status}</b>{#if phase === 'on'}<p class="small dim">{#if draft}<span class="d">{draft}</span>{:else if hint}<span class="h" role="alert">{hint}</span>{:else}Pause between ideas to start a new note{/if}</p>{/if}
    {#if phase === 'on' && (mics.length > 1 || langs.length > 1)}<div class="pick">{#if mics.length > 1}<select aria-label="Microphone" value={mics.some(m => m.deviceId === mic) ? mic : mics[0].deviceId} onchange={e => keep('mirro_mic', (mic = e.currentTarget.value))}>{#each mics as m, i (m.deviceId)}<option value={m.deviceId}>{m.label || `Microphone ${i + 1}`}</option>{/each}</select>{/if}{#if langs.length > 1}<select aria-label="Language" value={lang} onchange={e => keep('mirro_lang', (lang = e.currentTarget.value))}>{#each langs as l (l)}<option value={l}>{names.of(l)}</option>{/each}</select>{/if}</div>{/if}</div>{#if phase === 'on'}<span class="small dim">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>{/if}{/if}</div>
<style>.v{position:absolute;left:50%;bottom:74px;transform:translateX(-50%);display:flex;align-items:center;gap:16px;padding:14px 18px;z-index:6;width:min(540px,calc(100vw - 24px))}.grow{min-width:0}.sp{width:42px;height:42px;border-radius:50%;background:var(--bad);color:var(--on);display:grid;place-items:center;flex:none}.lv{display:flex;align-items:center;gap:2px;height:32px}.lv i{width:3px;border-radius:2px;background:var(--cobalt)}.d{background:var(--canary-soft);border:1px dashed var(--canary-ink);color:var(--ink);padding:2px 7px;border-radius:2px;display:inline-block;margin-top:3px}.h{color:var(--bad)}.pick{display:flex;gap:6px;margin-top:6px}.pick select{min-width:0;max-width:200px;height:28px;padding:0 6px;font-size:12.5px;border:1px solid var(--edge);border-radius:6px;background:var(--surface);color:var(--ink)}@media(max-width:639px){.lv{display:none}.v{flex-wrap:wrap}.pick select{height:40px}}</style>
