<script lang="ts">
  import { COLOUR_WORDS, SHAPES, STROKES } from '@mirro/contracts'
  import { DRAWS, FORMS, type Board, type Tool } from '../canvas/board.svelte.ts'
  import { STAMPS } from '../canvas/glyphs.ts'
  import Glyph from '../ui/Glyph.svelte'
  import Icon from '../ui/Icon.svelte'
  import { NOTES, TOOL_WORDS } from './tools.ts'
  // what the tool in hand can do, beside the toolbar
  let { b, style = '' }: { b: Board; style?: string } = $props()
  let h = $state(270), over = $state<[number, number] | null>(null), link = $state(''), wrong = $state(false); const size = $derived(over ?? b.kit.grid), most = 6
  const grab = (n: HTMLElement) => n.focus({ preventScroll: true })
  function resize(e: KeyboardEvent) { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; if (!d) return; e.preventDefault(); const [c, r] = b.kit.grid.map((n, i) => Math.min(most, Math.max(1, n + d[i]))); b.kit.grid = [c, r]; (e.currentTarget as HTMLElement).querySelectorAll('button')[(r - 1) * most + c - 1].focus() }
  const add = (e: Event) => { e.preventDefault(); wrong = !b.embed(link) }
  const m = $derived(b.mode), P = $derived(b.colours), pen = $derived(m === 'marker' ? 'marker' : 'pen')
