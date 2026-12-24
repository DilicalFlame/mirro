<script lang="ts">
  import { ApiError, api } from '../lib/api.ts'
  import { router, who } from '../lib/app.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  import Page from '../ui/Page.svelte'
  let { id }: { id: string } = $props()
  let l = $state<any>(null), off = $state<string | null>(null), name = $state(localStorage.getItem('mirro_guest_name') ?? ''), err = $state(''), busy = $state(false)
  const gone = (e: ApiError) => { if (e.status === 410 || e.status === 404) off = e.more.by ?? ''; else err = e.message }
  api('GET', '/share/' + id).then(x => { l = x; if (who.me) void join() }, gone) // someone signed in goes straight through as themselves
  async function join(e?: Event) {
    e?.preventDefault(); if (!who.me && !name.trim()) { err = 'Enter a name. Others see it beside your cursor.'; return }
    busy = true; err = ''
    try { const r = await api('POST', `/share/${id}/join`, who.me ? {} : { name }); if (!who.me) { localStorage.setItem('mirro_guest_name', name.trim()); await who.load(true) } router.go('/b/' + r.board_id, true) } catch (x) { gone(x as ApiError) }
    busy = false
  }
  const allows = { viewer: 'Can view', commenter: 'Can comment', editor: 'Can edit', owner: 'Can edit' } as Record<string, string>
</script>
<svelte:head><title>{l ? l.title : 'Shared board'} · Mirro</title></svelte:head>
{#if off !== null}<Page icon="unlink" title="This link no longer works" text="It was turned off or has expired. Ask {off || 'the person who sent it'} for a new one."><a class="btn primary" href="/">Go to Mirro</a></Page>
{:else}<div class="bg"><div class="grid" aria-hidden="true">{#each [3, 5, 2] as n}<div>{#each Array(n)}<i class="note"></i>{/each}</div>{/each}</div>
  {#if l && !who.me}<main class="card"><img src="/logo.svg" alt="" width="24" height="24" /><h1>{l.title}</h1><p class="dim">Shared by {l.shared_by ?? 'a teammate'} from {l.workspace}</p><p><span class="tag">{allows[l.role]}</span></p>
    <form onsubmit={join}><!-- svelte-ignore a11y_autofocus --><label class="field"><span>Your name</span><input class="in" class:wrong={err} bind:value={name} autocomplete="name" maxlength="80" autofocus />{#if err}<span class="err" role="alert"><Icon name="alert" size={14} />{err}</span>{:else}<span class="hint">Others see this beside your cursor</span>{/if}</label><button class="btn primary wide">{busy ? 'Joining' : 'Join as guest'}</button></form>
    <p class="dim alt">Have an account? <a href="/login?next=/s/{id}">Log in</a></p></main>{:else if err}<main class="card"><p class="err">{err}</p><button class="btn" onclick={() => join()}>Try again</button></main>{/if}</div>{/if}
<style>.bg{min-height:100dvh;display:grid;place-items:center;position:relative;overflow:hidden;padding:16px}.grid{position:absolute;inset:8% 12%;display:grid;grid-template-columns:repeat(3,1fr);gap:24px;filter:blur(5px);opacity:.35}.grid div{border:1px solid var(--edge);background:var(--surface);padding:18px;display:grid;grid-template-columns:repeat(auto-fill,96px);grid-auto-rows:90px;gap:14px}main{position:relative;padding:26px;width:min(360px,100%);box-shadow:var(--deep);display:grid;gap:8px}h1{margin-top:4px}form{margin-top:12px}.alt{text-align:center;margin-top:8px}</style>
