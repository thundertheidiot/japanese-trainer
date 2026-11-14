#!/usr/bin/env node
/**
 * Builds src/data/vocab/jlpt.json: JLPT level (5 = N5 … 1 = N1) per vocab.json entry.
 * Run after build-vocab.mjs, since keys refer to its entries.
 *
 *   node scripts/build-jlpt.mjs path/to/dir-with-n5.csv-…-n1.csv
 *
 * CSVs from https://github.com/jamsinclair/open-anki-jlpt-decks (src/n*.csv, MIT), based on
 * Jonathan Waller's JLPT lists (tanos.co.uk, CC BY). Only the level is used; meanings stay JMdict's.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: node scripts/build-jlpt.mjs <dir containing n5.csv … n1.csv>')
  process.exit(1)
}
const here = dirname(fileURLToPath(import.meta.url))
const vocab = JSON.parse(readFileSync(join(here, '../src/data/vocab/vocab.json'), 'utf8')).entries
const out = join(here, '../src/data/vocab/jlpt.json')

function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') row.push(field), (field = '')
    else if (c === '\n') row.push(field), rows.push(row), (row = []), (field = '')
    else if (c !== '\r') field += c
  }
  if (field || row.length) row.push(field), rows.push(row)
  return rows
}

/** "～くらい; ぐらい" → ["くらい", "ぐらい"]; drops notes in brackets, ～ and a trailing する. */
const variants = (s) =>
  s
    .replace(/[（(][^）)]*[）)]/g, '')
    .split(/[;；]/)
    .map((v) => v.replace(/[～〜]/g, '').replace(/\s+/g, '').replace(/(.)する$/, '$1').trim())
    .filter(Boolean)

const keyOf = ([text, reading]) => `${text}|${reading}`
const byText = new Map() // kanji spelling → entries
const byReading = new Map() // reading → kana-only entries
for (const e of vocab) {
  const [text, reading] = e
  if (text) (byText.get(text) ?? byText.set(text, []).get(text)).push(e)
  else (byReading.get(reading) ?? byReading.set(reading, []).get(reading)).push(e)
}

const levels = {}
const stats = {}
for (const n of [5, 4, 3, 2, 1]) {
  const rows = parseCsv(readFileSync(join(dir, `n${n}.csv`), 'utf8')).slice(1)
  let hit = 0
  for (const [expression = '', reading = ''] of rows) {
    const exprs = variants(expression)
    const reads = variants(reading)
    const matches = new Set()
    for (const x of exprs) {
      // Kanji spelling: prefer the entry with a matching reading, else any entry spelled that way.
      const spelled = byText.get(x) ?? []
      const exact = spelled.filter((e) => reads.includes(e[1]))
      for (const e of exact.length ? exact : spelled) matches.add(e)
      // Kana spelling (or a word JMdict lists as usually written in kana).
      for (const e of byReading.get(x) ?? []) matches.add(e)
    }
    if (!matches.size) for (const r of reads) for (const e of byReading.get(r) ?? []) matches.add(e)
    if (matches.size) hit++
    // Easiest level wins when a word appears in several lists.
    for (const e of matches) levels[keyOf(e)] = Math.max(levels[keyOf(e)] ?? 0, n)
  }
  stats[`N${n}`] = `${hit}/${rows.length}`
}

writeFileSync(
  out,
  JSON.stringify({
    source: 'open-anki-jlpt-decks (MIT), based on JLPT lists by Jonathan Waller, tanos.co.uk (CC BY)',
    /** "text|reading" (as in vocab.json; text empty for kana words) → 5 (N5) … 1 (N1) */
    levels,
  }),
)
console.log('matched', stats, `→ ${Object.keys(levels).length} entries tagged → ${out}`)
