import { createServer, request, type IncomingMessage } from 'node:http'
import { connect, isIP, type AddressInfo, type Socket } from 'node:net'
import { guarded, isPublic } from '@mirro/contracts/server'
import { MARK } from './sound.ts'

/* The only way out for the browser. Pages in it are strangers inside our network: whatever they ask for, by name, by number or after a redirect, leads to the public internet or nowhere. */
const door = (host: string, port: number) => (port === 443 || port === 80) && (!isIP(host) || isPublic(host))
const quiet = (...l: (Socket | IncomingMessage)[]) => l.forEach(s => s.on('error', () => l.forEach(x => x.destroy())))
export const outlet = () => new Promise<{ url: string; close: () => void }>(done => {
  const s = createServer((q, a) => { // plain http
    let u: URL; try { u = new URL(q.url!) } catch { return void a.writeHead(400).end() }
    const host = u.hostname.replace(/^\[|\]$/g, ''); if (u.protocol !== 'http:' || !door(host, +(u.port || 80))) return void a.writeHead(403).end()
    const { 'proxy-connection': _, 'proxy-authorization': __, ...headers } = q.headers, r = request(u, { method: q.method, headers, lookup: guarded, agent: false }, b => { a.writeHead(b.statusCode!, b.headers); b.pipe(a); b.on('error', () => a.destroy()) })
    r.on('error', () => (a.headersSent ? a.destroy() : a.writeHead(502).end())); a.on('close', () => r.destroy()); q.pipe(r)
  })
  s.on('connect', (q: IncomingMessage, from: Socket, head: Buffer) => { // everything encrypted, and web sockets
    const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(q.url ?? ''); from.on('error', () => {}); if (!m || !door(m[1], +m[2])) return void from.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    const to = connect({ host: m[1], port: +m[2], lookup: guarded }, () => { from.write('HTTP/1.1 200 OK\r\n\r\n'); to.write(head); to.pipe(from); from.pipe(to) }); quiet(from, to); from.on('close', () => to.destroy()); to.on('close', () => from.destroy())
  })
  s.listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => { s.closeAllConnections(); s.close() } }))
})
/** How the browser starts: strangers' code in Chromium's own sandbox, and no way around the proxy. Calls between browsers would take one. It has no speaker: what a page plays goes to the board, and never sounds where this runs. */
export const closed = (proxy: string) => ({ chromiumSandbox: true, proxy: { server: proxy }, args: ['--webrtc-ip-handling-policy=disable_non_proxied_udp', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-audio-output', '--auto-select-tab-capture-source-by-title=' + MARK], ignoreDefaultArgs: ['--mute-audio'] }) // muted, there would be nothing to record
