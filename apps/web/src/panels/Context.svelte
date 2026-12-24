<script lang="ts">
  import { toSvg } from '@mirro/board'
  import { router, toasts } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import { measure } from '../canvas/stage.ts'
  import type { Session } from '../sync/session.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  let { b, s, talk }: { b: Board; s: Session; talk: boolean } = $props()
  const list = $derived(b.picked()), any = $derived(list.length > 0), edit = $derived(s.canEdit), shut = $derived(any && list.every(o => o.style?.locked)), at = b.menu!
  const mac = /Mac|iPhone|iPad/.test(navigator.platform), ctrl = mac ? '⌘' : 'Ctrl '
  // svelte-ignore state_referenced_locally
  const where = (() => { const r = document.querySelector('.cv')!.getBoundingClientRect(); return b.stage.toWorld(at.x - r.left, at.y - r.top) })()
  async function picture() {
    const { embed, png } = await import('../lib/picture.ts'), all = b.objects(), ids = new Set(b.sel), l = all.filter(o => ids.has(o.id) || (o.frame && ids.has(o.frame)))
    // the promise goes into the clipboard at once, because Safari only listens during the click
    const made = (async () => { const pics = await embed(l, s.id), svg = toSvg(l, { all, look: s.look, measure, scale: 2, image: x => pics.get(x) }), m = /<svg[^>]*?width="([\d.]+)"[^>]*?height="([\d.]+)"/.exec(svg)!; return png(svg, +m[1], +m[2]) })()
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': made })]); toasts.show('Picture copied', { ms: 2500 }) } catch { toasts.show('Your browser did not allow copying a picture', { detail: 'Use Export to save one instead.' }) }
  }
  const comment = () => { const o = list.length === 1 ? list[0] : null; b.comment = o ? { object_id: o.id, ...b.pinAt(o) } : { object_id: null, x: where[0], y: where[1] } }
</script>
{#snippet item(icon: string, text: string, key: string, run: () => unknown, close: () => void, off = false, bad = false)}<button role="menuitem" class:bad disabled={off} onclick={() => { close(); void run() }}><Icon name={icon} /><span class="grow">{text}</span>{#if key}<kbd>{key}</kbd>{/if}</button>{/snippet}
<Menu label={any ? 'Selection' : 'Board'} {at} onclose={() => (b.menu = null)}>{#snippet children(close)}
  {#if any}
    {@render item('copy', 'Copy', ctrl + 'C', () => b.copyNow(), close)}{#if edit}{@render item('duplicate', 'Duplicate', ctrl + 'D', () => b.duplicate(), close)}{/if}{@render item('image', 'Copy as a picture', '', picture, close)}
    {#if edit}<hr />{@render item('brush', 'Copy the style', ctrl + 'Alt C', () => b.copyStyle(), close)}{#if b.hasStyle}{@render item('brush', 'Paste the style', ctrl + 'Alt V', () => b.pasteStyle(), close)}{/if}
      {@render item('front', 'Bring to front', ']', () => b.stack(true), close)}{@render item('behind', 'Send to back', '[', () => b.stack(false), close)}{#if list.length > 1}{#if b.grouped}{@render item('group', 'Ungroup', ctrl + 'Shift G', () => b.ungroup(), close)}{:else}{@render item('group', 'Group', ctrl + 'G', () => b.group(), close)}{/if}{@render item('frame', 'Put in a frame', ctrl + 'Alt G', () => b.frameUp(), close)}{/if}{#if !shut && list.some(o => o.type !== 'connector' && o.type !== 'frame')}{#if list.length > 1 || list.some(o => o.type === 'draw' || o.type === 'image')}{@render item('flipx', 'Flip across', 'Shift H', () => b.flip('x'), close)}{@render item('flipy', 'Flip upside down', 'Shift V', () => b.flip('y'), close)}{/if}{@render item('redo', 'Turn a quarter', '', () => b.rotate(90), close)}{/if}{#if !shut && list.some(o => o.turn)}{@render item('undo', 'Stand upright', '', () => b.rotate(), close)}{/if}{@render item(shut ? 'unlock' : 'lock', shut ? 'Unlock' : 'Lock in place', '', () => b.lock(!shut), close)}{/if}
    {#if talk}<hr />{@render item('comment', 'Comment', '', comment, close)}{/if}{#if edit}{@render item('trash', 'Delete', 'Del', () => b.remove(), close, shut, true)}{/if}
  {:else}
    {#if edit}{@render item('sticky', 'Sticky note here', 'N', () => b.note(where, 'click'), close)}{@render item('image', 'Picture here', 'I', () => b.pickFile(where), close)}{@render item('copy', 'Paste', ctrl + 'V', () => b.pasteNow(), close, !b.canPaste)}{/if}{#if talk}{@render item('comment', 'Comment here', 'M', comment, close)}{/if}<hr />
    {#if edit}{@render item('group', 'Select everything', ctrl + 'A', () => b.selectAll(), close)}{/if}{@render item('fit', 'Fit the board', 'Shift 1', () => b.fitAll(), close)}{@render item('play', 'Present', '', () => b.present(0), close)}{@render item('keys', 'Keyboard shortcuts', '?', () => router.set({ help: '1' }), close)}
  {/if}{/snippet}</Menu>
<style>kbd{margin-left:14px}</style>
