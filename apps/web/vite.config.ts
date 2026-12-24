import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createReadStream, existsSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// In production Caddy gives / and /static to the landing page. This does the same while developing.
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' }
const landing: Plugin = {
  name: 'landing', configureServer: s => void s.middlewares.use(serve), configurePreviewServer: s => void s.middlewares.use(serve),
}
function serve(req: any, res: any, next: () => void) {
  const path = req.url.split('?')[0]; if (path !== '/' && !path.startsWith('/static/')) return next()
  const root = join(import.meta.dirname, '../../landing'), file = normalize(join(root, path === '/' ? 'index.html' : decodeURIComponent(path)))
  if (!file.startsWith(root) || !existsSync(file)) return next()
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream'); createReadStream(file).pipe(res)
}
const proxy = { '/api': 'http://localhost:3000', '/readyz': 'http://localhost:3000', '/healthz': 'http://localhost:3000', '/browse': { target: 'ws://localhost:4100', ws: true } }
export default defineConfig({
  plugins: [landing, svelte(), VitePWA({
    registerType: 'autoUpdate', injectRegister: null,
    manifest: { name: 'Mirro', short_name: 'Mirro', description: 'Boards your whole team can change at the same time', theme_color: '#2348D6', background_color: '#FAFAFB', display: 'standalone', start_url: '/login', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] },
    // the app's files, so /b/:id opens with no network; never the landing page, the API or the socket
    workbox: { globPatterns: ['**/*.{js,css,html,svg,woff2}'], directoryIndex: null as any, navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/$/, /^\/(api|sync|browse|static|healthz|readyz)/], maximumFileSizeToCacheInBytes: 4e6 },
  })],
  server: { port: 5173, proxy, fs: { allow: ['../..'] } }, preview: { port: 5173, proxy },
  build: { target: 'es2023', chunkSizeWarningLimit: 900 },
})
