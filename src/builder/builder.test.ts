import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { findGrammar, GRAMMAR, type Token } from '../../server/grammar'
import type { ItemStat } from '../../server/types'
import { check, type Placed } from './check'
import { FRAMES } from './frames'
import { JOBS, PARTICLES, type JobId } from './jobs'
import { answerOf, makeSentence, type Sentence } from './make'
import { FOCUS, openPoints, ORDER, Plan } from './plan'

/** The same dice every time. */
function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const all = new Set(ORDER)
const everyWord = () => true

/** The usual answer, piece by piece. */
const usual = (s: Sentence): Placed[][] => s.phrases.map((p) => [{ word: p.piece.id }, ...(JOBS[p.job].particle ? [{ particle: JOBS[p.job].particle }] : [])])
const build = (s: Sentence, phrases = usual(s)): Placed[] => [...phrases.flat(), { word: s.end.id }]

/** Many sentences of every kind, by what each is for. */
const samples: Sentence[] = []
for (const target of ORDER) {
  const random = dice(target.length * 1000 + ORDER.indexOf(target))
  for (let i = 0; i < 120; i++) {
    const s = makeSentence({ open: all, target, known: everyWord, random })
    if (s) samples.push(s)
  }
}
const find = (frame: string, fits: (s: Sentence) => boolean = () => true) => {
  const s = samples.find((x) => x.frame === frame && fits(x))
  if (!s) throw new Error(`No ${frame} among the samples`)
  return s
}
/** The usual answer with another particle after the word that has this job. */
const swap = (s: Sentence, job: JobId, particle: string) =>
  check(s, build(s, usual(s).map((p, i) => (s.phrases[i].job === job ? [p[0], ...(particle ? [{ particle }] : [])] : p))))
const stateOf = (s: Sentence, job: JobId, particle: string) => swap(s, job, particle).phrases.find((p) => p.phrase.job === job)!

