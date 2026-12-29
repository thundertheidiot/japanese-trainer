#!/usr/bin/env node
/**
 * Checks premade sentences (src/data/practice/sentences.json) against the Kaishi 1.5k deck.
 *
 *   npm run check:sentences                      the sentences of the app
 *   npm run check:sentences -- new.json more.json   others, in the same format or as a plain list
 *   npm run check:sentences -- --unused          also lists the Kaishi words no sentence has yet
 *   npm run check:sentences -- --refresh         reads the deck again
 *   npm run check:sentences -- --strict          words missing from `words` and `others` are errors
 *   npm run check:sentences -- --batch part.json new.json   for writing them in parts: {"targets": [...], "allowed": [...]}. Every
 *                                                target has to be used, and a sentence may have one word that isn't allowed
 *
 * The words come from Kaishi in Anki, which has to be open with AnkiConnect the first time (ANKI_CONNECT_URL).
 * After that they are in data/kaishi-words.json (KAISHI_WORDS). Don't commit that: the deck has no licence.
 *
 * Errors end it with exit code 1. Warnings are for you to judge, as the tokenizer can be wrong.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { Lexicon, parseMarkup, splitLine } from '../server/story-words.ts'
import { tokenize } from '../server/tokenizer.ts'
import type { StudyWord } from '../server/types.ts'

const root = join(import.meta.dirname, '..')
const wordsFile = process.env.KAISHI_WORDS || join(root, 'data/kaishi-words.json')
const FIELDS = ['ja', 'en', 'also', 'alsoJa', 'words', 'others']

/** `text|reading` of every word, each reading by itself. */
async function kaishi(refresh: boolean): Promise<string[]> {
  if (!refresh && existsSync(wordsFile)) return JSON.parse(readFileSync(wordsFile, 'utf8'))
  const anki = async <T>(action: string, params: object): Promise<T> => {
    const res = await fetch(process.env.ANKI_CONNECT_URL || 'http://127.0.0.1:8765', { method: 'POST', body: JSON.stringify({ action, version: 6, params }) })
    const { result, error } = (await res.json()) as { result: T; error: string | null }
    if (error) throw new Error(error)
    return result
  }
  const notes = await anki<{ fields: Record<string, { value: string }> }[]>('notesInfo', { notes: await anki<number[]>('findNotes', { query: '"note:Kaishi 1.5k"' }) })
  const words = notes.flatMap(({ fields }) => {
    const text = fields.Word?.value.trim()
    // The welcome note has no reading.
    return (fields['Word Reading']?.value ?? '').split(/[・、,\s]+/).filter(Boolean).map((reading) => `${text}|${reading}`)
  })
  if (words.length < 1000) throw new Error(`Only ${words.length} words found. Is Kaishi 1.5k in this Anki profile?`)
  const unique = [...new Set(words)]
  mkdirSync(dirname(wordsFile), { recursive: true })
  writeFileSync(wordsFile, JSON.stringify(unique))
  return unique
}

const { values: options, positionals } = parseArgs({ allowPositionals: true, options: { unused: { type: 'boolean' }, refresh: { type: 'boolean' }, strict: { type: 'boolean' }, batch: { type: 'string' } } })
const paths = positionals.length ? positionals : [join(root, 'src/data/practice/sentences.json')]

const known = await kaishi(!!options.refresh).catch((e) => {
  console.error(`Can't get the Kaishi words from Anki: ${e.message}`)
  process.exit(2)
})
const kaishiWords = new Set(known)
const vocab = JSON.parse(readFileSync(join(root, 'src/data/vocab/vocab.json'), 'utf8')).entries as [string, string, string, number][]
const dictionary = new Set(vocab.filter(([, , , isPhrase]) => !isPhrase).map(([text, reading]) => `${text || reading}|${reading}`))

const batch: { targets: string[]; allowed: string[] } | null = options.batch ? JSON.parse(readFileSync(options.batch, 'utf8')) : null

const hiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const isText = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText)
const entries = paths.flatMap((path) => {
  const json = JSON.parse(readFileSync(path, 'utf8'))
  const list: unknown = Array.isArray(json) ? json : json?.sentences
  if (!Array.isArray(list)) {
    console.error(`${path}: expected a list, or {"sentences": [...]}`)
    process.exit(2)
  }
  return list.map((s, i) => ({ s: (s ?? {}) as Record<string, unknown>, where: `${relative('', path)} #${i + 1}` }))
})

