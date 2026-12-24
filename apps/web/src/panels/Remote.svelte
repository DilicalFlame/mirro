<script lang="ts">
  import { address } from '@mirro/board'
  import type { Remote } from '../canvas/remote.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  // the screen of a page that runs on our server. A text field lies over it, unseen: it takes the pointer, every key, what is pasted, and what a phone's keyboard writes
  let { r, name, on, quiet, leave, close, keep }: { r: Remote; name: string; /** it has the pointer */ on: boolean; quiet: boolean; leave: () => void; close: () => void; keep?: (c: HTMLCanvasElement) => void } = $props()
  let field = $state<HTMLTextAreaElement>(), url = $state(''), typing = $state(false), held = 0, moved: MouseEvent | null = null, finger: { x: number; y: number } | null = null
  const st = $derived(r.state), drives = $derived(!!st?.drives), stop = (e: Event) => e.stopPropagation()
  $effect(() => { if (!typing) url = st?.url ?? '' })
  $effect(() => { if (on && !typing) field?.focus({ preventScroll: true }) })
  const mods = (e: MouseEvent | KeyboardEvent) => (e.altKey ? 1 : 0) | (e.ctrlKey || e.metaKey ? 2 : 0) | (e.shiftKey ? 8 : 0)
  const part = (n: number, of: number) => Math.min(1, Math.max(0, n / of)), at = (e: MouseEvent) => ({ x: part(e.offsetX, field!.clientWidth), y: part(e.offsetY, field!.clientHeight) }) // the card may be turned or zoomed: these are its own measures
  function mouse(e: MouseEvent, k: 'move' | 'down' | 'up') {
    e.stopPropagation(); if (e.button > 2) return; if (k !== 'move') { held = e.buttons & 7; if (k === 'down' && e.button) e.preventDefault() }
    if (k === 'move') { if (!moved) requestAnimationFrame(() => { const m = moved; moved = null; if (m && field) r.send({ t: 'mouse', k, ...at(m), b: held & 1 || !held ? 0 : held & 2 ? 2 : 1, held, n: 0, m: mods(m) }) }); moved = e; return }
    moved = null; r.send({ t: 'mouse', k, ...at(e), b: e.button, held, n: Math.min(3, e.detail || 1), m: mods(e) })
  }
  function roll(e: WheelEvent) { e.preventDefault(); e.stopPropagation(); const by = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 600 : 1, far = (n: number) => Math.max(-5000, Math.min(5000, n * by)); r.send({ t: 'wheel', ...at(e), dx: far(e.deltaX), dy: far(e.deltaY), m: mods(e) & ~2 }) }
  const wheel = (el: HTMLElement) => { el.addEventListener('wheel', roll, { passive: false }); return { destroy: () => el.removeEventListener('wheel', roll) } }
  function touch(e: PointerEvent) { e.stopPropagation(); if (e.type === 'pointerdown') { field!.setPointerCapture(e.pointerId); finger = e.pointerType === 'touch' ? { x: e.offsetX, y: e.offsetY } : null } else if (finger) { const far = (a: number, b: number) => (a - b) * 1.6; r.send({ t: 'wheel', ...at(e), dx: far(finger.x, e.offsetX), dy: far(finger.y, e.offsetY), m: 0 }); finger = { x: e.offsetX, y: e.offsetY } } }
  function key(e: KeyboardEvent, k: 'down' | 'up') {
    e.stopPropagation(); const cmd = e.ctrlKey || e.metaKey, low = e.key.toLowerCase(), gr = e.getModifierState('AltGraph')
    if (e.shiftKey && e.key === 'Escape') { e.preventDefault(); if (k === 'down') leave(); return }
    if (e.isComposing || /^(Process|Unidentified|Dead)$/.test(e.key) || (cmd && !gr && 'vltwnr'.includes(low) && low !== 'r')) return // the field itself, or this browser, deals with these
    e.preventDefault(); if (gr && e.key.length === 1) { if (k === 'down') r.send({ t: 'text', text: e.key }); return }
    if (k === 'down') {
      if (e.key === 'F5' || (cmd && low === 'r')) return r.send({ t: 'step', by: 0 }); if (e.altKey && /^Arrow(Left|Right)$/.test(e.key)) return r.send({ t: 'step', by: e.key === 'ArrowLeft' ? -1 : 1 })
      if (cmd && (low === 'c' || low === 'x')) r.send({ t: 'copy' })
    }
    const text = cmd ? undefined : e.key === 'Enter' ? '\r' : e.key.length === 1 ? e.key : undefined; r.send({ t: 'key', k, key: e.key, code: e.code, vk: Math.min(255, e.keyCode), ...(text ? { text } : {}), m: mods(e) })
  }
  const write = (e: Event) => { if (!(e as InputEvent).isComposing && field!.value) { r.send({ t: 'text', text: field!.value }); field!.value = '' } }
  const paste = (e: ClipboardEvent) => { e.preventDefault(); e.stopPropagation(); const text = e.clipboardData?.getData('text/plain'); if (text) r.send({ t: 'text', text: text.slice(0, 20_000) }) }
  function go(e: Event) { e.preventDefault(); const t = url.trim(); if (!t) return; r.send({ t: 'go', url: address(t) ?? 'https://duckduckgo.com/?q=' + encodeURIComponent(t.slice(0, 500)) }); typing = false; field?.focus({ preventScroll: true }) }
