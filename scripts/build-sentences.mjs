#!/usr/bin/env node
/**
 * Builds src/data/vocab/sentences.json: short Japanese sentences from Tatoeba with English
 * translations, furigana and a JLPT-ish difficulty. Run after build-vocab.mjs and build-jlpt.mjs
 * (difficulty comes from the JLPT levels of the words a sentence uses).
 *
 *   node scripts/build-sentences.mjs path/to/tatoeba-dir
 *
 * The directory needs these files, decompressed (bunzip2):
 *   https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences.tsv.bz2
 *   https://downloads.tatoeba.org/exports/per_language/jpn/jpn-eng_links.tsv.bz2
 *   https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2
 * Readings come from the kuromoji tokenizer (IPADIC), so the odd one can be wrong.
 * Tatoeba sentences are CC BY 2.0 FR: https://tatoeba.org/en/terms_of_use
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import kuromoji from 'kuromoji'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: node scripts/build-sentences.mjs <tatoeba-dir>')
  process.exit(1)
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const vocabDir = join(root, 'src/data/vocab')
const out = join(vocabDir, 'sentences.json')

/** Sentences kept per JLPT level (0 = uses words not on the lists), shortest first. */
const PER_LEVEL = { 5: 7000, 4: 6000, 3: 6000, 2: 3000, 1: 3000, 0: 3000 }
const MIN_CHARS = 5
const MAX_CHARS = 28
/** Kana, kanji and the punctuation the quiz ignores; anything else (digits, latin, quotes) is skipped. */
const CHARS_OK = /^[ぁ-ゖァ-ヺー\p{Script=Han}々、。！？]+$/u
const HAS_KANJI = /[\p{Script=Han}々]/u

const tokenizer = await new Promise((res, rej) =>
  kuromoji.builder({ dicPath: join(root, 'node_modules/kuromoji/dict') }).build((e, t) => (e ? rej(e) : res(t))),
)

