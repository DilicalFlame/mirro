<script lang="ts">
  import { api } from '../lib/api.ts'
  import { ago, router, toasts, who } from '../lib/app.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  let items = $state.raw<any[] | null>(null), next = $state<string | null>(null), kind = $state('')
  async function load(more = false) { const k = kind; try { const r = await api('GET', '/notifications?' + new URLSearchParams({ ...(k ? { kind: k } : {}), ...(more && next ? { cursor: next } : {}) })); if (k !== kind) return; items = more ? [...items!, ...r.items] : r.items; next = r.next } catch (e) { items ??= []; toasts.fail(e) } }
  $effect(() => { void kind; void load(); const f = (e: any) => { if (e.t === 'notification' || e.t === 'again') void load() }; who.heard.add(f); return () => who.heard.delete(f) })
  const did = (n: any) => ({ mention: 'mentioned you in', reply: 'replied in', access: 'asks for access to', added: 'added you to', invite: 'invited you to' } as any)[n.kind]
  const to = (n: any) => n.link ?? (n.board ? `/b/${n.board.id}${n.thread_id ? `?thread=${n.thread_id}` : n.kind === 'job' ? '?panel=ai' : ''}` : '/notifications')
  const read = async (ids?: string[]) => { items = items!.map(n => (!ids || ids.includes(n.id) ? { ...n, read_at: n.read_at ?? 'now' } : n)); const r = await api('POST', '/notifications/read', ids ? { ids } : {}).catch(() => null); if (r) who.me = { ...who.me!, unread: r.unread } }
</script>
<svelte:head><title>Notifications · Mirro</title></svelte:head>
<div class="pg">
<header class="between" style="margin-bottom:16px"><div><h1>Notifications</h1><p class="dim small">{who.me!.unread} unread</p></div><button class="btn" disabled={!who.me!.unread} onclick={() => read()}>Mark all read</button></header>
<div class="row" style="margin-bottom:14px" role="group" aria-label="Filter">{#each [['', 'All'], ['mention', 'Mentions'], ['reply', 'Replies'], ['job', 'Facilitator']] as [k, t]}<button class="chip" aria-pressed={kind === k} onclick={() => (kind = k)}>{t}</button>{/each}</div>
{#if items?.length}<ul class="card">{#each items as n (n.id)}<li><a href={to(n)} onclick={() => { if (!n.read_at) void read([n.id]) }}><i class="dot" style={n.read_at ? 'visibility:hidden' : ''}></i>{#if n.kind === 'job'}<Avatar name="" icon="wand" colour="cobalt-deep" size={30} />{:else}<Avatar name={n.actor?.name ?? '?'} colour={n.actor?.colour} size={30} />{/if}
  <span class="grow">{#if n.kind === 'job'}The facilitator finished in <b class="b">{n.board?.title ?? 'a board'}</b>{:else}{n.actor?.name ?? 'Someone'} {did(n)} <b class="b">{n.board?.title ?? n.body}</b>{/if}{#if !n.read_at}<span class="sr"> unread</span>{/if}{#if n.board}<br /><span class="small dim">{n.kind === 'mention' || n.kind === 'reply' ? `“${n.body}”` : n.body}</span>{/if}</span><time class="small dim" datetime={n.created_at}>{ago(n.created_at, true)}</time></a></li>{/each}</ul>{#if next}<p style="text-align:center;margin-top:20px"><button class="btn" onclick={() => load(true)}>Show more</button></p>{/if}
{:else if items}<p class="dim" style="text-align:center;margin-top:12vh">You are up to date.</p>{:else}<div class="skel" style="height:240px"></div>{/if}
</div>
<style>li+li{border-top:1px solid var(--line)}a{display:flex;align-items:center;gap:12px;padding:13px 18px;color:var(--body);font-weight:400;overflow-wrap:anywhere}a:hover{background:var(--paper);text-decoration:none}time{white-space:nowrap}</style>