const cards = known.map((key): StudyWord => ({ id: key, text: key.split('|')[0], reading: key.split('|')[1], meaning: '' }))
const plain = entries.map(({ s }) => (isText(s.ja) ? parseMarkup(s.ja).text : ''))
const split = await tokenize([...plain, ...cards.map((c) => c.text)])
const tokensOf = new Map(cards.map((c, i) => [c.id, split[plain.length + i]]))
const lexicon = (of: StudyWord[]) => new Lexicon(of, of.map((c) => tokensOf.get(c.id)!))
const all = lexicon(cards)
const none = lexicon([])

/** What the furigana say from this kanji to at least `length` further on, or null when they don't start there. */
function rubyAt({ rubies }: ReturnType<typeof parseMarkup>, at: number, length: number): { reading: string; exact: boolean } | null {
  let reading = ''
  let end = at
  for (const r of rubies) {
    if (r.from !== end || end >= at + length) continue
    reading += r.reading
    end = r.to
  }
  return end >= at + length ? { reading, exact: end === at + length } : null
}

/** Whether the word is in the sentence, read as the tag says. `line` are its tokens. */
function contains(ja: string, line: (typeof split)[number], card: StudyWord): boolean {
  const { text, reading } = card
  const markup = parseMarkup(ja)
  const [kanji] = /^[\p{Script=Han}々]*/u.exec(text)!
  const fits = (at: number) => {
    const ruby = rubyAt(markup, at, kanji.length)
    // 来る is read く, き or こ.
    if (!ruby || text.startsWith('来')) return true
    if (ruby.exact) return reading.startsWith(ruby.reading) || (text === '何' && ruby.reading === 'なん')
    // 八個 is はっこ.
    return ruby.reading.startsWith(/^[一二三四五六七八九十何]$/.test(text) ? reading.slice(0, -1) || reading : reading)
  }
  const places = kanji ? [...markup.text.matchAll(new RegExp(kanji, 'gu'))].map((m) => m.index) : []
  if (places.length && !places.some(fits)) return false
  // By itself, so that a longer word can't hide it.
  if (splitLine(ja, line, lexicon([card]), none, new Set()).some((p) => p.cards.includes(card.id))) return true
  // Numbers, particles and the like don't count as words there, and a few forms aren't recognised.
  if (kanji) {
    const stem = text.replace(/(?:する|[ぁ-ゖ])$/u, '')
    return places.some((at) => markup.text.startsWith(stem, at) && !!rubyAt(markup, at, kanji.length) && fits(at))
  }
  return line.some((_, i) => {
    let run = ''
    for (let to = i; to < line.length && run.length < text.length; to++) run += line[to].text
    return run === text
  })
}

/** Where the furigana differ from how the tokenizer reads it. It is often wrong itself, as with 今日 or 方. */
function oddReadings(ja: string, line: (typeof split)[number]): string[] {
  const { rubies } = parseMarkup(ja)
  let at = 0
  return line.flatMap((t) => {
    const from = at
    const to = (at += t.text.length)
    const inside = rubies.filter((r) => r.from >= from && r.to <= to)
    // A reading over several tokens can't be compared.
    if (!t.reading || !inside.length || rubies.some((r) => r.from < to && r.to > from && !inside.includes(r))) return []
    let given = ''
    let next = from
    for (const r of inside) {
      given += t.text.slice(next - from, r.from - from) + r.reading
      next = r.to
    }
    given += t.text.slice(next - from)
    return hiragana(given) === hiragana(t.reading) ? [] : [`${t.text} has the reading ${given}, but may be ${hiragana(t.reading)}`]
  })
}

const seen = new Map<string, string>()
const used = new Set<string>()
let errors = 0
let warnings = 0

