<script lang="ts">
  import { GRIDS, THEMES, paletteOf, type ThemeId } from '@mirro/contracts'
  import { tone } from '../lib/app.svelte.ts'
  import type { Session } from '../sync/session.svelte.ts'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  let { s }: { s: Session } = $props()
  const words = { dots: 'Dots', grid: 'Grid', lines: 'Lines', none: 'Empty' }, l = $derived(s.look)
  const choose = (t: ThemeId) => s.setMeta({ theme: t, grid: THEMES[t].grid })
</script>
<Menu label="Look of the board" right wide>{#snippet trigger()}<Icon name="palette" />{/snippet}{#snippet children()}
  <div class="lk"><p class="between"><b class="b">Look of the board</b><span class="small dim">Everyone sees this</span></p>
    <div class="th" role="group" aria-label="Theme">{#each Object.entries(THEMES) as [id, t]}{@const P = paletteOf({ ...l, theme: id as ThemeId }, tone.mine)}<button role="menuitemradio" aria-checked={l.theme === id} onclick={() => choose(id as ThemeId)}><span class="pv" style="background:{P.canvas};--l:{P.edge}"><i style="background:{P.canary}"></i><i style="background:{P.rose}"></i><b style="border-color:{P.ink};background:{P.white}"></b></span>{t.name}</button>{/each}
      <button role="menuitemcheckbox" aria-checked={l.hand} onclick={() => s.setMeta({ hand: !l.hand })}><span class="pv hand">Aa</span>By hand</button></div>
    <div class="between"><span class="small b">Background</span><div class="row seg" role="group" aria-label="Background">{#each GRIDS as g}<button role="menuitemradio" aria-checked={l.grid === g} onclick={() => s.setMeta({ grid: g })}>{words[g]}</button>{/each}</div></div>
    <hr /><div class="between"><span class="small b">Your screen</span><div class="row seg" role="group" aria-label="Your screen">{#each [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as const as [k, t]}<button role="menuitemradio" aria-checked={tone.pick === k} onclick={() => tone.set(k)}>{t}</button>{/each}</div></div>
    <p class="small dim">{l.theme === 'paper' ? 'Only you see this one. Paper turns dark with it.' : `Only you see this one. ${THEMES[l.theme].name} stays as it is.`}</p></div>{/snippet}</Menu>
<style>
  .lk{padding:8px 10px 6px;display:grid;gap:12px;width:min(320px,calc(100vw - 48px))}.th{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.lk hr{margin:0}
  .lk .th button{display:grid;gap:5px;justify-items:center;padding:0 0 6px;font-size:12.5px;border-radius:8px;min-height:0;border:1px solid var(--line);overflow:hidden}.lk .th button:hover{border-color:var(--muted);background:none}.lk .th button[aria-checked=true]{border-color:var(--cobalt);box-shadow:0 0 0 1px var(--cobalt);font-weight:600}
  .pv{position:relative;display:block;width:100%;height:50px;background-image:none}.pv i{position:absolute;width:20px;height:20px;left:14px;top:9px;border-radius:2px}.pv i+i{left:27px;top:21px}.pv b{position:absolute;right:14px;top:16px;width:26px;height:18px;border:2px solid;border-radius:5px}.hand{display:grid;place-items:center;background:var(--paper);font:600 23px 'Shantell Sans';color:var(--ink)}
  .seg{gap:0;border:1px solid var(--edge);border-radius:6px;overflow:hidden}.lk .seg button{min-height:28px;padding:3px 9px;font-size:12.5px;border-radius:0;width:auto}.lk .seg button[aria-checked=true]{background:var(--cobalt-soft);color:var(--cobalt);font-weight:600}
</style>
