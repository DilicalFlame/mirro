<script lang="ts">
  import { boundsOf } from '@mirro/board'
  import { tilt } from '../canvas/stage.ts'
  import { PALETTE as FIXED } from '@mirro/contracts'
  import type { Board } from '../canvas/board.svelte.ts'
  import type { Session } from '../sync/session.svelte.ts'
  let { b, s }: { b: Board; s: Session } = $props()
  let cv: HTMLCanvasElement, raf = 0, box = { x: 0, y: 0, w: 1, h: 1 }, k = 1; const W = 184, H = 120
  $effect(() => { void [b.rev, b.view, s.people, b.colours]; raf ||= requestAnimationFrame(() => { raf = 0; if (cv) draw() }) })
  function draw() {
    const PALETTE = b.colours, all = b.stage.bounds(), v = b.stage.view(), u = boundsOf([...(all ? [all] : []), v])!, c = cv.getContext('2d')!, d = devicePixelRatio || 1; if (cv.width !== W * d) { cv.width = W * d; cv.height = H * d }
    k = Math.min((W - 16) / u.w, (H - 16) / u.h); box = { x: u.x - (W / k - u.w) / 2, y: u.y - (H / k - u.h) / 2, w: 0, h: 0 }
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H); const r = (o: { x: number; y: number; w: number; h: number }) => [(o.x - box.x) * k, (o.y - box.y) * k, Math.max(1, o.w * k), Math.max(1, o.h * k)] as const
    for (const o of b.stage.objs.values()) if (o.type === 'frame') { c.fillStyle = PALETTE.white; c.strokeStyle = PALETTE.edge; c.fillRect(...r(o)); c.strokeRect(...r(o)) }
    for (const o of b.stage.objs.values()) if (o.type !== 'frame' && o.type !== 'connector' && o.type !== 'text') { c.fillStyle = ['canary', 'rose', 'peach', 'mint', 'lilac'].includes(o.fill) ? PALETTE[o.fill] : PALETTE.edge; if (o.turn) { c.save(); c.scale(k, k); c.translate(-box.x, -box.y); tilt(c, o); c.fillRect(o.x, o.y, o.w, o.h); c.restore() } else c.fillRect(...r(o)) }
    c.strokeStyle = PALETTE.cobalt; c.lineWidth = 1.5; c.strokeRect(...r(v)); c.lineWidth = 1
    for (const p of s.people) if (p.cursor) { const x = (p.cursor.x - box.x) * k, y = (p.cursor.y - box.y) * k; c.fillStyle = FIXED[p.colour] ?? FIXED.slate; c.strokeStyle = p.colour === 'canary' ? FIXED.ink : '#fff'; c.beginPath(); c.arc(Math.min(W - 4, Math.max(4, x)), Math.min(H - 4, Math.max(4, y)), 3.2, 0, 7); c.fill(); c.stroke() }
  }
  function go(e: PointerEvent) { if (e.type === 'pointermove' && !e.buttons) return; const r = cv.getBoundingClientRect(), z = b.view.z; b.follow = null; if (e.type === 'pointerdown') cv.setPointerCapture(e.pointerId); b.stage.setCamera({ z, x: box.x + (e.clientX - r.left) / k - b.stage.w / 2 / z, y: box.y + (e.clientY - r.top) / k - b.stage.h / 2 / z }) }
</script>
<div class="float m chrome"><canvas bind:this={cv} style="width:{W}px;height:{H}px;background:{b.colours.canvas}" aria-label="Map of the board" onpointerdown={go} onpointermove={go}></canvas></div>
<style>.m{position:absolute;right:14px;bottom:14px;z-index:4;padding:0;line-height:0;overflow:hidden}:global(.side) .m{right:354px}canvas{cursor:pointer;touch-action:none}</style>
