/** Conjugation, for building wrong answers that are real Japanese. Import it through grammar.ts. */
import type { Token } from './grammar-find.ts'

/** 食べる: dict 食べる, stem 食べ(ます), not 食べない, te 食べて, ta 食べた, let 食べよう, can 食べられる, ba 食べれば, done 食べられる, make 食べさせる. */
export interface VerbForms {
  dict: string
  stem: string
  not: string
  wasNot: string
  te: string
  ta: string
  let: string
  can: string
  ba: string
  /** Passive and causative. */
  done: string
  make: string
}

const ROWS: Record<string, [a: string, i: string, o: string, te: string, ta: string, e: string]> = {
  う: ['わ', 'い', 'お', 'って', 'った', 'え'],
  く: ['か', 'き', 'こ', 'いて', 'いた', 'け'],
  ぐ: ['が', 'ぎ', 'ご', 'いで', 'いだ', 'げ'],
  す: ['さ', 'し', 'そ', 'して', 'した', 'せ'],
  つ: ['た', 'ち', 'と', 'って', 'った', 'て'],
  ぬ: ['な', 'に', 'の', 'んで', 'んだ', 'ね'],
  ぶ: ['ば', 'び', 'ぼ', 'んで', 'んだ', 'べ'],
  む: ['ま', 'み', 'も', 'んで', 'んだ', 'め'],
  る: ['ら', 'り', 'ろ', 'って', 'った', 'れ'],
}
/** These end like 食べる but change like 作る. */
const LIKE_TSUKURU = /^(帰る|かえる|入る|はいる|知る|しる|走る|はしる|切る|要る|参る|減る|滑る|喋る|しゃべる|限る|握る|散る|蹴る|焦る|茂る|照る|裏切る|横切る)$/

const forms = (dict: string, stem: string, not: string, te: string, ta: string, letUs: string, can: string, ba: string, done: string, make: string): VerbForms => ({
  dict,
  stem,
  not: `${not}ない`,
  wasNot: `${not}なかった`,
  te,
  ta,
  let: letUs,
  can,
  ba,
  done,
  make,
})

/** Null for verbs with forms of their own (くださる, いらっしゃる) and when the pattern isn't certain. */
export function verbForms(verb: Token): VerbForms | null {
  const { base, text } = verb
  if (/(くださる|下さる|なさる|いらっしゃる|おっしゃる|ござる|問う)$/.test(base)) return null
  if (base === 'する') return forms('する', 'し', 'し', 'して', 'した', 'しよう', 'できる', 'すれば', 'される', 'させる')
  if (base === '来る') return forms('来る', '来', '来', '来て', '来た', '来よう', '来られる', '来れば', '来られる', '来させる')
  if (base === 'くる') return forms('くる', 'き', 'こ', 'きて', 'きた', 'こよう', 'こられる', 'くれば', 'こられる', 'こさせる')
  if (base === 'ある') return forms('ある', 'あり', '', 'あって', 'あった', 'あろう', 'あれる', 'あれば', 'あられる', 'あらせる')
  const row = ROWS[base.slice(-1)]
  if (!row || base.length < 2) return null
  const root = base.slice(0, -1)
  if (base.endsWith('る') && isLikeTaberu(verb)) return forms(base, root, root, `${root}て`, `${root}た`, `${root}よう`, `${root}られる`, `${root}れば`, `${root}られる`, `${root}させる`)
  const [a, i, o, te, ta, e] = row
  const go = /(行|い|ゆ)く$/.test(base) && /^(行く|いく)$/.test(base)
  const f = forms(base, root + i, root + a, root + (go ? 'って' : te), root + (go ? 'った' : ta), `${root}${o}う`, `${root}${e}る`, `${root}${e}ば`, `${root}${a}れる`, `${root}${a}せる`)
  // The sentence itself is the check: if its form isn't one of these, the guess was wrong.
  return [f.dict, f.stem, f.not, f.wasNot, f.te, f.ta, f.let, f.ba].some((s) => s.startsWith(text)) ? f : null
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
