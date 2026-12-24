import { describe, expect, it } from 'vitest'
import { skillId, splitSkill } from '../../../server/schedule'
import { glosses, gradeMeaning, hasMeaning } from './meaning'

describe('gradeMeaning', () => {
  it('splits glosses on commas and semicolons, not inside brackets', () => {
    expect(glosses('to give (to me, casually), to hand; Gift')).toEqual(['to give', 'to hand', 'gift'])
  })
  it('accepts any listed meaning, with or without "to" and articles', () => {
    for (const a of ['think', 'To consider!', 'to think, to consider']) expect(gradeMeaning('to think, to consider', a)).toBe('right')
    expect(gradeMeaning('(the) most', 'most')).toBe('right')
  })
  it('forgives one slip in longer words only', () => {
    expect(gradeMeaning('yesterday', 'yesterdya')).toBe('typo')
    expect(gradeMeaning('yesterday', 'yestrday')).toBe('typo')
    expect(gradeMeaning('to hear', 'heat')).toBe('wrong')
  })
  it('needs the "(not)" of a gloss, while other brackets are optional', () => {
    for (const a of ['not very', '(not) much', 'not very, not much']) expect(gradeMeaning('(not) very, (not) much', a)).toBe('right')
    for (const a of ['very', 'much', 'very, not much']) expect(gradeMeaning('(not) very, (not) much', a)).toBe('wrong')
    expect(gradeMeaning('(not) at all', 'at all')).toBe('wrong')
    // A note that happens to contain "not" is still just a note.
    for (const a of ['give', 'to hand']) expect(gradeMeaning("to give (receiver, not in the speaker's group), to hand", a)).toBe('right')
    for (const a of ['person', 'person from']) expect(gradeMeaning('person (from)', a)).toBe('right')
  })
  it('refuses wrong, empty and partly wrong answers', () => {
    expect(gradeMeaning('how, what', 'where')).toBe('wrong')
    expect(gradeMeaning('how, what', ' ')).toBe('wrong')
    expect(gradeMeaning('town, city', 'town, village')).toBe('wrong')
    expect(gradeMeaning(undefined, 'x')).toBe('wrong')
  })
})

it('keeps a schedule per skill, reading on the plain id', () => {
  expect(skillId('anki:1', 'reading')).toBe('anki:1')
  expect(splitSkill(skillId('anki:1:sentence', 'listening'))).toEqual({ id: 'anki:1:sentence', skill: 'listening' })
  expect(splitSkill('vocab:学校|がっこう')).toEqual({ id: 'vocab:学校|がっこう', skill: 'reading' })
})

describe('dictionary glosses', () => {
  it("doesn't take a piece of a list for a meaning", () => {
    expect(gradeMeaning('number of cases, incidents, items, etc.', 'etc')).toBe('wrong')
    expect(gradeMeaning('inside a library, museum, cinema, etc.; on the premises', 'museum')).toBe('wrong')
    const all = 'the four cardinal directions; north, east, south and west; all directions'
    expect(gradeMeaning(all, 'north')).toBe('wrong')
    expect(gradeMeaning(all, 'north, east, south and west')).toBe('right')
    expect(gradeMeaning(all, 'all directions')).toBe('right')
  })
  it('leaves out remarks that were cut off, and half an "and/or"', () => {
    expect(gradeMeaning('twelve signs (the rat, the ox, the tiger…', 'the tiger')).toBe('wrong')
    expect(gradeMeaning('pancake with meat and/or fish', 'or fish')).toBe('wrong')
    expect(gradeMeaning('he/she', 'she')).toBe('right')
  })
  it('keeps every kind of not', () => {
    for (const [m, a] of [['(cannot) possibly; (not) by any means', 'possibly'], ['(not) anything; (nothing) at all', 'at all']]) expect(gradeMeaning(m, a)).toBe('wrong')
    expect(gradeMeaning('(cannot) possibly', 'cannot possibly')).toBe('right')
  })
  it('can be just "to", or nothing', () => {
    expect(gradeMeaning('to; unit of volume', 'to')).toBe('right')
    expect([hasMeaning('to'), hasMeaning(''), hasMeaning(undefined), hasMeaning('。')]).toEqual([true, false, false, false])
  })
})
