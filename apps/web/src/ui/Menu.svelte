<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  // under its button, or, with `at`, where somebody pressed the right mouse button
  let { label, trigger, children, cls = 'ib', right = false, wide = false, disabled = false, at: spot, onclose }: { label: string; trigger?: Snippet; children: Snippet<[() => void]>; cls?: string; right?: boolean; wide?: boolean; disabled?: boolean; at?: { x: number; y: number }; onclose?: () => void } = $props()
  let open = $state(false), at = $state(''), btn = $state<HTMLButtonElement>(), before: HTMLElement | null = null, mouse = false
  onMount(() => { if (spot) { before = document.activeElement as HTMLElement; open = true } })
  const items = (m: HTMLElement) => [...m.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')]
  function place(m: HTMLElement) { // the browser's top layer, so no panel or dialog can cut it off
    m.showPopover(); const r = m.getBoundingClientRect(), b = btn ? btn.getBoundingClientRect() : { left: spot!.x, right: spot!.x, top: spot!.y - 4, bottom: spot!.y - 4 }, x = right ? b.right - r.width : b.left, y = b.bottom + 6 + r.height > innerHeight ? Math.max(8, b.top - r.height - 6) : b.bottom + 6
    at = `left:${Math.min(Math.max(8, x), innerWidth - r.width - 8)}px;top:${y}px`; (items(m).find(i => i.ariaChecked === 'true') ?? items(m)[0])?.focus({ preventScroll: true })
  }
  const shut = () => { open = false; onclose?.() }, close = () => { shut(); const board = mouse && document.querySelector('.cv'); (board ? board.querySelector('textarea') : btn ?? before)?.focus({ preventScroll: true }) } // on a board, a menu opened with the mouse gives the keyboard back to the text being written, or to nobody
  function key(e: KeyboardEvent) { const m = e.currentTarget as HTMLElement, l = items(m), i = l.indexOf(document.activeElement as HTMLElement), go = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, number>)[e.key]; e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close() } else if (go) { e.preventDefault(); l[(i + go + l.length) % l.length]?.focus() } }
</script>
<svelte:window onpointerdown={e => { if (open && !(e.target as Element).closest?.('.menu') && !btn?.contains(e.target as Node)) shut() }} onresize={() => open && shut()} />
{#if trigger}<button bind:this={btn} type="button" class={cls} title={cls === 'ib' ? label : undefined} aria-haspopup="menu" aria-expanded={open} {disabled} onclick={e => { e.preventDefault(); e.stopPropagation(); mouse = e.detail > 0; open = !open }}><span class="sr">{label}</span>{@render trigger()}</button>{/if}
{#if open}<div class="menu" class:wide role="menu" tabindex="-1" aria-label={label} popover="manual" style={at} use:place onkeydown={key} oncontextmenu={e => e.preventDefault()}>{@render children(close)}</div>{/if}
