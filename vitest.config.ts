import { defineConfig } from 'vitest/config'

/** The slowest take seconds, and several times that on a busy machine. */
const patient = { testTimeout: 60_000, hookTimeout: 60_000 }

export default defineConfig({
  test: {
    projects: [
      // Without a DOM Svelte compiles for its server, where `$state.snapshot` for one copies nothing.
      { extends: './vite.config.ts', test: { name: 'web', environment: 'happy-dom', include: ['src/**/*.test.ts'], ...patient } },
      { extends: './vite.config.ts', test: { name: 'server', include: ['{server,scripts,offline}/**/*.test.ts'], ...patient } },
    ],
  },
})
