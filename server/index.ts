import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createApp } from './app.ts'
import { Store } from './store.ts'

/**
 * Configuration (all optional):
 *   HOST, PORT          where to listen (127.0.0.1:8787)
 *   DATA_DIR            where the learner profile lives (./data)
 *   STATIC_DIR          the built web app (./dist)
 *   ANKI_URL            AnkiConnect or the headless bridge (http://127.0.0.1:8765)
 *   AI_BASE_URL, AI_MODEL, AI_API_KEY or AI_API_KEY_FILE   any OpenAI-compatible API
 */
const env = process.env
const root = join(import.meta.dirname, '..')
const host = env.HOST || '127.0.0.1'
const port = Number(env.PORT || 8787)

const apiKey = env.AI_API_KEY_FILE ? readFileSync(env.AI_API_KEY_FILE, 'utf8').trim() : env.AI_API_KEY
const ai = env.AI_BASE_URL && env.AI_MODEL ? { baseUrl: env.AI_BASE_URL, model: env.AI_MODEL, apiKey } : null

createApp({
  store: new Store(join(env.DATA_DIR || join(root, 'data'), 'trainer.db')),
  staticDir: env.STATIC_DIR || join(root, 'dist'),
  ankiUrl: env.ANKI_URL || 'http://127.0.0.1:8765',
  ai,
}).listen(port, host, () => console.log(`Japanese trainer on http://${host}:${port} (AI: ${ai?.model ?? 'off'})`))
