import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Accounts, type Account } from './accounts.ts'
import { createApp } from './app.ts'
import { backUp } from './backup.ts'
import { CardConflict, CardService } from './cards.ts'
import { ankiReviews } from './learner.ts'
import { Learners } from './learners.ts'
import type { CardDownload, CardsState, ReviewState } from './types.ts'

const PROGRAM = process.env.CARDS_BIN || join(import.meta.dirname, '../cards/target/release/trainer-cards')
const fixture = (name: string) => join(import.meta.dirname, '../cards/fixtures', name)
const DECK = 'Kaishi 1.5k'

it('says so when the program is missing', async () => {
  await expect(new CardService('/nonexistent', '/nonexistent').of('a').call('decks')).rejects.toThrow('missing')
})

/** Stands in for the program: answers with what comes in as `says`, as it is, in small pieces. */
function echo(): CardService {
  const dir = mkdtempSync(join(tmpdir(), 'trainer-'))
  const program = join(dir, 'echo.mjs')
  writeFileSync(program, `#!${process.execPath}
let all = ''
for await (const c of process.stdin.setEncoding('utf8')) {
  all += c
  for (let end; (end = all.indexOf('\\n')) >= 0; all = all.slice(end + 1)) {
    const { id, params } = JSON.parse(all.slice(0, end))
    const reply = Buffer.from((params.raw ?? JSON.stringify({ id, result: params.says })) + '\\n')
    for (let i = 0; i < reply.length; i += 5) { process.stdout.write(reply.subarray(i, i + 5)); await new Promise((r) => setTimeout(r, 1)) }
  }
}`, { mode: 0o755 })
  return new CardService(program, dir)
}

it('takes any character in a reply', async () => {
  const service = echo()
  const { call } = service.of('a')
  const says = '犬\u2028猫\u2029\u0085\r\n'
  expect(await Promise.all([call('x', { says }), call('x', { says: 'b' })])).toEqual([says, 'b'])
  service.stop()
})

it('goes on after a reply that makes no sense', async () => {
  const service = echo()
  const { call } = service.of('a')
  await expect(call('x', { raw: 'oops' })).rejects.toThrow('stopped')
  expect(await call('x', { says: 'b' })).toBe('b')
  service.stop()
})

