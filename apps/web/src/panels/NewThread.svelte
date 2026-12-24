<script lang="ts">
  import { wordsOf } from '@mirro/board'
  import { newId } from '@mirro/contracts'
  import { router } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import type { Session } from '../sync/session.svelte.ts'
  import Composer from './Composer.svelte'
  let { b, s, at }: { b: Board; s: Session; at: { object_id: string | null; x: number; y: number } } = $props()
  let h = $state(120); const o = $derived(at.object_id ? s.object(at.object_id) : null)
  const x = $derived(Math.max(8, Math.min((at.x - b.view.x) * b.view.z + 12, b.view.w - 312))), y = $derived(Math.max(8, Math.min((at.y - b.view.y) * b.view.z + 4, b.view.h - h - 8)))
  async function send(body: string, mentions: string[]) { const id = newId('t'), t = await s.post(`/boards/${s.id}/threads`, { id, ...at, x: Math.round(at.x), y: Math.round(at.y), body, mentions }); b.comment = null; if (t) { if (!s.threads.some(q => q.id === t.id)) s.threads = [t, ...s.threads]; router.set({ thread: t.id, panel: null }) } }
</script>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="float n chrome" style="transform:translate({x}px,{y}px)" bind:offsetHeight={h} onpointerdown={e => e.stopPropagation()}><p class="small dim cut">{o ? (wordsOf(o) ? `On “${wordsOf(o)}”` : 'On this object') : 'On the board'}</p><Composer {s} draft="new" label="Post" placeholder="Comment, or type @ to mention" focus {send} cancel={() => (b.comment = null)} /></div>
<style>.n{position:absolute;left:0;top:0;width:300px;padding:10px;z-index:4;display:grid;gap:8px;user-select:text}.n :global(.l){bottom:auto;top:calc(100% + 6px)}</style>
