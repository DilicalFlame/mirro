import { lookup } from 'node:dns'
import { get } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

/* Asks a site whether it lets itself be shown inside another page. Only the headers are read.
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
const head = (u: URL) => new Promise<{ status: number; headers: Headers }>((done, no) => {
  const r = get(u, { lookup: guarded, agent: false, signal: AbortSignal.timeout(4000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; frame-check)', accept: 'text/html,*/*;q=0.8' } }, a => { done({ status: a.statusCode ?? 0, headers: a.headers }); a.destroy() }); r.on('error', no)
})
/** False only when the site clearly refuses. A site that does not answer us may still answer the person. */
export async function framed(link: string, own: string): Promise<boolean> {
  try {
    let u = new URL(link)
    for (let i = 0; i < 6; i++) {
      if (u.protocol !== 'https:') return i === 0 || u.protocol !== 'http:' // a secure page cannot show a plain one
      const ip = u.hostname.replace(/^\[|\]$/g, ''); if (u.port || u.username || (isIP(ip) && !isPublic(ip))) return true
      const { status, headers } = await head(u), to = [headers.location].flat()[0]
      if (status >= 300 && status < 400 && to) { u = new URL(to, u); continue }
      return status >= 400 || mayFrame(headers, own)
    }
  } catch { /* as if it had not answered */ }
  return true
}
