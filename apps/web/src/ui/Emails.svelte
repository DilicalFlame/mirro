<script lang="ts">
  import Icon from './Icon.svelte'
  let { list = $bindable([]), here = [], label = 'Email addresses' }: { list: string[]; here?: string[]; label?: string } = $props()
  let text = $state(''), wrong = $state('')
  /** Pasting a list splits it into chips. */
  export function take() { const parts = text.split(/[\s,;<>]+/).filter(Boolean); if (!parts.length) return true; const ok = parts.filter(p => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p)).map(p => p.toLowerCase()); list = [...new Set([...list, ...ok])]; const bad = parts.filter(p => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p)); text = bad.join(' '); wrong = bad.length ? `“${bad[0]}” is not a full email address` : ''; return !bad.length }
  function key(e: KeyboardEvent) { if ((e.key === 'Enter' && text) || e.key === ',' || e.key === ';' || (e.key === ' ' && text)) { e.preventDefault(); take() } else if (e.key === 'Backspace' && !text) list = list.slice(0, -1) }
</script>
<div class="in box" class:wrong>
  {#each list as m}<span class="chip" class:skip={here.includes(m)}>{m}{#if here.includes(m)}<i>already a member</i>{/if}<button type="button" aria-label="Remove {m}" onclick={() => (list = list.filter(x => x !== m))}><Icon name="close" size={11} /></button></span>{/each}
  <input data-focus aria-label={label} type="text" inputmode="email" autocapitalize="off" placeholder={list.length ? 'Add another email' : 'name@team.com'} bind:value={text} onkeydown={key} onblur={take} onpaste={() => setTimeout(take)} />
</div>
{#if wrong}<span class="err" role="alert"><Icon name="alert" size={14} />{wrong}</span>{/if}
<style>.box{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-height:62px;align-content:flex-start}input{border:0;outline:0;flex:1;min-width:150px;min-height:26px;background:none}.skip{opacity:.6}i{font-style:normal;font-weight:400}</style>
