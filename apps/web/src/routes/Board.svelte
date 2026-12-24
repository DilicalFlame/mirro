<script module lang="ts">
  let cold = new URL(performance.getEntriesByType('navigation')[0].name).pathname // the board this page was loaded for is timed from the very start
</script>
<script lang="ts">
  import { onMount } from 'svelte'
  import { PALETTE, ROLE_WORDS, can, isDark, type Role } from '@mirro/contracts'
  import { api } from '../lib/api.ts'
  import { ago, calm, first, plural, router, toasts, tone, who } from '../lib/app.svelte.ts'
  import { Board, DRAWS, FORMS, describe, typing, type Tool } from '../canvas/board.svelte.ts'
  import { fontsChanged } from '../canvas/stage.ts'
  import { Session } from '../sync/session.svelte.ts'
  import { here } from './Search.svelte'
  import Avatar from '../ui/Avatar.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import Page from '../ui/Page.svelte'
  import Away from '../panels/Away.svelte'
  import Bar from '../panels/Bar.svelte'
  import Comments from '../panels/Comments.svelte'
  import Map from '../panels/Map.svelte'
  import Pins from '../panels/Pins.svelte'
  import Editor from '../panels/Editor.svelte'
  import Look from '../panels/Look.svelte'
  import Tray from '../panels/Tray.svelte'
  import VotePill from '../panels/VotePill.svelte'
  import Votes from '../panels/Votes.svelte'
  import { TOOL_WORDS } from '../panels/tools.ts'
  import Glyph from '../ui/Glyph.svelte'
  let { id }: { id: string } = $props()
  // the page is made anew for every board, so the first id is the only one
  // svelte-ignore state_referenced_locally
  const began = cold === location.pathname ? 0 : performance.now(); cold = ''
  // svelte-ignore state_referenced_locally
  const s = new Session(id), b = new Board(s), me = who.me!.user
  let el: HTMLDivElement, base: HTMLCanvasElement, live: HTMLCanvasElement, title = $state<string | null>(null), wide = $state(innerWidth), told = $state(false), now = $state(Date.now()), sheet = $state(56), voice = $state(false), asked = $state(false), readers = $state.raw<{ id: string; text: string }[]>([]), ring = $state(false)
  const d = $derived(s.details), panel = $derived(router.q('thread') ? 'comments' : router.q('panel')), offline = $derived(s.phase === 'offline'), phone = $derived(wide < 640), roomy = $derived(wide >= 1180), edit = $derived(s.canEdit), talk = $derived(can(s.role, 'comment.write'))
  const status = $derived(s.phase === 'opening' ? ['Opening', 'var(--muted)'] : offline ? [(s.waiting.n ? `Offline, ${plural(s.waiting.n, 'edit')} waiting` : 'Offline'), 'var(--canary)'] : s.phase === 'merging' ? ['Merging', 'var(--canary)'] : s.saving ? ['Saving', 'var(--canary)'] : edit ? ['Saved', 'var(--cobalt)'] : ['Live', 'var(--cobalt)'])
  const people = $derived([...new globalThis.Map(s.people.filter(p => p.id !== me.id).map(p => [p.id, p])).values()]), faces = $derived([...people.slice(0, wide < 1024 ? 2 : 6), { id: me.id, name: me.name, colour: me.colour, role: s.role }]), hidden = $derived(people.length + 1 - faces.length)
  const following = $derived(b.follow ? people.find(p => p.id === b.follow) : null), running = $derived(s.jobs.find(j => ['queued', 'running', 'applying'].includes(j.status)))
  const speech = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window
  // drawing tools share one place, and so do shapes: it shows the one used last, and the rest open beside it
  const tools = $derived<Tool[]>(edit ? (phone ? ['hand', b.kit.draw, 'sticky', b.kit.form, 'text', 'comment', 'stamp'] : (['select', b.kit.draw, 'sticky', b.kit.form, 'connector', 'text', 'frame', 'image', 'stamp', 'comment', 'voice'] as Tool[]).filter(t => t !== 'voice' || speech)) : ['hand', 'zoom', 'laser', 'stamp', ...(talk ? ['comment' as Tool] : [])])
  const held = $derived(tools.indexOf(b.mode))
  const left = $derived(s.timer ? Math.max(0, Math.ceil((s.timer.end - now) / 1000)) : null); let rang = 0
  $effect(() => { const t = s.timer; if (!t || left !== 0 || rang === t.end) return; const late = now - t.end; rang = t.end; if (late > 5000) return; toasts.show('Time is up', { icon: 'clock' }); try { const a = new AudioContext(), g = a.createGain(); g.connect(a.destination); for (const [i, f] of [660, 880].entries()) { const o = a.createOscillator(); o.frequency.value = f; o.connect(g); o.start(a.currentTime + i * 0.22); o.stop(a.currentTime + i * 0.22 + 0.18) } g.gain.value = 0.08; setTimeout(() => a.close(), 900) } catch { /* no sound here */ } })
  const JOBS: Record<string, string> = { cluster: 'clustering notes', diagram: 'drawing a diagram', summary: 'writing a summary', critique: 'reading the design' }

  onMount(() => {
    if (s.phase === 'denied') return
    const off = b.attach(el, base, live); b.openThread = t => router.set({ thread: t, panel: null })
    here.find = q => s.objects().filter(o => o.text.toLowerCase().includes(q.toLowerCase())).slice(0, 6).map(o => ({ id: o.id, text: o.text.replace(/\s+/g, ' ').slice(0, 90), go: () => { b.sel = [o.id]; b.reveal([o.id]) } }))
    void Promise.all([400, 600].map(w => document.fonts.load(`${w} 16px 'IBM Plex Sans'`))).then(() => { fontsChanged(); b.stage.redraw() })
    const t = setInterval(() => (now = Date.now()), 1000); return () => { off(); here.find = null; clearInterval(t); s.close() }
  })
  $effect(() => { if (d) { document.title = `${d.title} · Mirro`; b.layoutArrived(); if (d.workspace.role) localStorage.setItem('mirro:last', d.workspace.slug) } })
  let linked = '', timed = false
  $effect(() => { if (!s.ready) return
    if (!timed) { timed = true; requestAnimationFrame(() => requestAnimationFrame(() => { performance.mark('mirro:painted'); s.painted(Math.round(performance.measure('mirro:load', { start: began, end: 'mirro:painted' }).duration)) })) }
    const o = router.q('o'); if (o && o !== linked) { linked = o; setTimeout(() => { if (b.reveal([o])) { if (edit) b.sel = [o] } else toasts.show('That object is no longer on the board') }, 60) } })
  $effect(() => { if (offline && !told && s.ready) told = true; if (s.phase === 'live') told = false })
  $effect(() => { if (s.look.hand) void Promise.all([400, 600].map(w => document.fonts.load(`${w} 16px 'Shantell Sans'`))).then(() => { fontsChanged(); b.stage?.redraw() }) })
  $effect(() => { tone.board = s.look.theme === 'paper' ? null : isDark(s.look); return () => { tone.board = null } })
  // presenting fills the screen, and leaving full screen ends it
  $effect(() => { if (b.slide !== null) { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}) } else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) })
  const grab = (n: HTMLElement) => n.focus({ preventScroll: true })
  let quiet: any; const write = (t: string) => { b.say(t); clearTimeout(quiet); quiet = setTimeout(() => b.say(null), 9000) }
  const paper = $derived.by(() => { const g = s.look.grid, z = b.view.z, k = 24 * z * (z < 0.4 ? 4 : 1), c = b.colours.edge, n = `${k}px ${k}px`, p = `${-b.view.x * z}px ${-b.view.y * z}px`; return `background-color:${b.colours.canvas};background-size:${n};background-position:${p};background-image:${g === 'dots' ? `radial-gradient(${c} 1px,transparent 1.2px)` : g === 'grid' ? `linear-gradient(${b.colours.line} 1px,transparent 1px),linear-gradient(90deg,${b.colours.line} 1px,transparent 1px)` : g === 'lines' ? `linear-gradient(${b.colours.line} 1px,transparent 1px)` : 'none'}` })
  let shut = $state(false); $effect(() => { if (s.phase === 'live') shut = false })
  let gone: any; $effect(() => { const m = b.merged; clearTimeout(gone); if (m && !m.lost.length) gone = setTimeout(() => (b.merged = null), 7000) })
  // the hidden list for screen readers: settled first, and long boards are cut
  let later: any; $effect(() => { void [b.rev, s.ready]; clearTimeout(later); later = setTimeout(() => { if (b.stage) readers = b.objects().sort((x, y) => Math.round(x.y / 80) - Math.round(y.y / 80) || x.x - y.x).slice(0, 1000).map(o => ({ id: o.id, text: describe(o, b) })) }, 500) }) // ponytail: 1,000 entries, a windowed list if someone needs more
  const empty = $derived.by(() => { void b.rev; return s.ready && !!b.stage && !b.stage.objs.size })
  const back = $derived(d?.workspace.role ? `/w/${d.workspace.slug}` : '/shared')
  const toggle = (p: string) => router.set({ panel: panel === p ? null : p, thread: null })
  async function save() { const t = title!.trim(); title = null; if (t && t !== d!.title) try { await s.rename(t.slice(0, 80)) } catch (e) { toasts.fail(e) } }
  async function ask() { asked = true; try { await api('POST', `/boards/${id}/access-requests`, { role: 'editor' }); toasts.show('The owners were asked') } catch (e) { toasts.fail(e) } }
  // let in after asking: the board opens without a click
  $effect(() => { const f = (e: any) => { if (e.t === 'access' && e.board === id && asked && s.phase === 'denied') location.reload() }; who.heard.add(f); return () => who.heard.delete(f) })
  function pick(t: Tool, keep = false) { if (t === 'voice') { voice = !voice; return } b.pick(phone && edit && t === 'hand' ? 'select' : t, keep) } // on a phone, one tool both moves the view and taps things
  function key(e: KeyboardEvent) {
    if (e.defaultPrevented || document.querySelector('dialog[open]')) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j' && edit) { e.preventDefault(); toggle('ai') }
    else if (e.key === '?' && !typing()) { e.preventDefault(); router.set({ help: '1' }) }
  }
  async function keepCopy() { const l = s.stranded!; try { const c = await api('POST', `/workspaces/${d!.workspace.id}/boards`, { title: `${d!.title}, my changes`.slice(0, 80), objects: l, workspace_access: null }); await s.restart(); router.go('/b/' + c.id) } catch (e) { toasts.fail(e) } }
  async function drop() { await s.restart(); location.reload() }
  const drag = (e: PointerEvent) => { const h = innerHeight, t = e.currentTarget as HTMLElement; t.setPointerCapture(e.pointerId); const m = (v: PointerEvent) => (sheet = Math.min(94, Math.max(20, 100 - (v.clientY / h) * 100))), up = () => { t.removeEventListener('pointermove', m); if (sheet < 32) router.set({ panel: null, thread: null }); sheet = sheet > 74 ? 92 : 56 }; t.addEventListener('pointermove', m); t.addEventListener('pointerup', up, { once: true }) }
