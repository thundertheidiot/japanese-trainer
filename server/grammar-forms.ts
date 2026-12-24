/** Conjugation, for building wrong answers that are real Japanese. Import it through grammar.ts. */
import type { Token } from './grammar-find.ts'

/** 食べる: dict 食べる, stem 食べ(ます), not 食べない, te 食べて, ta 食べた, let 食べよう. */
export interface VerbForms {
  dict: string
  stem: string
  not: string
  wasNot: string
  te: string
  ta: string
  let: string
}

const ROWS: Record<string, [a: string, i: string, o: string, te: string, ta: string]> = {
  う: ['わ', 'い', 'お', 'って', 'った'],
  く: ['か', 'き', 'こ', 'いて', 'いた'],
  ぐ: ['が', 'ぎ', 'ご', 'いで', 'いだ'],
  す: ['さ', 'し', 'そ', 'して', 'した'],
  つ: ['た', 'ち', 'と', 'って', 'った'],
  ぬ: ['な', 'に', 'の', 'んで', 'んだ'],
  ぶ: ['ば', 'び', 'ぼ', 'んで', 'んだ'],
  む: ['ま', 'み', 'も', 'んで', 'んだ'],
  る: ['ら', 'り', 'ろ', 'って', 'った'],
}
/** These end like 食べる but change like 作る. */
const LIKE_TSUKURU = /^(帰る|かえる|入る|はいる|知る|しる|走る|はしる|切る|要る|参る|減る|滑る|喋る|しゃべる|限る|握る|散る|蹴る|焦る|茂る|照る|裏切る|横切る)$/

const forms = (dict: string, stem: string, not: string, te: string, ta: string, letUs: string): VerbForms => ({
  dict,
  stem,
  not: `${not}ない`,
  wasNot: `${not}なかった`,
  te,
  ta,
  let: letUs,
})

/** Null for verbs with forms of their own (くださる, いらっしゃる) and when the pattern isn't certain. */
export function verbForms(verb: Token): VerbForms | null {
  const { base, text } = verb
  if (/(くださる|下さる|なさる|いらっしゃる|おっしゃる|ござる|問う)$/.test(base)) return null
  if (base === 'する') return forms('する', 'し', 'し', 'して', 'した', 'しよう')
  if (base === '来る') return forms('来る', '来', '来', '来て', '来た', '来よう')
  if (base === 'くる') return forms('くる', 'き', 'こ', 'きて', 'きた', 'こよう')
  if (base === 'ある') return forms('ある', 'あり', '', 'あって', 'あった', 'あろう')
  const row = ROWS[base.slice(-1)]
  if (!row || base.length < 2) return null
  const root = base.slice(0, -1)
  if (base.endsWith('る') && isLikeTaberu(verb)) return forms(base, root, root, `${root}て`, `${root}た`, `${root}よう`)
  const [a, i, o, te, ta] = row
  const go = /(行|い|ゆ)く$/.test(base) && /^(行く|いく)$/.test(base)
  const f = forms(base, root + i, root + a, root + (go ? 'って' : te), root + (go ? 'った' : ta), `${root}${o}う`)
  // The sentence itself is the check: if its form isn't one of these, the guess was wrong.
  return Object.values(f).some((s) => s.startsWith(text)) ? f : null
}

function isLikeTaberu({ base, text, reading }: Token): boolean {
  if (LIKE_TSUKURU.test(base)) return false
  const root = base.slice(0, -1)
  // 食べ(ます) and 見(た) drop the る; 作り and 作っ change it.
  if (text !== base) return text === root || text === `${root}よ`
  return /[イキギシジチニヒビミリエケゲセゼテデネヘベメレ]ル$/.test(reading)
}

/** 高い: is 高い, not 高くない, was 高かった, wasNot 高くなかった, root 高. */
export function adjForms(adj: Token): { is: string; not: string; was: string; wasNot: string; root: string } | null {
  const { base } = adj
  if (!base.endsWith('い') || /^(ない|無い)$/.test(base)) return null
  const root = base === 'いい' ? 'よ' : base.slice(0, -1)
  return { is: base === 'よい' ? 'いい' : base, not: `${root}くない`, was: `${root}かった`, wasNot: `${root}くなかった`, root }
}
