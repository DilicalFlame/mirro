<script lang="ts">
  import { ROLE_WORDS, can, type Role } from '@mirro/contracts'
  import { ApiError, api } from '../lib/api.ts'
  import { copyText, plural, toasts, who } from '../lib/app.svelte.ts'
  import type { Details } from '../sync/session.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import RoleMenu from '../ui/RoleMenu.svelte'
  /** Opens from a board and from the list of boards. */
  let { d, onclose, onaccess }: { d: Details; onclose: () => void; onaccess: (r: Role | null) => void } = $props()
  type U = { id: string; name: string; colour: string; email?: string; guest?: boolean }
  type M = { user: U; role: Role; via: string; given: Role | null }
  type I = { id: string; email: string; role: Role }
  const own = $derived(can(d.role, 'board.share')), me = who.me!.user.id, GIVEN = ['editor', 'commenter', 'viewer'] as const
  const word: Record<string, string> = { viewer: 'can view', commenter: 'can comment', editor: 'can edit', owner: 'is an owner' }
  let items = $state.raw<M[] | null>(null), invites = $state.raw<I[]>([]), requests = $state.raw<{ user: U; role: Role }[]>([]), links = $state.raw<any[]>([]), team = $state.raw<M[]>([])
  let q = $state(''), chosen = $state.raw<M | null>(null), role = $state<Role>('editor'), err = $state(''), busy = $state(false), kind = $state<Role>('editor'), last = $state<number | null>(null), urls = $state.raw<Record<string, string>>({})
  const load = () => Promise.all([api('GET', `/boards/${d.id}/members`).then(r => { items = r.items; invites = r.invites ?? []; requests = r.requests ?? [] }), own && api('GET', `/boards/${d.id}/links`).then(r => (links = r.items)), own && d.workspace.role && api('GET', `/workspaces/${d.workspace.id}/members`).then(r => (team = r.items))]).catch(e => toasts.fail(e))
  void load(); $effect(() => { const f = (e: any) => { if (e.t === 'notification' || e.t === 'again') void load() }; who.heard.add(f); return () => who.heard.delete(f) }) // someone may ask while this is open
  const run = async (f: () => Promise<unknown>) => { try { await f() } catch (e) { toasts.fail(e) } await load() }

  const emails = $derived([...new Set(q.split(/[\s,;<>]+/).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).map(x => x.toLowerCase()))])
  const found = $derived(q.trim() && !chosen ? team.filter(t => t.user.id !== me && (t.user.name + ' ' + t.user.email).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 5) : [])
  async function give(u: U, r: Role) { const got = (await api('PUT', `/boards/${d.id}/members/${u.id}`, { role: r })).role as Role; if (got === r) toasts.show(`${u.name} ${word[r]}`, { icon: 'check' }); else toasts.show(`${u.name} still ${word[got]}`, { detail: `Everyone in ${d.workspace.name} ${word[d.workspace_access ?? 'viewer']}. Lower that first.` }) }
  async function add(e: Event) {
    e.preventDefault(); err = ''; const one = chosen ?? (emails.length ? null : found[0])
    if (!one && !emails.length) { err = q.trim() ? 'No one here has that name. Type their full email address to invite them.' : 'Type an email address or a name'; return }
    busy = true
    try {
      if (one) await give(one.user, role)
      else {
        const r = await api('POST', `/boards/${d.id}/invites`, { emails, role }) as { added: { user: U; role: Role }[]; items: (I & { url: string })[] }
        urls = { ...urls, ...Object.fromEntries(r.items.map(i => [i.id, i.url])) }
        if (r.added.length) toasts.show(r.added.length === 1 ? `${r.added[0].user.name} ${word[r.added[0].role]}` : `${r.added.length} people were added`, { icon: 'check' })
        if (r.items.length === 1) await copyText(r.items[0].url, `Invite link for ${r.items[0].email} copied`)
      }
      q = ''; chosen = null
    } catch (x) { err = (x as ApiError).message }
    busy = false; void load()
  }
  /** Only a hash of a link is stored. One made earlier is replaced by a fresh one. */
  const again = (i: I) => run(async () => { let url = urls[i.id]; if (!url) { const r = await api('POST', `/boards/${d.id}/invites`, { emails: [i.email], role: i.role }); const n = r.items[0]; if (!n) return toasts.show(`${r.added[0].user.name} ${word[r.added[0].role]}`, { icon: 'check' }); url = n.url; urls = { ...urls, [n.id]: url } } await copyText(url, `Invite link for ${i.email} copied`) })
  const off = (u: U) => run(async () => { await api('DELETE', `/boards/${d.id}/members/${u.id}`); toasts.show(`${u.name} was removed`, { detail: links.length ? 'They can come back with a share link while it is on.' : undefined }) })
  const drops = (m: M) => (m.user.id === me || m.via === 'workspace' ? undefined : { label: d.workspace_access && team.some(t => t.user.id === m.user.id) ? 'Remove the role given here' : 'Remove from this board', run: () => off(m.user) })
  const copy = () => run(async () => { const had = !last && links.find(l => l.role === kind && !l.expires_at), l = had || (await api('POST', `/boards/${d.id}/links`, { role: kind, expires_at: last ? new Date(Date.now() + last * 864e5).toISOString() : null })); await copyText(l.url, `Link copied. Anyone who has it ${word[kind]}.`) })
