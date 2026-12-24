<script lang="ts">
  import { TEMPLATES, type Template } from '@mirro/board'
  import { can, type Role } from '@mirro/contracts'
  import { api } from '../lib/api.ts'
  import { ago, kept, localKey, plural, router, toasts, tone, who } from '../lib/app.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import Sketch from '../ui/Sketch.svelte'
  import type { Details } from '../sync/session.svelte.ts'
  import NewBoard from './NewBoard.svelte'
  type Item = { id: string; title: string; updated_at: string; trashed_at: string | null; starred: boolean; owner_name: string; role: Role; online: { id: string; name: string; colour: string }[]; thumb_url: string | null }
  let { w }: { w: { id: string; slug: string; name: string; role: Role } } = $props()
  let list = $state.raw<Item[] | null>(null), next = $state<string | null>(null), saved = $state(false), q = $state(''), sort = $state<'edited' | 'name'>('edited'), rename = $state<Item | null>(null), wipe = $state<Item | null>(null), title = $state(''), box = $state<HTMLInputElement>(), sharing = $state.raw<Details | null>(null)
  const filter = $derived(router.q('filter') ?? ''), maker = $derived(w.role === 'editor' || w.role === 'owner'), trash = $derived(filter === 'trash'), key = $derived(`mirro:list:${who.me!.user.id}:${w.id}:${filter}`)
  const shown = $derived(list && (sort === 'name' ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list)), local = $derived(kept())
  const HEADS: Record<string, string> = { starred: 'Starred', trash: 'Trash' }, head = $derived(HEADS[filter] ?? 'Boards')
  async function load(more = false) {
    const f = filter, s = q
    try { const p = new URLSearchParams({ ...(f ? { filter: f } : {}), ...(s ? { q: s } : {}), ...(more && next ? { cursor: next } : {}) }), r = await api('GET', `/workspaces/${w.id}/boards?${p}`); if (f !== filter || s !== q) return; list = more ? [...list!, ...r.items] : r.items; next = r.next; saved = false; if (!s && !more) localStorage.setItem(key, JSON.stringify(r.items)) }
    catch (e) { const had = localStorage.getItem(key); list = had ? JSON.parse(had) : list ?? []; saved = true; if (!had) toasts.fail(e) }
  }
  let wait: any
  $effect(() => { void filter; list = null; void load() })
  $effect(() => { const t = setInterval(() => { if (!document.hidden && !q && !trash && !next) void load() }, 20_000), back = () => { if (!document.hidden) void load() }; addEventListener('focus', back); addEventListener('online', back); return () => { clearInterval(t); removeEventListener('focus', back); removeEventListener('online', back) } })
  const run = async (f: () => Promise<unknown>, said?: string, actions?: any[]) => { try { await f(); if (said) toasts.show(said, { actions }) } catch (e) { toasts.fail(e) } void load() }
  const restore = (b: Item, open = false) => run(async () => { await api('PATCH', '/boards/' + b.id, { trashed: false }) }, `${b.title} was restored`, [{ label: 'Open', run: () => router.go('/b/' + b.id) }])
  const bin = (b: Item) => run(() => api('PATCH', '/boards/' + b.id, { trashed: true }), `${b.title} was moved to the trash`, [{ label: 'Undo', run: () => run(() => api('PATCH', '/boards/' + b.id, { trashed: false })) }])
  const star = (b: Item) => { list = list!.map(x => (x.id === b.id ? { ...x, starred: !b.starred } : x)); void run(() => api('PUT', `/boards/${b.id}/star`, { starred: !b.starred })) }
  const share = async (b: Item) => { try { sharing = await api('GET', '/boards/' + b.id) } catch (e) { toasts.fail(e) } }
  async function quick(t: Template) { try { const b = await api('POST', `/workspaces/${w.id}/boards`, { template: t }); router.go('/b/' + b.id) } catch (e) { toasts.fail(e) } }
