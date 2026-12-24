<script lang="ts">
  import { ROLE_WORDS, type Role } from '@mirro/contracts'
  import { api } from '../lib/api.ts'
  import { ago, plural, toasts, tone, who } from '../lib/app.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  type Item = { id: string; title: string; updated_at: string; workspace: string; role: Role; online: { id: string; name: string; colour: string }[]; thumb_url: string | null }
  let list = $state.raw<Item[] | null>(null)
  const load = () => api('GET', '/shared').then(r => (list = r.items), e => { list ??= []; toasts.fail(e) })
  $effect(() => { void load(); const f = (e: any) => { if (e.t === 'access' || e.t === 'again') void load() }, t = setInterval(() => { if (!document.hidden) void load() }, 20_000); who.heard.add(f); return () => { who.heard.delete(f); clearInterval(t) } })
</script>
<svelte:head><title>Shared with you · Mirro</title></svelte:head>
<header><h1>Shared with you</h1><p class="dim small">{list ? (list.length ? `${plural(list.length, 'board')} from other workspaces` : 'Boards from other workspaces appear here') : ' '}</p></header>
{#if !list}<div class="grid" aria-busy="true" aria-label="Loading boards">{#each Array(3)}<div class="skel" style="height:204px"></div>{/each}</div>
{:else if list.length}<div class="grid">{#each list as b (b.id)}<article class="card"><a class="th" href="/b/{b.id}" tabindex="-1" aria-label={b.title}>{#if b.thumb_url}<img src={b.thumb_url + (tone.dark ? '&dark=1' : '')} alt="" loading="lazy" />{/if}</a>
  <div class="ft"><div class="grow"><a class="b cut nm" href="/b/{b.id}">{b.title}</a><p class="small dim cut">{b.workspace}, edited {ago(b.updated_at)}</p></div>{#if b.online.length}<span class="on" title="{b.online.map(p => p.name).join(', ')} here now">{#each b.online.slice(0, 3) as p (p.id)}<Avatar name={p.name} colour={p.colour} size={24} />{/each}</span>{/if}<span class="tag">{ROLE_WORDS[b.role].name}</span></div></article>{/each}</div>
{:else}<p class="dim" style="text-align:center;margin-top:12vh">Nothing has been shared with you yet.</p>{/if}
<style>header{margin-bottom:18px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(236px,1fr));gap:16px}article{transition:border-color .12s}article:hover{border-color:var(--muted)}.th{display:block;height:132px;background:var(--canvas);border-radius:7px 7px 0 0;overflow:hidden}.th img{width:100%;height:100%;object-fit:contain;padding:10px}.ft{display:flex;align-items:center;gap:8px;padding:11px 14px}.nm{display:block}.on{display:flex}.on :global(.av+.av){margin-left:-7px;box-shadow:0 0 0 2px #fff}</style>
