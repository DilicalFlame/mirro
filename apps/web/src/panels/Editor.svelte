<script lang="ts">
  import { onMount } from 'svelte'
  import * as Y from 'yjs'
  import type { Board } from '../canvas/board.svelte.ts'
  import { CELL, HAND, centre, connectorPoints, fromSheet, gridOf, middle, objectsOf, strokeOf, turnOf } from '@mirro/board'
  import { LIMITS, inkOn, type BoardObject } from '@mirro/contracts'
  import { labelOf, measure } from '../canvas/stage.ts'
  import type { Session } from '../sync/session.svelte.ts'
  let { b, s, id }: { b: Board; s: Session; id: string } = $props()
  let el = $state<HTMLTextAreaElement>()
  // svelte-ignore state_referenced_locally
  const own = id, cell = b.stage.cell as `t:${string}` | null, said = (o?: BoardObject | null) => (cell ? o?.[cell] : o?.text) ?? '' // the prop already names the next note by the time this one's blur is handled
  // letters have an undo of their own while the text is open; it knows only this text and only my typing
  // svelte-ignore state_referenced_locally
  const text = objectsOf(s.doc).get(id)?.get('text') as Y.Text, um = !text || cell ? null : new Y.UndoManager(text, { trackedOrigins: new Set(['me']), captureTimeout: 400 })
  const o = $derived.by(() => { void b.rev; return s.object(id) }), z = $derived(b.view.z)
  const css = $derived.by(() => {
    if (!o) return ''
    const P = b.colours, font = s.look.hand ? `font-family:${HAND},'IBM Plex Sans',sans-serif;` : ''
    const at = (x: number, y: number, w: number, h: number, size: number, more: string) => `left:${(x - b.view.x) * z}px;top:${(y - b.view.y) * z}px;width:${w * z}px;height:${h * z}px;font-size:${size * z}px;${font}${more}`
    if (o.type === 'frame') return at(o.x - 2, o.y - 31, Math.max(180, o.w), 28, 16, `line-height:${28 * z}px;font-weight:600;color:${P.slate};background:${P.canvas}`)
    if (o.type === 'connector') { const [x, y] = middle(connectorPoints(o, b.stage.get)), w = Math.max(90, measure(o.text, 13) + 26); return at(x - w / 2, y - 13, w, 26, 13, `line-height:${26 * z}px;text-align:center;color:${P.ink};background:${P.canvas};outline:1px solid var(--cobalt)`) }
    if (cell) { // the whole cell can be pressed, and it turns with its table
      const g = gridOf(o), [, r, c] = cell.split(':'), i = g.cols.findIndex(x => x.id === c), j = g.rows.findIndex(x => x.id === r), of = g.cells[j]?.[i]; if (!of) return 'display:none'
      const t = labelOf(of), [cx, cy] = centre(o), x = g.xs[i], y = g.ys[j], h = g.ys[j + 1] - y
      return at(x, y, g.xs[i + 1] - x, h, t.size, `line-height:${t.line * z}px;padding:${Math.max(2, (h - t.lines.length * t.line) / 2) * z}px ${CELL.side * z}px 0;font-weight:${t.bold ? 600 : 400};transform-origin:${(cx - x) * z}px ${(cy - y) * z}px;rotate:${turnOf(o)}deg;color:${inkOn(P[of.fill], P.ink)};outline:2px solid var(--cobalt);outline-offset:-1px;border-radius:2px`)
    }
    const t = labelOf(o), top = o.type === 'text' ? t.pad : Math.max(0, t.dy + (o.h - t.lines.length * t.line) / 2)
    return at(o.x, o.y, o.w, o.h, t.size, `line-height:${t.line * z}px;padding:${top * z}px ${t.pad * z}px 0;text-align:${t.align};font-weight:${t.bold ? 600 : 400};rotate:${turnOf(o)}deg;color:${o.type === 'text' ? P[strokeOf(o)] : inkOn(P[o.fill], P.ink)}`)
  })
  onMount(() => { if (el) { el.value = said(o); el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); if (o?.type === 'frame') el.select() } return () => um?.destroy() })
  // letters typed by someone else arrive around the caret, which keeps its place
  $effect(() => {
    const t = said(o); if (!el || el.value === t) return
    const a = el.value; let i = 0, j = 0; while (i < a.length && i < t.length && a[i] === t[i]) i++; while (j < a.length - i && j < t.length - i && a[a.length - 1 - j] === t[t.length - 1 - j]) j++
    const move = (p: number) => (p <= i ? p : p >= a.length - j ? p + t.length - a.length : i), [p, q] = [move(el.selectionStart), move(el.selectionEnd)]; el.value = t; el.setSelectionRange(p, q)
  })
  /** An arrow leaves a cell when there is nothing left to move over. */
  const edge = (k: string) => { const t = el!, one = t.scrollHeight < 3.6 * parseFloat(t.style.fontSize) && !t.value.includes('\n'); return t.selectionStart === t.selectionEnd && (k === 'ArrowLeft' ? !t.selectionStart : k === 'ArrowRight' ? t.selectionStart === t.value.length : one || (k === 'ArrowUp' ? !t.selectionStart : t.selectionStart === t.value.length)) }
  function paste(e: ClipboardEvent) { const cells = cell && fromSheet(e.clipboardData?.getData('text/plain') ?? ''); if (cells) { e.preventDefault(); b.pour(cells) } }
  function key(e: KeyboardEvent) {
    e.stopPropagation(); const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase()
    if (e.isComposing) return
    if (e.key === 'Escape') { e.preventDefault(); b.stopEdit(true); (el?.closest('.cv') as HTMLElement)?.focus({ preventScroll: true }) }
    else if (cell && e.key === 'Tab') { e.preventDefault(); b.hop(e.shiftKey ? -1 : 1) }
    else if (cell && e.key === 'Enter' && !e.shiftKey && !mod) { e.preventDefault(); b.hop(0, 1) }
    else if (cell && !mod && !e.shiftKey && /^Arrow/.test(e.key) && edge(e.key)) { e.preventDefault(); b.hop(e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0) }
    else if (e.key === 'Tab') { e.preventDefault(); o?.type === 'sticky' ? b.next(id) : b.stopEdit() }
    else if (e.key === 'Enter' && (mod || o?.type === 'frame' || o?.type === 'connector')) { e.preventDefault(); b.stopEdit() }
    else if (um && mod && (k === 'z' || k === 'y')) { e.preventDefault(); k === 'y' || e.shiftKey ? um.redo() : um.undo() }
    else if (!cell && mod && k === 'b') { e.preventDefault(); b.restyle({ bold: !labelOf(o!).bold }) }
  }
</script>
{#if o}<textarea bind:this={el} aria-label={cell ? 'Cell' : 'Text'} spellcheck="true" maxlength={cell ? LIMITS.cell : LIMITS.text} style={css} oninput={e => b.type(id, e.currentTarget.value)} onkeydown={key} onpaste={paste} onpointerdown={e => e.stopPropagation()} onblur={() => setTimeout(() => { if (b.editing === own && b.stage.cell === cell && document.hasFocus() && !document.activeElement?.closest('.bar')) b.stopEdit() })}></textarea>{/if}
<style>textarea{position:absolute;border:0;padding:0;margin:0;background:none;resize:none;outline:0;overflow:hidden;color:var(--ink);font-family:'IBM Plex Sans',system-ui,sans-serif;z-index:2;user-select:text;-webkit-user-select:text;min-height:0;box-sizing:border-box;word-break:normal;overflow-wrap:break-word;caret-color:var(--cobalt)}</style>
