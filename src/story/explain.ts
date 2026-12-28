import { GRAMMAR, type GrammarPoint } from '../../server/grammar'
import type { StoryLine, StoryPiece } from '../../server/types'

/** What's going on in a line: which pieces belong together, and what the small ones do. */

const POINTS = new Map(GRAMMAR.map((g) => [g.id, g]))
export const pointOf = (id: string): GrammarPoint | undefined => POINTS.get(id)

/** For what the syllabus has no point for. By spelling, else by dictionary form. */
const SMALL: Record<string, string> = {
  は: 'marks the topic', が: 'marks who or what does it', を: 'marks what the action is done to', に: 'to, at, in', へ: 'to, towards', で: 'at, with, by',
  と: 'and, with; or marks what is said', も: 'too, also', の: "links two nouns, like 's", か: 'makes it a question', ね: "isn't it?", よ: 'I tell you',
  な: 'links a describing word to a noun', から: 'from; because', まで: 'until, as far as', や: 'and (among others)', って: 'casual: marks the topic or what is said',
  だけ: 'only', しか: 'nothing but', でも: 'even; or something', けど: 'but', ながら: 'while doing', わ: 'softens the end', ぞ: 'stresses the end',
  て: 'and, and then', ば: 'if', たら: 'if, when', ん: 'explains or stresses', う: "let's, shall", じゃ: 'is (before ない)', じゃあ: 'well then', では: 'well then',
  でしょ: 'probably, I suppose', だろ: 'probably, I suppose',
  ます: 'polite ending', です: 'is, am, are (polite)', だ: 'is, am, are', た: 'past: did, was', ない: 'not', たい: 'want to', ござる: 'very polite ending', らしい: 'seems',
  いる: 'is doing, or a lasting state', ある: 'has been done', てる: 'is doing, or a lasting state', しまう: 'completely, or by accident', ちゃう: 'completely, or by accident',
  みる: 'try doing', おく: 'do ahead of time', とく: 'do ahead of time', くる: 'come to do, or start to', 来る: 'come to do, or start to', いく: 'go on doing', 行く: 'go on doing',
  くれる: 'does it for me', あげる: 'do it for someone', もらう: 'have someone do it', くださる: 'please do', なさる: 'do it (firm)', すぎる: 'too much',
  やすい: 'easy to', にくい: 'hard to', ほしい: 'want someone to', いい: 'it is okay to', なる: '(with ない) must', いける: '(with ない) must, or must not', しれる: '(with かも) might',
  れる: 'is done, or can do', られる: 'is done, or can do', せる: 'make or let do', させる: 'make or let do', する: 'to do',
  こと: 'turns an action into a thing', そう: 'looks like, or I hear', よう: 'like, so that', みたい: 'like, similar to',
  さん: 'polite, after names', ちゃん: 'friendly, after names', くん: 'friendly, after names', 君: 'friendly, after names', 様: 'very polite, after names', たち: 'and others: more than one',
  お: 'polite', ご: 'polite', さ: 'turns a describing word into a noun',
}

/** Endings that belong to the word before them; other particles stand on their own. */
const JOINING = new Set(['て', 'で', 'ば', 'ちゃ', 'じゃ', 'たり', 'だり', 'ながら'])
const isMark = (text: string) => /^[\p{P}\p{S}\s]+$/u.test(text)
export const textOf = (p: StoryPiece) => p.segments.map((s) => s.text).join('')

/** A word with its endings, a particle, or punctuation: what is tapped as one. */
export interface Chunk {
  pieces: StoryPiece[]
  from: number
  to: number
  mark: boolean
}

export function chunks(line: StoryLine): Chunk[] {
  const out: Chunk[] = []
  /** Whether endings can join the last chunk. */
  let open = false
  let prefix = false
  for (const p of line.pieces) {
    const t = line.tokens[p.from]
    const mark = isMark(textOf(p))
    const last = out.at(-1)
    const ending =
      p.kind === 'grammar' && !mark && t.pos !== '接頭詞' && t.pos !== '接続詞' && t.detail !== '数' && (t.pos !== '助詞' ? !['の', 'こと'].includes(t.text) : JOINING.has(t.text) && t.detail !== '格助詞')
    if (last && ((open && ending) || (prefix && !mark))) {
      last.pieces.push(p)
      last.to = p.to
    } else {
      out.push({ pieces: [p], from: p.from, to: p.to, mark })
      open = !mark && t.pos !== '助詞'
    }
    prefix = p.kind === 'grammar' && t.pos === '接頭詞'
  }
  return out
}

