<script lang="ts">
  import Dialog from '../ui/Dialog.svelte'
  import { TOOL_WORDS } from './tools.ts'
  let { onclose }: { onclose: () => void } = $props()
  const T = [...Object.values(TOOL_WORDS).filter(t => t[1] && t[0] !== 'Zoom'), ['Say something beside your cursor', '/']], C = [['Next note beside it', 'Tab'], ['Next shape, joined', 'Ctrl arrows'], ['Copy the style', 'Ctrl Alt C'], ['Paste the style', 'Ctrl Alt V'], ['Front, back', '] ['], ['Delete', 'Del'], ['Pan', 'Space drag'], ['Zoom', 'Ctrl wheel'], ['Fit the board', 'Shift 1'], ['Fit the selection', 'Shift 2'], ['Undo', 'Ctrl Z'], ['Redo', 'Ctrl Shift Z'], ['Duplicate', 'Ctrl D'], ['Group into a frame', 'Ctrl G'], ['Facilitator', 'Ctrl J'], ['Search', 'Ctrl K']]
</script>
<Dialog title="Keyboard shortcuts" {onclose} wide={620}><div class="g">{#each [['Tools', T], ['Canvas', C]] as const as [h, l]}<section><h3>{h}</h3><dl>{#each l as [n, k]}<div class="between"><dt>{n}</dt><dd><kbd>{k}</kbd></dd></div>{/each}</dl></section>{/each}</div><p class="small dim" style="margin-top:14px">On a Mac, Ctrl is Command. Hold Alt while moving to turn off snapping. Hold Shift with the pen for a straight line.</p><p class="ft"><b class="b">Reading with a keyboard?</b> Tab moves between objects, Enter opens one, arrows move it.</p></Dialog>
<style>.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:4px 32px}h3{margin-bottom:4px;color:var(--slate)}dl>div{padding:6px 0;border-bottom:1px solid var(--line)}dd{margin:0}.ft{border-top:1px solid var(--line);margin-top:14px;padding-top:14px}</style>
