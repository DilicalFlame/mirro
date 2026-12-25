import './one.ts'
import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import type { Redis } from 'ioredis'
import { inside } from '@mirro/contracts/server'

/* API, sync and facilitator as one Vercel function. Copies of it share boards through Postgres: the log holds every edit, and bus.ts tells the others that there is a new one. */
const { bus, listen, sql } = await import('./bus.ts')
Object.assign(inside, { redis: bus as unknown as Redis, sql, listen })
const { answer, sockets } = await import('../sync/index.ts')
inside.sync = (url, body) => answer(url, async () => body)
inside.work = (await import('../worker/index.ts')).work
const { app } = await import('../api/index.ts')

const server = createServer(getRequestListener(app.fetch))
server.on('upgrade', (req, socket, head) => { if (req.url?.split('?')[0] === '/sync') sockets.emit('upgrade', req, socket, head); else socket.destroy() })
export default server