// Building it takes Rust; `nix flake check` sets CARDS_BIN, so there it can't be forgotten.
describe.skipIf(!process.env.CARDS_BIN && !existsSync(PROGRAM))('with packages made by Anki itself', () => {
  let service: CardService
  let learners: Learners
  let accounts: Accounts
  let friend: Account
  let server: Server
  let base: string
  let who: Account
  let dir: string

  beforeEach(async () => {
    // Shortly before 4 am Anki's day ends, and intervals look different. For the program it's always about noon.
    const ahead = 12 - new Date().getUTCHours()
    vi.stubEnv('TZ', `XXX${-ahead}`)
    dir = mkdtempSync(join(tmpdir(), 'trainer-'))
    service = new CardService(PROGRAM, join(dir, 'cards'))
    learners = new Learners(dir, service)
    accounts = new Accounts(join(dir, 'accounts.db'))
    friend = accounts.login({ issuer: 'i', subject: 's', name: 'Friend' })
    who = accounts.owner()
    const auth = { account: () => who } as never
    server = createApp({ accounts, learners, cards: service, staticDir: '', ai: null, auth })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    server.close()
    service.stop()
  })

  const send = (file: string, query = '?schedule') => fetch(`${base}/api/cards/import${query}`, { method: 'POST', body: readFileSync(file) })
  const post = async <T>(path: string, body: unknown = {}) => (await fetch(base + path, { method: 'POST', body: JSON.stringify(body) })).json() as Promise<T>
  const cards = async () => (await (await fetch(`${base}/api/cards`)).json()) as CardsState

  it.each(['scheduled.apkg', 'legacy.apkg'])('takes over the words, reviews and recordings of %s', async (name) => {
    expect(await cards()).toMatchObject({ decks: [], reviewDeck: null })
    expect(await (await send(fixture(name))).json()).toEqual({ found: 25, added: 25, updated: 0 })
    expect(await cards()).toMatchObject({ decks: [{ name: DECK, cards: 25, recent: expect.any(Number), newPerDay: 20 }], reviewDeck: DECK })
    expect((await cards()).decks[0].recent).toBeGreaterThan(0)
    const { call, file } = learners.of(who).cards
    expect(await call('findNotes', { query: '-is:new' })).toHaveLength(12)
    const [dog] = await call<number[]>('findNotes', { query: `"deck:${DECK}" 犬` })
    expect(await call('notesInfo', { notes: [dog, 1] })).toMatchObject([{ noteId: dog, modelName: DECK, fields: { Word: { value: '犬', order: 0 } } }, {}])
    expect((await file('inu.mp3'))?.toString()).toBe('not really a recording')
    expect(await file('../collection.anki2')).toBeNull()
    const log = await ankiReviews(call, DECK, 3650)
    expect(log.byDay.reduce((n, d) => n + d.reviews, 0)).toBe(12)
    // Nothing of the upload stays.
    expect(readdirSync(service.folder(who.id)).filter((f) => f.startsWith('upload'))).toEqual([])
  })

  it('gets a deck from a link', async () => {
    const other = createServer((_, res) => void res.end(readFileSync(fixture('scheduled.apkg'))))
    await new Promise<void>((r) => other.listen(0, '127.0.0.1', r))
    try {
      await post('/api/cards/download', { link: `http://127.0.0.1:${(other.address() as AddressInfo).port}/kaishi.apkg`, schedule: true })
      const state = async () => ((await (await fetch(`${base}/api/cards/download`)).json()) as { download: CardDownload }).download
      await vi.waitFor(async () => expect((await state()).ended).toBeGreaterThan(0), { timeout: 10_000 })
      expect(await state()).toMatchObject({ name: 'kaishi.apkg', error: '', done: { found: 25, added: 25, updated: 0 } })
      expect(await cards()).toMatchObject({ decks: [{ name: DECK, cards: 25 }], reviewDeck: DECK })
      const { call, file } = learners.of(who).cards
      expect(await call('findNotes', { query: '-is:new' })).toHaveLength(12)
      expect((await file('inu.mp3'))?.toString()).toBe('not really a recording')
    } finally {
      other.close()
    }
  })

  it('leaves the schedule behind when asked to, and keeps progress when a deck is imported again', async () => {
    await send(fixture('scheduled.apkg'), '')
    const { call } = learners.of(who).cards
    expect(await call('findCards', { query: '-is:new' })).toEqual([])
    let s = await post<ReviewState>('/api/review/start')
    expect(s.counts).toEqual({ new: 20, learning: 0, review: 0 })
    s = await post<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade: 4 })
    expect(await (await send(fixture('plain.apkg'))).json()).toMatchObject({ added: 0 })
    expect(await call('findCards', { query: '-is:new' })).toHaveLength(1)
  })

  it('reviews, undoes and counts, like Anki', async () => {
    await send(fixture('plain.apkg'))
    let s = await post<ReviewState>('/api/review/start')
    const first = s.card!
    expect(first.intervals).toEqual(['<1m', '<6m', '<10m', expect.stringMatching(/^\dd$/)])
    expect((await fetch(`${base}/api/review/media?name=inu.mp3`)).status).toBe(200)
    s = await post<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade: 3 })
    expect(s).toMatchObject({ counts: { new: 19, learning: 1, review: 0 }, canUndo: true })
    s = await post<ReviewState>('/api/review/undo', { session: s.session, turn: s.turn })
    expect(s).toMatchObject({ card: first, counts: { new: 20, learning: 0, review: 0 }, canUndo: false })
    expect(await post('/api/cards/new', { deck: DECK, count: 5 })).toMatchObject({ decks: [{ newPerDay: 5 }] })
    expect((await post<ReviewState>('/api/review/start')).counts.new).toBe(5)
    const { call } = learners.of(who).cards
    const answer = { deck: DECK, grade: 3, took: 0 }
    await expect(call('answer', { ...answer, cardId: 1, log: 0 })).rejects.toThrow(CardConflict)
    // The right card, but it was reviewed somewhere else since.
    const { card } = await call<{ card: { cardId: number; log: number } }>('queue', { deck: DECK })
    await expect(call('answer', { ...answer, cardId: card.cardId, log: card.log + 1 })).rejects.toThrow(CardConflict)
    const { answered } = await call<{ answered: number }>('answer', { ...answer, ...card })
    await expect(call('undo', { deck: DECK, cardId: card.cardId, log: answered + 1 })).rejects.toThrow(CardConflict)
    await call('undo', { deck: DECK, cardId: card.cardId, log: answered })
  })

  it('has more new cards for today when asked, and leaves the limit alone', async () => {
    await send(fixture('plain.apkg'))
    await post('/api/cards/new', { deck: DECK, count: 2 })
    let s = await post<ReviewState>('/api/review/start')
    const easy = async () => (s = await post<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade: 4 }))
    await easy()
    await easy()
    expect(s.card).toBeNull()
    expect(await post('/api/review/finish', { session: s.session })).toMatchObject({ counts: { new: 0 }, newLeft: 23 })
    // Lower than what was studied today already.
    await post('/api/cards/new', { deck: DECK, count: 1 })
    s = await post<ReviewState>('/api/review/more', { count: 3 })
    expect(s).toMatchObject({ counts: { new: 3 }, canUndo: false })
    // As after a lost reply.
    s = await post<ReviewState>('/api/review/more', { count: 3 })
    expect(s.counts.new).toBe(3)
    const card = s.card
    await easy()
    s = await post<ReviewState>('/api/review/undo', { session: s.session, turn: s.turn })
    expect(s).toMatchObject({ card, counts: { new: 3 } })
    expect((await cards()).decks[0].newPerDay).toBe(1)
    // No more than there are.
    expect((await post<ReviewState>('/api/review/more', { count: 500 })).counts.new).toBe(23)
    expect((await fetch(`${base}/api/review/more`, { method: 'POST', body: '{"count":0}' })).status).toBe(400)
  })

  it('leaves the last answer to be undone when the reviews of another deck are read', async () => {
    await send(fixture('scheduled.apkg'))
    const { call } = learners.of(who).cards
    let s = await post<ReviewState>('/api/review/start')
    const first = s.card!
    const before = s.counts
    s = await post<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade: 3 })
    expect(await ankiReviews(call, 'Default', 30)).toMatchObject({ deck: 'Default', leftToday: { new: 0, learning: 0, review: 0 } })
    // The same as while reviewing.
    expect((await ankiReviews(call, DECK, 30)).leftToday).toEqual(s.counts)
    s = await post<ReviewState>('/api/review/undo', { session: s.session, turn: s.turn })
    expect(s).toMatchObject({ card: first, counts: before, canUndo: false })
  })

  it('moves a whole collection here', async () => {
    await send(fixture('plain.apkg'))
    expect(await (await send(fixture('whole.colpkg'), '?whole')).json()).toMatchObject({ added: 25 })
    expect(await learners.of(who).cards.call('findCards', { query: '-is:new' })).toHaveLength(12)
    // What was here before stays beside it.
    const before = service.folder('before')
    mkdirSync(before)
    copyFileSync(join(service.folder(who.id), 'before-import.anki2'), join(before, 'collection.anki2'))
    expect(await service.of('before').call('findCards', { query: 'is:new' })).toHaveLength(25)
    // Something that isn't one doesn't take away what is there.
    const bad = await send(fixture('make.py'), '?whole')
    expect([bad.status, await bad.json()]).toEqual([400, { error: "That isn't a file exported from Anki" }])
    expect(await learners.of(who).cards.call('findCards', { query: '' })).toHaveLength(25)
  })

  it('counts the whole history of a collection that is added after reviewing here', async () => {
    await send(fixture('plain.apkg'))
    const s = await post<ReviewState>('/api/review/start')
    await post('/api/review/answer', { session: s.session, turn: s.turn, grade: 3 })
    const { log, store } = learners.of(who)
    const count = () => store.all('SELECT COUNT(*) AS n FROM anki_log')[0].n
    await log.update()
    expect(count()).toBe(1)
    await send(fixture('whole.colpkg'), '?whole')
    await log.update()
    expect(count()).toBe(13)
  })

  it('keeps accounts apart', async () => {
    await send(fixture('scheduled.apkg'))
    who = friend
    expect(await cards()).toMatchObject({ decks: [], reviewDeck: null })
    expect((await fetch(`${base}/api/review`)).status).toBe(404)
    await send(fixture('plain.apkg'))
    let s = await post<ReviewState>('/api/review/start')
    s = await post<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade: 3 })
    const reviewed = async (account: Account) => (await learners.of(account).cards.call<number[]>('findCards', { query: '-is:new' })).length
    expect([await reviewed(accounts.owner()), await reviewed(friend)]).toEqual([12, 1])
    who = accounts.owner()
    // Somebody else's session is none of theirs.
    expect((await fetch(`${base}/api/review/answer`, { method: 'POST', body: JSON.stringify({ session: s.session, turn: s.turn, grade: 3 }) })).status).toBe(409)
  })

  it('keeps to its own directory', async () => {
    for (const id of ['../owner', 'a/b', '.', '']) await expect(service.of(id).call('deckNames'), id).rejects.toThrow('Not an account')
  })

  it('makes a copy that opens as a collection', async () => {
    await send(fixture('scheduled.apkg'))
    const { call } = learners.of(who).cards
    const copy = await backUp({ copyTo: (path) => call('copyTo', { path }) }, join(dir, 'backups'))
    const restored = service.folder('restored')
    mkdirSync(restored)
    copyFileSync(copy!, join(restored, 'collection.anki2'))
    expect(await service.of('restored').call('findCards', { query: '-is:new' })).toHaveLength(12)
  })
})