</script>
<svelte:window bind:innerWidth={wide} onkeydown={key} />
<svelte:document onfullscreenchange={() => { if (!document.fullscreenElement && b.slide !== null) b.present(null) }} />
{#if s.phase === 'denied'}<Page icon="lock" title="You cannot open this board" text="It may be private, or the link may be wrong.">{#if asked}<p role="status"><b class="b">The owners were asked.</b> This page opens by itself when they let you in.</p>{/if}<p class="small dim">Signed in as {me.email ?? me.name}</p><div class="row"><a class="btn" href={who.me?.workspaces[0] ? `/w/${who.me.workspaces[0].slug}` : '/'}>Back to boards</a>{#if !asked}<button class="btn primary" onclick={ask}>Ask for access</button>{/if}<button class="btn" onclick={async () => { await who.logout(); router.go('/login?next=/b/' + id) }}>Switch account</button></div></Page>
{:else}
<div class="bd" class:side={panel && !phone && b.slide === null} class:show={b.slide !== null}>
  <header class="chrome">
    <div class="row l"><a class="ib" href={back} aria-label="Back to boards"><Icon name="back" /></a><img src="/logo.svg" alt="" width="22" height="22" class="big" />
      {#if title !== null}<!-- svelte-ignore a11y_autofocus --><input class="ti" autofocus aria-label="Board name" bind:value={title} maxlength="80" onblur={save} onkeydown={e => { if (e.key === 'Enter') void save(); else if (e.key === 'Escape') { title = null } }} onfocus={e => e.currentTarget.select()} />{:else if edit}<button class="t cut" title="Rename" onclick={() => (title = d?.title ?? '')}>{d?.title ?? ''}</button>{:else}<b class="t cut">{d?.title ?? ''}</b>{/if}</div>
    <div class="row st" role="status"><i class="dot" style="background:{status[1]}"></i><span class={phone && !offline ? 'sr' : 'cut'}>{status[0]}</span></div>
    <div class="row r">
      {#if !offline}<Menu label="{people.length + 1} people here" cls="ppl" right>{#snippet trigger()}{#each faces as p (p.id)}<Avatar name={p.name} colour={p.colour} size={28} />{/each}<span class="small dim big">{hidden > 0 ? '+' + hidden : people.length + 1}</span>{/snippet}{#snippet children(close)}<p class="b" style="padding:6px 9px">{people.length ? `${people.length + 1} people here` : 'Only you are here'}</p>{#each people as p (p.id)}<button role="menuitem" title="Follow {p.name}" onclick={() => { b.follow = b.follow === p.id ? null : p.id; close() }}><Avatar name={p.name} colour={p.colour} size={24} /><span class="grow cut">{p.name}</span><span class="small dim">{ROLE_WORDS[p.role].name}</span><Icon name="eye" size={15} /></button>{/each}<div role="presentation" class="you"><Avatar name={me.name} colour={me.colour} size={24} /><span class="grow">{me.name} (you)</span><span class="small dim">{ROLE_WORDS[s.role].name}</span></div>{#if people.length}<p class="small dim" style="padding:6px 9px">Choose someone to see what they see</p>{:else if can(s.role, 'board.share')}<hr /><button role="menuitem" onclick={() => { close(); router.set({ share: '1' }) }}><Icon name="users" />Invite people</button>{/if}{/snippet}</Menu>{:else}<Avatar name={me.name} colour={me.colour} size={28} />{/if}
      {#if edit}<Look {s} />{/if}{#if !phone}{#if roomy}<button class="ib" aria-label="Present" title="Present the frames" onclick={() => b.present(0)}><Icon name="play" /></button>{/if}{#if edit && roomy}<a class="ib" class:off={offline} href="/b/{id}/history" aria-label="Version history" title="Version history" onclick={e => offline && e.preventDefault()}><Icon name="history" /></a>{/if}<button class="ib" class:on={panel === 'comments'} aria-label="Comments" title="Comments" onclick={() => toggle('comments')}><Icon name="comment" /></button>{#if roomy}<button class="ib" aria-label="Export" title="Export" onclick={() => router.set({ export: '1' })}><Icon name="download" /></button>{/if}
        {#if edit}<button class="btn" style="color:var(--cobalt)" disabled={offline} aria-pressed={panel === 'ai'} onclick={() => toggle('ai')}><Icon name="wand" size={16} />Facilitator</button><button class="btn primary" disabled={offline} onclick={() => router.set({ share: '1' })}>Share</button>{:else if d}<span class="tag"><Icon name="eye" size={14} />{ROLE_WORDS[s.role].short}</span><button class="btn" disabled={asked || offline} onclick={ask}>Ask to edit</button>{/if}
      {/if}<Menu label="More" right>{#snippet trigger()}<Icon name="more" />{/snippet}{#snippet children(close)}{#if phone}<button role="menuitem" onclick={() => { close(); toggle('comments') }}><Icon name="comment" />Comments</button>{#if edit}<button role="menuitem" disabled={offline} onclick={() => { close(); toggle('ai') }}><Icon name="wand" />Facilitator</button><button role="menuitem" disabled={offline} onclick={() => { close(); router.set({ share: '1' }) }}><Icon name="users" />Share</button><button role="menuitem" onclick={() => { close(); s.undo() }}><Icon name="undo" />Undo</button>{:else}<button role="menuitem" disabled={asked} onclick={() => { close(); void ask() }}><Icon name="edit" />Ask to edit</button>{/if}{/if}{#if !roomy}{#if edit}<a role="menuitem" href="/b/{id}/history"><Icon name="history" />Version history</a>{/if}<button role="menuitem" onclick={() => { close(); b.present(0) }}><Icon name="play" />Present</button><button role="menuitem" onclick={() => { close(); router.set({ export: '1' }) }}><Icon name="download" />Export</button><hr />{/if}
        {#if edit}<div class="tm" role="group" aria-label="Timer"><Icon name="clock" /><span class="grow">Timer</span>{#each [1, 3, 5, 10] as n}<button role="menuitem" class="tn" aria-label="Start a timer for {n} minute{n > 1 ? 's' : ''}" onclick={() => { close(); s.setMeta({ timer: { end: Date.now() + n * 60_000, ms: n * 60_000 } }) }}>{n}</button>{/each}<span class="small dim">min</span></div>
          {#if !s.round?.open}<div class="tm" role="group" aria-label="Voting"><Icon name="vote" /><span class="grow">Vote</span>{#each [1, 3, 5] as n}<button role="menuitem" class="tn" disabled={offline} aria-label="Start a vote with {n} vote{n > 1 ? 's' : ''} each" onclick={() => { close(); void s.startVote(n) }}>{n}</button>{/each}<span class="small dim">each</span></div>{/if}
          <button role="menuitem" onclick={() => { close(); b.pickFile() }}><Icon name="image" />Add a picture or Excalidraw file</button>{:else}<div class="tm" role="group" aria-label="Your screen"><span class="grow">Your screen</span>{#each [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as const as [k, t]}<button role="menuitemradio" class="tn" aria-checked={tone.pick === k} onclick={() => tone.set(k)}>{t}</button>{/each}</div>{/if}
        <button role="menuitem" onclick={() => { close(); router.set({ help: '1' }) }}><Icon name="keys" />Keyboard shortcuts</button>{/snippet}</Menu>
    </div>
    {#if s.phase === 'opening'}<i class="load" class:half={!!d}></i>{/if}
  </header>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="cv" class:ring bind:this={el} onkeyup={e => { if (e.key === 'Tab') ring = e.target === el }} onpointerdown={() => (ring = false)} onblur={() => (ring = false)} tabindex="0" role="application" aria-label="Board canvas. Tab moves between objects, Enter edits, arrows move." style="cursor:{b.cursor};{paper};color:{b.colours.ink};--ring:{following ? `var(--${following.colour})` : 'transparent'}">
    <canvas bind:this={base}></canvas><canvas bind:this={live}></canvas>
    {#if s.ready && b.slide === null}<Pins {b} {s} active={router.q('thread')} />{#if s.round}<Votes {b} {s} can={talk} />{/if}<Away {b} {s} me={me.id} />{#if b.editing}{#key b.editing}<Editor {b} {s} id={b.editing} />{/key}{/if}{#if edit && b.sel.length && !b.dragging && !b.menu}<Bar {b} {s} {offline} />{/if}{/if}
    {#if s.ready && edit && !b.editing && empty}<div class="hint0"><b>Nothing here yet</b><p style="opacity:.8">{#if phone}Pick a tool below to begin.{:else}Press <kbd>N</kbd> to write a note, <kbd>P</kbd> to draw, or drop a picture here.{/if}{#if !phone && !offline}<br />Or let the <button class="link" onpointerdown={e => e.stopPropagation()} onclick={() => router.set({ panel: 'ai' })}>facilitator</button> draw a first diagram.{/if}</p></div>{/if}
    {#if b.chat !== null}<div class="chat" style="transform:translate({Math.min(b.spot[0] + 18, b.view.w - 250)}px,{Math.min(b.spot[1] + 16, b.view.h - 50)}px);background:{PALETTE[me.colour] ?? PALETTE.slate};color:{me.colour === 'canary' ? PALETTE.ink : '#fff'}"><input use:grab aria-label="Say something beside your cursor" placeholder="Say something" maxlength="120" value={b.chat} oninput={e => write(e.currentTarget.value)} onpointerdown={e => e.stopPropagation()} onblur={() => b.say(null)} onkeydown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.select(); else if (e.key === 'Escape') { b.say(null); el.focus({ preventScroll: true }) } }} /></div>{/if}
    {#if b.comment}{#await import('../panels/NewThread.svelte') then m}{#key b.comment}<m.default {b} {s} at={b.comment!} />{/key}{/await}{/if}
    {#if b.hover && !edit}{@const p = [(b.hover.x + b.hover.w - b.view.x) * b.view.z + 8, (b.hover.y - b.view.y) * b.view.z + 8]}<div class="float hv" style="transform:translate({p[0]}px,{p[1]}px)"><b class="b">By {s.nameOf(b.hover.by)}</b><br /><span class="small dim">Changed {ago(b.hover.at)}</span>{#if b.hover.style?.link}<br /><span class="small" style="color:var(--cobalt)">Click to open the link</span>{/if}</div>{/if}
  </div>
  <ul class="sr" aria-label="Objects on the board">{#each readers as r (r.id)}<li><button onfocus={() => { if (!b.sel.includes(r.id)) b.sel = [r.id]; b.reveal([r.id], calm() ? 0 : 600) }}>{r.text}</button></li>{/each}</ul><p class="sr" aria-live="polite">{s.say}</p>

  <div class="tools float chrome" role="toolbar" aria-label="Tools" aria-orientation={phone ? 'horizontal' : 'vertical'}>{#each tools as t, i (i)}{@const [name, k] = TOOL_WORDS[t]}<button class="ib" class:more={edit && (DRAWS.includes(t) || FORMS.includes(t))} aria-pressed={t === 'voice' ? voice : b.mode === t || (phone && t === 'hand' && b.mode === 'select')} disabled={!s.ready} aria-label={name} title={k ? `${name} (${k})` : name} onclick={() => (t === 'image' ? b.pickFile() : pick(t))} ondblclick={() => t !== 'voice' && t !== 'image' && pick(t, true)}><Glyph name={t} /></button>{/each}</div>
  {#if s.ready && held >= 0}<div class="tr" style="--i:{held};--n:{tools.length}"><Tray {b} /></div>{/if}
  {#if b.menu}{#key b.menu}{#await import('../panels/Context.svelte') then m}<m.default {b} {s} {talk} />{/await}{/key}{/if}
  {#if b.slide !== null}{@const l = b.slides()}<div class="float deck chrome" role="toolbar" aria-label="Presenting"><button class="ib" aria-label="Previous slide" disabled={!b.slide} onclick={() => b.present(b.slide! - 1)}><Icon name="back" /></button><span aria-live="polite"><b class="b cut">{l[b.slide]?.text || 'Frame'}</b> <span class="small dim">{b.slide + 1} of {l.length}</span></span><button class="ib" style="rotate:180deg" aria-label="Next slide" disabled={b.slide >= l.length - 1} onclick={() => b.present(b.slide! + 1)}><Icon name="back" /></button><i></i><button class="ib" aria-pressed={b.mode === 'laser'} aria-label="Laser pointer" title="Laser pointer (L)" onclick={() => b.pick(b.mode === 'laser' ? 'hand' : 'laser')}><Glyph name="laser" /></button><button class="btn" onclick={() => b.present(null)}>End</button></div>{/if}
  <div class="zoom float chrome" role="toolbar" aria-label="History and zoom">{#if edit}<button class="ib" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!s.undoable} onclick={() => s.undo()}><Icon name="undo" /></button><button class="ib" aria-label="Redo" title="Redo (Ctrl Shift Z)" disabled={!s.redoable} onclick={() => s.redo()}><Icon name="redo" /></button><i></i>{/if}<button class="ib" aria-label="Zoom out" onclick={() => b.zoom(0.8)}><Icon name="minus" /></button><button class="pc" title="Back to 100%" aria-label="Zoom {Math.round(b.view.z * 100)}%, back to 100%" onclick={() => b.zoomTo(1)}>{Math.round(b.view.z * 100)}%</button><button class="ib" aria-label="Zoom in" onclick={() => b.zoom(1.25)}><Icon name="plus" /></button><button class="ib" aria-label="Fit the board" title="Fit the board (Shift 1)" onclick={() => b.fitAll()}><Icon name="fit" /></button></div>
  {#if wide >= 1024 && s.ready}<Map {b} {s} />{/if}

  <div class="top chrome">
    {#if s.timer && left !== null}<div class="float pill row tick" class:low={left <= 10} role="timer" aria-label="Timer"><i style="--p:{Math.min(1, left / (s.timer.ms / 1000))}"></i><b class="b">{left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Time is up'}</b>{#if edit}<button class="link" onclick={() => s.setMeta({ timer: { end: Math.max(Date.now(), s.timer!.end) + 60_000, ms: Math.max(s.timer!.ms, left! * 1000 + 60_000) } })}>+1 min</button><button class="ib" aria-label="Stop the timer" onclick={() => s.setMeta({ timer: null })}><Icon name="close" size={14} /></button>{/if}</div>{/if}
    {#if s.round && s.ready}<VotePill {b} {s} can={talk} {edit} />{/if}
    {#if following}<div class="float pill row"><Avatar name={following.name} colour={following.colour} size={22} />Following {following.name}<button class="link" onclick={() => (b.follow = null)}>Stop</button></div>{/if}
    {#if offline && told && !shut}<div class="float ban" role="status"><div class="between"><b class="b row"><Icon name="wifi" />{s.full ? 'This board is full right now' : 'You are offline'}</b><button class="ib" aria-label="Hide this message" onclick={() => (shut = true)}><Icon name="close" size={14} /></button></div><p>{s.full ? 'It holds 100 people at once. You are let in when someone leaves.' : edit ? 'Keep working. Your edits are saved on this device and will merge when the connection returns.' : 'You see the board as it was. It updates when the connection returns.'}</p><div class="between"><span class="small dim">{s.nextTry > now ? `Next try in ${Math.ceil((s.nextTry - now) / 1000)} s` : 'Trying now'}</span><button class="link" onclick={() => s.now()}>Try now</button></div></div>{/if}
    {#if s.changedBy && s.phase === 'live' && !s.stranded}<div class="float pill row"><Icon name={edit ? 'edit' : 'eye'} />Your role here is now {ROLE_WORDS[s.role].name.toLowerCase()}. {ROLE_WORDS[s.role].short}.<button class="link" onclick={() => (s.changedBy = null)}>OK</button></div>{/if}
    {#if running && panel !== 'ai'}<div class="float pill row"><Icon name="wand" size={16} /><span>{running.by === me.id ? 'The facilitator is' : `For ${first(running.by_name)}: the facilitator is`} {JOBS[running.kind]}</span><span class="small dim">{running.progress}%</span></div>{/if}
  </div>
  {#if b.merged}{@const m = b.merged}<div class="float mg chrome" role="status"><Icon name="check" /><div class="grow"><b class="b">{m.lost.length ? `${plural(m.lost.length, 'object')} you edited ${m.lost.length > 1 ? 'were' : 'was'} deleted while you were away` : 'Back online'}</b><p class="small dim">Sent {m.sent} of your edits, received {m.received} from others</p></div>{#if m.lost.length && edit}<button class="link" onclick={() => { s.edit({ create: Object.fromEntries(m.lost.map(x => [x.id, x.object])) }); b.reveal(m.lost.map(x => x.id)); b.merged = null }}>Put {m.lost.length > 1 ? 'them' : 'it'} back</button>{/if}<button class="ib" aria-label="Dismiss" onclick={() => (b.merged = null)}><Icon name="close" size={14} /></button></div>{/if}
  {#if voice}{#await import('../panels/Voice.svelte') then m}<m.default {b} onclose={() => (voice = false)} />{/await}{/if}

  {#if panel === 'ai' || panel === 'comments'}<aside class="chrome" style={phone ? `height:${sheet}dvh` : ''} aria-label={panel === 'ai' ? 'Facilitator' : 'Comments'}>{#if phone}<div class="grab" onpointerdown={drag} role="presentation"><i></i></div>{/if}
    {#if panel === 'comments'}<Comments {b} {s} active={router.q('thread')} onclose={() => router.set({ panel: null, thread: null })} />
    {:else if edit}{#await import('../panels/Facilitator.svelte') then m}<m.default {b} {s} {offline} onclose={() => router.set({ panel: null })} />{/await}{:else if d}<p class="dim" style="padding:20px">The facilitator is for editors.</p>{/if}</aside>{/if}
</div>
{#if router.q('share') && d}{#await import('../panels/Share.svelte') then m}<m.default {d} onaccess={r => s.patchDetails({ workspace_access: r })} onclose={() => router.set({ share: null }, true)} />{/await}{/if}
{#if router.q('export') && s.ready}{#await import('../panels/Export.svelte') then m}<m.default {b} title={d?.title ?? 'Board'} onclose={() => router.set({ export: null }, true)} />{/await}{/if}
{#if router.q('help')}{#await import('../panels/Shortcuts.svelte') then m}<m.default onclose={() => router.set({ help: null }, true)} />{/await}{/if}
{#if b.many}{@const m = b.many}<Dialog title="Paste {m.lines.length} lines" onclose={() => (b.many = null)}><p>Each line can become a note of its own, or all of them can go in one note.</p><footer><button class="btn" onclick={() => { b.many = null; b.notes([m.lines.join('\n')], m.at) }}>One note</button><button class="btn primary" data-focus onclick={() => { b.many = null; b.notes(m.lines, m.at) }}>{m.lines.length} notes</button></footer></Dialog>{/if}
{#if s.stranded}<Dialog title="You can no longer edit this board" onclose={() => {}}><p>Your role changed while you were offline, so the edits you made cannot be added here. {#if d?.workspace.role === 'editor' || d?.workspace.role === 'owner'}You can keep them as a board of your own.{:else}You can save them as a file before they go.{/if}</p><footer><button class="btn" onclick={drop}>Discard my changes</button>{#if d?.workspace.role === 'editor' || d?.workspace.role === 'owner'}<button class="btn primary" onclick={keepCopy}>Save my changes as a new board</button>{:else}<button class="btn primary" onclick={async () => { const { toSvg } = await import('@mirro/board'), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toSvg(s.stranded!)], { type: 'image/svg+xml' })); a.download = `${d?.title ?? 'Board'}, my changes.svg`; a.click() }}>Save as a file</button>{/if}</footer></Dialog>{/if}
{/if}
<style>
  .bd{position:fixed;inset:0;display:grid;grid-template:52px minmax(0,1fr)/minmax(0,1fr);overflow:hidden;background:var(--canvas)}.side{grid-template-columns:minmax(0,1fr) 340px}
  header{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:14px;padding:0 10px;background:var(--surface);border-bottom:1px solid var(--line);position:relative;z-index:6}.r{justify-content:flex-end;gap:6px}.l{min-width:0;gap:6px}.t{font-weight:600;font-size:15px;color:var(--ink);padding:4px 6px;border-radius:5px;min-width:0}button.t:hover{background:var(--paper)}.ti{font-weight:600;font-size:15px;border:0;outline:2px solid var(--cobalt);border-radius:5px;padding:4px 6px;min-width:0;width:240px}.st{color:var(--slate);font-size:13px;white-space:nowrap}
  .r :global(.ppl){display:flex;align-items:center;padding:3px 6px;border-radius:6px}.r :global(.ppl:hover){background:var(--paper)}.r :global(.ppl .av){box-shadow:0 0 0 2px var(--surface)}.r :global(.ppl .av+.av){margin-left:-4px}.r :global(.ppl>.small){margin-left:7px}.you{display:flex;gap:9px;align-items:center;padding:5px 9px}.off{opacity:.4}
  .load{position:absolute;left:0;bottom:-2px;height:3px;width:30%;background:var(--cobalt);transition:width .3s}.load.half{width:70%}
  .cv{position:relative;overflow:hidden;outline:0;touch-action:none;user-select:none;-webkit-user-select:none;grid-row:2;grid-column:1}.cv::after{content:"";position:absolute;inset:0;border:3px solid var(--ring);pointer-events:none}.cv.ring{box-shadow:inset 0 0 0 2px var(--cobalt)}canvas{position:absolute;inset:0;width:100%;height:100%}
  .tools{position:absolute;left:14px;top:50%;margin-top:26px;transform:translateY(-50%);padding:5px;display:grid;gap:3px;z-index:4}.zoom{position:absolute;left:14px;bottom:14px;padding:3px;display:flex;align-items:center;z-index:4}.zoom i{width:1px;height:18px;background:var(--line);margin:0 4px}.pc{min-width:46px;text-align:center;font-size:12.5px;padding:6px 0;border-radius:5px}.pc:hover{background:var(--paper)}
  .tools .more{position:relative}.tools .more::after{content:"";position:absolute;right:3px;bottom:3px;border:2.500px solid transparent;border-right-color:var(--muted);border-bottom-color:var(--muted)}
  .tr{display:contents}.tr :global(.tray){left:66px;top:clamp(64px,calc(50% + 26px - var(--n)*17.500px + var(--i)*35px - 6px),calc(100% - 262px))}
  .chat{position:absolute;left:0;top:0;z-index:5;border-radius:4px 16px 16px 16px;padding:7px 14px;box-shadow:var(--float)}.chat input{field-sizing:content;min-width:110px;max-width:min(320px,60vw);border:0;outline:0;background:none;color:inherit;font-weight:500}.chat input::placeholder{color:inherit;opacity:.7}
  .tm{display:flex;align-items:center;gap:5px;padding:4px 9px;color:var(--ink)}.tm :global(svg){margin-right:4px}.tm .tn{width:auto;min-height:28px;padding:2px 9px;border:1px solid var(--edge);justify-content:center}.tm .tn[aria-checked=true]{background:var(--cobalt-soft);color:var(--cobalt)}
  .tick{padding:4px 6px 4px 12px;gap:10px}.tick>i{width:16px;height:16px;border-radius:50%;background:conic-gradient(var(--cobalt) calc(var(--p)*360deg),var(--mist) 0)}.tick b{font-variant-numeric:tabular-nums;min-width:38px}.low b{color:var(--bad)}
  .show{grid-template-rows:0 minmax(0,1fr)}.show>header,.show .tools,.show .zoom,.show .tr,.show>aside,.show>:global(.m){display:none}.show>header{visibility:hidden}.deck{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:5px 6px;z-index:6;max-width:calc(100vw - 24px);transition:opacity .15s}@media(hover:hover){.deck:not(:hover,:focus-within){opacity:.35}}.deck>span{display:flex;align-items:center;gap:8px;min-width:0;white-space:nowrap}.deck i{width:1px;height:18px;background:var(--line)}
  .hint0{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:4px;text-align:center;pointer-events:none;line-height:1.9}.hint0 button{pointer-events:auto}
  .hv{position:absolute;left:0;top:0;padding:9px 14px;pointer-events:none;z-index:3}.top{position:absolute;left:0;top:64px;width:100%;display:grid;justify-items:center;gap:8px;z-index:4;pointer-events:none}.side .top{width:calc(100% - 340px)}.top>*{pointer-events:auto}.pill{padding:7px 14px;max-width:calc(100vw - 24px)}.ban{padding:12px 16px;width:min(360px,calc(100vw - 24px))}.ban p{margin:2px 0 12px}
  .mg{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:10px 12px 10px 16px;z-index:5;width:max-content;max-width:calc(100vw - 24px)}.mg>:global(svg){color:var(--cobalt)}
  aside{grid-row:2;grid-column:2;background:var(--surface);border-left:1px solid var(--line);z-index:5;min-height:0;display:flex;flex-direction:column}
  @media(max-height:560px){.tools{top:58px;bottom:58px;margin:0;transform:none;overflow-y:auto;scrollbar-width:none;align-content:start;height:max-content;max-height:calc(100% - 116px)}}
  @media(max-width:1023px){.side{grid-template-columns:minmax(0,1fr)}aside{grid-column:1;justify-self:end;width:340px;box-shadow:var(--float)}.side .top{width:100%}header{gap:8px;grid-template-columns:minmax(0,1fr) auto auto}}
  @media(max-width:860px){.st .cut{max-width:90px}}
  @media(max-width:639px){.big{display:none}.bd :global(.toasts){bottom:90px}header{grid-template-columns:minmax(0,1fr) auto auto;padding:0 4px}.tools{left:50%;top:auto;bottom:calc(14px + env(safe-area-inset-bottom));margin:0;transform:translateX(-50%);display:flex;z-index:4}.zoom{display:none}aside{position:absolute;left:0;right:0;bottom:0;width:auto;border-radius:14px 14px 0 0;border:0;box-shadow:var(--deep);z-index:7}.grab{padding:8px 0;display:grid;place-items:center;touch-action:none;cursor:grab}.grab i{width:44px;height:4px;border-radius:2px;background:var(--edge)}}
</style>
