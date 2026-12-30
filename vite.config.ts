import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Set by Vercel and by GitHub Actions; empty in a build made by hand.
const commit = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? '';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(commit.slice(0, 7)) },
  // Served from a GitHub Pages project subpath (github.io/buget-tracker/).
  base: '/buget-tracker/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      // As a file of its own, this would have to come through the worker first.
      injectRegister: 'inline',
      // The default list leaves fonts out, and they must be there offline too.
      injectManifest: { globPatterns: ['**/*.{js,css,html,woff2}'] },
      manifest: {
        name: 'Budget Tracker',
        short_name: 'Budget',
        description: 'Offline-first personal budget tracker',
        display: 'standalone',
        background_color: '#0f131e',
        theme_color: '#181e2e',
        icons: [
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: './vitest.setup.ts',
    restoreMocks: true,
    // Deriving a key takes real time (600k iterations), more so on a busy machine.
    testTimeout: 15_000,
  },
});
