<script lang="ts">
  import { PALETTE, USER_COLOURS } from '@mirro/contracts'
  import { api } from '../lib/api.ts'
  import { plural, toasts, unsent, who } from '../lib/app.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  const u = $derived(who.me!.user); let name = $state(who.me!.user.name), err = $state(''), asks = $state(0)
  async function put(b: object, said?: string) { try { const user = await api('PATCH', '/me', b); who.me = { ...who.me!, user: { ...u, ...user } }; if (said) toasts.show(said) } catch (e) { toasts.fail(e) } }
  const words: Record<string, string> = { canary: 'Yellow', cobalt: 'Blue', ink: 'Black', slate: 'Grey', 'cobalt-deep': 'Dark blue' }
</script>
<svelte:head><title>Your account · Mirro</title></svelte:head>
<h1>Your account</h1><p class="dim small" style="margin-bottom:18px">Visible to people you share boards with</p>
<div class="st"><section class="card"><h2>Profile</h2><div class="row" style="gap:18px;margin-bottom:16px"><Avatar {name} colour={u.colour} size={56} /><div role="radiogroup" aria-label="Cursor colour"><span class="small dim">Cursor colour</span><div class="row" style="margin-top:6px">{#each USER_COLOURS as c}<button class="cl" role="radio" aria-checked={u.colour === c} aria-label={words[c]} style="background:{PALETTE[c]}" onclick={() => put({ colour: c })}></button>{/each}</div></div></div>
  <form class="two" onsubmit={e => { e.preventDefault(); err = name.trim() ? '' : 'Enter your name'; if (!err) void put({ name }, 'Your name was saved') }}><label class="field"><span>Name</span><input class="in" class:wrong={err} bind:value={name} maxlength="80" />{#if err}<span class="err" role="alert"><Icon name="alert" size={14} />{err}</span>{/if}</label><label class="field"><span>Email</span><input class="in" value={u.email ?? 'Guest'} readonly /></label><button class="btn primary" style="grid-column:2;justify-self:end">Save</button></form></section>
  <section class="card"><h2>Notify me about</h2><div class="row" style="gap:32px;flex-wrap:wrap">{#each [['mention', 'Mentions'], ['reply', 'Replies'], ['job', 'Finished facilitator jobs']] as [k, t]}<label class="row"><input type="checkbox" role="switch" class="sw" checked={u.notify?.[k] !== false} onchange={e => put({ notify: { [k]: e.currentTarget.checked } })} />{t}</label>{/each}</div></section>
  <div><button class="btn" onclick={() => { asks = unsent(); if (!asks) void who.logout() }}>Log out</button></div></div>
{#if asks}<Dialog title="{plural(asks, 'edit')} not sent yet" onclose={() => (asks = 0)}><p>This device holds {plural(asks, 'offline edit')} that {asks === 1 ? 'has' : 'have'} not reached Mirro. Open the board while you are online to send {asks === 1 ? 'it' : 'them'}. Logging out now loses {asks === 1 ? 'it' : 'them'}.</p><footer><button class="btn bad" onclick={() => who.logout()}>Log out anyway</button><button class="btn primary" data-focus onclick={() => (asks = 0)}>Wait</button></footer></Dialog>{/if}
<style>.st{display:grid;gap:16px;max-width:640px}section{padding:18px 22px 20px}h2{margin-bottom:12px}.two{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}.cl{width:22px;height:22px;border-radius:50%}.cl[aria-checked=true]{box-shadow:0 0 0 2px var(--surface),0 0 0 4px var(--ink)}@media(max-width:520px){.two{grid-template-columns:1fr}.two .btn{grid-column:1!important}}</style>
