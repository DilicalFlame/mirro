import { randomBytes } from 'node:crypto'
import { lookup } from 'node:dns'
import { get } from 'node:https'
import { gunzipSync } from 'node:zlib'
import { BlockList, isIP, type LookupFunction } from 'node:net'

/* Asks a site whether it lets itself be shown inside another page, and what its page is called and looks like.
   The address comes from a person, so it must never lead into our own network: each address is checked at the moment of connecting, on every redirect too. */
const inner = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) inner.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) inner.addSubnet(net, bits, 'ipv6') // these can wrap an inner address, or lead nowhere
const outer = new BlockList(); outer.addSubnet('2000::', 3, 'ipv6')
/** Whether an IP address belongs to the public internet. */
export const isPublic = (ip: string) => (isIP(ip) === 4 ? !inner.check(ip, 'ipv4') : isIP(ip) === 6 && outer.check(ip, 'ipv6') && !inner.check(ip, 'ipv6'))
const guarded: LookupFunction = (host, o, done) => lookup(host, { ...o, all: true }, (e, l) => { const list = e ? [] : l.filter(a => isPublic(a.address)); if (!list.length) return done(e ?? new Error('not a public address'), '', 4); o.all ? done(null, list as any) : done(null, list[0].address, list[0].family) })

type Headers = Record<string, string | string[] | undefined>
/** What a browser would decide for a page of `own`. A frame-ancestors rule counts before X-Frame-Options. */
export function mayFrame(h: Headers, own: string): boolean {
  const all = (k: string) => [h[k] ?? []].flat().join(',').toLowerCase(), me = new URL(own)
  const rules = all('content-security-policy').split(',').flatMap(p => p.split(';').map(d => d.trim().split(/\s+/)).filter(d => d[0] === 'frame-ancestors').slice(0, 1))
  if (rules.length) return rules.every(([, ...from]) => from.some(s => {
    if (s === '*') return true; if (/^[a-z][a-z\d+.-]*:$/.test(s)) return s === me.protocol || (s === 'http:' && me.protocol === 'https:')
    const m = /^(?:([a-z][a-z\d+.-]*):\/\/)?(\*\.)?([^:/]+)(?::(\d+|\*))?(?:\/.*)?$/.exec(s); if (!m || s.startsWith("'")) return false
    const [, scheme, any, host, port] = m; return (!scheme || scheme + ':' === me.protocol || (scheme === 'http' && me.protocol === 'https:')) && (any ? me.hostname.endsWith('.' + host) : me.hostname === host) && (port === '*' || (port ?? '') === me.port || (!me.port && port === (me.protocol === 'https:' ? '443' : '80')))
  }))
  return !all('x-frame-options').split(',').some(v => /^(deny|sameorigin)$/.test(v.trim()))
}
type Answer = { status: number; headers: Headers; body: Buffer }
/** One request, and up to `max` bytes of what it brings. */
const ask = (u: URL, max = 0) => new Promise<Answer>((done, no) => {
  const r = get(u, { lookup: guarded, agent: false, signal: AbortSignal.timeout(max ? 8000 : 4000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; frame-check)', accept: 'text/html,*/*;q=0.8', 'accept-encoding': 'identity' } }, a => {
    const l: Buffer[] = []; let n = 0; const end = () => { done({ status: a.statusCode ?? 0, headers: a.headers, body: Buffer.concat(l).subarray(0, max) }); a.destroy() }
    if (!max) return end(); a.on('data', (d: Buffer) => { l.push(d); if ((n += d.length) >= max) end() }); a.on('end', end); a.on('error', no)
  }); r.on('error', no)
})
/** Whether we ask this address at all: the public internet, and only its usual door. */
const outside = (u: URL) => { const ip = u.hostname.replace(/^\[|\]$/g, ''); return u.protocol === 'https:' && !u.port && !u.username && (!isIP(ip) || isPublic(ip)) }
/** False only when the site clearly refuses. A site that does not answer us may still answer the person. */
export async function framed(link: string, own: string): Promise<boolean> {
  try {
    let u = new URL(link)
    for (let i = 0; i < 6; i++) {
      if (u.protocol !== 'https:') return i === 0 || u.protocol !== 'http:' // a secure page cannot show a plain one
      if (!outside(u)) return true
      const { status, headers } = await ask(u), to = [headers.location].flat()[0]
      if (status >= 300 && status < 400 && to) { u = new URL(to, u); continue }
      return !headers['x-amzn-waf-action'] && mayFrame(headers, own) // on an error too: a robot check that refuses stands before a page that does
    }
  } catch { /* as if it had not answered */ }
  return true
}

/* ---------- what a page looks like from outside ---------- */
async function load(u: URL, max: number): Promise<Answer & { at: URL }> {
  for (let i = 0; i < 6; i++) { if (!outside(u)) break; const a = await ask(u, max), to = [a.headers.location].flat()[0]; if (a.status >= 300 && a.status < 400 && to) { u = new URL(to, u); continue } if (a.status >= 400) break; return { ...a, at: u } }
  throw new Error('nothing to see')
}
const plain = (s: string) => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (_, d, x, n) => { const c = d ? +d : parseInt(x, 16); return n ? ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[n.toLowerCase()] : c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '' }).replace(/\s+/g, ' ').trim()
/** The name a page gives itself, and the addresses of pictures that stand for it, best first. The lengths are bounded, so no page can keep us busy. */
export function about(html: string, at: string): { title: string; pictures: string[] } {
  const said = new Map<string, string>(), urls: string[] = []
  for (const [tag] of html.matchAll(/<(?:meta|link)\s[^>]{0,1500}>/gi)) {
    const a = Object.fromEntries([...tag.matchAll(/([\w:-]{1,40})\s{0,9}=\s{0,9}(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map(m => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ''])), k = (a.property ?? a.name ?? a.itemprop ?? a.rel ?? '').toLowerCase(), v = a.content ?? a.href; if (v && !said.has(k)) said.set(k, plain(v))
  }
  for (const k of ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src', 'image', 'apple-touch-icon']) try { const u = said.get(k); if (u) urls.push(new URL(u, at).href.replace(/^http:/, 'https:')) } catch { /* no address */ }
  return { title: (said.get('og:title') || plain(/<title\b[^>]{0,500}>([^<]{0,2000})/i.exec(html)?.[1] ?? '')).slice(0, 120), pictures: [...new Set(urls)].slice(0, 3) }
}
/** The text of a page, and where it was in the end. Null for anything else than a page. */
async function read(link: string, max: number): Promise<{ html: string; at: string } | null> {
  const p = await load(new URL(link), max), type = String(p.headers['content-type'] ?? ''); if (!/html/i.test(type)) return null
  const body = p.headers['content-encoding'] === 'gzip' ? gunzipSync(p.body, { maxOutputLength: 3_000_000 }) : p.body, set = /charset=["']?([\w-]{1,20})/i.exec(type + body.toString('latin1', 0, 2000))?.[1] ?? 'utf-8'; let html: string; try { html = new TextDecoder(set).decode(body) } catch { html = body.toString() }
  return { html, at: p.at.href }
}
/** Name and picture of a page, as far as it gives any. `fits` says whether the bytes are a picture we keep. */
export async function preview(link: string, max: number, fits: (b: Buffer) => boolean): Promise<{ title: string; picture: Buffer | null }> {
  try {
    const p = await read(link, 600_000); if (!p) return { title: '', picture: null }
    const { title, pictures } = about(p.html, p.at)
    for (const u of pictures) { const got = await load(new URL(u), max + 1).catch(() => null); if (got && got.body.length <= max && fits(got.body)) return { title, picture: got.body } }
    return { title, picture: null }
  } catch { return { title: '', picture: null } }
}

/* ---------- a page that refuses to be framed, as a copy ---------- */
/* The only script that runs in a copy. It tells the board where a link or a search leads, and how much there is to see, and shows what the page's own script would have faded in. */
const GUIDE = `const say=m=>parent.postMessage({mirro:m},'*'),home=document.baseURI.split('#')[0]
addEventListener('click',e=>{const a=e.target.closest?.('a[href],area[href]');if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return;const u=new URL(a.getAttribute('href'),document.baseURI);if(!/^https?:$/.test(u.protocol))return;e.preventDefault();if(u.hash&&u.href.split('#')[0]===home)document.getElementById(decodeURIComponent(u.hash.slice(1)))?.scrollIntoView();else say({go:u.href})},true)
addEventListener('submit',e=>{e.preventDefault();const f=e.target;if((f.getAttribute('method')||'get').toLowerCase()!=='get')return say({form:1});const u=new URL(f.getAttribute('action')||home,document.baseURI);u.search=new URLSearchParams([...new FormData(f,e.submitter)].filter(x=>typeof x[1]==='string'));say({go:u.href})},true)
const fade=()=>{for(const e of document.querySelectorAll('body *')){const c=getComputedStyle(e);if(c.opacity==='0'&&c.visibility==='visible'&&/static|relative/.test(c.position)&&!/^(INPUT|SELECT)$/.test(e.tagName)){e.style.setProperty('opacity','1','important');e.style.setProperty('transform','none','important')}}}
const seen=()=>{fade();say({seen:document.body?document.body.innerText.trim().length:0})};document.readyState==='complete'?seen():addEventListener('load',seen);setTimeout(seen,5000)`
/** The code of a page, made to stand on its own: addresses lead to its site, and none of its own scripts run. They fail away from home, and would be strangers here. */
export function standalone(html: string, at: string, nonce = randomBytes(16).toString('base64')): string {
  const own = /<base\s[^<>]{0,1500}?href\s{0,9}=\s{0,9}["']?([^"'\s>]{1,2000})/i.exec(html)?.[1]; let base = at; try { const u = new URL(plain(own ?? ''), at); if (own && u.protocol === 'https:') base = u.href } catch { /* no address */ }
  const rest = html.replace(/^\s*<!doctype[^>]{0,500}>/i, '').replace(/<meta\s[^<>]{0,1500}>/gi, t => (/http-equiv/i.test(t) && /refresh|content-security-policy/i.test(t) ? '' : t))
  return `<!doctype html><meta http-equiv="content-security-policy" content="script-src 'nonce-${nonce}'; object-src 'none'; form-action 'none'"><base href="${base.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"><meta name="referrer" content="no-referrer"><script nonce="${nonce}">${GUIDE}</script>${rest}`
}
/** A copy of a page to show in a sandbox. Null when the site gives us none. */
export async function copy(link: string): Promise<{ html: string; url: string } | null> {
  try { const p = await read(link.replace(/^http:/i, 'https:'), 4_000_000); return p && { html: standalone(p.html, p.at), url: p.at } } catch { return null }
}
