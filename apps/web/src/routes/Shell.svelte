<script lang="ts">
  import { ROLE_WORDS } from '@mirro/contracts'
  import { router, who } from '../lib/app.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  import Icon from '../ui/Icon.svelte'
  import Logo from '../ui/Logo.svelte'
  import Menu from '../ui/Menu.svelte'
  import Page from '../ui/Page.svelte'
  import Account from './Account.svelte'
  import Boards from './Boards.svelte'
  import Members from './Members.svelte'
  import Notifications from './Notifications.svelte'
  import Settings from './Settings.svelte'
  import Shared from './Shared.svelte'
  let { slug, tab }: { slug?: string; tab: string } = $props()
  const me = $derived(who.me!), w = $derived(slug ? me.workspaces.find(w => w.slug === slug) : me.workspaces.find(w => w.slug === localStorage.getItem('mirro:last')) ?? me.workspaces[0]), filter = $derived(router.q('filter'))
  $effect(() => { if (slug && w) localStorage.setItem('mirro:last', slug) })
  const TABS = { boards: Boards, members: Members, settings: Settings, notifications: Notifications, account: Account, shared: Shared } as Record<string, any>, View = $derived(TABS[tab])
  const links = $derived([...(w ? [{ href: `/w/${w.slug}`, icon: 'boards', text: 'Boards', on: tab === 'boards' && filter !== 'starred' && filter !== 'trash' }, { href: `/w/${w.slug}?filter=starred`, icon: 'star', text: 'Starred', on: tab === 'boards' && filter === 'starred' }, { href: `/w/${w.slug}/members`, icon: 'users', text: 'Members', on: tab === 'members' }, ...(w.role === 'owner' ? [{ href: `/w/${w.slug}/settings`, icon: 'gear', text: 'Settings', on: tab === 'settings' }] : []), ...(w.role === 'owner' || w.role === 'editor' ? [{ href: `/w/${w.slug}?filter=trash`, icon: 'trash', text: 'Trash', on: tab === 'boards' && filter === 'trash' }] : [])] : []), ...(me.shared || tab === 'shared' ? [{ href: '/shared', icon: 'link', text: 'Shared with you', on: tab === 'shared' }] : []), { href: '/notifications', icon: 'bell', text: 'Notifications', on: tab === 'notifications' }])
</script>
{#if slug && !w}<Page icon="lock" title="You cannot open this workspace" text="It may be private, or the address may be wrong."><p class="small dim">Signed in as {me.user.email ?? me.user.name}</p><div class="row"><a class="btn" href="/">Back</a><button class="btn primary" onclick={async () => { const n = location.pathname; await who.logout(); router.go('/login?next=' + n) }}>Switch account</button></div></Page>
{:else}<div class="sh">
  <aside><div class="lg"><Logo href={w ? `/w/${w.slug}` : '/shared'} /></div>
    {#if w}<div class="ws"><Menu label="Workspace" cls="wsb">{#snippet trigger()}<Avatar name={w.name.slice(0, 1)} size={26} /><b class="cut grow">{w.name}</b><Icon name="down" size={15} />{/snippet}
      {#snippet children()}{#each me.workspaces as x}<a role="menuitem" href="/w/{x.slug}"><Avatar name={x.name.slice(0, 1)} size={24} /><span class="grow"><span class="b">{x.name}</span><br /><span class="small dim">{ROLE_WORDS[x.role].name}</span></span>{#if x.id === w.id}<Icon name="check" size={15} />{/if}</a>{/each}<hr /><a role="menuitem" href="/w/new"><Icon name="plus" />New workspace</a>{/snippet}</Menu></div>{:else}<a class="btn" href={me.user.guest ? '/signup?next=/w/new' : '/w/new'}><Icon name="plus" size={15} />{me.user.guest ? 'Create an account' : 'New workspace'}</a>{/if}
    <nav aria-label="Workspace">{#each links as l}<a href={l.href} class:on={l.on} aria-current={l.on ? 'page' : undefined}><Icon name={l.icon} /><span>{l.text}</span>{#if l.icon === 'bell' && me.unread}<i class="n" aria-label="{me.unread} unread">{me.unread > 99 ? '99+' : me.unread}</i>{/if}</a>{/each}</nav>
    <a class="me" href="/account" class:on={tab === 'account'}><Avatar name={me.user.name} colour={me.user.colour} size={30} /><span class="cut"><b>{me.user.name}</b><br /><span class="small dim">{me.user.email ?? 'Guest'}</span></span></a>
  </aside>
  <main>{#if who.offline}<p class="off" role="status"><Icon name="wifi" size={16} />You are offline. Boards stored on this device can still be opened.</p>{/if}{#key (w?.id ?? '') + tab}<View {w} />{/key}</main>
</div>{/if}
<style>
  .sh{display:grid;grid-template-columns:236px 1fr;min-height:100dvh;background:var(--surface)}aside{background:var(--paper);border-right:1px solid var(--line);padding:18px 12px 12px;display:flex;flex-direction:column;gap:14px;position:sticky;top:0;height:100dvh}.lg{padding:0 6px}
  .ws :global(.wsb){display:flex;align-items:center;gap:9px;width:100%;padding:7px 10px;background:var(--surface);border:1px solid var(--line);border-radius:7px;color:var(--ink)}.ws :global(.wsb b){font-weight:600}
  nav{display:grid;gap:3px;flex:1;align-content:start}nav a,.me{display:flex;align-items:center;gap:11px;padding:7px 10px;border-radius:6px;color:var(--body);font-weight:400}nav a:hover,.me:hover{background:var(--mist);text-decoration:none}nav a.on{background:var(--cobalt-soft);color:var(--cobalt);font-weight:600}.n{margin-left:auto;background:var(--cobalt);color:var(--on);font:600 11px/18px 'IBM Plex Sans';min-width:18px;text-align:center;border-radius:9px;padding:0 5px}
  .me{border-top:1px solid var(--line);border-radius:0;padding-top:12px;line-height:1.3}.me b{color:var(--ink);font-weight:600}main{padding:26px clamp(16px,2.6vw,36px) 60px;min-width:0}.off{display:flex;gap:8px;align-items:center;background:var(--canary-soft);color:var(--canary-ink);padding:8px 14px;border-radius:6px;margin-bottom:18px}
  @media(max-width:760px){.sh{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr}aside{position:static;height:auto;flex-direction:row;flex-wrap:wrap;align-items:center;padding:10px 12px;gap:8px;border-right:0;border-bottom:1px solid var(--line)}.ws{flex:1;min-width:0}nav{order:3;flex:0 0 100%;display:flex;overflow-x:auto;scrollbar-width:none}nav a{padding:9px 10px;gap:7px;white-space:nowrap}.me{border:0;padding:6px}.me>span:last-child{display:none}}
</style>
