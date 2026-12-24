<script lang="ts">
  import { GLYPHS } from '../canvas/glyphs.ts'
  let { name, size = 20 }: { name: string; size?: number } = $props()
  const g = $derived(GLYPHS[name] ?? GLYPHS.select)
</script>
<svg width={size} height={size} viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={g.d} fill={g.line ? 'none' : 'currentColor'} stroke={g.line ? 'currentColor' : 'none'} stroke-width="2.200" />{#if g.more}<path d={g.more} fill="none" stroke={name === 'laser' ? 'currentColor' : 'var(--surface)'} stroke-width="1.600" />{/if}</svg>
<style>svg{flex:none;display:block}</style>
