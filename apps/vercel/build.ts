import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { rolldown } from 'rolldown'

/* Writes .vercel/output (Build Output API): the built client and landing page as files, and one function for the rest.
   What Caddyfile says for the containers is said here for Vercel. */
const root = join(import.meta.dirname, '../..'), out = join(root, '.vercel/output'), files = join(out, 'static'), fn = join(out, 'functions/server.func')
const built = spawnSync('pnpm --filter @mirro/web build', { cwd: root, shell: true, stdio: 'inherit', env: { ...process.env, VITE_NO_BROWSE: '1' } }); if (built.status) process.exit(1)
rmSync(out, { recursive: true, force: true }); mkdirSync(fn, { recursive: true })
cpSync(join(root, 'apps/web/dist'), files, { recursive: true }); cpSync(join(root, 'landing'), files, { recursive: true, filter: f => !f.endsWith('index.html') })
cpSync(join(root, 'landing/index.html'), join(files, 'landing.html'))

// argon2 is a native module, so it goes beside the bundle with the binary of this machine
const bundle = await rolldown({ input: join(import.meta.dirname, 'index.ts'), platform: 'node', external: [/^@node-rs\/argon2/, 'bufferutil', 'utf-8-validate', 'msgpackr-extract'] })
await bundle.write({ file: join(fn, 'index.mjs'), format: 'esm', codeSplitting: false, banner: `import { createRequire as __r } from 'node:module'; const require = __r(import.meta.url);` } as any)
const own = createRequire(import.meta.url), argon = dirname(realpathSync(own.resolve('@node-rs/argon2/package.json')))
cpSync(argon, join(fn, 'node_modules/@node-rs/argon2'), { recursive: true, dereference: true })
const native = `argon2-${process.platform}-${process.arch}${process.platform === 'linux' ? '-gnu' : process.platform === 'win32' ? '-msvc' : ''}`
cpSync(dirname(realpathSync(createRequire(join(argon, 'package.json')).resolve(`@node-rs/${native}`))), join(fn, 'node_modules/@node-rs', native), { recursive: true, dereference: true })
writeFileSync(join(fn, 'package.json'), '{"type":"module"}')
writeFileSync(join(fn, '.vc-config.json'), JSON.stringify({ handler: 'index.mjs', runtime: 'nodejs24.x', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 300, regions: ['sin1'] }))

const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; frame-src https:; base-uri 'self' https:", 'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()' }
writeFileSync(join(out, 'config.json'), JSON.stringify({ version: 3, routes: [
  { src: '/.*', headers, continue: true },
  { src: '^/(api/.*|sync|healthz|readyz)$', dest: '/server' },
  { src: '^/$', dest: '/landing.html' },
  { src: '^/assets/.*', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
  { handle: 'filesystem' },
  { src: '^/assets/.*', status: 404, headers: { 'Cache-Control': 'no-store' } },
  { src: '/.*', dest: '/index.html' },
] }, null, 1))
