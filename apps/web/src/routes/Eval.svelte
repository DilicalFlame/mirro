<script lang="ts">
  import { api } from '../lib/api.ts'
  import { copyText, toasts } from '../lib/app.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  import Icon from '../ui/Icon.svelte'
  import Logo from '../ui/Logo.svelte'
  import Page from '../ui/Page.svelte'
  type S = { board_id: string } & Record<string, string>
  let s = $state.raw<S | null>(JSON.parse(sessionStorage.getItem('mirro_eval') ?? 'null')), off = $state(false), count = $state<number | null>(null), by = $state('…'), busy = $state(''), checks = $state.raw<{ text: string; ok: boolean | null; value: string }[]>([])
  const ROLES = [['owner', 'Everything', 'canary'], ['editor', 'Edit and run the facilitator', 'cobalt'], ['commenter', 'View and comment', 'ink'], ['viewer', 'View only', 'slate']]
  fetch('/api/status').then(r => r.json()).then(d => { off = !d.eval_hooks; by = d.instances.map((i: any) => i.id).join(' and ') || 'none' }).catch(() => {})
  const as = async (t: string, m: string, p: string, body?: unknown) => { const r = await fetch('/api' + p, { method: m, headers: { authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) } }
  async function look() { if (!s) return; const r = await as(s.viewer_token, 'GET', `/boards/${s.board_id}/objects`).catch(() => null); if (r?.status === 401 || r?.status === 404) { s = null; sessionStorage.removeItem('mirro_eval') } else if (r?.body) count = r.body.objects.length }
  $effect(() => { void s; void look(); const t = setInterval(look, 4000); return () => clearInterval(t) })
  async function start() { busy = 'new'; try { s = await api('POST', '/eval/session'); sessionStorage.setItem('mirro_eval', JSON.stringify(s)); checks = [] } catch (e) { toasts.fail(e) } busy = '' }
  async function fill() { busy = 'fill'; const { fillBoard } = await import('../lib/selfcheck.ts'); try { await fillBoard(s!, 2000) } catch (e) { toasts.fail(e) } await look(); busy = '' }
  async function self() { busy = 'check'; checks = []; const { selfCheck } = await import('../lib/selfcheck.ts'); try { await selfCheck(l => (checks = l)) } catch (e) { toasts.fail(e) } busy = '' }
  const curl = (role: string) => `curl -X POST ${location.origin}/api/boards/${s!.board_id}/objects -H "Authorization: Bearer ${s![role + '_token']}" -H "Content-Type: application/json" -d '{"type":"sticky","x":0,"y":0,"text":"Hello from curl"}'`
</script>
<svelte:head><title>Evaluation · Mirro</title></svelte:head>
{#if off}<Page icon="search" title="This page does not exist" text="Evaluation is switched off on this server."><a class="btn primary" href="/">Go to Mirro</a></Page>
{:else}<div class="pg"><div class="row" style="gap:18px"><Logo /><span class="tag y">Evaluation mode</span></div><main>
  <header class="between"><div><h1>Evaluation session</h1><p class="dim">One board, four people. Each button opens its own signed-in tab.</p></div><button class="btn primary" disabled={!!busy} onclick={start}>{busy === 'new' ? 'Starting' : 'New session'}</button></header>
  {#if s}<div class="card between f"><p><span class="small dim">Board</span><br /><b class="mono">{s.board_id}</b></p><p><span class="small dim">Objects</span><br /><b class="b">{count ?? '…'}</b></p><p><span class="small dim">Served by</span><br /><b class="b">{by}</b></p><button class="btn" disabled={!!busy} onclick={fill}>{busy === 'fill' ? 'Adding' : 'Add 2,000 objects'}</button></div>
    <div class="four">{#each ROLES as [r, t, c]}<div class="card p"><div class="row"><Avatar name={r} colour={c} size={30} /><span><b class="b" style="text-transform:capitalize">{r}</b><br /><span class="small dim">{t}</span></span></div><div class="tk between"><code class="cut">{s[r + '_token'].slice(0, 4)}••••••••{s[r + '_token'].slice(-4)}</code><button class="ib" aria-label="Copy the {r} token" onclick={() => copyText(s![r + '_token'], 'Token copied')}><Icon name="copy" size={15} /></button></div><a class="btn" target="_blank" rel="noopener" href="/b/{s.board_id}?token={s[r + '_token']}">Open board</a><button class="btn" onclick={() => copyText(curl(r), 'Command copied')}>Copy curl</button></div>{/each}</div>{/if}
  <div class="card c"><div class="between"><div><h3>Self check</h3><p class="small dim">Runs the main claims against this server, on a board of its own.</p></div><button class="btn" disabled={!!busy} onclick={self}>{busy === 'check' ? 'Running' : 'Run'}</button></div>{#if checks.length}<ul>{#each checks as k}<li class="between"><span class="row">{#if k.ok === null}<i class="dot" style="background:var(--canary)"></i>{:else}<Icon name={k.ok ? 'check' : 'alert'} size={16} />{/if}{k.text}</span><span class="dim small">{k.value}</span></li>{/each}</ul>{/if}</div>
</main></div>{/if}
<style>.pg{min-height:100dvh;background:var(--paper);padding:28px clamp(16px,4vw,48px)}main{max-width:1000px;margin:24px auto;display:grid;gap:14px}.f{padding:14px 18px;flex-wrap:wrap}.four{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}.p{padding:16px;display:grid;gap:9px}.tk{background:var(--paper);border-radius:6px;padding-left:10px}.c{padding:16px 18px}ul{margin-top:10px}li{padding:8px 0;border-top:1px solid var(--line)}li :global(svg){color:var(--cobalt)}</style>
