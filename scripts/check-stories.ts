#!/usr/bin/env node
/**
 * Checks premade stories (server/stories/*.json) and shows what each asks of the reader.
 *
 *   npm run check:stories                       all of them
 *   npm run check:stories -- one.json two.json  others
 *   npm run check:stories -- --easy 300         how many of the first Kaishi words count as known (400)
 *
 * Needs data/kaishi-words.json, which `npm run check:sentences` makes. Errors end it with exit code 1.
 * It can't tell whether a story makes sense: read it for that.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { GRAMMAR } from '../server/grammar.ts'
import { newWords, parseMarkup } from '../server/story-words.ts'
import { checker } from '../server/story.ts'
import type { PremadeStory, StudyWord } from '../server/types.ts'

const root = join(import.meta.dirname, '..')
const folder = join(root, 'server/stories')
const { values, positionals } = parseArgs({ allowPositionals: true, options: { easy: { type: 'string', default: '400' } } })
const paths = positionals.length ? positionals : readdirSync(folder).filter((f) => f.endsWith('.json')).sort().map((f) => join(folder, f))
const kaishi = JSON.parse(readFileSync(process.env.KAISHI_WORDS || join(root, 'data/kaishi-words.json'), 'utf8')) as string[]
const words = kaishi.slice(0, Number(values.easy)).map((key): StudyWord => ({ id: key, text: key.split('|')[0], reading: key.split('|')[1], meaning: '' }))

const isText = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
let failed = false
for (const path of paths) {
  const story = JSON.parse(readFileSync(path, 'utf8')) as PremadeStory
  const errors: string[] = []
  const names = story.cast.map((p) => p.name)
  if (![story.id, story.title, story.scene].every(isText)) errors.push('id, title and scene are needed')
  if (!path.endsWith(`${story.id}.json`)) errors.push('the file should be named after the id')
  // Somebody without a name is called by what they are, such as 駅員. That stays a word to look up.
  const named = story.cast.filter((p) => /^[ァ-ヺー]{2,12}$/.test(p.name))
  for (const name of names) if (!/^([ァ-ヺー]{2,12}|[\p{Script=Han}ぁ-ゖ]{2,8})$/u.test(name)) errors.push(`${name}: names are in katakana`)
  story.lines.forEach((l, i) => {
    const at = `line ${i + 1}`
    if (!isText(l.ja) || !isText(l.en)) return errors.push(`${at}: ja and en are needed`)
    if (l.speaker && !names.includes(l.speaker)) errors.push(`${at}: ${l.speaker} isn't in the cast`)
    const { text, rubies } = parseMarkup(l.ja)
    for (const m of text.matchAll(/[\p{Script=Han}々]/gu)) if (!rubies.some((r) => r.from <= m.index && m.index < r.to)) errors.push(`${at}: no reading for ${m[0]}`)
    if (/[[\]]/.test(text)) errors.push(`${at}: stray bracket`)
  })
  story.questions.forEach((q, i) => {
    if (!isText(q.question) || q.options?.length !== 3 || new Set(q.options).size !== 3 || !q.options.every(isText)) errors.push(`question ${i + 1}: needs a text and three different options, the right one first`)
    if (!story.lines[q.line - 1]) errors.push(`question ${i + 1}: there is no line ${q.line}`)
  })

  const lines = await checker({ words, upcoming: [] }, named)(story.lines)
  const beyond = new Map<string, number>()
  for (const l of lines) for (const w of newWords(l.pieces)) beyond.set(w, (beyond.get(w) ?? 0) + 1)
  const used = new Set(lines.flatMap((l) => l.grammar.map((g) => g.id)))
  const points = GRAMMAR.flatMap((g, i) => (used.has(g.id) ? [{ g, i }] : []))
  console.log(`\n${relative(root, path)}: ${story.title} (${lines.length} lines)`)
  lines.forEach((l, i) => console.log(`${String(i + 1).padStart(3)} ${l.speaker || '-'}: ${parseMarkup(l.ja).text}${l.newWords ? `   [${newWords(l.pieces).join('、')}]` : ''}`))
  console.log(`  Words beyond the first ${words.length}: ${[...beyond].map(([w, n]) => (n > 1 ? `${w} ×${n}` : w)).join('、') || 'none'} (${beyond.size})`)
  console.log(`  Latest grammar, of ${GRAMMAR.length}: ${points.slice(-6).map(({ g, i }) => `${i + 1} ${g.name}`).join('、')}`)
  for (const e of errors) console.log(`  ERROR ${e}`)
  failed ||= !!errors.length
}
process.exitCode = failed ? 1 : 0
