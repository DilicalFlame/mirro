<script lang="ts">
  import { onMount } from 'svelte'
  import { plural, toasts } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  let { b, onclose }: { b: Board; onclose: () => void } = $props()
  let agreed = $state(localStorage.getItem('mirro_voice') === '1'), draft = $state(''), secs = $state(0), n = $state(0), level = $state<number[]>(Array(18).fill(0.1)), on = false, rec: any, stream: MediaStream | null = null, ctx: AudioContext | null = null, t: any, raf = 0
  function listen() {
    localStorage.setItem('mirro_voice', '1'); agreed = on = true; const R = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition; rec = new R(); rec.continuous = rec.interimResults = true; rec.lang = navigator.language
    rec.onresult = (e: any) => { let d = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const s = e.results[i][0].transcript.trim(); if (e.results[i].isFinal) { if (s) b.spoken(s[0].toUpperCase() + s.slice(1), !n++) } else d += s + ' ' } draft = d.trim() }
    rec.onerror = (e: any) => { if (e.error === 'no-speech' || e.error === 'aborted') return; toasts.show(e.error === 'not-allowed' ? 'The microphone is blocked for this site' : 'Speech could not be recognised', { detail: e.error === 'not-allowed' ? 'Allow it in the browser’s address bar, then try again.' : 'Check your connection, then try again.', tone: 'bad' }); stop() }
    rec.onend = () => { if (on) try { rec.start() } catch { stop() } } // browsers stop after a silence
    rec.start(); t = setInterval(() => secs++, 1000)
    navigator.mediaDevices?.getUserMedia({ audio: true }).then(s => { if (!on) return s.getTracks().forEach(x => x.stop()); stream = s; ctx = new AudioContext(); const a = ctx.createAnalyser(); a.fftSize = 64; ctx.createMediaStreamSource(s).connect(a); const d = new Uint8Array(a.frequencyBinCount), draw = () => { a.getByteFrequencyData(d); level = level.map((_, i) => Math.max(0.1, d[i + 1] / 255)); raf = requestAnimationFrame(draw) }; draw() }).catch(() => {})
  }
  function stop() { on = false; clearInterval(t); cancelAnimationFrame(raf); rec?.stop(); stream?.getTracks().forEach(x => x.stop()); void ctx?.close().catch(() => {}); stream = ctx = null; if (n) toasts.show(`Added ${plural(n, 'note')}`); onclose() }
  onMount(() => { if (agreed) listen(); return () => { if (on) stop() } })
</script>
<svelte:window onkeydowncapture={e => { if (e.key === 'Escape') { e.preventDefault(); stop() } }} />
<div class="float v chrome" role="region" aria-label="Voice">{#if !agreed}<div class="grow"><b class="b">Speak ideas onto the board</b><p class="small">Your browser may send what you say to its maker’s service to recognise it. Mirro receives only the finished notes.</p></div><button class="btn" onclick={onclose}>Cancel</button><button class="btn primary" onclick={listen}>Start</button>
  {:else}<button class="sp" aria-label="Stop" onclick={stop}><Icon name="stop" size={22} /></button><span class="lv" aria-hidden="true">{#each level as l}<i style="height:{Math.round(l * 30)}px"></i>{/each}</span><div class="grow"><b class="b">Listening</b><p class="small dim">{draft ? '' : 'Pause between ideas to start a new note'}{#if draft}<span class="d">{draft}</span>{/if}</p></div><span class="small dim">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>{/if}</div>
<style>.v{position:absolute;left:50%;bottom:74px;transform:translateX(-50%);display:flex;align-items:center;gap:16px;padding:14px 18px;z-index:6;width:min(520px,calc(100vw - 24px))}.sp{width:42px;height:42px;border-radius:50%;background:var(--bad);color:var(--on);display:grid;place-items:center;flex:none}.lv{display:flex;align-items:center;gap:2px;height:32px}.lv i{width:3px;border-radius:2px;background:var(--cobalt)}.d{background:var(--canary-soft);border:1px dashed var(--canary-ink);color:var(--ink);padding:2px 7px;border-radius:2px;display:inline-block;margin-top:3px}@media(max-width:639px){.lv{display:none}.v{flex-wrap:wrap}}</style>