</script>
<Dialog title="Share {d.title}" {onclose} wide={540}>
  {#if own}<form class="add" onsubmit={add}><div class="row"><div class="in row grow" class:wrong={err}><input data-focus placeholder="Email address or name" aria-label="Add people by email or name" aria-describedby="sh-e" bind:value={q} oninput={() => { chosen = null; err = '' }} autocomplete="off" autocapitalize="off" /><RoleMenu value={role} roles={GIVEN} label="They join as" onpick={r => (role = r!)} /></div><button class="btn primary" disabled={busy}>{busy ? 'Inviting' : 'Invite'}</button></div>
      <p class={err ? 'err' : 'hint'} id="sh-e" role={err ? 'alert' : undefined}>{err || `They join this board only, not ${d.workspace.name}.`}</p>
      {#if found.length}<div class="float fd">{#each found as f (f.user.id)}<button type="button" onclick={() => { chosen = f; q = f.user.name }}><Avatar name={f.user.name} colour={f.user.colour} size={24} /><span class="grow cut">{f.user.name}</span><span class="small dim cut">{f.user.email}</span></button>{/each}</div>{/if}</form>
    {#each requests as r (r.user.id)}<div class="rq between"><span class="row" style="gap:11px;min-width:0"><Avatar name={r.user.name} colour={r.user.colour} size={28} /><span class="cut"><b class="b">{r.user.name}</b> asks to {({ editor: 'edit', commenter: 'comment', viewer: 'view' } as any)[r.role]}<br /><span class="small dim">{r.user.email ?? 'Guest'}</span></span></span><span class="row"><button class="link" onclick={() => run(() => api('DELETE', `/boards/${d.id}/access-requests/${r.user.id}`))}>Not now</button><button class="btn primary" onclick={() => run(() => give(r.user, r.role))}>Allow</button></span></div>{/each}
  {:else}<p class="dim" style="margin-bottom:12px">Only owners can change who has access.</p>{/if}
  <ul class="pp">{#each items ?? [] as m (m.user.id)}<li class="between"><span class="row" style="gap:11px;min-width:0"><Avatar name={m.user.name} colour={m.user.colour} size={28} /><span class="cut">{m.user.name}{m.user.id === me ? ' (you)' : ''}{#if m.via === 'link'}<span class="small dim">, through a link</span>{/if}{#if m.user.email}<br /><span class="small dim">{m.user.email}</span>{/if}</span></span><RoleMenu value={m.role} roles={m.user.guest ? GIVEN : undefined} label="Role of {m.user.name}" disabled={!own} onpick={r => run(() => give(m.user, r!))} remove={drops(m)} /></li>{/each}
    {#if !items}{#each Array(3)}<li><div class="skel" style="height:28px"></div></li>{/each}{/if}
    {#each invites as i (i.id)}<li class="between"><span class="row" style="gap:11px;min-width:0"><span class="ml"><Icon name="mail" size={15} /></span><span class="cut">{i.email}<br /><span class="small dim">{ROLE_WORDS[i.role].name}, has not joined yet</span></span></span><span class="row"><button class="btn" onclick={() => again(i)}><Icon name="copy" size={15} />Copy link</button><button class="ib" aria-label="Cancel the invite for {i.email}" title="Cancel invite" onclick={() => run(() => api('DELETE', '/invites/' + i.id))}><Icon name="close" size={14} /></button></span></li>{/each}
    <li class="between"><span class="row" style="gap:11px;min-width:0"><span class="ml"><Icon name={d.workspace_access ? 'users' : 'lock'} size={16} /></span><span class="cut">Everyone in {d.workspace.name}</span></span><RoleMenu value={d.workspace_access} roles={GIVEN} none label="Everyone in {d.workspace.name}" disabled={!own} onpick={r => run(async () => { await api('PATCH', '/boards/' + d.id, { workspace_access: r }); onaccess(r) })} /></li></ul>
  {#if invites.length}<p class="hint" style="margin-top:10px">Mirro does not send email. Copy each link and send it yourself; it works for one person, for 14 days.</p>{/if}
  {#if own}<div class="lk">{#if !d.links_allowed}<p class="dim small">Share links are turned off in {d.workspace.name}.</p>{:else}
      <div class="between"><span class="row" style="gap:11px;min-width:0"><span class="ml"><Icon name="link" size={16} /></span><span><span class="row" style="gap:2px">Anyone with the link: <RoleMenu value={kind} roles={GIVEN} label="What the link allows" onpick={r => (kind = r!)} /></span><Menu label="When the link ends" cls="pick end">{#snippet trigger()}<span class="row small dim" style="gap:4px">No account needed. {last ? `Ends in ${last} days` : 'Does not end'}<Icon name="down" size={13} /></span>{/snippet}{#snippet children(close)}{#each [[null, 'Does not end'], [7, 'Ends in 7 days'], [30, 'Ends in 30 days']] as const as [n, t]}<button role="menuitemradio" aria-checked={last === n} onclick={() => { last = n; close() }}><span style="width:16px;color:var(--cobalt)">{#if last === n}<Icon name="check" size={15} />{/if}</span>{t}</button>{/each}{/snippet}</Menu></span></span><button class="btn" onclick={copy}><Icon name="copy" size={15} />Copy link</button></div>
      {#if links.length}<ul class="pp ls">{#each links as l (l.id)}<li class="between"><span class="grow cut small"><b class="b">{l.role === 'editor' ? 'Can edit' : l.role === 'commenter' ? 'Can comment' : 'Can view'}</b><span class="dim">, {l.expires_at ? `ends ${new Date(l.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : l.uses ? `opened by ${plural(l.uses, 'person', 'people')}` : 'not opened yet'}</span></span><button class="link small" onclick={() => copyText(l.url, 'Link copied')}>Copy</button><button class="link bad small" onclick={() => run(() => api('DELETE', '/links/' + l.id))}>Turn off</button></li>{/each}</ul>{/if}{/if}</div>{/if}
  <footer><button class="btn primary" onclick={onclose}>Done</button></footer></Dialog>
<style>.add{position:relative;margin-bottom:14px}.add input{border:0;outline:0;flex:1;min-width:0;background:none}.add .in{padding:0 4px 0 11px}.fd{position:absolute;left:0;right:0;top:40px;z-index:3;padding:5px}.fd button{display:flex;gap:9px;align-items:center;width:100%;padding:6px 8px;border-radius:5px}.fd button:hover,.fd button:focus{background:var(--cobalt-soft);outline:0}
  .rq{background:var(--canary-soft);border-radius:8px;padding:10px 12px;margin-bottom:10px;line-height:1.35}.rq .row:last-child{gap:14px;flex:none}.pp{display:grid;gap:10px;line-height:1.35}.pp li{min-height:34px}.ml{display:grid;place-items:center;flex:none;width:28px;height:28px;border-radius:50%;background:var(--paper);color:var(--slate)}.lk{border-top:1px solid var(--line);margin-top:16px;padding-top:14px}.ls{margin:10px 0 0 39px;gap:2px}.ls li{min-height:28px}.lk :global(.end){min-height:22px;margin-left:-6px}</style>
