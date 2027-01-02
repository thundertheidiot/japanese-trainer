import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

// Tests leave their files in here, and it goes when they are done.
process.env.TMPDIR = mkdtempSync(join(tmpdir(), 'trainer-tests-'))
process.on('exit', () => rmSync(process.env.TMPDIR!, { recursive: true, force: true }))

/** The slowest take seconds, and several times that on a busy machine. */
const patient = { testTimeout: 60_000, hookTimeout: 60_000 }

/** Newer Node has a `localStorage` of its own, undefined without a file to keep it in, and it hides happy-dom's. */
const poolOptions = { forks: { execArgv: ['--no-experimental-webstorage'] } }

export default defineConfig({
  test: {
    // Only read from here, not from a project.
    poolOptions,
    projects: [
      // Without a DOM Svelte compiles for its server, where `$state.snapshot` for one copies nothing.
      { extends: './vite.config.ts', test: { name: 'web', environment: 'happy-dom', include: ['src/**/*.test.ts'], ...patient } },
      { extends: './vite.config.ts', test: { name: 'server', include: ['{server,scripts,offline}/**/*.test.ts'], ...patient } },
    ],
  },
})
