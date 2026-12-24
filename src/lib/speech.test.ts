// @vitest-environment happy-dom
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GridMode from '../modes/grid/GridMode.svelte'
import SingleMode from '../modes/single/SingleMode.svelte'
import type { QuizItem } from './quiz/types'
import { settings } from './settings.svelte'
import { speak, speakItem } from './speech.svelte'

const { clip } = vi.hoisted(() => ({ clip: vi.fn() }))
vi.mock('../voice/voice.svelte', () => ({ clip }))

const played: string[] = []
class FakeAudio {
  src = ''
  play = async () => void played.push(this.src)
  pause() {}
}

const items: QuizItem[] = ['a', 'i', 'u', 'e', 'o'].map((r, i) => ({ id: r, prompt: 'あいうえお'[i], answers: [r], script: 'hiragana' }))
/** What was asked for so far, without repeats. */
const asked = () => [...new Set(clip.mock.calls.map(([parts]) => parts[0].text as string))]
const type = () => window.dispatchEvent(new Event('input'))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('Audio', FakeAudio)
  clip.mockReset().mockImplementation(async ([{ text }]) => text)
  played.length = 0
  settings.speak = true
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('a reading that takes a while', () => {
  const slowly = (ms: number) => clip.mockImplementation(([{ text }]) => new Promise((r) => setTimeout(() => r(text), ms)))

  it('is skipped once the next answer is being typed', async () => {
    slowly(800)
    speakItem(items[0])
    await vi.advanceTimersByTimeAsync(400)
    type()
    await vi.advanceTimersByTimeAsync(1000)
    expect(played).toEqual([])
  })

  it('is still heard when nothing was typed since', async () => {
    slowly(800)
    type()
    await vi.advanceTimersByTimeAsync(10)
    speakItem(items[0])
    await vi.advanceTimersByTimeAsync(1000)
    expect(played).toEqual(['あ'])
  })

  it('is still heard when it is hardly late, or somebody pressed a button for it', async () => {
    slowly(100)
    speakItem(items[0])
    await vi.advanceTimersByTimeAsync(50)
    type()
    await vi.advanceTimersByTimeAsync(100)
    slowly(800)
    void speak('い', { force: true })
    await vi.advanceTimersByTimeAsync(50)
    type()
    await vi.advanceTimersByTimeAsync(1000)
    expect(played).toEqual(['あ', 'い'])
  })
})

describe.each([['one at a time', SingleMode], ['a grid', GridMode]])('in %s', (_, Mode) => {
  const open = () => {
    const app = mount(Mode, { target: document.body, props: { items, options: { shuffle: false, repeatMissed: false } as never, showScriptLabel: false, onfinish() {}, onquit() {} } })
    flushSync()
    return app
  }

  it('words are asked for before they are answered', async () => {
    const app = open()
    expect(asked()).toHaveLength(3)
    expect(played).toEqual([])
    const first = asked()[0]
    const input = document.querySelector('input')!
    input.value = items.find((i) => i.prompt === first)!.answers[0]
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.advanceTimersByTimeAsync(0)
    flushSync()
    expect(played).toEqual([first])
    expect(asked()).toHaveLength(4)
    await unmount(app)
  })

  it('nothing is asked for when reading aloud is off', async () => {
    settings.speak = false
    const app = open()
    expect(clip).not.toHaveBeenCalled()
    await unmount(app)
  })
})
