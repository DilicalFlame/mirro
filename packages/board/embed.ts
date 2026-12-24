/* Pages from elsewhere on a board. Many sites have a second address made for being shown inside another page. */
export type Site = { name: string; /** what to load, or null when it can only be opened in a tab */ src: string | null; w: number; h: number; /** an ordinary page, which may refuse to be shown inside another one */ ask?: true }
/** The strip on top that names the page, and the room around it, which leaves the handles free. */
export const STRIP = 34, RIM = 6
const video = (name: string, src: string): Site => ({ name, src, w: 480 + 2 * RIM, h: 270 + STRIP + RIM })
/** The address as somebody typed or pasted it, made whole. Null when it is none. */
export function address(s: string): string | null {
  s = s.trim(); if (!s || /\s/.test(s) || s.length > 2000) return null
  try { const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[\w.-]+:\d/.test(s) ? s : 'https://' + s); return /^https?:$/.test(u.protocol) && (u.hostname.includes('.') || u.hostname === 'localhost') && !u.username ? u.href : null } catch { return null }
}
export function siteOf(link: string, own = ''): Site {
  let u: URL; try { u = new URL(link) } catch { return { name: 'Web page', src: null, w: 480, h: 320 } }
  const host = u.hostname.replace(/^(www|m)\./, ''), p = u.pathname, part = p.split('/').filter(Boolean), q = u.searchParams
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'music.youtube.com') {
    const id = host === 'youtu.be' ? part[0] : p === '/watch' ? q.get('v') : /^(shorts|live|embed)$/.test(part[0] ?? '') ? part[1] : null, start = parseInt(q.get('t') ?? '') || 0
    if (id && /^[\w-]{6,20}$/.test(id)) return video('YouTube', `https://www.youtube-nocookie.com/embed/${id}${start ? '?start=' + start : ''}`)
  }
  if (host === 'vimeo.com' && /^\d+$/.test(part[0] ?? '')) return video('Vimeo', `https://player.vimeo.com/video/${part[0]}${/^\w+$/.test(part[1] ?? '') ? '?h=' + part[1] : ''}`)
  if (host === 'loom.com' && part[0] === 'share' && /^\w+$/.test(part[1] ?? '')) return video('Loom', `https://www.loom.com/embed/${part[1]}`)
  if (host === 'figma.com' && /^(design|file|board|slides|proto|deck)$/.test(part[0] ?? '')) { const e = new URL(u); e.host = 'embed.figma.com'; e.protocol = 'https:'; e.searchParams.set('embed-host', 'mirro'); return { name: 'Figma', src: e.href, w: 640, h: 440 } }
  if (host === 'docs.google.com' && part[1] === 'd' && part[2]) {
    const name = ({ document: 'Google Docs', spreadsheets: 'Google Sheets', presentation: 'Google Slides', forms: 'Google Forms' } as Record<string, string>)[part[0]]
    if (name) return { name, src: part[0] === 'forms' ? `https://docs.google.com${p}?embedded=true` : part[2] === 'e' ? u.href : `https://docs.google.com/${part[0]}/d/${part[2]}/preview`, w: 640, h: part[0] === 'presentation' ? 400 : 480 }
  }
  if (host === 'drive.google.com' && part[0] === 'file' && part[2]) return { name: 'Google Drive', src: `https://drive.google.com/file/d/${part[2]}/preview`, w: 560, h: 420 }
  if (host === 'open.spotify.com') { const at = part.findIndex(x => /^(track|album|playlist|episode|show|artist)$/.test(x)); if (at >= 0 && part[at + 1]) return { name: 'Spotify', src: `https://open.spotify.com/embed/${part[at]}/${part[at + 1]}`, w: 400, h: (part[at] === 'track' || part[at] === 'episode' ? 152 : 352) + STRIP + RIM } }
  if (host === 'codepen.io' && part[1] === 'pen' && part[2]) return { name: 'CodePen', src: `https://codepen.io/${part[0]}/embed/${part[2]}?default-tab=result`, w: 560, h: 400 }
  // the search page refuses to be shown elsewhere, except at this address of its own. Google does not write about it, so the site is still asked
  if (/^google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(host) && /^\/(webhp|search)?$/.test(p) && u.protocol === 'https:') { const e = new URL(u); if (p === '/') e.pathname = '/webhp'; e.searchParams.set('igu', '1'); return { name: 'Google', src: e.href, w: 640, h: 480, ask: true } }
  // this application inside itself could reach out of its frame, and a plain http page does not load in a secure one
  return { name: host, src: u.protocol === 'https:' && u.origin !== own ? u.href : null, w: 560, h: 400, ask: true }
}
