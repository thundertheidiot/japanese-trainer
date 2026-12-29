import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

/** The owner gets everything; a member gets all but the AI, which the owner pays for. */
export type Tier = 'owner' | 'member'

export interface Account {
  /** Also names its files, so only lower case letters and digits. */
  id: string
  name: string
  tier: Tier
}

/** A member, as the owner sees them. */
export interface Member {
  id: string
  name: string
  /** Time of their first visit. */
  created: number
  /** How many logins they have, which is one per browser. */
  logins: number
}

/** Who a login server says somebody is. */
export interface Identity {
  issuer: string
  /** Never changes and is never given to somebody else, unlike the names. */
  subject: string
  username?: string
  name: string
}

/** Has everything from before there were accounts, and is the only one without a login server. */
const OWNER = 'owner'

/** Who may use the trainer, and who is logged in. What they learned is in a database of their own (learners.ts). */
export class Accounts {
  #db: DatabaseSync
  #ownerLogin: string | undefined

  /** `ownerLogin`: username or subject that takes the owner's account, once. After that it belongs to that subject for good. */
  constructor(path: string, ownerLogin?: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.#ownerLogin = ownerLogin
    this.#db = new DatabaseSync(path)
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, tier TEXT NOT NULL, name TEXT NOT NULL, issuer TEXT, subject TEXT, created INTEGER NOT NULL, UNIQUE (issuer, subject)
      );
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts (id), expires INTEGER NOT NULL);
    `)
    this.#db.prepare('INSERT OR IGNORE INTO accounts VALUES (?, ?, ?, NULL, NULL, ?)').run(OWNER, 'owner', 'Owner', Date.now())
  }

  owner(): Account {
    return this.#get(OWNER)!
  }

  /** Whether somebody has logged in as the owner yet. */
  ownerKnown(): boolean {
    return !!this.#db.prepare('SELECT 1 FROM accounts WHERE id = ? AND subject IS NOT NULL').get(OWNER)
  }

  all(): Account[] {
    return this.#db.prepare('SELECT id, name, tier FROM accounts ORDER BY created').all() as unknown as Account[]
  }

  members(now = Date.now()): Member[] {
    return this.#db
      .prepare(`SELECT id, name, created, (SELECT count(*) FROM sessions WHERE account = accounts.id AND expires > ?) AS logins FROM accounts WHERE tier = 'member' ORDER BY created, id`)
      .all(now) as unknown as Member[]
  }

  /** The account of whoever logged in, made on their first visit. */
  login(who: Identity, now = Date.now()): Account {
    const known = this.#db.prepare('SELECT id FROM accounts WHERE issuer = ? AND subject = ?').get(who.issuer, who.subject)?.id as string | undefined
    let id = known
    this.#db.exec('BEGIN')
    try {
      if (id !== OWNER && this.#ownerLogin && [who.username, who.subject].includes(this.#ownerLogin) && !this.ownerKnown()) {
        // They may have an account already, from when the setting was wrong. Its data stays on the disk.
        if (known) this.#db.prepare('UPDATE accounts SET issuer = NULL, subject = NULL WHERE id = ?').run(known)
        this.#db.prepare('UPDATE accounts SET issuer = ?, subject = ? WHERE id = ?').run(who.issuer, who.subject, OWNER)
        id = OWNER
      }
      if (!id) {
        id = randomBytes(8).toString('hex')
        this.#db.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?, ?, ?)').run(id, 'member', who.name, who.issuer, who.subject, now)
      }
      this.#db.prepare('UPDATE accounts SET name = ? WHERE id = ?').run(who.name, id)
      this.#db.exec('COMMIT')
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
    return this.#get(id)!
  }

  /** Login sessions, by the hash of their cookie: a stolen database can't be used to log in. */
  addSession(hash: string, account: string, expires: number, now = Date.now()): void {
    this.#db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now)
    this.#db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash, account, expires)
  }

  ofSession(hash: string, now = Date.now()): Account | null {
    const id = this.#db.prepare('SELECT account FROM sessions WHERE hash = ? AND expires > ?').get(hash, now)?.account as string | undefined
    return id ? this.#get(id) : null
  }

  dropSession(hash: string): void {
    this.#db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash)
  }

  dropSessions(account: string): void {
    this.#db.prepare('DELETE FROM sessions WHERE account = ?').run(account)
  }

  async copyTo(path: string): Promise<void> {
    await backup(this.#db, path)
  }

  #get(id: string): Account | null {
    return (this.#db.prepare('SELECT id, name, tier FROM accounts WHERE id = ?').get(id) as unknown as Account) ?? null
  }
}
