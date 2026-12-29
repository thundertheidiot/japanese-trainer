import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'sentences-'))
afterAll(() => rmSync(dir, { recursive: true }))
const words = join(dir, 'words.json')
writeFileSync(words, JSON.stringify(['開く|あく', '開く|ひらく', '本|ほん', '二|に', '沢山|たくさん', '犬|いぬ']))

function check(sentences: object[], env: Record<string, string> = { KAISHI_WORDS: words }) {
  const file = join(dir, 'new.json')
  writeFileSync(file, JSON.stringify(sentences))
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, 'check-sentences.ts'), file], { encoding: 'utf8', env: { ...process.env, ...env } })
  return { status, out: stdout + stderr }
}
const ja = '本[ほん]を二[に]回[かい]開[ひら]きました。'
const en = 'I opened the book twice.'

it('accepts words of the deck that are in the sentence, numbers too', () => {
  const { status, out } = check([{ ja, en, words: ['本|ほん', '二|に', '開く|ひらく'] }])
  expect(out).not.toContain('error:')
  expect(status).toBe(0)
}, 30_000)

it('says what is wrong with the others', () => {
  const { status, out } = check([{ ja, en, words: ['開く|あく', '犬|いぬ', '回|かい'] }, { ja: '本を沢山[たくさん]。', en, words: ['沢山|たくさん'] }])
  expect(status).toBe(1)
  for (const m of ['開く|あく is not in the sentence', '犬|いぬ is not in the sentence', '回|かい is not in Kaishi', 'at 本', '沢山|たくさん is not in the app\'s dictionary', 'has the Kaishi word 本|ほん']) expect(out).toContain(m)
}, 30_000)

it('wants words outside the deck listed', () => {
  const s = { ja: '本[ほん]と映画[えいが]。', en: 'Books and movies.', words: ['本|ほん'] }
  expect(check([s]).out).toContain('warning: 映画|えいが is not in Kaishi, so it belongs in others')
  expect(check([{ ...s, others: ['映画|えいが'] }]).out).not.toMatch(/error:|warning:/)
  expect(check([{ ...s, others: ['映画|えいが', '猫|ねこ'] }]).out).toContain('error: 猫 in others')
}, 30_000)

it('says so when it has no words to go by', () => {
  const { status, out } = check([], { KAISHI_WORDS: join(dir, 'none.json'), ANKI_CONNECT_URL: 'http://127.0.0.1:9' })
  expect(status).toBe(2)
  expect(out).toContain("Can't get the Kaishi words")
}, 30_000)
