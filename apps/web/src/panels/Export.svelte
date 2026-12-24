<script lang="ts">
  import { boundsOf, extent, inside, overlaps, toSvg, type Box } from '@mirro/board'
  import type { BoardObject } from '@mirro/contracts'
  import { toasts } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import { measure } from '../canvas/stage.ts'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { dressed, embed, png } from '../lib/picture.ts'
  let { b, title, onclose }: { b: Board; title: string; onclose: () => void } = $props()
  // svelte-ignore state_referenced_locally
  const frame = b.picked().find(o => o.type === 'frame')
  let format = $state<'PNG' | 'SVG' | 'PDF'>('PNG'), area = $state<'all' | 'frame' | 'view'>(frame ? 'frame' : 'all'), scale = $state(2), white = $state(true), busy = $state(false)
  // svelte-ignore state_referenced_locally
  let pics = $state.raw(new Map<string, string>()); const all = b.objects(), came = embed(all, b.s.id).then(m => { pics = m })
  const part = $derived.by((): { list: BoardObject[]; box?: Box } => { if (area === 'all') return { list: all }; const box = area === 'frame' ? { x: frame!.x - 24, y: frame!.y - 48, w: frame!.w + 48, h: frame!.h + 72 } : b.stage.view(); return { box, list: all.filter(o => (area === 'frame' ? o.id === frame!.id || o.frame === frame!.id || inside(extent(o, b.stage.get), frame!) : overlaps(extent(o, b.stage.get), box))) } })
  const make = (k: number, bg = white) => toSvg(part.list, { box: part.box, background: bg, measure, scale: k, all, look: b.s.look, image: src => pics.get(src) }), svg = $derived(make(1)), size = $derived.by(() => { const m = /<svg[^>]*?width="([\d.]+)"[^>]*?height="([\d.]+)"/.exec(svg); return m ? [+m[1], +m[2]] : [0, 0] }), most = $derived(Math.min(1, 16000 / (Math.max(...size, 1) * scale), Math.sqrt(2e8 / (size[0] * size[1] * scale * scale || 1))))
  function save(x: Blob, ext: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(x); a.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Board'}, ${new Date().toLocaleDateString('en-CA')}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000) }
  async function go() {
    busy = true; await came
    try {
      if (format === 'SVG') save(new Blob([await dressed(svg)], { type: 'image/svg+xml' }), 'svg')
      else if (format === 'PNG') { const k = scale * most; save(await png(make(k), size[0] * k, size[1] * k), 'png')
      } else { const { pdf } = await import('../lib/pdf.ts'); save(await pdf(svg, size[0], size[1]), 'pdf') }
      onclose(); toasts.show(`Exported as ${format}`)
    } catch (e) { toasts.fail(e) }
    busy = false
  }
</script>
<Dialog title="Export" {onclose} wide={760}><div class="g"><div class="pv" class:clear={!white}>{#if part.list.length}<img src="data:image/svg+xml,{encodeURIComponent(svg)}" alt="Preview" />{:else}<p class="dim">There is nothing here to export.</p>{/if}<span class="small dim">{format === 'PNG' ? `${Math.round(size[0] * scale * most).toLocaleString('en-GB')} x ${Math.round(size[1] * scale * most).toLocaleString('en-GB')} px` : 'Sharp at any size'}</span></div>
  <div><span class="label">Format</span><div class="row" role="radiogroup" aria-label="Format">{#each ['PNG', 'SVG', 'PDF'] as const as f}<button class="btn f" role="radio" aria-checked={format === f} onclick={() => (format = f)}>{f}</button>{/each}</div>
    <fieldset><legend class="label">Area</legend>{#each [['all', 'Whole board'], ['frame', 'Selected frame'], ['view', 'Current view']] as const as [k, t]}<label class="row" class:no={k === 'frame' && !frame}><input type="radio" name="area" value={k} bind:group={area} disabled={k === 'frame' && !frame} />{t}</label>{/each}</fieldset>
    {#if format === 'PNG'}<span class="label">Size</span><div class="row" role="radiogroup" aria-label="Size">{#each [1, 2, 4] as n}<button class="chip" role="radio" aria-checked={scale === n} onclick={() => (scale = n)}>{n}x</button>{/each}</div>{/if}
    <label class="row bg"><input type="checkbox" role="switch" class="sw" bind:checked={white} />Background</label><button class="btn primary wide" data-focus disabled={busy || !part.list.length} onclick={go}><Icon name="download" size={16} />{busy ? 'Preparing' : `Export ${format}`}</button></div></div></Dialog>
<style>.g{display:grid;grid-template-columns:1fr 220px;gap:24px}.pv{background:var(--paper);border-radius:8px;display:grid;place-items:center;grid-template-rows:1fr auto;padding:16px;gap:10px;min-height:320px;min-width:0}.pv img{max-width:100%;max-height:360px;box-shadow:0 0 0 1px var(--line)}.clear img{background:repeating-conic-gradient(var(--mist) 0 25%,var(--surface) 0 50%) 0 0/16px 16px}.f{flex:1}.f[aria-checked=true]{border-color:var(--cobalt);box-shadow:0 0 0 1px var(--cobalt)}fieldset{border:0;padding:0;margin:18px 0;display:grid;gap:7px}input[type=radio]{accent-color:var(--cobalt);width:16px;height:16px}.no{opacity:.45}.bg{margin:18px 0}@media(max-width:680px){.g{grid-template-columns:1fr}.pv{min-height:200px}}</style>
