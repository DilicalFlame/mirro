<script lang="ts">
  import type { Snippet } from 'svelte'
  import Icon from './Icon.svelte'
  let { title, onclose, wide = 0, bare = false, children }: { title: string; onclose: () => void; wide?: number; bare?: boolean; children: Snippet } = $props()
  // the browser's own dialog keeps the focus inside, closes on Escape, and gives the focus back
  const show = (d: HTMLDialogElement) => { const was = document.activeElement as HTMLElement | null; d.showModal(); d.querySelector<HTMLElement>('[data-focus]')?.focus(); return { destroy() { was?.isConnected && was.focus({ preventScroll: true }) } } }
</script>
<dialog use:show aria-label={title} style={wide ? `width:min(${wide}px,calc(100vw - 24px))` : ''} oncancel={e => { e.preventDefault(); onclose() }} onpointerdown={e => { if (e.target === e.currentTarget) onclose() }}>
  {#if bare}{@render children()}{:else}<div class="dl"><header><h2>{title}</h2><button class="ib" aria-label="Close" onclick={onclose}><Icon name="close" /></button></header>{@render children()}</div>{/if}
</dialog>
