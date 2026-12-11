import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // Hermetic CSS pipeline: Tailwind v4 runs through @tailwindcss/vite, so we pin an empty inline
  // PostCSS config to stop Vite from walking up parent directories and picking a foreign
  // (Tailwind v3) postcss.config.js.
  css: { postcss: { plugins: [] } },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
      workbox: {
        cleanupOutdatedCaches: true,
        navigateFallbackDenylist: [/^\/api\//, /^\/\.netlify\//]
      },
      manifest: {
        name: 'KUTZ // BARBER OS',
        short_name: 'KUTZ OS',
        lang: 'es',
        description: 'Sistema operativo urbano para barberías: recetas de Fade, radar de retoque, pases VIP y Lookbook Antes/Después.',
        theme_color: '#0A0C0F',
        background_color: '#0A0C0F',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any'
          }
        ]
      }
    })
  ],
})
