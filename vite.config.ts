import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { offline } from './offline/plugin.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte(), offline()],
  // Vitest would take Svelte's server half, which can't mount anything. Tests without a DOM aren't affected.
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  // `npm run server` next to `npm run dev`.
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
})
