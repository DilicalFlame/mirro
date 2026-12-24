<script lang="ts">
  import { onMount } from 'svelte'
  import * as Y from 'yjs'
  import type { Board } from '../canvas/board.svelte.ts'
  import { HAND, connectorPoints, middle, objectsOf, strokeOf, turnOf } from '@mirro/board'
  import { LIMITS, inkOn } from '@mirro/contracts'
  import { labelOf, measure } from '../canvas/stage.ts'
  import type { Session } from '../sync/session.svelte.ts'
  let { b, s, id }: { b: Board; s: Session; id: string } = $props()
  let el = $state<HTMLTextAreaElement>()
  // svelte-ignore state_referenced_locally
  const own = id // the prop already names the next note by the time this one's blur is handled
  // letters have an undo of their own while the text is open; it knows only this text and only my typing
  // svelte-ignore state_referenced_locally
  const text = objectsOf(s.doc).get(id)?.get('text') as Y.Text, um = text && new Y.UndoManager(text, { trackedOrigins: new Set(['me']), captureTimeout: 400 })
  const o = $derived.by(() => { void b.rev; return s.object(id) }), z = $derived(b.view.z)
  const css = $derived.by(() => {
    if (!o) return ''
    const P = b.colours, font = s.look.hand ? `font-family:${HAND},'IBM Plex Sans',sans-serif;` : ''
    const at = (x: number, y: number, w: number, h: number, size: number, more: string) => `left:${(x - b.view.x) * z}px;top:${(y - b.view.y) * z}px;width:${w * z}px;height:${h * z}px;font-size:${size * z}px;${font}${more}`
    if (o.type === 'frame') return at(o.x - 2, o.y - 31, Math.max(180, o.w), 28, 16, `line-height:${28 * z}px;font-weight:600;color:${P.slate};background:${P.canvas}`)
    if (o.type === 'connector') { const [x, y] = middle(connectorPoints(o, b.stage.get)), w = Math.max(90, measure(o.text, 13) + 26); return at(x - w / 2, y - 13, w, 26, 13, `line-height:${26 * z}px;text-align:center;color:${P.ink};background:${P.canvas};outline:1px solid var(--cobalt)`) }
    const t = labelOf(o), top = o.type === 'text' ? t.pad : Math.max(0, t.dy + (o.h - t.lines.length * t.line) / 2)
    return at(o.x, o.y, o.w, o.h, t.size, `line-height:${t.line * z}px;padding:${top * z}px ${t.pad * z}px 0;text-align:${t.align};font-weight:${t.bold ? 600 : 400};rotate:${turnOf(o)}deg;color:${o.type === 'text' ? P[strokeOf(o)] : inkOn(P[o.fill], P.ink)}`)
  })
  onMount(() => { if (el) { el.value = o?.text ?? ''; el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); if (o?.type === 'frame') el.select() } return () => um?.destroy() })
  // letters typed by someone else arrive around the caret, which keeps its place
  $effect(() => {
    const t = o?.text ?? ''; if (!el || el.value === t) return
    const a = el.value; let i = 0, j = 0; while (i < a.length && i < t.length && a[i] === t[i]) i++; while (j < a.length - i && j < t.length - i && a[a.length - 1 - j] === t[t.length - 1 - j]) j++
    const move = (p: number) => (p <= i ? p : p >= a.length - j ? p + t.length - a.length : i), [p, q] = [move(el.selectionStart), move(el.selectionEnd)]; el.value = t; el.setSelectionRange(p, q)
  })
  function key(e: KeyboardEvent) {
    e.stopPropagation(); const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase()
    if (e.isComposing) return
    if (e.key === 'Escape') { e.preventDefault(); b.stopEdit(true); (el?.closest('.cv') as HTMLElement)?.focus({ preventScroll: true }) }
    else if (e.key === 'Tab') { e.preventDefault(); o?.type === 'sticky' ? b.next(id) : b.stopEdit() }
    else if (e.key === 'Enter' && (mod || o?.type === 'frame' || o?.type === 'connector')) { e.preventDefault(); b.stopEdit() }
    else if (mod && (k === 'z' || k === 'y')) { e.preventDefault(); k === 'y' || e.shiftKey ? um.redo() : um.undo() }
    else if (mod && k === 'b') { e.preventDefault(); b.restyle({ bold: !labelOf(o!).bold }) }
  }
</script>
{#if o}<textarea bind:this={el} aria-label="Text" spellcheck="true" maxlength={LIMITS.text} style={css} oninput={e => b.type(id, e.currentTarget.value)} onkeydown={key} onpointerdown={e => e.stopPropagation()} onblur={() => setTimeout(() => { if (b.editing === own && document.hasFocus() && !document.activeElement?.closest('.bar')) b.stopEdit() })}></textarea>{/if}
<style>textarea{position:absolute;border:0;padding:0;margin:0;background:none;resize:none;outline:0;overflow:hidden;color:var(--ink);font-family:'IBM Plex Sans',system-ui,sans-serif;z-index:2;user-select:text;-webkit-user-select:text;min-height:0;box-sizing:border-box;word-break:normal;overflow-wrap:break-word;caret-color:var(--cobalt)}</style>
