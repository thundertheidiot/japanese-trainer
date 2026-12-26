import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { AnkiCallError, type AnkiCall } from './anki.ts'

/** Something else happened to the cards since the caller last looked. */
export class CardConflict extends AnkiCallError {}

/** One account's cards. */
export interface Cards {
  /** The actions of cards/src/collection.rs, most of them AnkiConnect's. */
  call: AnkiCall
  /** A recording or picture, or null. */
  file: (name: string) => Promise<Buffer | null>
}

interface Reply {
  id: number
  result?: unknown
  error?: string
  conflict?: boolean
}

/** Runs trainer-cards (cards/), which holds everybody's collections and lets Anki's own library work on them. */
export class CardService {
  #program: string
  #dir: string
  #child: ChildProcessWithoutNullStreams | null = null
  #waiting = new Map<number, { resolve: (r: never) => void; reject: (e: Error) => void }>()
  #asked = 0

  constructor(program: string, dir: string) {
    this.#program = program
    this.#dir = dir
  }

  of(account: string): Cards {
    return {
      call: (action, params = {}) => this.#ask(account, action, params),
      file: async (name) => {
        // Notes from shared decks may name anything.
        if (!name || /[/\\\0]/.test(name) || name === '.' || name === '..') return null
        return readFile(join(this.folder(account), 'collection.media', name)).catch(() => null)
      },
    }
  }

  folder(account: string): string {
    return join(this.#dir, account)
  }

  stop(): void {
    this.#child?.stdin.end()
  }

  #ask<T>(account: string, action: string, params: Record<string, unknown>): Promise<T> {
    return new Promise((resolve, reject) => {
      const child = (this.#child ??= this.#start())
      if (!child) return reject(new AnkiCallError('The part of the server that keeps the cards is missing. See docs/guide.md.'))
      const id = ++this.#asked
      this.#waiting.set(id, { resolve, reject })
      child.stdin.write(`${JSON.stringify({ id, account, action, params })}\n`)
    })
  }

  #start(): ChildProcessWithoutNullStreams | null {
    if (!existsSync(this.#program)) return null
    const child = spawn(this.#program, [this.#dir], { stdio: ['pipe', 'pipe', 'pipe'] })
    child.stderr.pipe(process.stderr, { end: false })
    createInterface({ input: child.stdout }).on('line', (line) => {
      const reply = JSON.parse(line) as Reply
      const asker = this.#waiting.get(reply.id)
      this.#waiting.delete(reply.id)
      if (reply.error === undefined) asker?.resolve(reply.result as never)
      else asker?.reject(new (reply.conflict ? CardConflict : AnkiCallError)(reply.error))
    })
    let gone = false
    // The next request starts another one.
    const end = (why: unknown) => {
      if (gone) return
      gone = true
      if (this.#child === child) this.#child = null
      if (this.#waiting.size) console.error('cards: stopped with requests waiting:', why)
      for (const { reject } of this.#waiting.values()) reject(new AnkiCallError('The part of the server that keeps the cards stopped. Try again.'))
      this.#waiting.clear()
    }
    child.on('error', end)
    child.on('close', end)
    // Writing to one that just ended; 'close' follows.
    child.stdin.on('error', () => {})
    return child
  }
}