const tsv = (name) => readFileSync(join(dir, name), 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'))

// Japanese id → first English translation.
const links = new Map()
for (const [jpn, eng] of tsv('jpn-eng_links.tsv')) if (!links.has(jpn)) links.set(jpn, eng)
const wanted = new Set(links.values())
const english = new Map()
for (const [id, , text] of tsv('eng_sentences.tsv')) if (wanted.has(id)) english.set(id, text)

// Word form → JLPT level (5 = N5 … 1 = N1), easiest level when a form is listed twice.
const dict = JSON.parse(readFileSync(join(vocabDir, 'vocab.json'), 'utf8'))
const jlpt = JSON.parse(readFileSync(join(vocabDir, 'jlpt.json'), 'utf8')).levels
const levelOf = new Map()
/** Most common reading of each kanji spelling (entries are stored most common first). */
const nounReading = new Map()
for (const [text, reading] of dict.entries) {
  if (text && !nounReading.has(text)) nounReading.set(text, reading)
  const lv = jlpt[`${text}|${reading}`]
  if (!lv) continue
  for (const form of [text, reading].filter(Boolean)) levelOf.set(form, Math.max(levelOf.get(form) ?? 0, lv))
}

const toHiragana = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const isKanaChar = (c) => /[ぁ-ゖァ-ヺー]/u.test(c)

/** Furigana markup for one token: 食べ物/たべもの → 食[た]べ物[もの]. Null if it can't be aligned. */
function markup(surface, reading) {
  if (!HAS_KANJI.test(surface)) return surface
  const runs = surface.split(/([ぁ-ゖァ-ヺー]+)/u).filter(Boolean)
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp('^' + runs.map((r) => (isKanaChar(r[0]) ? esc(toHiragana(r)) : '(.+?)')).join('') + '$', 'u')
  const m = re.exec(reading)
  if (!m) return null
  let g = 1
  return runs.map((r) => (isKanaChar(r[0]) ? r : `${r}[${m[g++]}]`)).join('')
}

/** Tokens that belong to the word before them when the answer is spaced out: 見[た], 行って, ...ます. */
function attaches(t, prev) {
  if (!prev || prev.pos === '記号') return false
  if (t.pos === '助動詞' || t.pos_detail_1 === '接尾' || t.pos_detail_1 === '接続助詞') return true
  if (t.pos === '動詞' && t.pos_detail_1 === '非自立') return prev.pos_detail_1 === '接続助詞'
  return false
}

/** Parts of speech whose JLPT level decides a sentence's difficulty. */
function isContent(t) {
  if (['固有名詞', '数', '非自立', '接尾'].includes(t.pos_detail_1)) return false
  return ['名詞', '動詞', '形容詞', '副詞', '連体詞', '接続詞', '感動詞'].includes(t.pos)
}

const SPOKEN_PARTICLE = { は: 'わ', へ: 'え', を: 'お' }

const kept = []
const seen = new Set()
let skipped = 0

for (const [id, , text] of tsv('jpn_sentences.tsv')) {
  const en = english.get(links.get(id))
  const len = [...text].length
  if (!en || seen.has(text) || len < MIN_CHARS || len > MAX_CHARS || !CHARS_OK.test(text)) continue
  seen.add(text)

  let src = ''
  const words = []
  let level = 5
  let prev = null
  let ok = true
  for (const t of tokenizer.tokenize(text)) {
    if (t.pos === '記号') {
      src += t.surface_form
      prev = t
      continue
    }
    let reading = toHiragana(t.reading ?? (HAS_KANJI.test(t.surface_form) ? '' : t.surface_form))
    // IPADIC picks odd readings for some nouns (日本 → にっぽん); JMdict's commonest is safer.
    if (t.pos === '名詞' && nounReading.has(t.surface_form)) reading = toHiragana(nounReading.get(t.surface_form))
    const m = reading && markup(t.surface_form, reading)
    if (!m) {
      ok = false
      break
    }
    src += m
    const spoken = t.pos === '助詞' && SPOKEN_PARTICLE[t.surface_form] ? SPOKEN_PARTICLE[t.surface_form] : reading
    if (attaches(t, prev) && words.length) words[words.length - 1] += spoken
    else words.push(spoken)
    if (isContent(t)) {
      const lv = levelOf.get(t.basic_form) ?? levelOf.get(toHiragana(t.reading ?? '')) ?? 0
      level = Math.min(level, lv)
    }
    prev = t
  }
  if (!ok) {
    skipped++
    continue
  }
  kept.push({ row: [src, words.join(' '), en, level], len })
}

// Easiest first (N5 … N1, then sentences with unlisted words), shortest first within a level.
const order = (lv) => (lv ? 6 - lv : 6)
kept.sort((a, b) => order(a.row[3]) - order(b.row[3]) || a.len - b.len)
const taken = {}
const rows = kept.filter((k) => (taken[k.row[3]] = (taken[k.row[3]] ?? 0) + 1) <= PER_LEVEL[k.row[3]]).map((k) => k.row)

writeFileSync(
  out,
  JSON.stringify({
    source: 'Tatoeba (tatoeba.org), readings by kuromoji',
    license: 'CC BY 2.0 FR, Tatoeba contributors',
    /** Easiest first. [furigana markup, spoken reading split into words, english, JLPT level (0 = has unlisted words)] */
    entries: rows,
  }),
)
const all = Object.groupBy(kept.map((k) => k.row), (r) => `N${r[3] || '?'}`)
console.log('available: ' + Object.entries(all).map(([k, v]) => `${k}: ${v.length}`).join(', '))
const byLevel = Object.groupBy(rows, (r) => `N${r[3] || '?'}`)
console.log(
  `wrote ${rows.length} of ${kept.length} sentences (${skipped} unreadable) → ${out}\n` +
    Object.entries(byLevel).map(([k, v]) => `${k}: ${v.length}`).join(', '),
)
