import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// VITE_BASE lets the same build run at the domain root (local) or under a
// sub-path such as GitHub Pages (/uno-mobile-unofficial/).
const base = process.env.VITE_BASE ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'UNO \u2014 \u516c\u5f0f\u30eb\u30fc\u30eb\u3067\u904a\u3076\u30ab\u30fc\u30c9\u30b2\u30fc\u30e0',
        short_name: 'UNO',
        description: '\u30dc\u30c3\u30c8\u30fb\u30aa\u30f3\u30e9\u30a4\u30f3\u30fb\u8fd1\u8ddd\u96e2\u5bfe\u6226\u304c\u3067\u304d\u308b\u3001\u516c\u5f0f\u30eb\u30fc\u30eb\u6e96\u62e0\u306eUNO\u3067\u3059\u3002',
        lang: 'ja',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'any',
        background_color: '#08130E',
        theme_color: '#0A1712',
        categories: ['games', 'entertainment'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [/^\/ws/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css', expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 } }
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'google-fonts-files', expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 } }
          }
        ]
      }
    })
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url))
    }
  },
  server: {
    host: true,
    port: 5173,
    https: process.env.VITE_HTTPS === '1'
      ? { key: process.env.HTTPS_KEY ?? './certs/key.pem', cert: process.env.HTTPS_CERT ?? './certs/cert.pem' }
      : undefined,
    proxy: {
      '/ws':
        process.env.VITE_HTTPS === '1'
          ? { target: 'wss://localhost:8787', ws: true, secure: false }
          : { target: 'ws://localhost:8787', ws: true }
    }
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 700
  }
});
