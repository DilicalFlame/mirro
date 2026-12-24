<script lang="ts">
  import { first } from '../lib/app.svelte.ts'
  import type { Board } from '../canvas/board.svelte.ts'
  import type { Peer, Session } from '../sync/session.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  let { b, s, me }: { b: Board; s: Session; me: string } = $props()
  // people who are pointing at something outside the view: a chip at the edge, towards them
  const out = $derived.by(() => {
    const { x, y, z, w, h } = b.view, seen = new Map<string, Peer>()
    for (const p of s.people) if (p.id !== me && p.cursor && !p.cursor.off && p.id !== b.follow) seen.set(p.id, p)
    return [...seen.values()].map(p => ({ p, x: (p.cursor!.x - x) * z, y: (p.cursor!.y - y) * z })).filter(o => w && (o.x < 0 || o.y < 0 || o.x > w || o.y > h)).slice(0, 8)
      .map(o => { const cx = Math.min(w - 74, Math.max(74, o.x)), cy = Math.min(h - 76, Math.max(26, o.y)); return { ...o, cx, cy, turn: Math.atan2(o.y - cy, o.x - cx) } })
  })
</script>
{#each out as o (o.p.id)}<button class="float" style="transform:translate({o.cx}px,{o.cy}px) translate(-50%,-50%)" title="Go to {o.p.name}" aria-label="Go to {o.p.name}, who is outside the view" onpointerdown={e => e.stopPropagation()} onclick={() => b.visit(o.p.cursor!)}><Avatar name={o.p.name} colour={o.p.colour} size={22} />{first(o.p.name)}<i style="transform:rotate({o.turn}rad)" aria-hidden="true"></i></button>{/each}
<style>button{position:absolute;left:0;top:0;z-index:3;display:flex;align-items:center;gap:6px;padding:3px 9px 3px 4px;border-radius:16px;font-weight:600;font-size:12.5px;color:var(--ink);white-space:nowrap;transition:transform .12s linear}button:hover{border-color:var(--muted)}i{width:0;height:0;border:4.5px solid transparent;border-left:7px solid var(--slate);border-right:0}</style>
