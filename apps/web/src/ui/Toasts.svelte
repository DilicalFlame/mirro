<script lang="ts">
  import { toasts } from '../lib/app.svelte.ts'
  import Icon from './Icon.svelte'
  let el: HTMLElement, newest = 0
  // in the browser's top layer, and put there again when a dialog has opened since, so that it never covers a message
  $effect(() => { const id = toasts.list.at(-1)?.id ?? 0; if (id > newest) { newest = id; if (el.matches(':popover-open')) el.hidePopover(); el.showPopover() } else if (!id && el.matches(':popover-open')) el.hidePopover() })
</script>
<div class="toasts" popover="manual" bind:this={el} role="status" aria-live="polite">
  {#each toasts.list as t (t.id)}<div class="t {t.tone ?? 'dark'}">
    {#if t.tone === 'bad'}<Icon name="alert" />{:else if t.icon}<Icon name={t.icon} />{/if}
    <div class="grow"><b>{t.text}</b>{#if t.detail}<p>{t.detail}</p>{/if}</div>
    {#each t.actions ?? [] as a}<button class="a" onclick={() => { toasts.drop(t.id); a.run() }}>{a.label}</button>{/each}
    <button class="x" aria-label="Dismiss" onclick={() => toasts.drop(t.id)}><Icon name="close" size={14} /></button></div>{/each}
</div>
<style>
  .toasts{position:fixed;inset:auto auto 24px 50%;margin:0;padding:0;border:0;background:none;overflow:visible;transform:translateX(-50%);gap:8px;width:max-content;max-width:min(520px,calc(100vw - 24px));pointer-events:none}.toasts:popover-open{display:grid}:global(body:has(dialog[open])) .toasts{inset:16px auto auto 50%}
  .t{display:flex;align-items:center;gap:12px;padding:10px 10px 10px 16px;border-radius:8px;background:var(--ink);color:var(--on);box-shadow:var(--float);pointer-events:auto;animation:in .18s ease-out}
  b{font-weight:500}p{font-size:12.5px;opacity:.8;margin-top:1px;overflow-wrap:anywhere}.light{background:var(--surface);color:var(--ink);border:1px solid var(--line)}.light b{font-weight:600}.bad{background:var(--surface);color:var(--ink);border:1px solid var(--bad)}.bad :global(svg:first-child){color:var(--bad)}
  .a{font-weight:600;padding:5px 8px;border-radius:5px;white-space:nowrap}.a:hover{background:rgba(128,140,170,.25)}.light .a,.bad .a{color:var(--cobalt)}.x{opacity:.6;padding:6px}.x:hover{opacity:1}
  @keyframes in{from{opacity:0;transform:translateY(8px)}}
</style>