</script>
<svelte:head><title>{head} · {w.name} · Mirro</title></svelte:head>
<svelte:window onkeydown={e => { if (e.key === '/' && !/INPUT|TEXTAREA/.test((e.target as Element).tagName) && box) { e.preventDefault(); box.focus() } }} />
<header class="between top"><div><h1>{head}</h1><p class="dim small">{#if trash}Boards are deleted for good after 30 days{:else if saved}Showing saved list{:else if list}{list.length || q || filter ? `${plural(list.length, 'board')}${next ? ' and more' : ''} in ${w.name}` : 'No boards yet'}{:else}&nbsp;{/if}</p></div>
  {#if !trash}<div class="row">{#if list?.length || q || filter}<label class="in sb"><Icon name="search" size={16} /><input bind:this={box} type="search" placeholder="Search boards" aria-label="Search boards" bind:value={q} oninput={() => { clearTimeout(wait); wait = setTimeout(() => load(), 180) }} /><kbd>/</kbd></label>{/if}{#if maker}<button class="btn primary" onclick={() => router.set({ new: '1' })}><Icon name="plus" size={16} />New board</button>{/if}</div>{/if}</header>

{#if trash}
  {#if list?.length}<div class="card tb"><table><thead><tr><th>Board</th><th>Made by</th><th>Deleted</th><th><span class="sr">Actions</span></th></tr></thead><tbody>{#each list as b (b.id)}<tr><td class="b">{b.title}</td><td>{b.owner_name}</td><td class="dim">{ago(b.trashed_at!)}</td><td><div class="row" style="justify-content:flex-end"><button class="btn" onclick={() => restore(b)}>Restore</button>{#if b.role === 'owner'}<button class="ib" style="color:var(--bad)" aria-label="Delete {b.title} for good" onclick={() => (wipe = b)}><Icon name="trash" /></button>{/if}</div></td></tr>{/each}</tbody></table></div>
  {:else if list}<p class="none dim">The trash is empty.</p>{/if}
{:else}
  {#if list?.length || q || filter}<div class="between bar"><div class="row" role="group" aria-label="Filter">{#each [['', 'All'], ['mine', 'Created by me'], ['shared', 'Made by others']] as [f, t]}<button class="chip" aria-pressed={filter === f} onclick={() => router.set({ filter: f || null })}>{t}</button>{/each}</div>
    <Menu label="Sort" cls="pick" right>{#snippet trigger()}<span class="row dim small" style="gap:4px">{sort === 'edited' ? 'Last edited' : 'Name'}<Icon name="down" size={14} /></span>{/snippet}{#snippet children(close)}<button role="menuitemradio" aria-checked={sort === 'edited'} onclick={() => { sort = 'edited'; close() }}>Last edited</button><button role="menuitemradio" aria-checked={sort === 'name'} onclick={() => { sort = 'name'; close() }}>Name</button>{/snippet}</Menu></div>{/if}
  {#if !list}<div class="grid" aria-busy="true" aria-label="Loading boards">{#each Array(6)}<div class="skel" style="height:204px"></div>{/each}</div>
  {:else if list.length}<div class="grid">
    {#each shown! as b (b.id)}<article class="card bd" class:away={who.offline && !(localKey(who.me!.user.id, b.id) in local)}>
      <a class="th" href="/b/{b.id}" aria-label={b.title} tabindex="-1">{#if b.thumb_url}<img src={b.thumb_url + (tone.dark ? '&dark=1' : '')} alt="" loading="lazy" />{/if}</a>
      <div class="ft"><div class="grow"><a class="b cut nm" href="/b/{b.id}">{b.title}</a><p class="small dim">Edited {ago(b.updated_at)}</p></div>
        {#if b.online.length}<span class="on" title="{b.online.map(p => p.name).join(', ')} here now">{#each b.online.slice(0, 3) as p (p.id)}<Avatar name={p.name} colour={p.colour} size={24} />{/each}{#if b.online.length > 3}<i class="small">+{b.online.length - 3}</i>{/if}</span>{/if}
        {#if b.starred}<span class="st" title="Starred"><Icon name="star" size={15} fill /></span>{/if}
        <Menu label="More for {b.title}" right>{#snippet trigger()}<Icon name="more" />{/snippet}{#snippet children(close)}
          {#if can(b.role, 'board.share')}<button role="menuitem" onclick={() => { close(); void share(b) }}><Icon name="users" />Share</button>{/if}
          {#if can(b.role, 'board.update')}<button role="menuitem" onclick={() => { close(); title = b.title; rename = b }}><Icon name="edit" />Rename</button>{/if}
          {#if maker}<button role="menuitem" onclick={() => { close(); void run(() => api('POST', `/boards/${b.id}/duplicate`, {}), `${b.title} was duplicated`) }}><Icon name="copy" />Duplicate</button>{/if}
          <button role="menuitem" onclick={() => { close(); star(b) }}><Icon name="star" fill={b.starred} />{b.starred ? 'Remove star' : 'Star'}</button>
          {#if can(b.role, 'board.update')}<hr /><button role="menuitem" class="bad" onclick={() => { close(); void bin(b) }}><Icon name="trash" />Move to trash</button>{/if}{/snippet}</Menu></div></article>{/each}
    {#if maker && !q && !filter}<button class="tpl" onclick={() => router.set({ new: '1' })}><Icon name="plus" size={26} /><b class="b">Start from a template</b><span class="small dim">Retro, journey, system design</span></button>{/if}</div>
    {#if next}<p style="text-align:center;margin-top:24px"><button class="btn" onclick={() => load(true)}>Show more</button></p>{/if}
  {:else if q}<p class="none dim">No board is called “{q}”.</p>
  {:else if filter}<p class="none dim">{filter === 'starred' ? 'Star a board to keep it here.' : 'Nothing here yet.'}</p>
  {:else if maker}<div class="first"><h2>What is the team working on?</h2><p class="dim">Pick a starting point. Everything on it can be changed.</p><div class="four">{#each ['retro', 'journey', 'system', 'blank'] as const as t}{@const x = TEMPLATES.find(y => y.id === t)!}<button class="card" onclick={() => quick(t)}>{#if t === 'blank'}<span class="pl"><Icon name="plus" size={26} /></span>{:else}<Sketch kind={t} />{/if}<span class="tx"><b class="b">{t === 'blank' ? 'Blank board' : x.name}</b><br /><span class="small dim">{x.about}</span></span></button>{/each}</div></div>
  {:else}<p class="none dim">Nothing has been shared with you yet</p>{/if}
{/if}

{#if router.q('new') && maker}<NewBoard {w} onclose={() => router.set({ new: null, template: null }, true)} />{/if}
{#if sharing}{#await import('../panels/Share.svelte') then m}<m.default d={sharing!} onaccess={r => (sharing = { ...sharing!, workspace_access: r })} onclose={() => (sharing = null)} />{/await}{/if}
{#if rename}<Dialog title="Rename board" onclose={() => (rename = null)}><form onsubmit={e => { e.preventDefault(); const b = rename!; if (!title.trim()) return; rename = null; void run(() => api('PATCH', '/boards/' + b.id, { title })) }}><label class="field"><span>Board name</span><input class="in" data-focus bind:value={title} maxlength="80" onfocus={e => e.currentTarget.select()} /></label><footer><button type="button" class="btn" onclick={() => (rename = null)}>Cancel</button><button class="btn primary">Rename</button></footer></form></Dialog>{/if}
{#if wipe}<Dialog title="Delete {wipe.title} for good?" onclose={() => (wipe = null)}><p>The board, its comments and its history are removed for everyone. It cannot be undone.</p><footer><button class="btn" data-focus onclick={() => (wipe = null)}>Cancel</button><button class="btn bad" onclick={() => { const b = wipe!; wipe = null; void run(() => api('DELETE', '/boards/' + b.id), `${b.title} was deleted`) }}>Delete board</button></footer></Dialog>{/if}
<style>
  .top{margin-bottom:18px;flex-wrap:wrap}.sb{display:flex;align-items:center;gap:8px;width:230px;min-height:32px;padding:0 8px 0 10px}.sb input{border:0;outline:0;background:none;width:100%}.sb input::-webkit-search-cancel-button{display:none}.bar{margin-bottom:14px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(236px,1fr));gap:16px}.bd{transition:border-color .12s}.bd:hover{border-color:var(--muted)}.th{display:block;height:132px;background:var(--canvas);border-radius:7px 7px 0 0;overflow:hidden}.th img{width:100%;height:100%;object-fit:contain;padding:10px}.ft{display:flex;align-items:center;gap:6px;padding:11px 8px 11px 14px}.nm{display:block}.on{display:flex;align-items:center}.on :global(.av+.av){margin-left:-7px;box-shadow:0 0 0 2px var(--surface)}.on i{font-style:normal;margin-left:3px}.st{color:var(--canary-ink)}.away{opacity:.45;pointer-events:none}
  .tpl{display:grid;place-content:center;justify-items:center;gap:6px;min-height:196px;border:1px dashed var(--edge);border-radius:8px;color:var(--cobalt);text-align:center}.tpl:hover{border-color:var(--cobalt);background:var(--cobalt-soft)}
  .first{max-width:880px;margin:7vh auto 0;text-align:center}.four{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-top:24px;text-align:left}.four button:hover{border-color:var(--cobalt)}.tx{display:block;padding:11px 14px 14px;min-height:66px}.pl{display:grid;place-items:center;height:92px;color:var(--cobalt);background:var(--canvas);border-radius:7px 7px 0 0}.none{text-align:center;margin-top:12vh}
  .tb{overflow-x:auto}table{width:100%;border-collapse:collapse;min-width:520px}th{text-align:left;font-weight:400;color:var(--slate);font-size:12.5px}th,td{padding:11px 18px;border-bottom:1px solid var(--line)}tr:last-child td{border:0}
</style>
