<script lang="ts">
  import type { Snippet } from 'svelte'
  let { label, trigger, children, cls = 'ib', right = false, disabled = false }: { label: string; trigger: Snippet; children: Snippet<[() => void]>; cls?: string; right?: boolean; disabled?: boolean } = $props()
  let open = $state(false), at = $state(''), btn: HTMLButtonElement
  const items = (m: HTMLElement) => [...m.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')]
  function place(m: HTMLElement) { // the browser's top layer, so no panel or dialog can cut it off
    m.showPopover(); const b = btn.getBoundingClientRect(), r = m.getBoundingClientRect(), x = right ? b.right - r.width : b.left, y = b.bottom + 6 + r.height > innerHeight ? Math.max(8, b.top - r.height - 6) : b.bottom + 6
    at = `left:${Math.min(Math.max(8, x), innerWidth - r.width - 8)}px;top:${y}px`; (items(m).find(i => i.ariaChecked === 'true') ?? items(m)[0])?.focus({ preventScroll: true })
  }
  const close = () => { open = false; btn?.focus({ preventScroll: true }) }
  function key(e: KeyboardEvent) { const m = e.currentTarget as HTMLElement, l = items(m), i = l.indexOf(document.activeElement as HTMLElement); e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close() } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]?.focus() } }
</script>
<svelte:window onpointerdown={e => { if (open && !(e.target as Element).closest?.('.menu') && !btn.contains(e.target as Node)) open = false }} onresize={() => (open = false)} />
<button bind:this={btn} type="button" class={cls}  title={cls === 'ib' ? label : undefined} aria-haspopup="menu" aria-expanded={open} {disabled} onclick={e => { e.preventDefault(); e.stopPropagation(); open = !open }}><span class="sr">{label}</span>{@render trigger()}</button>
{#if open}<div class="menu" role="menu" tabindex="-1" aria-label={label} popover="manual" style={at} use:place onkeydown={key}>{@render children(close)}</div>{/if}
