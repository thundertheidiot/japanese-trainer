import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Albedo } from './albedo.ts'
import { ankiClient } from './anki.ts'
import { createApp } from './app.ts'
import { Oidc } from './auth.ts'
import { keepBackups } from './backup.ts'
import { Reviews } from './review.ts'
import { Store } from './store.ts'
import { Tutor } from './tutor.ts'
import { Voice } from './voice.ts'

/**
 * Configuration (all optional). Secrets can also be given as NAME_FILE, a file holding them.
 *   HOST, PORT          where to listen (127.0.0.1:8787)
 *   PUBLIC_URL          address people open the trainer at, when it's behind a proxy or has a domain name
 *   DATA_DIR            where the learner profile lives (./data), with daily copies in backups/
 *   STATIC_DIR          the built web app (./dist)
 *   ANKI_URL            AnkiConnect or the headless bridge (http://127.0.0.1:8765)
 *   AI_BASE_URL, AI_MODEL, AI_API_KEY              albedo's proxy, or another API with /responses that keeps
 *                       conversations. AI_MODEL is the standard one; Settings can pick others per task
 *   VOICE_URL           VOICEVOX engine to speak with, e.g. http://127.0.0.1:50021; browsers use their own voice without it
 *   OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET   login; also needs PUBLIC_URL
 *   API_TOKEN           lets AI agents read the learner's data at /mcp and leave notes
 *   ALBEDO_URL, ALBEDO_TOKEN    albedo's daemon, to ask a tutor about the story. Needs AI_*, for the models. The token
 *                       lets its holder run commands as albedo's user, so this needs a login like REVIEW_DECK
 *   ALBEDO_WORKSPACE    existing empty directory on albedo's machine for its sessions (/var/empty)
 *   REVIEW_DECK         Anki deck to review here. Needs an AnkiConnect whose Anki nobody else uses.
 */
const env = process.env
const root = join(import.meta.dirname, '..')
const host = env.HOST || '127.0.0.1'
const port = Number(env.PORT || 8787)

function secret(name: string): string | undefined {
  const file = env[`${name}_FILE`]
  if (!file) return env[name] || undefined
  const value = readFileSync(file, 'utf8').trim()
  // Carrying on without it could leave something open that was meant to be protected.
  if (!value) throw new Error(`The file for ${name} is empty`)
  return value
}

function oidcOptions() {
  if (!env.OIDC_ISSUER) {
    if (env.OIDC_CLIENT_ID || env.OIDC_CLIENT_SECRET || env.OIDC_CLIENT_SECRET_FILE) throw new Error('Login is only half set up: OIDC_ISSUER is missing')
    return null
  }
  const clientSecret = secret('OIDC_CLIENT_SECRET')
  if (!env.OIDC_CLIENT_ID || !clientSecret || !env.PUBLIC_URL) throw new Error('OIDC_ISSUER also needs OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and PUBLIC_URL')
  return { issuer: env.OIDC_ISSUER, clientId: env.OIDC_CLIENT_ID, clientSecret, publicUrl: env.PUBLIC_URL }
}

const dataDir = env.DATA_DIR || join(root, 'data')
const store = new Store(join(dataDir, 'trainer.db'))
keepBackups(store, join(dataDir, 'backups'))
const ankiUrl = env.ANKI_URL || 'http://127.0.0.1:8765'
const ai = env.AI_BASE_URL && env.AI_MODEL ? { baseUrl: env.AI_BASE_URL, model: env.AI_MODEL, apiKey: secret('AI_API_KEY') } : null
const oidc = oidcOptions()
const onlyHere = !env.PUBLIC_URL && ['127.0.0.1', '::1', 'localhost'].includes(host)
// Reviews change the collection, so they are never offered to a whole network without a login.
if (env.REVIEW_DECK && !oidc && !onlyHere) throw new Error('REVIEW_DECK needs login (OIDC_ISSUER) unless the trainer is only used on this machine')

function tutorOf(): Tutor | null {
  if (!env.ALBEDO_URL) return null
  // Its agent has a Python tool, and runs as albedo's user.
  if (!oidc && !onlyHere) throw new Error('ALBEDO_URL needs login (OIDC_ISSUER) unless the trainer is only used on this machine')
  if (!ai) throw new Error('ALBEDO_URL also needs AI_BASE_URL and AI_MODEL')
  const token = secret('ALBEDO_TOKEN')
  if (!token) throw new Error('ALBEDO_URL also needs ALBEDO_TOKEN')
  return new Tutor(new Albedo({ url: env.ALBEDO_URL, token }), store, env.ALBEDO_WORKSPACE || '/var/empty')
}
const tutor = tutorOf()

createApp({
  store,
  staticDir: env.STATIC_DIR || join(root, 'dist'),
  ankiUrl,
  ai,
  auth: oidc && new Oidc(oidc, store),
  apiToken: secret('API_TOKEN'),
  reviews: env.REVIEW_DECK ? new Reviews(ankiClient(ankiUrl), env.REVIEW_DECK) : null,
  tutor,
  voice: env.VOICE_URL ? new Voice(env.VOICE_URL, join(dataDir, 'voice')) : null,
  publicUrl: env.PUBLIC_URL,
}).listen(port, host, () =>
  console.log(`Japanese trainer on http://${host}:${port} (AI: ${ai?.model ?? 'off'}, login: ${oidc ? 'on' : 'off'}, reviews: ${env.REVIEW_DECK || 'off'}, tutor: ${tutor ? 'on' : 'off'}, voice: ${env.VOICE_URL ? 'VOICEVOX' : 'browser'})`),
)
