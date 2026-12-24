<script lang="ts">
  import { COLOUR_WORDS, SHAPES, STROKES } from '@mirro/contracts'
  import { DRAWS, FORMS, type Board, type Tool } from '../canvas/board.svelte.ts'
  import { STAMPS } from '../canvas/glyphs.ts'
  import Glyph from '../ui/Glyph.svelte'
  import Icon from '../ui/Icon.svelte'
  import { NOTES, TOOL_WORDS } from './tools.ts'
  // what the tool in hand can do, beside the toolbar
  let { b, style = '' }: { b: Board; style?: string } = $props()
  const m = $derived(b.mode), P = $derived(b.colours), pen = $derived(m === 'marker' ? 'marker' : 'pen')
</script>
{#snippet tools(list: Tool[])}{#each list as t}{@const [name, key] = TOOL_WORDS[t]}<button class="ib" aria-pressed={m === t} aria-label={name} title={key ? `${name} (${key})` : name} onclick={() => b.pick(t)}><Glyph name={t} /></button>{/each}{/snippet}
{#if m === 'stamp' || (b.s.canEdit && (DRAWS.includes(m) || FORMS.includes(m) || m === 'sticky' || m === 'connector'))}
<div class="tray float chrome" {style} role="toolbar" aria-label="Options">
  {#if DRAWS.includes(m)}{#each DRAWS as t}<button class="ib seg" aria-pressed={m === t} onclick={() => b.pick(t)}><Glyph name={t} size={17} />{TOOL_WORDS[t][0]}</button>{/each}<hr />{#each STROKES as c}<button class="sw3" aria-pressed={b.kit[pen] === c} aria-label={COLOUR_WORDS[c]} title={COLOUR_WORDS[c]} onclick={() => (b.kit[pen] = c)}><i style="background:{P[c]};opacity:{pen === 'marker' ? 0.55 : 1}"></i></button>{/each}<hr />
      {#each [[1, 'Thin'], [2, 'Medium'], [3, 'Thick']] as const as [w, n]}<button class="ib" aria-pressed={b.kit.width === w} aria-label={n} title={n} onclick={() => (b.kit.width = w)}><i class="wd" style="height:{pen === 'marker' ? w * 5 : w * 2.5}px;opacity:{pen === 'marker' ? 0.5 : 1}"></i></button>{/each}<p>Hold still at the end for a clean shape</p>
  {:else if FORMS.includes(m)}{@render tools(['rect', 'ellipse', ...SHAPES])}
  {:else if m === 'sticky'}{#each NOTES as c}<button class="sw3 sq" aria-pressed={b.fill === c} aria-label={COLOUR_WORDS[c]} title={COLOUR_WORDS[c]} onclick={() => b.setFill(c)}><i style="background:{P[c]}"></i></button>{/each}
  {:else if m === 'connector'}{#each [['elbow', 'Elbow'], ['curve', 'Curved'], ['straight', 'Straight']] as const as [r, n]}<button class="ib" aria-pressed={b.kit.route === r} aria-label={n} title={n} onclick={() => (b.kit.route = r)}><Icon name={r} /></button>{/each}
  {:else if m === 'stamp'}{#each STAMPS as e}<button class="ib em" aria-pressed={b.kit.stamp === e} aria-label="Stamp {e}" onclick={() => (b.kit.stamp = e)}>{e}</button>{/each}<p>{b.s.canEdit ? 'Click to stamp. Everyone sees it pop.' : 'Click to react. Everyone sees it pop.'}</p>{/if}
</div>{/if}
<style>
  .tray{position:absolute;z-index:4;display:grid;grid-template-columns:repeat(4,auto);gap:3px;padding:6px;justify-items:center;animation:in .14s ease-out}hr{grid-column:1/-1;width:100%;border:0;border-top:1px solid var(--line);margin:3px 0}p{grid-column:1/-1;width:0;min-width:100%;padding:3px 4px 2px;font-size:11.5px;line-height:1.35;color:var(--slate)}
  .seg{grid-column:span 2;width:100%;grid-auto-flow:column;justify-content:center;gap:6px;padding:0 9px;font-size:12.5px;font-weight:500}.seg+.seg{margin:0}
  .sw3{width:32px;height:32px;display:grid;place-items:center;border-radius:6px}.sw3:hover{background:var(--paper)}.sw3 i{width:19px;height:19px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(128,128,140,.45)}.sq i{border-radius:3px;width:21px;height:21px}.sw3[aria-pressed=true] i{outline:2px solid var(--cobalt);outline-offset:2px}.wd{width:18px;border-radius:9px;background:currentColor}.em{font-size:20px;line-height:1}
  @keyframes in{from{opacity:0;transform:translateX(-6px)}}@media(pointer:coarse){.sw3{width:44px;height:44px}}@media(max-width:639px){.tray{left:50%!important;top:auto!important;bottom:calc(78px + env(safe-area-inset-bottom));translate:-50% 0;grid-template-columns:repeat(7,auto);animation:none}.seg+.seg{grid-column:span 4}.seg{grid-column:span 3}}
</style>