</script>
<canvas bind:this={r.screen} aria-hidden="true"></canvas>
{#if drives}<textarea bind:this={field} use:wheel class:on readonly={r.away} aria-label="{name}, a page everyone here can use. Shift and Escape leave it." autocomplete="off" autocapitalize="off" spellcheck="false" onpointerdown={touch} onpointermove={touch} onpointerup={() => (finger = null)} onpointercancel={() => (finger = null)} onmousedown={e => mouse(e, 'down')} onmouseup={e => mouse(e, 'up')} onmousemove={e => mouse(e, 'move')} onclick={stop} ondblclick={stop} oncontextmenu={e => { e.preventDefault(); e.stopPropagation() }} onkeydown={e => key(e, 'down')} onkeyup={e => key(e, 'up')} oninput={write} oncompositionend={write} onpaste={paste}></textarea>{/if}
{#if !r.shown || r.away}<div class="wait" role="status">{r.away ? 'The line to the page broke. Trying again…' : 'Starting the page…'}</div>{/if}
<!-- svelte-ignore a11y_no_static_element_interactions --><div class="row bar" class:quiet onpointerdown={stop} onkeydown={stop}>
  {#if drives}<button class="ib" aria-label="Back" title="Back" disabled={!st?.back} onclick={() => r.send({ t: 'step', by: -1 })}><Icon name="back" size={16} /></button><button class="ib" aria-label="Forward" title="Forward" disabled={!st?.forward} onclick={() => r.send({ t: 'step', by: 1 })}><Icon name="next" size={16} /></button><button class="ib" class:busy={st?.busy} aria-label="Load again" title="Load again" onclick={() => r.send({ t: 'step', by: 0 })}><Icon name="reload" size={16} /></button>{/if}
  <form onsubmit={go}><input aria-label="Address of this page" readonly={!drives} spellcheck="false" autocomplete="off" bind:value={url} onfocus={e => { typing = drives; e.currentTarget.select() }} onblur={() => (typing = false)} onkeydown={e => { if (e.key === 'Escape') { typing = false; leave() } }} /></form>
  {#if st && st.people.length > 1}<span class="who" title={st.people.join(', ')}><Icon name="users" size={14} />{st.people.length}</span>{/if}
  {#if r.sounds}<button class="ib" aria-label="Sound" aria-pressed={r.loud} title={r.loud ? 'Turn the sound off for yourself' : 'Turn the sound on'} onclick={() => r.hear(!r.loud)}><Icon name={r.loud ? 'sound' : 'mute'} size={16} /></button>{/if}
  {#if keep}<button class="ib" aria-label="Keep this picture on the card" title="Keep this picture on the card" disabled={!r.shown} onclick={() => r.screen && keep(r.screen)}><Icon name="image" size={16} /></button>{/if}
  <button class="ib" aria-label="Leave this page" title="Leave" onclick={close}><Icon name="close" size={16} /></button>
</div>
<style>canvas,textarea,.wait{grid-area:1/1;width:100%;height:100%;min-height:0;box-sizing:border-box;border-radius:4px}canvas{background:var(--mist)}textarea{opacity:0;border:0;padding:0;resize:none;cursor:default;pointer-events:none;touch-action:none;z-index:1}.on{pointer-events:auto}.wait{display:grid;place-items:center;font-size:13px;color:var(--slate);background:color-mix(in srgb,var(--mist) 80%,transparent)}.bar{position:absolute;left:6px;right:6px;top:3px;height:28px;gap:2px;background:var(--surface);pointer-events:auto;border-radius:6px}.quiet{pointer-events:none}.bar .ib{width:26px;height:26px;flex:none}form{flex:1;min-width:0}input{width:100%;height:24px;box-sizing:border-box;border:0;border-radius:12px;padding:0 10px;background:var(--mist);color:var(--ink);font:inherit;font-size:12px;text-overflow:ellipsis}.who{display:flex;align-items:center;gap:3px;font-size:12px;color:var(--slate);padding:0 4px}.busy{animation:turn 1s linear infinite}@keyframes turn{to{rotate:360deg}}</style>
