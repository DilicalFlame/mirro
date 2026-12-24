<script lang="ts">
  import { TEMPLATES, type Template } from '@mirro/board'
  import { ROLE_WORDS, type Role } from '@mirro/contracts'
  import { api } from '../lib/api.ts'
  import { router, toasts } from '../lib/app.svelte.ts'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import Sketch from '../ui/Sketch.svelte'
  let { w, onclose }: { w: { id: string; name: string }; onclose: () => void } = $props()
  const words = { blank: 'Untitled board', retro: 'Retro', journey: 'User journey', system: 'System design', brainstorm: 'Brainstorm', decision: 'Decision log' }
  const suggest = (t: Template) => (t === 'blank' ? words[t] : `${words[t]}, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`), asked = router.q('template') as Template
  let kind = $state<Template>(asked in words ? asked : 'retro'), name = $state(''), own = $state(false), busy = $state(false), given = $state<Role | null>('editor'), access = $state<Role | null | undefined>(undefined)
  $effect(() => { if (!own) name = suggest(kind) })
  api('GET', '/workspaces/' + w.id).then(x => (given = x.default_access)).catch(() => {})
  const now = $derived(access === undefined ? given : access)
  async function make(e: Event) { e.preventDefault(); if (busy) return; busy = true; try { const b = await api('POST', `/workspaces/${w.id}/boards`, { title: name.trim() || suggest(kind), template: kind, ...(access === undefined ? {} : { workspace_access: access }) }); router.go('/b/' + b.id, true) } catch (x) { toasts.fail(x); busy = false } }
</script>
<Dialog title="New board" {onclose} wide={580}><form onsubmit={make}>
  <label class="field"><span>Board name</span><input class="in" data-focus bind:value={name} oninput={() => (own = true)} onfocus={e => e.currentTarget.select()} maxlength="80" /></label>
  <span class="label" id="sf">Start from</span><div class="g" role="radiogroup" aria-labelledby="sf">{#each TEMPLATES as t}<button type="button" class="card" role="radio" aria-checked={kind === t.id} onclick={() => (kind = t.id)}><Sketch kind={t.id} /><b class="b">{t.name}</b>{#if kind === t.id}<i><Icon name="check" size={12} /></i>{/if}</button>{/each}</div>
  <div class="between" style="margin-top:18px"><Menu label="Who can open it" cls="pick">{#snippet trigger()}<span class="row dim small"><Icon name={now ? 'users' : 'lock'} size={16} />{now ? `Everyone in ${w.name} can ${({ viewer: 'view', commenter: 'comment', editor: 'edit' } as any)[now]}` : 'Private to you'}<Icon name="down" size={13} /></span>{/snippet}{#snippet children(close)}{#each ['editor', 'commenter', 'viewer', null] as const as r}<button type="button" role="menuitemradio" aria-checked={now === r} onclick={() => { access = r; close() }}>{r ? `Everyone in ${w.name}: ${ROLE_WORDS[r].name.toLowerCase()}` : 'Private to you'}</button>{/each}{/snippet}</Menu>
    <div class="row"><button type="button" class="btn" onclick={onclose}>Cancel</button><button class="btn primary">{busy ? 'Creating' : 'Create'}</button></div></div>
</form></Dialog>
<style>.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.g button{position:relative}.g b{display:block;padding:8px 12px;font-size:13px}.g button:hover{border-color:var(--muted)}.g [aria-checked=true]{border-color:var(--cobalt);box-shadow:0 0 0 1px var(--cobalt)}i{position:absolute;right:8px;top:8px;background:var(--cobalt);color:var(--on);border-radius:50%;padding:3px}</style>
