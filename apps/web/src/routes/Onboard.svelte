<script lang="ts">
  import { ROLE_WORDS } from '@mirro/contracts'
  import { ApiError, api } from '../lib/api.ts'
  import { copyText, router, toasts, who } from '../lib/app.svelte.ts'
  import Emails from '../ui/Emails.svelte'
  import Icon from '../ui/Icon.svelte'
  import Logo from '../ui/Logo.svelte'
  let name = $state(''), slug = $state(''), own = $state(false), emails = $state<string[]>([]), role = $state<'editor' | 'commenter' | 'viewer'>('editor'), errs = $state<Record<string, string>>({}), busy = $state(false), links = $state<{ email: string; url: string }[] | null>(null), made = $state(''), box: any
  const make = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36)
  $effect(() => { if (!own) slug = make(name) })
  const go = () => { const t = router.q('template'); router.go(`/w/${made}${t ? `?new=1&template=${t}` : ''}`) }
  async function send(e: Event) {
    e.preventDefault(); errs = {}; if (!name.trim()) { errs = { name: 'Enter a name' }; return } if (!box.take()) return
    busy = true
    try {
      const w = await api('POST', '/workspaces', { name, ...(own && slug ? { slug } : {}) }); made = w.slug; localStorage.setItem('mirro:last', w.slug)
      const inv = emails.length ? (await api('POST', `/workspaces/${w.id}/invites`, { emails, role })).items : []; await who.load(true); if (inv.length) links = inv; else go()
    } catch (x) { const e = x as ApiError; errs = Object.keys(e.fields).length ? e.fields : { name: e.message }; if (e.more.suggestion) { errs = { slug: `${e.message} ${e.more.suggestion} is free.` }; slug = e.more.suggestion; own = true } }
    busy = false
  }
</script>
<svelte:head><title>Name your workspace · Mirro</title></svelte:head>
<div class="pg"><Logo href={who.me?.workspaces[0] ? `/w/${who.me.workspaces[0].slug}` : '/'} />
  {#if links}<main class="card"><h1>Send these links</h1><p class="dim">Mirro does not send email. Each link works for the person it names, for 14 days.</p>
    <ul>{#each links as l}<li class="between"><span class="cut">{l.email}</span><button class="btn" onclick={() => copyText(l.url, `Link for ${l.email} copied`)}><Icon name="copy" size={15} />Copy link</button></li>{/each}</ul>
    <button class="btn primary wide" onclick={go}>Go to your boards</button></main>
  {:else if who.me?.user.guest}<main class="card"><h1>Create an account first</h1><p class="dim">You are here as a guest. An account lets you make a workspace of your own.</p><a class="btn primary wide" href="/signup?next=/w/new">Create an account</a></main>
  {:else}<main class="card"><form onsubmit={send} novalidate><h1>Name your workspace</h1><p class="dim">A workspace holds your team’s boards and members.</p>
    <!-- svelte-ignore a11y_autofocus -->
    <label class="field"><span>Workspace name</span><input class="in" class:wrong={errs.name} bind:value={name} maxlength="80" autofocus />{#if errs.name}<span class="err" role="alert"><Icon name="alert" size={14} />{errs.name}</span>{/if}</label>
    <label class="addr small dim">{location.host}/w/<input aria-label="Address" bind:value={slug} oninput={() => { own = true; slug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '') }} placeholder="your-team" size={Math.max(9, slug.length)} /></label>{#if errs.slug}<span class="err" role="alert"><Icon name="alert" size={14} />{errs.slug}</span>{/if}
    <div class="field" style="margin-top:18px"><span class="label">Invite teammates (optional)</span><Emails bind:this={box} bind:list={emails} label="Invite teammates" /></div>
    <div class="field" role="radiogroup" aria-label="They join as"><span class="label">They join as</span><div class="row">{#each ['editor', 'commenter', 'viewer'] as const as r}<button type="button" class="chip" role="radio" aria-checked={role === r} onclick={() => (role = r)}>{ROLE_WORDS[r].name}</button>{/each}</div><span class="hint">{ROLE_WORDS[role].short}</span></div>
    <button class="btn primary wide">{busy ? 'Creating workspace' : 'Create workspace'}</button></form></main>{/if}
</div>
<style>.pg{min-height:100dvh;background:var(--paper);padding:28px clamp(16px,4vw,48px)}main{max-width:460px;margin:5vh auto;padding:28px}h1{margin-bottom:6px}p{margin-bottom:22px}.addr{display:flex;align-items:center;margin-top:-8px}.addr input{border:0;border-bottom:1px dashed var(--edge);font-weight:600;color:var(--ink);padding:1px 2px;background:none}ul{display:grid;gap:10px;margin-bottom:22px}</style>
