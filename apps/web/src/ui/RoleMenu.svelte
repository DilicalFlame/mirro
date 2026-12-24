<script lang="ts">
  import { ROLES, ROLE_WORDS, type Role } from '@mirro/contracts'
  import Icon from './Icon.svelte'
  import Menu from './Menu.svelte'
  let { value, onpick, roles = [...ROLES].reverse(), none = false, label = 'Role', disabled = false, remove }: { value: Role | null; onpick: (r: Role | null) => void; roles?: readonly Role[]; none?: boolean; label?: string; disabled?: boolean; remove?: { label: string; run: () => void } } = $props()
</script>
{#if disabled}<span class="dim">{value ? ROLE_WORDS[value].name : 'No access'}</span>{:else}
<Menu {label} cls="pick" right>
  {#snippet trigger()}<span class="row" style="gap:4px">{value ? ROLE_WORDS[value].name : 'No access'}<Icon name="down" size={14} /></span>{/snippet}
  {#snippet children(close)}
    {#each roles as r}<button role="menuitemradio" aria-checked={value === r} onclick={() => { close(); if (r !== value) onpick(r) }}><span style="width:16px;color:var(--cobalt)">{#if value === r}<Icon name="check" size={15} />{/if}</span><span><span class="b">{ROLE_WORDS[r].name}</span><br /><span class="small dim">{ROLE_WORDS[r].short}</span></span></button>{/each}
    {#if none}<button role="menuitemradio" aria-checked={value === null} onclick={() => { close(); if (value !== null) onpick(null) }}><span style="width:16px;color:var(--cobalt)">{#if value === null}<Icon name="check" size={15} />{/if}</span><span><span class="b">No access</span><br /><span class="small dim">Private to people added here</span></span></button>{/if}
    {#if remove}<hr /><button role="menuitem" class="bad" onclick={() => { close(); remove.run() }}><span style="width:16px"></span>{remove.label}</button>{/if}
  {/snippet}
</Menu>{/if}
<style>:global(.pick){min-height:32px;padding:0 6px;border-radius:5px}:global(.pick:hover){background:var(--paper)}</style>