describe('sentences', () => {
  it('use every verb and every job', () => {
    expect([...new Set(samples.map((s) => s.frame))].sort()).toEqual(FRAMES.map((f) => f.id).sort())
    expect([...new Set(samples.flatMap((s) => s.phrases.map((p) => p.job)))].sort()).toEqual(Object.keys(JOBS).sort())
  })
  it('are about points of the syllabus, with particles there are tiles for', () => {
    for (const job of Object.values(JOBS)) {
      expect(GRAMMAR.map((g) => g.id)).toContain(job.point)
      for (const p of [job.particle, ...(job.also ?? []).map((a) => a.particle)]) if (p) expect(PARTICLES).toContain(p)
    }
    for (const f of FOCUS) for (const p of f.points ?? []) expect(ORDER).toContain(p)
  })
  it('read like English', () => {
    for (const { en } of samples) {
      expect(en).toMatch(/^[A-Z][A-Za-z', ]+[.?]$/)
      expect(en).not.toMatch(/undefined|  | ,|\ba [aeiou]|\ban [^aeiou]|\bI (is|does|has|\w+s) |\b(to|at|for) (I|he|she)\b/)
    }
  })
  it('never use a word twice', () => {
    for (const s of samples) expect(new Set(s.phrases.map((p) => p.piece.id)).size, s.en).toBe(s.phrases.length)
  })
  it('only use points that are open', () => {
    const open = new Set(['wa', 'o', 'ni-goal', 'de-place'])
    for (const target of ['o', 'ni-goal', 'de-place'])
      for (let i = 0; i < 100; i++) {
        const points = makeSentence({ open, target, known: everyWord, random: dice(i) })!.phrases.map((p) => JOBS[p.job].point)
        // A bare 昨日 has no particle to know.
        expect(points.filter((p) => !open.has(p) && p !== 'ni-time')).toEqual([])
        expect(points).toContain(target)
      }
  })
  it('come from the words you know when there are enough', () => {
    const mine = new Set(['私', '父', '母', '友達', '先生', '学校', '家', '町', '本', '名前', '日本語', '待つ', '会う', '行く', '見る', '教える', 'あげる', '帰る', '昨日', '毎日'])
    const plan = new Plan('all', () => undefined, (w) => mine.has(w), dice(3))
    const fresh = Array.from({ length: 60 }, () => plan.next()).map((s) => [...s.phrases.map((p) => p.piece), s.end].filter((p) => p.isNew).length)
    expect(fresh.filter((n) => n <= 1).length).toBeGreaterThan(50)
  })
})

describe('the tokenizer', () => {
  const require = createRequire(import.meta.url)
  interface Raw { surface_form: string; basic_form: string; pos: string; pos_detail_1: string; reading?: string }
  let tokenize: (text: string) => Token[]
  beforeAll(async () => {
    const dicPath = join(dirname(require.resolve('kuromoji/package.json')), 'dict')
    const t = await new Promise<{ tokenize(s: string): Raw[] }>((resolve, reject) =>
      require('kuromoji').builder({ dicPath }).build((e: unknown, t: { tokenize(s: string): Raw[] }) => (e ? reject(e) : resolve(t))))
    tokenize = (text) => t.tokenize(text).map((k) => ({ text: k.surface_form, base: k.basic_form, pos: k.pos, detail: k.pos_detail_1, reading: k.reading ?? '' }))
  }, 30_000)

  it('finds the same use of each particle as the story does', () => {
    let agreed = 0
    let asked = 0
    const wrong = new Set<string>()
    for (const s of samples) {
      const { text } = answerOf(s)
      const tokens = tokenize(text)
      const starts = tokens.map((_, i) => tokens.slice(0, i).reduce((n, k) => n + k.text.length, 0))
      const found = findGrammar(tokens)
      let at = 0
      for (const p of s.phrases) {
        const { particle, point } = JOBS[p.job]
        at += p.piece.text.length
        if (particle) {
          asked++
          const f = found.find((x) => starts[x.from] === at && x.to === x.from + 1)
          if (f?.id === point) agreed++
          // It takes 友達と東京に行く and テレビと映画を見る for the other と; it can't know who is a person and what isn't.
          else if (f && particle !== 'と') wrong.add(`${text}: ${p.piece.text}${particle} is ${point} here, ${f.id} there`)
        }
        at += particle.length
      }
    }
    expect([...wrong]).toEqual([])
    // It would rather miss a use than guess.
    expect(agreed / asked).toBeGreaterThan(0.8)
  })
  it('knows every verb form', () => {
    for (const f of FRAMES) {
      const s = find(f.id)
      if (f.whole) continue
      const base = f.dict.replace(/する$/, '')
      expect(tokenize(s.end.text.replace(/か$/, '')).map((k) => k.base).join(' '), s.end.text).toContain(base)
    }
  })
})

describe('checking', () => {
  it('accepts the usual answer, and the phrases in any order', () => {
    for (const s of samples) {
      expect(check(s, build(s)), answerOf(s).text).toMatchObject({ ok: true, order: null })
      // What is joined stays together.
      const groups: Placed[][] = []
      usual(s).forEach((p, i) => (i && s.phrases[i - 1].joined ? groups.at(-1)!.push(...p) : groups.push([...p])))
      expect(check(s, build(s, groups.reverse())).ok, answerOf(s).text).toBe(true)
    }
  })
  it('names the word whose particle is wrong', () => {
    // From the learner's own answer: あそこを友達に待つ.
    const s = find('wait', (x) => x.phrases.some((p) => p.job === 'place') && x.phrases.some((p) => p.job === 'object'))
    expect(swap(s, 'object', 'に')).toMatchObject({ ok: false, order: null })
    expect(swap(s, 'object', 'に').phrases.filter((p) => p.state !== 'right').map((p) => p.phrase.job)).toEqual(['object'])
    expect(stateOf(s, 'place', 'を').state).toBe('wrong')
    expect(stateOf(s, 'place', 'に').state).toBe('wrong')
    expect(stateOf(s, 'object', '').state).toBe('wrong')
  })
  it('takes what is just as right', () => {
    expect(stateOf(find('go'), 'goal', 'へ')).toMatchObject({ state: 'right', point: 'e' })
    expect(stateOf(find('go'), 'goal', 'には')).toMatchObject({ state: 'right', point: 'ni-goal' })
    expect(stateOf(find('receive'), 'giver', 'に').state).toBe('right')
    expect(stateOf(find('eat', (s) => s.phrases[0].job === 'topic'), 'topic', 'が').state).toBe('right')
    const sunday = samples.find((s) => s.phrases.some((p) => p.job === 'day'))!
    expect(stateOf(sunday, 'day', '').state).toBe('right')
  })
  it("doesn't count what is possible but means something else", () => {
    expect(stateOf(find('go'), 'goal', 'まで').state).toBe('maybe')
    expect(stateOf(find('like'), 'liked', 'は').state).toBe('maybe')
    // But は after a question word is wrong.
    const what = samples.find((s) => s.phrases.some((p) => p.job === 'object' && p.piece.text === '何'))!
    expect(stateOf(what, 'object', 'は').state).toBe('wrong')
  })
  it('tells いる and 住む from doing something', () => {
    expect(stateOf(find('live'), 'be-at', 'で').state).toBe('wrong')
    expect(stateOf(find('work'), 'place', 'に').state).toBe('wrong')
    expect(stateOf(find('there-someone'), 'there', 'は').state).toBe('wrong')
    const yesterday = samples.find((s) => s.phrases.some((p) => p.job === 'bare'))!
    expect(stateOf(yesterday, 'bare', 'に').state).toBe('wrong')
  })
  it('wants the verb last, and pairs together', () => {
    const s = find('eat')
    expect(check(s, [{ word: s.end.id }, ...usual(s).flat()]).order).toMatch(/verb/)
    expect(check(s, [...build(s), { particle: 'を' }]).order).toMatch(/verb/)
    expect(check(s, [{ particle: 'は' }, ...build(s)]).order).toMatch(/first/)
    expect(check(s, build(s, usual(s).slice(1))).order).toMatch(/missing/)

    const owned = samples.find((x) => x.phrases.some((p) => p.joined === 'owner'))!
    const i = owned.phrases.findIndex((p) => p.joined === 'owner')
    const parts = usual(owned)
    expect(check(owned, build(owned, [...parts.slice(0, i), parts[i + 1], parts[i], ...parts.slice(i + 2)])).order).toMatch(/Whose/)
  })
  it('takes two listed things either way round', () => {
    const s = samples.find((x) => x.phrases.some((p) => p.joined === 'and'))!
    const i = s.phrases.findIndex((p) => p.joined === 'and')
    const parts = usual(s)
    const [a, b] = [parts[i], parts[i + 1]]
    const turned = [...parts.slice(0, i), [b[0], a[1]], [a[0], b[1]], ...parts.slice(i + 2)]
    expect(check(s, build(s, turned)).ok).toBe(true)
  })
})

describe('the plan', () => {
  const stat = (box: number): ItemStat => ({ box, due: Infinity, seen: 1, misses: 0, last: 0 })
  const having = (stats: Record<string, number>) => (p: string) => (p in stats ? stat(stats[p]) : undefined)

  it('begins with four points and brings in more as they go well', () => {
    expect(openPoints(() => undefined)).toEqual(['wa', 'o', 'ni-goal', 'de-place'])
    expect(openPoints(having({ wa: 1, o: 1, 'ni-goal': 1, 'de-place': 1 }))).toEqual(ORDER.slice(0, 6))
    expect(openPoints(having({ wa: 1, o: 0, 'ni-goal': 0, 'de-place': 1 }))).toEqual(ORDER.slice(0, 4))
  })
  it('never repeats a sentence, and rarely a verb right away', () => {
    for (const f of FOCUS) {
      const plan = new Plan(f.id, () => undefined, everyWord, dice(7))
      const made = Array.from({ length: 20 }, () => plan.next())
      expect(new Set(made.map((s) => answerOf(s).text)).size, f.id).toBe(20)
    }
    const plan = new Plan('all', () => undefined, everyWord, dice(8))
    const made = Array.from({ length: 100 }, () => plan.next().frame)
    expect(made.filter((f, i) => f === made[i - 1]).length).toBeLessThan(5)
    expect(new Set(made).size).toBeGreaterThan(20)
  })
  it('asks about just the points it is given', () => {
    for (const p of ORDER) {
      const plan = new Plan([p], having({ [p]: 0 }), everyWord, dice(11))
      for (let i = 0; i < 6; i++) expect(plan.next().phrases.map((x) => JOBS[x.job].point), p).toContain(p)
    }
  })
  it('first asks what a right answer counts for', () => {
    for (const p of ORDER)
      for (let seed = 1; seed < 15; seed++) {
        const s = new Plan([p], having({ [p]: 0 }), everyWord, dice(seed)).next()
        expect(check(s, build(s)).phrases.map((x) => x.point), `${p} ${answerOf(s).text}`).toContain(p)
      }
  })
  it('asks about each point it is given once, before mistakes come back', () => {
    for (let seed = 1; seed < 30; seed++) {
      const plan = new Plan(['made', 'ni-goal'], having({ made: 0, 'ni-goal': 0 }), everyWord, dice(seed * 7919))
      for (const p of ['made', 'ni-goal']) {
        const s = plan.next()
        expect(s.phrases.map((x) => JOBS[x.job].point)).toContain(p)
        plan.learn(check(s, build(s, usual(s).map(([word]) => [word]))))
      }
      expect(plan.next().phrases.length).toBeGreaterThan(0)
    }
  })
  it('asks about all uses of a choice', () => {
    for (const f of FOCUS.filter((x) => x.points)) {
      const plan = new Plan(f.id, () => undefined, everyWord, dice(12))
      const asked = Array.from({ length: 30 }, () => plan.next()).flatMap((s) => s.phrases.map((x) => JOBS[x.job].point))
      for (const p of f.points!) expect(asked, f.id).toContain(p)
    }
  })
  it('answers a mistake with the same rule in another sentence, then the rule it was taken for', () => {
    const plan = new Plan('all', () => undefined, everyWord, dice(9))
    const s = find('wait', (x) => x.phrases.some((p) => p.job === 'object' && p.piece.id === '友達'))
    plan.made.push(s)
    plan.learn(swap(s, 'object', 'に'))
    const [same, other] = [plan.next(), plan.next()]
    expect(same.phrases.map((p) => JOBS[p.job].point)).toContain('o')
    expect(same.frame).not.toBe('wait')
    expect(other.phrases.map((p) => JOBS[p.job].point)).toContain('ni-person')
    expect(other.nouns).toContain('友達')
  })
})
