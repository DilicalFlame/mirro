<script lang="ts">
  import { DRAWS, FORMS, type Board, type Tool } from '../canvas/board.svelte.ts'
  import Glyph from '../ui/Glyph.svelte'
  import Tray from './Tray.svelte'
  import { TOOL_WORDS } from './tools.ts'
  let { b, phone, talk, voice = $bindable() }: { b: Board; phone: boolean; talk: boolean; voice: boolean } = $props()
  const speech = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window, edit = $derived(b.s.canEdit)
  // look around, draw, build, talk. Pen and marker share a place, and so do the shapes: it shows the one used last
  const groups = $derived<Tool[][]>(
    !edit ? [['hand', 'zoom'], ['laser', 'stamp', ...(talk ? ['comment' as Tool] : [])]]
    : phone ? [['hand', b.kit.draw, 'eraser', 'sticky', b.kit.form, 'text', 'comment', ['laser', 'table', 'embed'].includes(b.mode) ? b.mode : 'stamp']]
    : [['select', 'hand'], [b.kit.draw, 'eraser'], ['sticky', b.kit.form, 'connector', 'text', 'frame', 'image', 'table', 'embed'], ['laser', 'stamp', 'comment', ...(speech ? ['voice' as Tool] : [])]])
  const held = (t: Tool) => (t === 'voice' ? voice : b.mode === t || (phone && t === 'hand' && b.mode === 'select')), many = (t: Tool) => edit && (DRAWS.includes(t) || FORMS.includes(t))
  const dye = (t: Tool) => (t === 'sticky' ? b.fill : t === 'pen' ? b.kit.pen : t === 'marker' ? b.kit.marker : null)
  function pick(t: Tool, keep = false) {
    if (t === 'voice') { if (!keep) voice = !voice } else if (t === 'image') { if (!keep) b.pickFile() }
    else b.pick(phone && edit && t === 'hand' ? 'select' : t, keep) // on a phone, one tool both moves the view and taps things
  }
  // the options open beside the tool they belong to
  let bar = $state<HTMLElement>(), tall = $state(0), at = $state('')
  $effect(() => { void [b.mode, groups, tall]; const n = bar?.querySelector<HTMLElement>('[aria-pressed=true]'); if (n && bar) at = `left:${bar.offsetLeft + bar.offsetWidth + 8}px;top:max(62px,min(${bar.offsetTop + n.offsetTop - 6}px,calc(100% - var(--h) - 80px)))` })
  function step(e: KeyboardEvent) {
    const d = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, number>)[e.key]; if (!d) return
    const l = [...bar!.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement); e.preventDefault(); l[(i + d + l.length) % l.length].focus()
  }
</script>
<svelte:window bind:innerHeight={tall} />
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="tools float chrome" bind:this={bar} role="toolbar" aria-label="Tools" aria-orientation={phone ? 'horizontal' : 'vertical'} onkeydown={step}>
  {#each groups as g, i (i)}<div class="g">{#each g as t, j (j)}{@const [name, k, how] = TOOL_WORDS[t]}{@const c = dye(t)}
    <button class="ib" class:more={many(t)} aria-pressed={held(t)} disabled={!b.s.ready} aria-label={name} onclick={() => pick(t)} ondblclick={() => pick(t, true)}><Glyph name={t} />{#if c}<i style="background:{b.colours[c]}"></i>{/if}<span class="tip" aria-hidden="true"><b>{name}</b>{#if k}<kbd>{k}</kbd>{/if}{#if how}<em>{how}</em>{/if}</span></button>{/each}</div>{/each}
</div>
{#if b.s.ready && at}<Tray {b} style={at} />{/if}
<style>
  /* it keeps to the space between the header and the zoom buttons */
  .tools{position:absolute;left:14px;top:62px;bottom:66px;height:fit-content;margin:auto 0;padding:5px;display:grid;z-index:4}.g{display:grid;gap:2px}.g+.g{border-top:1px solid var(--line);margin-top:5px;padding-top:5px}
  .ib{position:relative;border-radius:7px}.ib[aria-pressed=true]{background:var(--cobalt);color:var(--on)}.ib[aria-pressed=true] :global(svg){--surface:var(--cobalt)}.ib:active:not(:disabled) :global(svg){scale:.88}.ib :global(svg){transition:scale .1s}
  .ib i{position:absolute;left:50%;bottom:3px;width:14px;height:3px;margin-left:-7px;border-radius:2px;box-shadow:0 0 0 1px var(--surface)}
  .more::after{content:"";position:absolute;right:3px;bottom:3px;border:2.500px solid transparent;border-right-color:currentColor;border-bottom-color:currentColor;opacity:.55}
  .tip{position:absolute;left:calc(100% + 12px);top:50%;translate:0 -50%;display:grid;grid-template-columns:auto auto;align-items:center;gap:0 8px;width:max-content;max-width:210px;padding:6px 9px;border-radius:7px;background:var(--ink);color:var(--surface);font-size:12.5px;line-height:1.35;text-align:left;pointer-events:none;opacity:0;visibility:hidden;transition:opacity .1s}.tip b{font-weight:600}.tip em{grid-column:1/-1;font-style:normal;opacity:.8}.tip kbd{justify-self:end;background:none;border:0;padding:0;box-shadow:none;color:inherit;opacity:.7;font-size:11.5px}
  .ib:focus-visible .tip{opacity:1;visibility:visible}@media(hover:hover){.ib:hover .tip{opacity:1;visibility:visible;transition-delay:.35s}}.more[aria-pressed=true] .tip{display:none}
  @media(pointer:fine) and (min-width:640px){.ib{width:36px;height:36px}}
  @media(pointer:fine) and (min-width:640px) and (max-height:774px){.ib{width:32px;height:32px}.g{gap:1px}.g+.g{margin-top:4px;padding-top:4px}}
  /* a low window: two columns, so nothing has to scroll */
  @media(min-width:640px) and (max-height:692px),(min-width:640px) and (pointer:coarse) and (max-height:914px){.g{grid-template-columns:auto auto}}
  @media(pointer:coarse){.tools{bottom:80px}}
  @media(max-width:639px){.tools{left:50%;top:auto;bottom:calc(14px + env(safe-area-inset-bottom));margin:0;translate:-50% 0;width:max-content;max-width:calc(100vw - 12px)}.g{display:flex;gap:1px;flex:1 1 auto;min-width:0}.g+.g{border-top:0;border-left:1px solid var(--line);margin:0 0 0 4px;padding:0 0 0 4px}.tools{display:flex}.ib{flex:0 1 44px;min-width:0;height:44px}.tip{display:none}}
</style>
