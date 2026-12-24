<script module lang="ts">
  /** The open board, if any, offers its own objects. */
  export const here: { find: ((q: string) => { id: string; text: string; go: () => void }[]) | null } = { find: null }
</script>
<script lang="ts">
  import { TEMPLATES } from '@mirro/board'
  import { api } from '../lib/api.ts'
  import { ago, router, who } from '../lib/app.svelte.ts'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  let { onclose }: { onclose: () => void } = $props()
  const me = who.me!, w = me.workspaces.find(x => x.slug === localStorage.getItem('mirro:last')) ?? me.workspaces[0], seen: any[] = w ? JSON.parse(localStorage.getItem(`mirro:list:${me.user.id}:${w.id}:`) ?? '[]') : []
  let q = $state(''), got = $state.raw<any[]>(seen.slice(0, 6)), at = $state(0), wait: any
  const maker = w && (w.role === 'editor' || w.role === 'owner'), hit = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  function ask() { at = 0; got = seen.filter(b => hit(b.title)).slice(0, 6); clearTimeout(wait); if (w) wait = setTimeout(async () => { const s = q; try { const r = await api('GET', `/workspaces/${w.id}/boards?q=${encodeURIComponent(s)}`); if (s === q) got = r.items.slice(0, 8) } catch { /* what is in memory stays */ } }, 120) }
  ask()
  const rows = $derived.by(() => {
    const go = (h: string) => () => router.go(h), l: { group: string; icon: string; text: string; side?: string; run: () => void }[] = got.map(b => ({ group: 'Boards', icon: 'board', text: b.title, side: 'Edited ' + ago(b.updated_at), run: go('/b/' + b.id) }))
    if (q.trim().length > 1) for (const o of here.find?.(q.trim()) ?? []) l.push({ group: 'On this board', icon: 'sticky', text: o.text, run: o.go })
    if (maker) { l.push(...TEMPLATES.filter(t => (q ? hit('new board ' + t.name) : t.id === 'retro')).slice(0, 3).map(t => ({ group: 'Actions', icon: 'plus', text: t.id === 'blank' ? 'New blank board' : `New board from the ${t.name} template`, run: go(`/w/${w.slug}?new=1&template=${t.id}`) }))) }
    if (w?.role === 'owner' && hit(`invite someone to ${w.name} members`)) l.push({ group: 'Actions', icon: 'users', text: `Invite someone to ${w.name}`, run: go(`/w/${w.slug}/members?invite=1`) })
    if (w && hit('trash settings members')) l.push({ group: 'Actions', icon: 'users', text: 'See members', run: go(`/w/${w.slug}/members`) })
    return l
  })
  const pick = (r?: { run: () => void }) => { if (r) { onclose(); r.run() } }
  function key(e: KeyboardEvent) { if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(at + 1, rows.length - 1) } else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(at - 1, 0) } else if (e.key === 'Enter') { e.preventDefault(); pick(rows[at]) } }
</script>
<Dialog title="Search" {onclose} wide={560} bare>
  <label class="row s"><Icon name="search" /><input data-focus role="combobox" aria-expanded="true" aria-controls="res" aria-activedescendant="r{at}" aria-label="Search boards and actions" placeholder="Search boards and actions" bind:value={q} oninput={ask} onkeydown={key} /><kbd>Esc</kbd></label>
  <div id="res" role="listbox" aria-label="Results">{#each rows as r, i}{#if !i || rows[i - 1].group !== r.group}<p class="small b g">{r.group}</p>{/if}<button role="option" id="r{i}" aria-selected={at === i} tabindex="-1" onpointermove={() => (at = i)} onclick={() => pick(r)}><Icon name={r.icon} /><span class="cut grow" class:b={r.group === 'Boards'}>{r.text}</span>{#if r.side}<span class="small dim">{r.side}</span>{/if}</button>{:else}<p class="dim" style="padding:16px 20px">Nothing matches “{q}”.</p>{/each}</div>
  <p class="small dim ft">Up and down to move, Enter to open</p>
</Dialog>
<style>.s{padding:14px 18px;border-bottom:1px solid var(--line);gap:12px}.s input{border:0;outline:0;flex:1;font-size:16px;min-width:0}#res{padding:6px;max-height:min(420px,60vh);overflow:auto}.g{padding:10px 12px 5px;color:var(--slate)}button{display:flex;align-items:center;gap:12px;width:100%;padding:9px 12px;border-radius:6px}[aria-selected=true]{background:var(--cobalt-soft)}.ft{border-top:1px solid var(--line);padding:9px 18px}</style>
