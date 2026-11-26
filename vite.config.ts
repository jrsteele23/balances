import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative paths so the app works at any URL, e.g. https://<you>.github.io/<repo>/
  base: './',
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt', // new versions apply next time the app is opened, never mid-edit
      manifest: {
        name: 'Balances',
        short_name: 'Balances',
        description: 'Local account balance tracker',
        start_url: '.',
        display: 'standalone',
        background_color: '#f5f4ef',
        theme_color: '#1f3a34',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,wasm,png}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  server: { port: 5173 },
  preview: { port: 4173 },
});
