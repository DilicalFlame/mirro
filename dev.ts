import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'

// The whole system on one machine: Postgres and Redis in Docker, two sync instances, API, worker, web.
//   node dev.ts            everything, http://localhost:5173
//   node dev.ts --no-web   servers only
if (!existsSync('.env.local')) {
  const s = () => randomBytes(32).toString('hex')
  writeFileSync('.env.local', `PUBLIC_URL=http://localhost:5173\nDATABASE_URL=postgres://mirro:mirro@localhost:5433/mirro\nREDIS_URL=redis://localhost:6380\nTICKET_SECRET=${s()}\nINTERNAL_KEY=${s()}\nSYNC_URL=ws://localhost:4001/sync,ws://localhost:4002/sync\nAI_MODEL=claude-sonnet-5-6\nEVAL_HOOKS=1\n# Without a key the facilitator gives fixed answers. Set ANTHROPIC_API_KEY and AI_FAKE=0 for real ones.\nAI_FAKE=1\n`)
  console.log('wrote .env.local with new secrets')
}
const own = { ...process.env }; process.loadEnvFile('.env.local')
const env = { ...process.env, ...own }, kids: ChildProcess[] = []
const run = (cmd: string, args: string[], extra = {}) => new Promise<void>((ok, no) => spawn(cmd, args, { stdio: 'inherit', env: { ...env, ...extra } }).on('error', no).on('exit', c => (c ? no(new Error(`${cmd} ${args.join(' ')} ended with ${c}`)) : ok())))
const open = (port: number) => new Promise<boolean>(r => { const s = connect(port, '127.0.0.1').on('connect', () => { s.destroy(); r(true) }).on('error', () => r(false)) })
let closing = false
function start(name: string, args: string[], extra = {}, cwd = '.') {
  const p = spawn(process.execPath, args, { cwd, env: { ...env, ...extra } as any, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p)
  for (const s of [p.stdout!, p.stderr!]) s.on('data', d => process.stdout.write(String(d).replace(/^(?=.)/gm, name.padEnd(8))))
  p.on('exit', c => { if (!closing) { console.log(`${name} stopped (${c}), starting again`); setTimeout(() => !closing && start(name, args, extra, cwd), 1000) } })
}
const stop = () => { closing = true; kids.forEach(k => k.kill('SIGTERM')); setTimeout(() => process.exit(0), 1500) }
process.on('SIGINT', stop); process.on('SIGTERM', stop)

if (!(await open(5433)) || !(await open(6380))) await run('docker', ['compose', '-f', 'compose.dev.yml', 'up', '-d', '--wait'])
for (let i = 0; ; i++) { try { await run(process.execPath, ['db/migrate.ts']); break } catch (e) { if (i > 20) throw e; await new Promise(r => setTimeout(r, 1000)) } }
start('sync-1', ['apps/sync/index.ts'], { INSTANCE: 'sync-1', PORT: '4001' })
start('sync-2', ['apps/sync/index.ts'], { INSTANCE: 'sync-2', PORT: '4002' })
start('api', ['apps/api/index.ts'], { INSTANCE: 'api-1', PORT: '3000' })
start('worker', ['apps/worker/index.ts'])
start('browser', ['apps/browser/index.ts'], { PORT: '4100', BROWSER_CHANNEL: env.BROWSER_CHANNEL ?? 'chrome' }) // the Chrome that is installed here
if (!process.argv.includes('--no-web')) start('web', ['node_modules/vite/bin/vite.js', '--strictPort'], {}, 'apps/web')
