import { describe, expect, it } from 'vitest'
import { GRAMMAR } from '../../server/grammar'
import type { ItemStat } from '../../server/types'
import { compileReading } from '../lib/japanese/romaji'
import { FOCUS, formOf, FORMS, openForms, Plan, reason, spoken } from './forms'
import { conjugate, KINDS, VERBS } from './verbs'

const verb = (dict: string) => VERBS.find((v) => v.dict === dict)!
const row = (dict: string, ids = FORMS.map((f) => f.id)) => ids.map((id) => conjugate(verb(dict), formOf(id).make).text).join(' ')
const read = (dict: string, id: string) => conjugate(verb(dict), formOf(id).make).reading
/** Random numbers that are the same on every run. */
const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

describe('verb forms', () => {
  it('makes each form of each kind of verb', () => {
    const table: Record<string, string> = {
      食べる: '食べます 食べません 食べました 食べない 食べて 食べた 食べなかった 食べたい 食べよう 食べれば 食べられる 食べられる 食べさせる',
      飲む: '飲みます 飲みません 飲みました 飲まない 飲んで 飲んだ 飲まなかった 飲みたい 飲もう 飲めば 飲める 飲まれる 飲ませる',
      買う: '買います 買いません 買いました 買わない 買って 買った 買わなかった 買いたい 買おう 買えば 買える 買われる 買わせる',
      待つ: '待ちます 待ちません 待ちました 待たない 待って 待った 待たなかった 待ちたい 待とう 待てば 待てる 待たれる 待たせる',
      帰る: '帰ります 帰りません 帰りました 帰らない 帰って 帰った 帰らなかった 帰りたい 帰ろう 帰れば 帰れる 帰られる 帰らせる',
      書く: '書きます 書きません 書きました 書かない 書いて 書いた 書かなかった 書きたい 書こう 書けば 書ける 書かれる 書かせる',
      急ぐ: '急ぎます 急ぎません 急ぎました 急がない 急いで 急いだ 急がなかった 急ぎたい 急ごう 急げば 急げる 急がれる 急がせる',
      話す: '話します 話しません 話しました 話さない 話して 話した 話さなかった 話したい 話そう 話せば 話せる 話される 話させる',
      遊ぶ: '遊びます 遊びません 遊びました 遊ばない 遊んで 遊んだ 遊ばなかった 遊びたい 遊ぼう 遊べば 遊べる 遊ばれる 遊ばせる',
      死ぬ: '死にます 死にません 死にました 死なない 死んで 死んだ 死ななかった 死にたい 死のう 死ねば 死ねる 死なれる 死なせる',
      する: 'します しません しました しない して した しなかった したい しよう すれば できる される させる',
      来る: '来ます 来ません 来ました 来ない 来て 来た 来なかった 来たい 来よう 来れば 来られる 来られる 来させる',
    }
    for (const [dict, want] of Object.entries(table)) expect(row(dict)).toBe(want)
    expect(row('行く', ['te', 'ta'])).toBe('行って 行った')
  })
  it('reads them right, also where the kanji changes its sound', () => {
    expect(FORMS.map((f) => read('来る', f.id)).join(' ')).toBe('きます きません きました こない きて きた こなかった きたい こよう くれば こられる こられる こさせる')
    expect([read('飲む', 'te'), read('する', 'can'), read('着る', 'nai'), read('切る', 'nai')]).toEqual(['のんで', 'できる', 'きない', 'きらない'])
  })
  it('has verbs of every kind, sorted right, and answers that can be typed', () => {
    expect([...KINDS.keys()].sort()).toEqual(['irregular', 'ru', ...'うくぐすつぬぶむる'].sort())
    expect(KINDS.get('る')!.map((v) => v.dict).sort()).toEqual(['作る', '入る', '乗る', '座る', '送る', '取る', '走る', '切る', '知る', '登る', '触る', '売る', '帰る'].sort())
    expect(new Set(VERBS.map((v) => v.dict)).size).toBe(VERBS.length)
    for (const v of VERBS) for (const f of FORMS) expect(compileReading(conjugate(v, f.make).reading), `${v.dict} ${f.id}`).not.toBeNull()
  })
  it('says why, with the sounds of the verb at hand', () => {
    const why = (dict: string, id: string) => reason(verb(dict), formOf(id))
    expect(why('飲む', 'nai')).toBe('The む becomes ま, then ない.')
    expect(why('買う', 'nai')).toBe('The う becomes わ (わ, not あ), then ない.')
    expect(why('遊ぶ', 'te')).toBe('Verbs in む, ぶ and ぬ change it to んで.')
    expect(why('帰る', 'ta')).toBe('Verbs in う, つ and る change it to った. It looks like 食べる, but changes like 作る.')
    expect(why('行く', 'te')).toBe('行く is an exception: 行って, not 行いて.')
    expect(why('食べる', 'causative')).toBe('食べる drops its る and adds させる.')
    expect(why('食べる', 'ba')).toBe('食べる changes its る to れば.')
    expect(why('来る', 'nai')).toContain('irregular')
  })
  it('knows 食べれる, which is said but not asked for', () => {
    expect(spoken(verb('食べる'), formOf('can'))).toEqual({ text: '食べれる', reading: 'たべれる' })
    expect(spoken(verb('食べる'), formOf('passive'))).toBeNull()
    expect(spoken(verb('飲む'), formOf('can'))).toBeNull()
  })
})

describe('what is asked', () => {
  it('belongs to the grammar list', () => {
    for (const f of FORMS) expect(GRAMMAR.map((g) => g.id)).toContain(f.id)
    for (const f of FOCUS) for (const id of f.forms ?? []) expect(formOf(id)).toBeDefined()
  })
  it('starts small, but has at once what you know from elsewhere', () => {
    const stat = (box: number): ItemStat => ({ box, due: 0, seen: 1, misses: 0, last: 0 })
    expect(openForms(() => undefined, () => false)).toEqual(['masu', 'masen'])
    expect(openForms(() => undefined, (id) => ['masu', 'masen', 'mashita', 'te'].includes(id))).toEqual(['masu', 'masen', 'mashita', 'nai', 'te', 'ta'])
    // Nothing more while two of them go wrong.
    expect(openForms((id) => (['masu', 'masen'].includes(id) ? stat(0) : undefined), () => false)).toEqual(['masu', 'masen'])
  })
  it('goes through the kinds of verbs, and brings a mistake back with another verb', () => {
    for (let seed = 1; seed < 20; seed++) {
      const plan = new Plan(['te'], () => false, () => 1, seeded(seed * 7919))
      const kinds = Array.from({ length: 10 }, () => plan.next().verb.kind)
      expect(new Set(kinds).size).toBeGreaterThanOrEqual(8)
      const missed = plan.next()
      plan.missed(missed)
      plan.next()
      plan.next()
      const again = plan.next()
      expect(again.verb.kind).toBe(missed.verb.kind)
      if (missed.verb.kind !== 'ぬ') expect(again.verb).not.toBe(missed.verb)
    }
  })
  it('asks every form in a long round, and none twice in a row', () => {
    const plan = new Plan(FORMS.map((f) => f.id), (v) => v.kind === 'ru', () => 1, seeded(5))
    const asked = Array.from({ length: 40 }, () => plan.next().form.id)
    expect(new Set(asked).size).toBe(FORMS.length)
    expect(asked.some((id, i) => id === asked[i - 1])).toBe(false)
  })
})