</script>
{#snippet tools(list: Tool[])}{#each list as t}{@const [name, key] = TOOL_WORDS[t]}<button class="ib" aria-pressed={m === t} aria-label={name} title={key ? `${name} (${key})` : name} onclick={() => b.pick(t)}><Glyph name={t} /></button>{/each}{/snippet}
{#if m === 'stamp' || (b.s.canEdit && (DRAWS.includes(m) || FORMS.includes(m) || m === 'sticky' || m === 'connector' || m === 'table' || m === 'embed'))}
<div class="tray float chrome" style="{style};--h:{h}px" bind:offsetHeight={h} role="toolbar" aria-label="Options">
  {#if DRAWS.includes(m)}{#each DRAWS as t}<button class="ib seg" aria-pressed={m === t} onclick={() => b.pick(t)}><Glyph name={t} size={17} />{TOOL_WORDS[t][0]}</button>{/each}<hr />{#each STROKES as c}<button class="sw3" aria-pressed={b.kit[pen] === c} aria-label={COLOUR_WORDS[c]} title={COLOUR_WORDS[c]} onclick={() => (b.kit[pen] = c)}><i style="background:{P[c]};opacity:{pen === 'marker' ? 0.55 : 1}"></i></button>{/each}<hr />
      {#each [[1, 'Thin'], [2, 'Medium'], [3, 'Thick']] as const as [w, n]}<button class="ib" aria-pressed={b.kit.width === w} aria-label={n} title={n} onclick={() => (b.kit.width = w)}><i class="wd" style="height:{pen === 'marker' ? w * 5 : w * 2.5}px;opacity:{pen === 'marker' ? 0.5 : 1}"></i></button>{/each}<p>Hold still at the end for a clean shape</p>
  {:else if FORMS.includes(m)}{@render tools(['rect', 'ellipse', ...SHAPES])}
  {:else if m === 'sticky'}{#each NOTES as c}<button class="sw3 sq" aria-pressed={b.fill === c} aria-label={COLOUR_WORDS[c]} title={COLOUR_WORDS[c]} onclick={() => b.setFill(c)}><i style="background:{P[c]}"></i></button>{/each}
  {:else if m === 'connector'}{#each [['elbow', 'Elbow'], ['curve', 'Curved'], ['straight', 'Straight']] as const as [r, n]}<button class="ib" aria-pressed={b.kit.route === r} aria-label={n} title={n} onclick={() => (b.kit.route = r)}><Icon name={r} /></button>{/each}
  {:else if m === 'table'}<!-- svelte-ignore a11y_interactive_supports_focus --><div class="grid" role="group" aria-label="Size of the table. Arrows change it." onpointerleave={() => (over = null)} onkeydown={resize}>{#each Array(most * most) as _, i}{@const c = (i % most) + 1}{@const r = Math.floor(i / most) + 1}<button class:on={c <= size[0] && r <= size[1]} tabindex={c === Math.min(most, b.kit.grid[0]) && r === Math.min(most, b.kit.grid[1]) ? 0 : -1} aria-label="{c} by {r}" onpointerenter={() => (over = [c, r])} onclick={() => b.table(c, r)}></button>{/each}</div><p><b>{size[0]} × {size[1]}</b> Choose a size, or draw it on the board. You can also paste cells from a spreadsheet.</p>
  {:else if m === 'embed'}<form class="page" onsubmit={add}><input class="in" class:wrong use:grab placeholder="Paste a link" aria-label="Address of the page" bind:value={link} oninput={() => (wrong = false)} onkeydown={e => { if (e.key === 'Escape') { e.stopPropagation(); b.pick('select') } }} /><button class="btn primary">Add</button></form>{#if wrong}<p class="no" role="alert">Use a web address, such as youtube.com/watch…</p>{/if}<p>YouTube, Figma, Google Docs, Loom, Spotify and most other pages. A page that refuses to be shown here stays a card with its link.</p>
  {:else if m === 'stamp'}{#each STAMPS as e}<button class="ib em" aria-pressed={b.kit.stamp === e} aria-label="Stamp {e}" onclick={() => (b.kit.stamp = e)}>{e}</button>{/each}<p>{b.s.canEdit ? 'Click to stamp. Everyone sees it pop.' : 'Click to react. Everyone sees it pop.'}</p>{/if}
</div>{/if}
<style>
  .grid{grid-column:1/-1;display:grid;grid-template-columns:repeat(6,auto);gap:3px}.grid button{width:25px;height:25px;border-radius:4px;box-shadow:inset 0 0 0 1.5px var(--edge)}.grid .on{background:var(--cobalt-soft);box-shadow:inset 0 0 0 1.5px var(--cobalt)}.page{grid-column:1/-1;display:flex;gap:6px;padding:2px}.page .in{width:230px}p b{color:var(--ink)}.no{color:var(--bad)}
  .tray{position:absolute;z-index:4;display:grid;grid-template-columns:repeat(4,auto);gap:3px;padding:6px;justify-items:center;animation:in .14s ease-out}hr{grid-column:1/-1;width:100%;border:0;border-top:1px solid var(--line);margin:3px 0}p{grid-column:1/-1;width:0;min-width:100%;padding:3px 4px 2px;font-size:11.5px;line-height:1.35;color:var(--slate)}
  .seg{grid-column:span 2;width:100%;grid-auto-flow:column;justify-content:center;gap:6px;padding:0 9px;font-size:12.5px;font-weight:500}.seg+.seg{margin:0}
  .sw3{width:32px;height:32px;display:grid;place-items:center;border-radius:6px}.sw3:hover{background:var(--paper)}.sw3 i{width:19px;height:19px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(128,128,140,.45)}.sq i{border-radius:3px;width:21px;height:21px}.sw3[aria-pressed=true] i{outline:2px solid var(--cobalt);outline-offset:2px}.wd{width:18px;border-radius:9px;background:currentColor}.em{font-size:20px;line-height:1}
  @keyframes in{from{opacity:0;transform:translateX(-6px)}}@media(pointer:coarse){.sw3{width:44px;height:44px}.grid button{width:40px;height:40px}}@media(max-width:639px){.tray{left:50%!important;top:auto!important;bottom:calc(78px + env(safe-area-inset-bottom));translate:-50% 0;grid-template-columns:repeat(7,auto);animation:none}.seg+.seg{grid-column:span 4}.seg{grid-column:span 3}}
</style>
