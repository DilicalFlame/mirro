<script lang="ts">
  import { plural, router } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import type { Session } from '../sync/session.svelte.ts'
  let { b, s, active }: { b: Board; s: Session; active: string | null } = $props()
  const pins = $derived.by(() => { void b.rev; const n = new Map<string, number>(); return s.threads.filter(t => (!t.resolved_at || t.id === active) && t.comments.length).map(t => { const o = t.object_id ? b.stage.get(t.object_id) : undefined, p = o ? b.pinAt(o) : t, k = t.object_id ?? t.id, i = n.get(k) ?? 0; n.set(k, i + 1); return { t, x: p.x, y: p.y, i, lost: !!t.object_id && !o } }) })
</script>
<div class="pins">{#each pins as p (p.t.id)}{@const x = (p.x - b.view.x) * b.view.z - p.i * 27}{@const y = (p.y - b.view.y) * b.view.z}{#if x > -40 && y > -40 && x < b.view.w + 40 && y < b.view.h + 40}<button class:on={active === p.t.id} class:lost={p.lost} class:ai={p.t.source === 'facilitator'} style="transform:translate({x - 12}px,{y - 20}px)" aria-label="Thread with {plural(p.t.comments.length, 'comment')}{p.lost ? ', the note was deleted' : ''}" onpointerdown={e => e.stopPropagation()} onclick={() => router.set({ thread: p.t.id, panel: null })}>{p.t.comments.length}</button>{/if}{/each}</div>
<style>.pins{position:absolute;inset:0;pointer-events:none;overflow:hidden}button{position:absolute;left:0;top:0;min-width:25px;height:25px;padding:0 6px;border-radius:13px 13px 13px 2px;background:var(--slate);color:var(--on);font:600 11.5px/25px 'IBM Plex Sans';text-align:center;pointer-events:auto;box-shadow:0 0 0 1.5px var(--surface)}button:hover,.on{background:var(--cobalt)}.ai{background:var(--cobalt-deep)}.lost{background:var(--muted);opacity:.65}</style>
