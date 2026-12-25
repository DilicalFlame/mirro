import './one.ts'
import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import { inside } from '@mirro/contracts/server'

/* API, sync and facilitator as one Vercel function. Copies of it share boards through Postgres and Redis, like the separate services do. */
const { answer, sockets } = await import('../sync/index.ts')
inside.sync = (url, body) => answer(url, async () => body)
inside.work = (await import('../worker/index.ts')).work
const { app } = await import('../api/index.ts')

const server = createServer(getRequestListener(app.fetch))
server.on('upgrade', (req, socket, head) => { if (req.url?.split('?')[0] === '/sync') sockets.emit('upgrade', req, socket, head); else socket.destroy() })
export default server
