import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Albedo } from './albedo.ts'
import { Accounts } from './accounts.ts'
import { createApp } from './app.ts'
import { Oidc } from './auth.ts'
import { keepBackups } from './backup.ts'
import { CardService } from './cards.ts'
import { Learners } from './learners.ts'
import { syncServers } from './sync.ts'
import { Tutor } from './tutor.ts'
import { Voice } from './voice.ts'

/**
 * Configuration (all optional). Secrets can also be given as NAME_FILE, a file holding them.
 *   HOST, PORT          where to listen (127.0.0.1:8787)
 *   PUBLIC_URL          address people open the trainer at, when it's behind a proxy or has a domain name. Can be
 *                       several, with spaces between them
 *   DATA_DIR            where everybody's progress and cards live (./data), with daily copies in backups/
 *   STATIC_DIR          the built web app (./dist)
 *   ANKI_SYNC_URL       anki-sync-server to suggest to people who also want their cards in Anki's apps. They can name
 *                       another one; those of members have to have a public IPv4 address
 *   CARDS_BIN           the built cards/ (./cards/target/release/trainer-cards)
 *   AI_BASE_URL, AI_MODEL, AI_API_KEY              albedo's proxy, or another API with /responses that keeps
 *                       conversations. AI_MODEL is the standard one; Settings can pick others per task
 *   VOICE_URL           VOICEVOX engine to speak with, e.g. http://127.0.0.1:50021; browsers use their own voice without it
 *   OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET   login; also needs PUBLIC_URL and OWNER.
 *                       Whoever may log in gets an account of their own
 *   OWNER               the owner's username at the login server, as it sends it (Kanidm: name@domain unless told
 *                       otherwise), or their subject. Only counts until they have logged in once
 *   API_TOKEN           lets AI agents read the owner's data at /mcp and leave notes
 *   ALBEDO_URL, ALBEDO_TOKEN    albedo's daemon, to ask a tutor about the story. Needs AI_*, for the models. The token
 *                       lets its holder run commands as albedo's user, so this needs a login
 *   ALBEDO_WORKSPACE    existing empty directory on albedo's machine for its sessions (/var/empty)
 */
const env = process.env
const root = join(import.meta.dirname, '..')
const host = env.HOST || '127.0.0.1'
const port = Number(env.PORT || 8787)
const publicUrls = env.PUBLIC_URL?.split(/\s+/).filter(Boolean) ?? []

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
  if (!env.OIDC_CLIENT_ID || !clientSecret || !publicUrls.length) throw new Error('OIDC_ISSUER also needs OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and PUBLIC_URL')
  return { issuer: env.OIDC_ISSUER, clientId: env.OIDC_CLIENT_ID, clientSecret, publicUrls }
}

const dataDir = env.DATA_DIR || join(root, 'data')
const accounts = new Accounts(join(dataDir, 'accounts.db'), env.OWNER || undefined)
const cards = new CardService(env.CARDS_BIN || join(root, 'cards/target/release/trainer-cards'), join(dataDir, 'cards'))
const learners = new Learners(dataDir, cards, env.ANKI_SYNC_URL ? syncServers(env.ANKI_SYNC_URL)[0] : null)
const ai = env.AI_BASE_URL && env.AI_MODEL ? { baseUrl: env.AI_BASE_URL, model: env.AI_MODEL, apiKey: secret('AI_API_KEY') } : null
const oidc = oidcOptions()
const onlyHere = !publicUrls.length && ['127.0.0.1', '::1', 'localhost'].includes(host)
if (oidc && !env.OWNER && !accounts.ownerKnown()) throw new Error('Login also needs OWNER, your username at the login server, to know whose the progress so far is')

keepBackups(() => {
  const dir = join(dataDir, 'backups')
  return [
    { open: () => accounts, dir: join(dir, 'accounts') },
    ...accounts.all().flatMap((account) => {
      const mine = account.tier === 'owner' ? dir : join(dir, 'learners', account.id)
      const collection = existsSync(join(cards.folder(account.id), 'collection.anki2'))
      const copyTo = (path: string) => cards.of(account.id).call('copyTo', { path })
      return [{ open: () => learners.of(account).store, dir: mine }, ...(collection ? [{ open: () => ({ copyTo }), dir: join(mine, 'cards') }] : [])]
    }),
  ]
})

function tutorOf(): Tutor | null {
  if (!env.ALBEDO_URL) return null
  // Its agent has a Python tool, and runs as albedo's user.
  if (!oidc && !onlyHere) throw new Error('ALBEDO_URL needs login (OIDC_ISSUER) unless the trainer is only used on this machine')
  if (!ai) throw new Error('ALBEDO_URL also needs AI_BASE_URL and AI_MODEL')
  const token = secret('ALBEDO_TOKEN')
  if (!token) throw new Error('ALBEDO_URL also needs ALBEDO_TOKEN')
  return new Tutor(new Albedo({ url: env.ALBEDO_URL, token }), learners.of(accounts.owner()).store, env.ALBEDO_WORKSPACE || '/var/empty')
}
const tutor = tutorOf()

createApp({
  accounts,
  learners,
  cards,
  staticDir: env.STATIC_DIR || join(root, 'dist'),
  ai,
  auth: oidc && new Oidc(oidc, accounts),
  apiToken: secret('API_TOKEN'),
  tutor,
  voice: env.VOICE_URL ? new Voice(env.VOICE_URL, join(dataDir, 'voice')) : null,
  publicUrls,
}).listen(port, host, () =>
  console.log(`Japanese trainer on http://${host}:${port} (AI: ${ai?.model ?? 'off'}, login: ${oidc ? 'on' : 'off'}, tutor: ${tutor ? 'on' : 'off'}, voice: ${env.VOICE_URL ? 'VOICEVOX' : 'browser'})`),
)
