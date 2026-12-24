<script lang="ts">
  import { plural } from '../lib/app.svelte.ts'
  import { describe, type Board } from '../canvas/board.svelte.ts'
  import type { Session } from '../sync/session.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  let { b, s, can, edit }: { b: Board; s: Session; can: boolean; edit: boolean } = $props()
  const r = $derived(s.round!), left = $derived((void b.rev, s.left)), top = $derived.by(() => { void b.rev; return Object.entries(r.totals ?? {}).flatMap(([id, n]) => { const o = b.stage?.get(id); return o ? [{ o, n }] : [] }).sort((x, y) => y.n - x.n) }), all = $derived(top.reduce((n, t) => n + t.n, 0))
</script>
<div class="float pill row vp" role="group" aria-label="Voting"><Icon name="vote" size={17} />
  {#if r.open}<span role="status">{#if can}<b class="b">{left ? `${plural(left, 'vote')} left` : 'All votes used'}</b>{:else}<b class="b">Voting</b>{/if} <span class="small dim">{r.voters ? `${plural(r.voters, 'person', 'people')} voted` : 'nobody has voted yet'}</span></span>{#if edit}<button class="btn" disabled={!s.synced} onclick={() => s.endVote()}>Show results</button>{/if}
  {:else}<span role="status"><b class="b">{plural(all, 'vote')}</b> <span class="small dim">from {plural(r.voters, 'person', 'people')}</span></span>
    {#if top.length}<Menu label="Results of the vote" cls="btn" right>{#snippet trigger()}<span aria-hidden="true">Ranking</span><Icon name="down" size={14} />{/snippet}{#snippet children(close)}{#each top.slice(0, 10) as t, i (t.o.id)}<button role="menuitem" onclick={() => { close(); b.sel = [t.o.id]; b.reveal([t.o.id]) }}><b class="b no">{top.findIndex(x => x.n === t.n) + 1}</b><span class="grow cut">{t.o.text.trim().split('\n')[0] || describe(t.o, b)}</span><span class="small dim">{t.n}</span></button>{/each}{/snippet}</Menu>{/if}
    {#if edit}<button class="ib" aria-label="Clear the vote" title="Clear the vote" disabled={!s.synced} onclick={() => s.clearVote()}><Icon name="close" size={14} /></button>{/if}{/if}</div>
<style>.vp{pointer-events:auto;max-width:calc(100vw - 24px);gap:10px;padding:5px 6px 5px 12px;min-height:42px}.vp>span{margin-right:4px}.no{min-width:16px}</style>
