<script lang="ts">
  // A template drawn small, by the same code that draws exports.
  import { template, toSvg, complete, type Template } from '@mirro/board'
  import type { BoardObject } from '@mirro/contracts'
  let { kind }: { kind: Template } = $props()
  const src = $derived.by(() => { let n = 0; const list = Object.entries(template(kind, () => 'k' + n++)).map(([id, o], i) => ({ id, ...complete(o, 'x', 'a' + String(i).padStart(4, '0')) }) as BoardObject); return list.length ? 'data:image/svg+xml,' + encodeURIComponent(toSvg(list, { background: false, text: false, pad: 40 })) : '' })
</script>
<span class="sk">{#if src}<img {src} alt="" />{/if}</span>
<style>.sk{display:grid;place-items:center;height:92px;background:var(--canvas);border-radius:7px 7px 0 0;overflow:hidden}img{width:100%;height:92px;object-fit:contain;padding:8px}</style>
