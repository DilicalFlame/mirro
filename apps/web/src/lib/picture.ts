import type { BoardObject } from '@mirro/contracts'
import plex from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2?url'
import plexBold from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2?url'
import hand from '@fontsource/shantell-sans/files/shantell-sans-latin-400-normal.woff2?url'
import handBold from '@fontsource/shantell-sans/files/shantell-sans-latin-600-normal.woff2?url'
import { blob } from './api.ts'

/* Files that look right anywhere: typefaces and pictures travel inside them. */
const inside = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(b) })
/** The pictures of these objects as data, by file. One that cannot be read is left out. */
export async function embed(list: BoardObject[], board: string) { return new Map((await Promise.all([...new Set(list.map(o => o.src).filter(s => s !== undefined))].map(async s => [s, await blob(`/boards/${board}/files/${s}`).then(inside).catch(() => '')] as const))).filter(p => p[1])) }
export async function dressed(svg: string) {
  const faces = [['IBM Plex Sans', 400, plex], ['IBM Plex Sans', 600, plexBold], ...(svg.includes('Shantell') ? [['Shantell Sans', 400, hand], ['Shantell Sans', 600, handBold]] : [])] as [string, number, string][]
  const css = await Promise.all(faces.map(async ([f, w, u]) => `@font-face{font-family:'${f}';font-weight:${w};src:url(${await inside(await (await fetch(u)).blob())}) format('woff2')}`)); return svg.replace(/(<svg[^>]*>)/, `$1<style>${css.join('')}</style>`)
}
export async function png(svg: string, w: number, h: number) {
  const img = new Image(), c = document.createElement('canvas'); img.src = URL.createObjectURL(new Blob([await dressed(svg)], { type: 'image/svg+xml' })); await img.decode(); await new Promise(r => setTimeout(r, 60)) // the typeface inside is ready a moment after the picture
  c.width = Math.round(w); c.height = Math.round(h); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); return new Promise<Blob>((ok, no) => c.toBlob(x => (x ? ok(x) : no(new Error('This picture is too large. Choose a smaller size.'))), 'image/png'))
}
