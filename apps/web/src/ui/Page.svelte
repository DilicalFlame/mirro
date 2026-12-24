<script lang="ts">
  import type { Snippet } from 'svelte'
  import Logo from './Logo.svelte'
  import Icon from './Icon.svelte'
  let { icon = '', title = '', text = '', children }: { icon?: string; title?: string; text?: string; children?: Snippet } = $props()
</script>
<div class="pg"><Logo />
  <main>{#if title}{#if icon}<span class="sheet"><Icon name={icon} size={30} /></span>{/if}<h1>{title}</h1><p class="dim">{text}</p>{/if}{@render children?.()}</main>
</div>
<style>.pg{min-height:100dvh;background:var(--paper);padding:28px clamp(20px,4vw,48px);display:flex;flex-direction:column}main{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:24px 0 90px}.sheet{display:grid;place-items:center;width:104px;height:92px;background:var(--mist);border-radius:2px;color:var(--slate);box-shadow:0 5px 0 -1px rgba(23,26,33,.07);margin-bottom:14px}</style>
