#!/usr/bin/env node
/**
 * Builds src/data/vocab/vocab.json from jmdict-simplified's JMdict release.
 *
 *   node scripts/build-vocab.mjs path/to/jmdict-eng-X.json path/to/JMdict_e.gz [path/to/jpn_sentences.tsv]
 *
 * Downloads:
 *   https://github.com/scriptin/jmdict-simplified/releases (jmdict-eng-*.json.tgz; the "common"
 *   file works too but only yields JMdict's common words)
 *   http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz — the original XML, used only for its frequency
 *   tags (nfXX / news / ichi / spec), which jmdict-simplified drops. Entries are written most
 *   common first so the app can offer "top N words".
 *   https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences.tsv.bz2 (decompressed),
 *   optional: words JMdict doesn't mark common are kept if they turn up in at least
 *   MIN_SENTENCES Tatoeba sentences, ranked after the common ones by how often they do.
 * JMdict is © EDRDG, used under CC BY-SA 4.0: https://www.edrdg.org/edrdg/licence.html
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import kuromoji from 'kuromoji'

const [src, xmlPath, sentencesPath] = process.argv.slice(2)
if (!src || !xmlPath) {
  console.error('usage: node scripts/build-vocab.mjs <jmdict-eng.json> <JMdict_e[.gz]> [jpn_sentences.tsv]')
  process.exit(1)
}
const out = join(dirname(fileURLToPath(import.meta.url)), '../src/data/vocab/vocab.json')
const dict = JSON.parse(readFileSync(src, 'utf8'))

/**
 * Commonness score per entry id (lower = more common).
 * nf01–nf48 are 500-word frequency bins from a newspaper corpus; entries with only
 * the broader "1" lists rank after those, "2" lists after that.
 */
function readPriorities(path) {
  let xml = readFileSync(path)
  if (path.endsWith('.gz')) xml = gunzipSync(xml)
  const scores = new Map()
  for (const chunk of xml.toString('utf8').split('<entry>').slice(1)) {
    const id = /<ent_seq>(\d+)<\/ent_seq>/.exec(chunk)?.[1]
    if (!id) continue
    const tags = [...chunk.matchAll(/<(?:ke|re)_pri>([^<]+)</g)].map((m) => m[1])
    const nf = tags.filter((t) => t.startsWith('nf')).map((t) => Number(t.slice(2)))
    let score = 100
    if (nf.length) score = Math.min(...nf)
    else if (tags.some((t) => ['news1', 'ichi1', 'spec1'].includes(t))) score = 50
    else if (tags.length) score = 60
    scores.set(id, score)
  }
  return scores
}
const priority = readPriorities(xmlPath)

/** Uncommon words need to appear in this many Tatoeba sentences to be kept. */
const MIN_SENTENCES = 3

/** How many Tatoeba sentences use each dictionary form (and each surface form). */
async function sentenceCounts(path) {
  const counts = new Map()
  if (!path) return counts
  const tokenizer = await new Promise((res, rej) =>
    kuromoji
      .builder({ dicPath: join(dirname(fileURLToPath(import.meta.url)), '../node_modules/kuromoji/dict') })
      .build((e, t) => (e ? rej(e) : res(t))),
  )
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const text = line.split('\t')[2]
    if (!text) continue
    const forms = new Set()
    for (const t of tokenizer.tokenize(text)) forms.add(t.basic_form).add(t.surface_form)
    for (const f of forms) counts.set(f, (counts.get(f) ?? 0) + 1)
  }
  return counts
}
const usage = await sentenceCounts(sentencesPath)
// Senses that are only historical or rare aren't worth learning.
const STALE = ['arch', 'obs', 'obsc', 'rare']

// Irregular / outdated / rare / search-only forms we never want to show.
const BAD_KANJI = new Set(['iK', 'oK', 'rK', 'sK', 'ateji'])
const BAD_KANA = new Set(['ik', 'ok', 'rk', 'sk'])
// Readings may only contain kana, the long-vowel mark, and punctuation we strip later.
const READING_OK = /^[ぁ-ゖァ-ヺー\s、。！？!?・]+$/u

const appliesTo = (kana, kanjiText) =>
  kana.appliesToKanji.includes('*') || kana.appliesToKanji.includes(kanjiText)

const entries = []
const seen = new Set()
let skipped = 0

for (const w of dict.words) {
  const sense = w.sense[0]
  if (!sense) continue
  // Common entries use their common forms only; others (full JMdict) their first good forms.
  const common = w.kanji.some((k) => k.common) || w.kana.some((k) => k.common)
  const okKanji = (k) => (!common || k.common) && !k.tags.some((t) => BAD_KANJI.has(t))
  const okKana = (k) => (!common || k.common) && !k.tags.some((t) => BAD_KANA.has(t))
  const kanji = w.kanji.find(okKanji)
  const usuallyKana = sense.misc.includes('uk') || !kanji

  let text = ''
  let reading
  if (usuallyKana) {
    reading = w.kana.find(okKana)?.text
  } else {
    text = kanji.text
    reading = w.kana.find((k) => okKana(k) && appliesTo(k, kanji.text))?.text
  }
  let score = priority.get(w.id) ?? 100
  if (!common) {
    const n = usage.get(text || reading) ?? 0
    if (n < MIN_SENTENCES || sense.misc.some((m) => STALE.includes(m))) continue
    score = 100 + 1 / n // after every common word, most used first
  }
  if (!reading || !READING_OK.test(reading)) {
    skipped++
    continue
  }

  const key = `${text}|${reading}`
  if (seen.has(key)) continue
  seen.add(key)

  let gloss = sense.gloss.slice(0, 3).map((g) => g.text).join('; ')
  if (gloss.length > 90) gloss = gloss.slice(0, 87).replace(/[;,]?\s*\S*$/, '') + '…'

  const phrase = sense.partOfSpeech.includes('exp') ? 1 : 0
  entries.push({ row: [text, reading, gloss, phrase], score })
}
// Stable sort keeps JMdict order within a frequency bin.
entries.sort((a, b) => a.score - b.score)


writeFileSync(
  out,
  JSON.stringify({
    source: 'JMdict via jmdict-simplified',
    version: dict.version,
    dictDate: dict.dictDate,
    license: 'CC BY-SA 4.0, © Electronic Dictionary Research and Development Group',
    /** Most common first. [text (empty when written in kana), kana reading, english gloss, isPhrase] */
    entries: entries.map((e) => e.row),
  }),
)
console.log(`wrote ${entries.length} entries (${skipped} skipped) → ${out}`)
