<script lang="ts">
  import { leaning, type Pt } from '@mirro/board'
  import type { BoardObject } from '@mirro/contracts'
  import { plural } from '../lib/app.svelte.ts'
  import { VOTABLE, describe, type Board } from '../canvas/board.svelte.ts'
  import type { Session } from '../sync/session.svelte.ts'
  // on each thing that can win: your own votes while the round runs, everybody's when it is over
  let { b, s, can }: { b: Board; s: Session; can: boolean } = $props()
  const r = $derived(s.round!), left = $derived((void b.rev, s.left)), most = $derived(Math.max(1, ...Object.values(r.totals ?? {})))
  const list = $derived.by(() => { void b.rev; const v = b.view, e = 20 / v.z; return (r.open ? b.stage.within({ x: v.x - e, y: v.y - e, w: v.w / v.z + 2 * e, h: v.h / v.z + 2 * e }) : Object.keys(r.totals ?? {}).map(i => b.stage.get(i)).filter(o => o !== undefined)).filter(o => VOTABLE.includes(o.type) && o.w * v.z > 34).slice(0, 300) }) // ponytail: 300 at a time; zoom in to reach more
  const spot = (o: BoardObject): Pt => b.stage.toScreen(...leaning(o, [o.x, o.y + o.h]))
</script>
<div class="vs">{#each list as o (o.id)}{@const mine = s.mine[o.id] ?? 0}{@const name = describe(o, b)}
  {@const [x, y] = (void b.view, spot(o))}<div class="v" style="transform:translate({x + 6}px,{y - 14}px)">
    {#if r.totals}{@const n = r.totals[o.id]}<span class="t" class:win={n === most}><span class="sr">{name}: </span>{plural(n, 'vote')}</span>
    {:else if can}<button class:on={mine} disabled={!s.synced || (!mine && !left)} aria-label="Vote for {name}{mine ? `, you gave ${mine}` : ''}" title={left ? 'Add a vote' : 'All your votes are used'} onpointerdown={e => e.stopPropagation()} onclick={() => left && s.cast(o.id, mine + 1)}>{#if mine}{#if mine > 4}{mine}{:else}{#each Array(mine) as _}<i></i>{/each}{/if}{:else}+{/if}</button>{#if mine}<button class="less" disabled={!s.synced} aria-label="Take a vote back from {name}" title="Take a vote back" onpointerdown={e => e.stopPropagation()} onclick={() => s.cast(o.id, mine - 1)}>−</button>{/if}{/if}</div>{/each}</div>
<style>
  .vs{position:absolute;inset:0;pointer-events:none;overflow:hidden}.v{position:absolute;left:0;top:0;display:flex;gap:3px}button,.t{min-width:28px;height:28px;padding:0 8px;border-radius:14px;font:600 14px/1 'IBM Plex Sans';display:inline-flex;align-items:center;justify-content:center;gap:4px;box-shadow:var(--float),0 0 0 1px var(--edge)}button{pointer-events:auto;background:var(--surface);color:var(--slate);transition:scale .12s,background .12s}button:hover:not(:disabled){background:var(--cobalt-soft);color:var(--cobalt)}button:active{scale:.9}button:disabled{cursor:default}button:disabled:not(.on){opacity:.45}
  .on,.on:hover:not(:disabled){background:var(--cobalt);color:var(--on)}.on i{width:8px;height:8px;border-radius:50%;background:currentColor;animation:pop .22s ease-out}.t{background:var(--surface);color:var(--ink);font-size:12.5px}.win{background:var(--canary);color:#171A21;height:32px;font-size:13.5px}:root[data-tone=dark] .less{color:var(--ink)}@keyframes pop{from{scale:0}70%{scale:1.4}}@media(pointer:coarse){button{min-width:40px;height:40px;border-radius:20px}}
</style>
