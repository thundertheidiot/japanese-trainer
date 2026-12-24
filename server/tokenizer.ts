import { fork } from 'node:child_process'
import type { Token } from './grammar.ts'

export interface RawToken extends Token {
  /** IPADIC's second subdivision, e.g. 助数詞 for counters. */
  detail2: string
}

const TIMEOUT_MS = 60_000

/**
 * Splits Japanese texts into words with kuromoji. Its dictionary takes some 400 MB, so it lives in a
 * process that ends once it has answered. A worker thread won't do: the memory it frees stays with
 * the server.
 */
export function tokenize(texts: string[]): Promise<RawToken[][]> {
  return new Promise((resolve, reject) => {
    // It needs nothing from the environment, which may hold secrets.
    const child = fork(new URL('./tokenizer-process.ts', import.meta.url), { env: {}, execArgv: [], timeout: TIMEOUT_MS })
    let answer: RawToken[][] | null = null
    child.once('message', (tokens) => (answer = tokens as RawToken[][]))
    child.once('error', reject)
    // Only when it's gone, so two of them never overlap.
    child.once('close', (code, signal) => (answer ? resolve(answer) : reject(new Error(`The tokenizer ended without an answer (${signal ?? code})`))))
    child.send(texts, (error) => error && reject(error))
  })
}
