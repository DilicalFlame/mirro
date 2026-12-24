<script module lang="ts">
  /** Drafts outlive the panel, until they are sent. */
  const drafts = new Map<string, { text: string; who: [string, string][] }>()
</script>
<script lang="ts">
  import { ROLE_WORDS, type Person } from '@mirro/contracts'
  import { api } from '../lib/api.ts'
  import { toasts } from '../lib/app.svelte.ts'
  import type { Session } from '../sync/session.svelte.ts'
  import Avatar from '../ui/Avatar.svelte'
  let { s, draft, label, placeholder, send, cancel, start = '', focus = false }: { s: Session; draft: string; label: string; placeholder: string; send: (body: string, mentions: string[]) => Promise<unknown>; cancel?: () => void; start?: string; focus?: boolean } = $props()
  // svelte-ignore state_referenced_locally
  const had = drafts.get(draft), seed = [...start.matchAll(/@\{(u_\w+)\}/g)].map(m => [s.names.get(m[1])?.name ?? 'someone', m[1]] as [string, string])
  // svelte-ignore state_referenced_locally
  let text = $state(had?.text ?? start.replace(/@\{(u_\w+)\}/g, (_, i) => '@' + (s.names.get(i)?.name ?? 'someone'))), chosen = new Map<string, string>(had?.who ?? seed), el: HTMLTextAreaElement, list = $state.raw<Person[] | null>(null), at = $state(0), busy = $state(false), from = 0, seq = 0
  $effect(() => { if (focus) el.focus({ preventScroll: true }) })
  function look() { // "@" opens the list, filtered by what follows
    drafts.set(draft, { text, who: [...chosen] }); const m = /(^|\s)@([\p{L}\p{N}'-]*)$/u.exec(text.slice(0, el.selectionStart)); if (!m) { list = null; return }
    from = el.selectionStart - m[2].length - 1; const n = ++seq
    api('GET', `/boards/${s.id}/people?q=${encodeURIComponent(m[2])}`).then(r => { if (n === seq) { list = r.items; at = 0 } }).catch(() => (list = null))
  }
  function choose(p: Person) { const end = el.selectionStart; chosen.set(p.name, p.id); text = text.slice(0, from) + '@' + p.name + ' ' + text.slice(end); list = null; const c = from + p.name.length + 2; setTimeout(() => { el.focus(); el.setSelectionRange(c, c); drafts.set(draft, { text, who: [...chosen] }) }) }
  function at_() { const p = el.selectionStart; text = text.slice(0, p) + (p && !/\s$/.test(text.slice(0, p)) ? ' @' : '@') + text.slice(p); setTimeout(() => { el.focus(); const n = text.indexOf('@', Math.max(0, p - 1)) + 1; el.setSelectionRange(n, n); look() }) }
  async function go() {
    let body = text.trim(); if (!body || busy) return; const ids = new Set<string>()
    for (const [name, id] of [...chosen].sort((a, b) => b[0].length - a[0].length)) if (body.includes('@' + name)) { body = body.replaceAll('@' + name, `@{${id}}`); ids.add(id) } // stored by id, so a new name shows correctly
    busy = true; try { await send(body, [...ids]); text = ''; chosen.clear(); drafts.delete(draft) } catch (e) { toasts.fail(e) } busy = false
  }
  function key(e: KeyboardEvent) {
    e.stopPropagation(); if (e.isComposing) return
    if (list?.length) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length; return } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(list[at]); return } if (e.key === 'Escape') { e.preventDefault(); list = null; return } }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void go() } else if (e.key === 'Escape') { e.preventDefault(); cancel ? cancel() : el.blur() }
  }
</script>
<div class="in c"><textarea bind:this={el} rows="2" aria-label={label} {placeholder} maxlength="4000" bind:value={text} oninput={look} onclick={look} onkeydown={key} role="combobox" aria-expanded={!!list?.length} aria-controls="ppl" aria-autocomplete="list" aria-activedescendant={list?.length ? 'p' + at : undefined}></textarea>
  <div class="between"><button type="button" class="ib" aria-label="Mention someone" onclick={at_}>@</button><div class="row">{#if cancel}<button type="button" class="btn" onclick={cancel}>Cancel</button>{/if}<button type="button" class="btn primary" disabled={busy || !text.trim()} onclick={go}>{label}</button></div></div>
  {#if list}<div class="float l" id="ppl" role="listbox" aria-label="People">{#each list as p, i (p.id)}<button type="button" role="option" id="p{i}" aria-selected={at === i} tabindex="-1" onpointerdown={e => { e.preventDefault(); choose(p) }}><Avatar name={p.name} colour={p.colour} size={24} /><span class="grow cut">{p.name}</span><span class="small dim">{ROLE_WORDS[p.role].name}</span></button>{:else}<p class="small dim" style="padding:6px 9px">Nobody by that name can open this board</p>{/each}{#if list.length}<p class="small dim f">Only people with access are listed</p>{/if}</div>{/if}</div>
<style>.c{position:relative;padding:9px 9px 7px 11px}textarea{width:100%;border:0;outline:0;resize:none;background:none;field-sizing:content;min-height:40px;max-height:180px}.l{position:absolute;left:0;right:0;bottom:calc(100% + 6px);padding:5px;z-index:9}.l button{display:flex;align-items:center;gap:9px;width:100%;padding:6px 9px;border-radius:5px}[aria-selected=true]{background:var(--cobalt-soft)}.f{border-top:1px solid var(--line);margin-top:5px;padding:7px 9px 3px}</style>
