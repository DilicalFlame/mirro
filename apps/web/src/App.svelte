<script lang="ts">
  import { dropOld, router, safeNext, who } from './lib/app.svelte.ts'
  import Page from './ui/Page.svelte'
  import Toasts from './ui/Toasts.svelte'
  const S: Record<string, () => Promise<any>> = {
    auth: () => import('./routes/Auth.svelte'), new: () => import('./routes/Onboard.svelte'), invite: () => import('./routes/Invite.svelte'), share: () => import('./routes/Join.svelte'), space: () => import('./routes/Shell.svelte'),
    board: () => import('./routes/Board.svelte'), history: () => import('./routes/History.svelte'), eval: () => import('./routes/Eval.svelte'), status: () => import('./routes/Status.svelte'), search: () => import('./routes/Search.svelte'),
  }
  const at = $derived.by(() => {
    const p = router.at.path.replace(/\/+$/, '').split('/').slice(1)
    if (p.length === 1 && (p[0] === 'signup' || p[0] === 'login')) return { page: 'auth', key: p[0], open: true }
    if (p[0] === 'w' && p[1] === 'new') return { page: 'new' }
    if (p[0] === 'w' && p[1] && ['', 'members', 'settings'].includes(p[2] ?? '')) return { page: 'space', slug: p[1], tab: p[2] || 'boards' }
    if (p.length === 1 && ['notifications', 'account', 'shared'].includes(p[0])) return { page: 'space', tab: p[0] }
    if (p[0] === 'invite' && p[1]) return { page: 'invite', key: p[1], open: true }; if (p[0] === 's' && p[1]) return { page: 'share', key: p[1], open: true }
    if (p[0] === 'b' && p[1]) return p[2] === 'history' ? { page: 'history', key: p[1] } : { page: 'board', key: p[1] }
    if (p[0] === 'eval' || p[0] === 'status') return { page: p[0], open: true }
    return { page: 'none', open: true }
  }) as { page: string; key?: string; slug?: string; tab?: string; open?: boolean }
  void who.load().then(() => dropOld())
  // a signed-out visitor to a private page signs in and comes back
  $effect(() => { if (!who.ready) return; if (!at.open && !who.me) router.go('/login?next=' + encodeURIComponent(location.pathname + location.search), true); if (at.page === 'auth' && who.me && !who.me.user.guest) router.go(safeNext(router.q('next')) ?? home(), true) })
  const home = () => { const w = who.me?.workspaces.find(w => w.slug === localStorage.getItem('mirro:last')) ?? who.me?.workspaces[0]; return w ? `/w/${w.slug}` : who.me?.shared ? '/shared' : '/w/new' }
  let search = $state(false)
  const page = $derived(at.page), load = $derived.by(() => { const p = page; return S[p]?.().then(m => ({ C: m.default, p })) }) // by name, so a new query does not load the page again
</script>
<svelte:window onkeydown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && who.me && !document.querySelector('dialog[open]')) { e.preventDefault(); search = true } }} />
{#if at.page === 'none'}<Page icon="search" title="This page does not exist" text="The address may be mistyped, or the page may have moved."><a class="btn primary" href={who.me ? home() : '/'}>{who.me ? 'Back to boards' : 'Go to Mirro'}</a></Page>
{:else if who.ready && (at.open || who.me)}
  {#await load then m}{#if m?.p === at.page}{#key at.page + (at.key ?? '')}<m.C {...at} id={at.key} />{/key}{/if}{:catch}<Page icon="wifi" title="This page could not be loaded" text="Check your connection, then try again."><button class="btn primary" onclick={() => location.reload()}>Try again</button></Page>{/await}
{/if}
{#if search}{#await S.search() then m}<m.default onclose={() => (search = false)} />{/await}{/if}
<Toasts />
