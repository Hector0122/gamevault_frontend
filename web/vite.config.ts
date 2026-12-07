import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

// Versión visible en el Dashboard (como viñeta): si no llega VITE_APP_VERSION, git describe (ej. v1.2.0-3-gabc1234).
process.env.VITE_APP_VERSION ??= (() => {
  try { return execSync('git describe --tags --always --dirty', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return 'dev' }
})()

// Fondo de la app (--background de arcd_kit en modo oscuro, src/tokens.css): el manifest pide un hex.
const FONDO = '#0A0B0D'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate', // la versión nueva se instala sola la próxima vez que abres la app
      manifest: {
        name: 'GameVault',
        short_name: 'GameVault',
        description: 'Tu backlog de videojuegos',
        lang: 'es',
        start_url: '/',
        display: 'standalone',
        theme_color: FONDO,
        background_color: FONDO,
        icons: [
          { src: '/icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icono-512.png', sizes: '512x512', type: 'image/png' },
          // el aro cabe en el 80 % central, así que el mismo ícono sirve de maskable
          { src: '/icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
        // Portadas de IGDB: se guardan al verlas, así la biblioteca se ve sin internet.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === 'images.igdb.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'portadas',
              expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  // En desarrollo, /api va al Worker local (`pnpm dev` en ../worker) o al que diga GAMEVAULT_API.
  server: { proxy: { '/api': { target: process.env.GAMEVAULT_API ?? 'http://localhost:8787', changeOrigin: true } } },
  test: { globals: true, environment: 'node' },
})
