<script lang="ts">
  import { RIM, STRIP, cardOf, overlaps, siteOf, turnOf } from '@mirro/board'
  import type { Board } from '../canvas/board.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  // pages from elsewhere, over their cards. ponytail: they lie above everything drawn on the board; the canvas cannot be split around them
  let { b }: { b: Board } = $props()
  const quiet = $derived(b.mode === 'select' || b.mode === 'hand' || b.slide !== null)
  // always in the same order: a frame that moves in the document loads again
  const list = $derived.by(() => { void [b.rev, b.view, b.moved]; const f = b.slide === null ? null : b.slides()[b.slide], near = b.stage.within(b.stage.view()).filter(o => o.type === 'embed').map(o => o.id); return [...new Set([...b.live, ...near])].sort().flatMap(i => { const o = b.stage.get(i); return o?.type === 'embed' && (!f || overlaps(o, f)) ? [o] : [] }) })
  $effect(() => { for (const o of list) if (o.w * b.view.z > 110) void b.allows(o.style!.link!) })
</script>
<div class="es">{#each list as o (o.id)}{@const site = siteOf(o.style!.link!, location.origin)}{@const v = b.view}{@const open = b.live.includes(o.id) && site.src}{@const can = b.shows(o.style!.link!)}{@const name = cardOf(o).title}
  <div class="e" style="width:{o.w}px;height:{o.h}px;padding:{STRIP}px {RIM}px {RIM}px;transform:translate({(o.x - v.x) * v.z}px,{(o.y - v.y) * v.z}px) scale({v.z}) translate({o.w / 2}px,{o.h / 2}px) rotate({turnOf(o)}deg) translate({-o.w / 2}px,{-o.h / 2}px)">
    {#if open}<!-- it can run its own scripts, and never reach this page: another origin, in a sandbox --><iframe title={name} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation" allow="fullscreen; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" src={open} class:on={b.using === o.id && !b.dragging}></iframe>
    {:else if v.z * o.w > 110 && o.h > 110}<button class:quiet={!quiet} aria-label={can ? `Open ${name} here` : `Open ${name} in a new tab`} title={can ? 'Open here' : 'Open in a new tab'} onpointerdown={e => e.stopPropagation()} onclick={() => b.use(o.id)}><Icon name={can ? 'start' : 'out'} size={24} /></button>{#if !can && b.refused.has(o.style!.link!) && o.h > 190}<p>{site.name} does not allow other sites to show its pages. It opens in a new tab.</p>{/if}{/if}
  </div>{/each}</div>
<style>p{position:absolute;left:24px;right:24px;top:calc(50% + 74px);text-align:center;font-size:12.5px;line-height:1.4;color:var(--slate)}.es{position:absolute;inset:0;overflow:hidden;pointer-events:none}.e{position:absolute;left:0;top:0;transform-origin:0 0;box-sizing:border-box;display:grid;place-items:center}iframe{width:100%;height:100%;border:0;border-radius:4px;background:#fff;pointer-events:none}.on{pointer-events:auto}button{pointer-events:auto;width:56px;height:56px;margin-top:-20px;border-radius:50%;display:grid;place-items:center;background:var(--cobalt);color:var(--on);box-shadow:var(--float);transition:scale .12s}button:hover{scale:1.08}button:active{scale:.94}.quiet{pointer-events:none}</style>
