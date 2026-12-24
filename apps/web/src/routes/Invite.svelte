<script lang="ts">
  import { ROLE_WORDS, type Role } from '@mirro/contracts'
  import { ApiError, api } from '../lib/api.ts'
  import { router, toasts, who } from '../lib/app.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  import Icon from '../ui/Icon.svelte'
  import Page from '../ui/Page.svelte'
  let { id }: { id: string } = $props()
  let inv = $state<any>(null), off = $state<string | null>(null), busy = $state(false), sent = false
  api('GET', '/invites/' + id).then(i => { const mine = !i.board && who.me?.workspaces.find(w => w.slug === i.slug); if (mine && !i.email) return router.go('/w/' + i.slug, true); inv = i; if (who.me && !who.me.user.guest && sessionStorage.getItem('mirro:accept') === id) { sessionStorage.removeItem('mirro:accept'); void accept() } }, e => { off = (e as ApiError).more.by ?? '' })
  async function accept() {
    if (!who.me || who.me.user.guest) { sessionStorage.setItem('mirro:accept', id); return router.go('/signup?next=/invite/' + id) } // accepted after sign up without another click
    if (sent) return; sent = busy = true
    try { const w = await api('POST', `/invites/${id}/accept`); await who.load(true); if (inv.board) return router.go('/b/' + inv.board.id, true); toasts.show(`You joined ${w.name}`); router.go('/w/' + w.slug, true) } catch (e) { toasts.fail(e); sent = false }
    busy = false
  }
</script>
<svelte:head><title>Invitation · Mirro</title></svelte:head>
{#if off !== null}<Page icon="unlink" title="This link no longer works" text="It was used or has expired. Ask {off || 'the person who sent it'} for a new one."><a class="btn primary" href="/">Go to Mirro</a></Page>
{:else}<Page>{#if inv}<div class="card c"><Avatar name={inv.workspace} size={36} icon={inv.board ? 'board' : ''} colour={inv.board ? 'cobalt' : 'ink'} /><h1>{inv.board ? inv.board.title : `Join ${inv.workspace}`}</h1><p class="dim">{inv.invited_by} invited you {inv.board ? 'to this board ' : ''}as {inv.role === 'editor' || inv.role === 'owner' ? 'an' : 'a'} <b class="b">{inv.role}</b></p>
  <ul>{#each (inv.board ? { editor: ['Edit this board with others, live', 'Comment and mention people', 'Run the facilitator'], commenter: ['See this board live', 'Comment and mention people'], viewer: ['See this board live', 'Read comments'] } as Record<string, string[]> : { [inv.role]: ROLE_WORDS[inv.role as Role].can })[inv.role] as x}<li><Icon name="check" size={16} />{x}</li>{/each}</ul>
  <button class="btn primary wide" onclick={accept}>{busy ? 'Joining' : 'Accept and continue'}</button>
  <p class="small dim">{#if who.me && !who.me.user.guest}Signed in as {who.me.user.email}. <button class="link" onclick={async () => { await who.logout(); router.go('/login?next=/invite/' + id, true) }}>Switch account</button>{:else}Already have an account? <a href="/login?next=/invite/{id}">Log in</a>{/if}</p></div>{/if}</Page>{/if}
<style>.c{padding:32px 28px 26px;width:min(380px,calc(100vw - 32px));display:grid;justify-items:center;gap:8px}ul{width:100%;border-top:1px solid var(--line);margin:10px 0 14px;padding-top:14px;display:grid;gap:10px;text-align:left}li{display:flex;gap:10px;align-items:center;color:var(--body)}li :global(svg){color:var(--cobalt)}p:last-child{margin-top:10px}</style>