entries.forEach(({ s, where }, i) => {
  const wrong: string[] = []
  const odd: string[] = []
  const { ja, en, also, alsoJa, words, others } = s
  if (!isText(ja)) wrong.push('ja is missing')
  if (!isText(en)) wrong.push('en is missing')
  if (also !== undefined && !isList(also)) wrong.push('also has to be a list of texts')
  if (alsoJa !== undefined && !isList(alsoJa)) wrong.push('alsoJa has to be a list of texts')
  if (!isList(words) || !words.length) wrong.push('words has to be a list of text|reading')
  if (others !== undefined && !isList(others)) wrong.push('others has to be a list of text|reading')
  for (const field of Object.keys(s)) if (!FIELDS.includes(field)) wrong.push(`unknown field ${field}`)

  if (isText(ja)) {
    const twin = seen.get(plain[i])
    if (twin) wrong.push(`the same sentence as ${twin}`)
    else seen.set(plain[i], where)
    const bare = ja.replace(/[^ぁ-ゖァ-ヺー[\]\p{P}\p{S}\s]+\[[ぁ-ゖァ-ヺー]+\]/gu, '')
    const left = bare.match(/[\p{Script=Han}々[\]]+/gu)
    if (left) wrong.push(`no furigana, or not in kana, at ${left.join(', ')}`)
  }

  if (isText(ja) && /何\[なに\](?=[でだのと])/u.test(ja)) wrong.push('何 is read なん before です, だ, の and と')

  if (isText(ja) && /来\[く\](?!る)|来\[き\](?=[なるられ])|来\[こ\](?=[またて])/u.test(ja)) wrong.push('来 is read き in 来ます, 来た and 来て, こ in 来ない and 来られる, and く only in 来る')
  if (isText(ja) && /(?:雨|雪)\[[^\]]*\]\P{P}*降\[お\]/u.test(ja)) wrong.push('rain and snow 降[ふ]る')
  if (isText(ja)) odd.push(...oddReadings(ja, split[i]))

  if (isText(ja) && isList(words)) {
    const tags = words.map((w) => w.split('|'))
    const keys = tags.map(([text, reading]) => `${text}|${reading}`)
    keys.forEach((key, k) => {
      const [text, reading, meaning, ...more] = tags[k]
      if (!text || !reading || more.length) return void wrong.push(`${words[k]}: expected text|reading, or text|reading|meaning`)
      if (keys.indexOf(key) !== k) wrong.push(`${key} is there twice`)
      if (!kaishiWords.has(key)) {
        const close = known.filter((w) => w.split('|')[0] === text || w.split('|')[1] === reading)
        return void wrong.push(`${key} is not in Kaishi${close.length ? `. It has ${close.join(', ')}` : ''}`)
      }
      if (!contains(ja, split[i], cards.find((c) => c.id === key)!)) wrong.push(`${key} is not in the sentence`)
      else used.add(key)
      if (!dictionary.has(key) && !meaning?.trim()) wrong.push(`${key} is not in the app's dictionary, so it needs a meaning: ${key}|...`)
    })
    const missing = options.strict ? wrong : odd
    const pieces = splitLine(ja, split[i], all, none, new Set())
    // 点けて is split as if from 点く: not another word when 点ける is tagged.
    const kanjiOf = (s: string) => /^[\p{Script=Han}々]*/u.exec(s)![0]
    const misread = keys.filter((key) => !pieces.some((p) => p.cards.includes(key))).map(kanjiOf).filter(Boolean)
    for (const p of pieces) if (p.cards.length && !p.cards.some((c) => keys.includes(c)) && !misread.includes(kanjiOf(p.base))) missing.push(`has the Kaishi word ${p.cards.join(' or ')}, which is not in words`)
    const foreign = pieces.filter((p) => p.kind === 'new' && !p.cards.length)
    const extra = foreign.filter((p) => !misread.includes(kanjiOf(p.base)))
    const listed = isList(others) ? others.map((w) => w.split('|')) : []
    const isListed = (p: (typeof extra)[number]) => listed.some(([text, reading]) => text === p.base && hiragana(reading ?? '') === hiragana(p.reading))
    for (const p of new Map(extra.map((x) => [x.base, x])).values()) if (!isListed(p)) missing.push(`${p.base}|${p.reading} is not in Kaishi, so it belongs in others`)
    for (const [text, reading, meaning] of listed) {
      if (!foreign.some((p) => p.base === text)) wrong.push(`${text} in others is not a word of the sentence that Kaishi lacks`)
      else if (!dictionary.has(`${text}|${reading}`) && !meaning?.trim()) wrong.push(`${text}|${reading} is not in the app's dictionary, so it needs a meaning: ${text}|${reading}|...`)
    }
    if (batch) {
      if (!isList(also) || !also.length) wrong.push('also is empty: list other right translations')
      const late = [...keys.filter((key) => !batch.allowed.includes(key)), ...new Set(extra.map((p) => p.base))]
      if (late.length > 1) wrong.push(`only one word may be outside the allowed list, but there are ${late.length}: ${late.join(', ')}`)
    }
  }

  errors += wrong.length
  warnings += odd.length
  if (wrong.length || odd.length) console.log([`${where} ${plain[i]}`, ...wrong.map((m) => `  error: ${m}`), ...odd.map((m) => `  warning: ${m}`)].join('\n'))
})

const untouched = batch?.targets.filter((w) => !used.has(w)) ?? []
// A few can't be recognised, whatever the sentence.
if (untouched.length) {
  if (untouched.length > 5) errors++
  console.log(`${untouched.length > 5 ? 'error' : 'warning'}: ${untouched.length} targets are in no sentence yet: ${untouched.join(' ')}`)
}
if (options.unused) console.log(`Not used yet: ${known.filter((w) => !used.has(w)).join(' ')}`)
console.log(`${entries.length} sentences, ${errors} errors, ${warnings} warnings. ${used.size} of ${known.length} Kaishi words used.`)
process.exitCode = errors ? 1 : 0
