<script lang="ts">
  import { overlaps, soundOf, turnOf } from '@mirro/board'
  import type { Board } from '../canvas/board.svelte.ts'
  // the buttons of voice notes, over the ones the canvas draws, so that keys and screen readers find them
  let { b }: { b: Board } = $props()
  const quiet = $derived(b.mode === 'select' || b.mode === 'hand' || b.slide !== null)
  const list = $derived.by(() => { void [b.rev, b.view, b.moved]; const f = b.slide === null ? null : b.slides()[b.slide]; return b.view.z < 0.3 ? [] : b.stage.within(b.stage.view()).filter(o => o.type === 'audio' && (!f || overlaps(o, f))) })
</script>
<div class="ss">{#each list as o (o.id)}{@const v = b.view}{@const s = soundOf(o)}{@const now = b.playing?.id === o.id ? b.playing : null}
  <div class="s" class:off={!quiet || b.dragging} style="width:{o.w}px;height:{o.h}px;transform:translate({(o.x - v.x) * v.z}px,{(o.y - v.y) * v.z}px) scale({v.z}) translate({o.w / 2}px,{o.h / 2}px) rotate({turnOf(o)}deg) translate({-o.w / 2}px,{-o.h / 2}px)">
    <button aria-label="{now?.on ? 'Pause' : 'Play'} {o.text || 'voice note'}, {s.time}" title={now?.on ? 'Pause' : 'Play'} style="left:{s.play.x - o.x - s.play.r}px;top:{s.play.y - o.y - s.play.r}px;width:{2 * s.play.r}px;height:{2 * s.play.r}px" onpointerdown={e => e.stopPropagation()} onclick={() => b.play(o.id)}></button>
    {#if now && s.room > 20}<input type="range" min="0" max="1" step="0.01" value={now.at} aria-label="Position" style="left:{s.from - o.x}px;width:{s.room}px" onpointerdown={e => e.stopPropagation()} oninput={e => b.seek(+e.currentTarget.value)} />{/if}
  </div>{/each}</div>
<style>.ss{position:absolute;inset:0;overflow:hidden;pointer-events:none}.s{position:absolute;left:0;top:0;transform-origin:0 0}button{position:absolute;border-radius:50%;background:none;pointer-events:auto;cursor:pointer}input{position:absolute;top:6px;height:calc(100% - 28px);margin:0;opacity:0;pointer-events:auto;cursor:pointer}input:focus-visible{opacity:.5}.off *{pointer-events:none}</style>
