<script lang="ts">
  import { http } from '@mirro/contracts'
  import { ApiError, api } from '../lib/api.ts'
  import { router, safeNext, who } from '../lib/app.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  import Logo from '../ui/Logo.svelte'
  let { id }: { id: string } = $props()
  const up = $derived(id === 'signup'), next = $derived(safeNext(router.q('next'))), other = $derived((up ? '/login' : '/signup') + location.search)
  let v = $state({ name: '', email: '', password: '' }), errs = $state<Record<string, string>>({}), top = $state(''), busy = $state(false), show = $state(false), from = $state(''), form: HTMLFormElement
  $effect(() => { document.title = up ? 'Create your account · Mirro' : 'Log in · Mirro' })
  $effect(() => { const t = next && /^\/invite\/([\w-]+)/.exec(next)?.[1]; if (t) api('GET', '/invites/' + t).then(i => { from = `Invited to ${i.board?.title ?? i.workspace} by ${i.invited_by}`; if (i.email && !v.email) v.email = i.email }).catch(() => {}) })
  function check(f?: string) { // rules appear when a field is left, below that field
    const r = (up ? http.signup : http.login).safeParse(v), all: Record<string, string> = {}
    if (!r.success) for (const i of r.error.issues) all[String(i.path[0])] ??= String(i.path[0]) === 'name' ? 'Enter your name' : i.message
    if (!up) { if (!v.email.trim()) all.email = 'Enter your email'; if (!v.password) all.password = 'Enter your password' }
    if (f) { const { [f]: _, ...rest } = errs; errs = all[f] && (v as any)[f] ? { ...rest, [f]: all[f] } : rest } else errs = all
    return !Object.keys(all).length
  }
  const first = () => setTimeout(() => form.querySelector<HTMLElement>('.wrong')?.focus())
  async function send(e: Event) {
    e.preventDefault(); top = ''; if (!check()) return first()
    busy = true
    try { await api('POST', up ? '/auth/signup' : '/auth/login', up ? v : { email: v.email, password: v.password }); sessionStorage.removeItem('mirro_token'); await who.load(true); if (!next) { const t = router.q('template'), w = who.me!.workspaces[0]; router.go(w ? `/w/${w.slug}${t ? `?new=1&template=${t}` : ''}` : who.me!.shared && !t ? '/shared' : '/w/new' + (t ? '?template=' + t : ''), true) } }
    catch (x) { const e = x as ApiError; if (e.status === 0) top = 'You are offline. What you typed is kept, so try again when the connection returns.'; else if (Object.keys(e.fields).length) { errs = e.fields; first() } else { top = e.message; if (!up) { v.password = ''; setTimeout(() => form.querySelector<HTMLInputElement>('[name=password]')?.focus()) } } }
    busy = false
  }
</script>
{#snippet err(f: string)}{#if errs[f]}<span class="err" id="e-{f}" role="alert"><Icon name="alert" size={14} /><span>{#if f === 'email' && errs[f].endsWith('Log in?')}{errs[f].slice(0, -7)}<a href={other}>Log in?</a>{:else}{errs[f]}{/if}</span></span>{/if}{/snippet}
<div class="two">
  <aside><Logo />
    <div class="pic" aria-hidden="true"><span class="note a">What slowed<br />us down?</span><span class="note w">Staging was broken<br />on Tuesday</span><span class="note c">Fix the seed job</span><span class="bx d">Collect</span><i></i><span class="bx e">Decide</span><svg class="cur" width="14" height="18" viewBox="0 0 14 18"><path d="M1 1v14l4-3.500 6-.4z" fill="#2348D6" stroke="#fff" /></svg><b>Ben</b></div>
    <p>Boards your whole team can change at the same time.</p></aside>
  <main><form bind:this={form} onsubmit={send} novalidate>
    <h1>{up ? 'Create your account' : 'Log in'}</h1>{#if from}<p class="dim from">{from}</p>{/if}
    {#if top}<p class="top" role="alert"><Icon name="alert" size={16} />{top}</p>{/if}
    {#if up}<label class="field"><span>Your name</span><input class="in" class:wrong={errs.name} name="name" autocomplete="name" bind:value={v.name} onblur={() => check('name')} aria-invalid={!!errs.name} aria-describedby="e-name" />{#if errs.name}{@render err('name')}{:else}<span class="hint">Shown beside your cursor</span>{/if}</label>{/if}
    <label class="field"><span>Email</span><input class="in" class:wrong={errs.email} name="email" type="email" autocomplete="email" bind:value={v.email} onblur={() => up && check('email')} aria-invalid={!!errs.email} aria-describedby="e-email" />{@render err('email')}</label>
    <div class="field"><label class="label" for="pw">Password</label><span class="pw"><input id="pw" class="in" class:wrong={errs.password} name="password" type={show ? 'text' : 'password'} autocomplete={up ? 'new-password' : 'current-password'} bind:value={v.password} onblur={() => up && check('password')} aria-invalid={!!errs.password} aria-describedby="e-password" /><button type="button" class="ib" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onclick={() => (show = !show)}><Icon name="eye" /></button></span>{@render err('password')}</div>
    <button class="btn primary wide">{busy ? (up ? 'Creating account' : 'Logging in') : up ? 'Create account' : 'Log in'}</button>
    <p class="dim alt">{up ? 'Already have an account?' : 'New to Mirro?'} <a href={other}>{up ? 'Log in' : 'Create an account'}</a></p>
  </form></main>
</div>
<style>
  .two{display:grid;grid-template-columns:minmax(300px,43%) 1fr;min-height:100dvh}aside{background:var(--paper);padding:32px clamp(24px,4vw,56px);display:flex;flex-direction:column;justify-content:space-between}aside p{font-size:18px;color:var(--slate);max-width:26em;padding-bottom:6vh}
  main{background:var(--surface);display:grid;place-items:center;padding:32px 20px}form{width:min(360px,100%)}h1{font-size:26px;margin-bottom:8px}.from{margin-bottom:8px}form>:nth-child(2):not(.from):not(.top){margin-top:20px}.from+*{margin-top:14px}.top{display:flex;gap:8px;align-items:center;background:var(--bad-soft);color:var(--bad);padding:10px 14px;border-radius:6px;margin:12px 0 18px}.alt{text-align:center;margin-top:18px}.pw{position:relative;display:block}.pw .ib{position:absolute;right:2px;top:2px}.pw .in{padding-right:44px}
  .pic{position:relative;height:270px;max-width:440px;width:100%;font-size:12.5px;text-align:center;margin:auto 0}.pic span{position:absolute;display:grid;place-items:center;line-height:1.35}.note{width:104px;height:100px;box-shadow:0 5px 0 -2px rgba(23,26,33,.09)}.a{left:2%;top:28px}.w{color:var(--ink);left:36%;top:0;background:var(--surface)}.c{left:70%;top:42px}.bx{width:112px;height:50px;border:2px solid var(--ink);border-radius:7px;background:var(--surface);font-weight:600;top:190px;color:var(--ink)}.d{left:8%}.e{left:58%;background:var(--cobalt-soft);border-color:var(--cobalt)}i{position:absolute;top:214px;left:calc(8% + 112px);right:42%;border-top:2px solid var(--slate)}.cur{position:absolute;left:57%;top:176px}.pic b{position:absolute;left:61%;top:191px;background:var(--cobalt);color:var(--on);border-radius:4px;padding:0 7px;font-size:11px}
  @media(max-width:760px){.two{grid-template-columns:1fr;grid-template-rows:auto 1fr}aside{padding:20px}aside p,.pic{display:none}main{place-items:start center;padding-top:40px}}
</style>
