<script lang="ts">
  import { PALETTE } from '@mirro/contracts'
  let { name, colour = 'ink', size = 28, icon = '' }: { name: string; colour?: string; size?: number; icon?: string } = $props()
  import Icon from './Icon.svelte'
  const letters = $derived(name.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter((_, i, a) => !i || i === a.length - 1).map(w => /[\p{L}\p{N}]/u.exec(w)?.[0] ?? '').join('').toUpperCase())
</script>
<span class="av" style="width:{size}px;height:{size}px;font-size:{size * 0.36}px;background:{PALETTE[colour] ?? PALETTE.slate};color:{colour === 'canary' ? '#171A21' : '#fff'}" aria-hidden="true">{#if icon}<Icon name={icon} size={size * 0.55} />{:else}{letters}{/if}</span>
<style>.av{display:inline-grid;place-items:center;border-radius:50%;font-weight:600;flex:none;user-select:none}</style>
