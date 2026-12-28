import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { Jisho } from './jisho.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'
import type { JishoPage } from './types.ts'

const EAT = {
  slug: '食べる', is_common: true, jlpt: ['jlpt-n3', 'jlpt-n5'], japanese: [{ word: '食べる', reading: 'たべる' }, { reading: 'たべる' }],
  senses: [
    { english_definitions: ['to eat', 'to dine'], parts_of_speech: ['Ichidan verb', 'Transitive verb'], tags: ['Slang'], info: ['a note'], see_also: ['食う'] },
    { english_definitions: ['Eating'], parts_of_speech: ['Wikipedia definition'] },
  ],
}
/** As names are: no list of levels, nothing but Wikipedia. */
const NAME = { slug: 'x1', japanese: [{ word: 'ソニー' }], senses: [{ english_definitions: ['Sony'], parts_of_speech: ['Wikipedia definition'] }] }

let servers: Server[] = []
let base = ''
let asked: URLSearchParams[] = []
let agent: string | undefined
let status = 200
let reply = ''

const listen = async (s: Server) => {
  servers.push(s)
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
beforeEach(async () => {
  asked = []
  status = 200
  reply = JSON.stringify({ data: [EAT, NAME] })
  const url = await listen(createServer((req, res) => {
    agent = req.headers['user-agent']
    asked.push(new URL(req.url!, 'http://x').searchParams)
    res.writeHead(status).end(reply)
  }))
  base = await listen(createApp({ ...ownerWith(new Store(':memory:')), staticDir: '/nonexistent', ai: null, jisho: new Jisho(url) }))
})
afterEach(() => {
  for (const s of servers) s.close()
  servers = []
})
const search = (query: string) => fetch(`${base}/api/jisho?${query}`)

it('finds words, and asks Jisho only once for each search', async () => {
  const found = (await (await search('keyword=%20食べました%20')).json()) as JishoPage
  expect(found).toEqual({
    more: false,
    words: [
      {
        slug: '食べる', common: true, jlpt: 5, forms: [{ text: '食べる', reading: 'たべる' }, { text: 'たべる' }],
        senses: [{ meaning: 'to eat; to dine', kind: 'Ichidan verb, Transitive verb', notes: ['Slang', 'a note'], see: ['食う'] }],
      },
      { slug: 'x1', common: false, jlpt: 0, forms: [{ text: 'ソニー' }], senses: [{ meaning: 'Sony', kind: 'Wikipedia definition', notes: [], see: [] }] },
    ],
  })
  expect(await (await search('keyword=食べました')).json()).toEqual(found)
  expect(asked.map(String)).toEqual([String(new URLSearchParams({ keyword: '食べました', page: '1' }))])
  // Jisho answers 403 to Node's own.
  expect(agent).toMatch(/^japanese-trainer /)
  await search('keyword=食べました&page=2')
  expect(asked[1].get('page')).toBe('2')
})

it('says when Jisho has a problem, and asks again next time', async () => {
  status = 503
  const res = await search('keyword=水')
  expect([res.status, await res.json()]).toEqual([502, { error: 'Jisho answered 503.' }])
  status = 200
  reply = '<html>'
  expect(await (await search('keyword=水')).json()).toEqual({ error: "Can't read Jisho's answer." })
  servers[0].closeAllConnections()
  servers[0].close()
  expect(await (await search('keyword=水')).json()).toEqual({ error: "Can't reach Jisho." })
})

it.each(['', 'keyword=%20', `keyword=${'a'.repeat(101)}`, 'keyword=水&page=0', 'keyword=水&page=x'])('refuses "%s"', async (query) => {
  expect((await search(query)).status).toBe(400)
  expect(asked).toEqual([])
})
