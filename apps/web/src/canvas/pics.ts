import { blob } from '../lib/api.ts'
/** Pictures of one board, asked for when they are first drawn. */
export class Pics {
  #m = new Map<string, ImageBitmap | null>(); #board: string; #came: () => void
  constructor(board: string, came: () => void) { this.#board = board; this.#came = came }
  get = (src: string) => {
    const i = this.#m.get(src); if (i !== undefined) return i
    this.#m.set(src, null)
    void blob(`/boards/${this.#board}/files/${src}`).then(b => createImageBitmap(b)).then(b => { this.#m.set(src, b); this.#came() }).catch(() => setTimeout(() => { this.#m.delete(src); this.#came() }, 15_000)) // offline, perhaps: it is asked for again
    return null
  }
  set(src: string, i: ImageBitmap) { this.#m.set(src, i) }
  drop(src: string) { this.#m.delete(src) }
}
