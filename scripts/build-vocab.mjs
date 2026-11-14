#!/usr/bin/env node
/**
 * Builds src/data/vocab/vocab.json from jmdict-simplified's "jmdict-eng-common" release.
 *
 *   node scripts/build-vocab.mjs path/to/jmdict-eng-common-X.json path/to/JMdict_e.gz
 *
 * Downloads:
 *   https://github.com/scriptin/jmdict-simplified/releases (jmdict-eng-common-*.json.tgz)
 *   http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz — the original XML, used only for its frequency
 *   tags (nfXX / news / ichi / spec), which jmdict-simplified drops. Entries are written most
 *   common first so the app can offer "top N words".
 * JMdict is © EDRDG, used under CC BY-SA 4.0: https://www.edrdg.org/edrdg/licence.html
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [src, xmlPath] = process.argv.slice(2)
if (!src || !xmlPath) {
  console.error('usage: node scripts/build-vocab.mjs <jmdict-eng-common.json> <JMdict_e[.gz]>')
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
  const kanji = w.kanji.find((k) => k.common && !k.tags.some((t) => BAD_KANJI.has(t)))
  const usuallyKana = sense.misc.includes('uk') || !kanji

  let text = ''
  let reading
  if (usuallyKana) {
    reading = w.kana.find((k) => k.common && !k.tags.some((t) => BAD_KANA.has(t)))?.text
  } else {
    text = kanji.text
    reading = w.kana.find((k) => k.common && !k.tags.some((t) => BAD_KANA.has(t)) && appliesTo(k, kanji.text))?.text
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
  entries.push({ row: [text, reading, gloss, phrase], score: priority.get(w.id) ?? 100 })
}
// Stable sort keeps JMdict order within a frequency bin.
entries.sort((a, b) => a.score - b.score)


writeFileSync(
  out,
  JSON.stringify({
    source: 'JMdict (common entries) via jmdict-simplified',
    version: dict.version,
    dictDate: dict.dictDate,
    license: 'CC BY-SA 4.0, © Electronic Dictionary Research and Development Group',
    /** Most common first. [text (empty when written in kana), kana reading, english gloss, isPhrase] */
    entries: entries.map((e) => e.row),
  }),
)
console.log(`wrote ${entries.length} entries (${skipped} skipped) → ${out}`)
