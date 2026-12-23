import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte()],
  // `npm run server` next to `npm run dev`.
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
})