/** What to look up in a dictionary: 飲みました as 飲む, and お茶 as it is. */
export const dictionaryForm = (line: StoryLine, c: Chunk): string =>
  line.tokens[c.from].pos === '接頭詞' ? c.pieces.map(textOf).join('') : c.pieces[0].base || textOf(c.pieces[0])

export interface Note {
  name: string
  short: string
  /** Only for points of the syllabus. */
  explain?: string
}

function smallNote(line: StoryLine, p: StoryPiece): Note | null {
  const t = line.tokens[p.from]
  const next = line.tokens[p.to]
  let short = SMALL[t.text] ?? SMALL[t.base]
  if (isMark(t.text)) return null
  if (t.detail === '数' || /^[一二三四五六七八九]つ$/.test(t.text)) short = 'a number'
  else if (t.pos === 'フィラー' || t.pos === '感動詞') short = 'an exclamation'
  // 誰のですか, しているの？
  else if (t.text === 'の' && next?.pos !== '名詞' && next?.pos !== '接頭詞') short = '"the one", or explains'
  return short ? { name: textOf(p), short } : null
}
/** The う of でしょう, which means nothing by itself. */
const isRest = (line: StoryLine, p: StoryPiece) => line.tokens[p.from].text === 'う' && /^(でしょ|だろ)$/.test(line.tokens[p.from - 1]?.text)
function pointNote(line: StoryLine, match: StoryLine['grammar'][number]): Note | null {
  const g = pointOf(match.id)
  if (!g) return null
  const text = match.id === 'dict' ? line.tokens.slice(match.from, match.to).map((t) => t.text).join('') : ''
  return { name: text ? `${g.name} (${text})` : g.name, short: g.short, explain: g.explain }
}
const contains = (g: { from: number; to: number }, p: StoryPiece) => g.from <= p.from && g.to >= p.to

/** The grammar a chunk is part of, smallest first, plus its endings no point covers. */
export function notesFor(line: StoryLine, chunk: Chunk): Note[] {
  const found = line.grammar.filter((g) => g.from < chunk.to && g.to > chunk.from).sort((a, b) => a.to - a.from - (b.to - b.from))
  const seen = new Set<string>()
  const points = found.flatMap((g) => {
    if (seen.has(g.id)) return []
    seen.add(g.id)
    const note = pointNote(line, g)
    return note ? [note] : []
  })
  const small = chunk.pieces.filter((p) => p.kind === 'grammar' && !isRest(line, p) && !found.some((g) => contains(g, p))).map((p) => smallNote(line, p))
  return [...points, ...small].filter((n) => !!n)
}

/** A line taken apart: words, and what each particle and ending does. */
export type Row = { text: string; word: StoryPiece } | { text: string; note: Note | null }

export function breakDown(line: StoryLine): Row[] {
  const rows: Row[] = []
  let last: StoryLine['grammar'][number] | undefined
  for (const p of line.pieces) {
    const text = textOf(p)
    if (isMark(text)) {
      last = undefined
      continue
    }
    if (p.kind !== 'grammar') {
      last = undefined
      rows.push({ text, word: p })
      continue
    }
    // A description like 昨日買った本 is about the whole, not about its endings.
    const inner = line.grammar.filter((g) => g.id !== 'relative' && contains(g, p)).sort((a, b) => a.to - a.from - (b.to - b.from))[0]
    // The pieces of one ending go together: て + いる.
    if ((inner && inner === last) || (rows.length && isRest(line, p))) rows.at(-1)!.text += text
    else rows.push({ text, note: (inner && pointNote(line, inner)) ?? smallNote(line, p) })
    last = inner
  }
  return rows
}
