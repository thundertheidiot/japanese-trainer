import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_VOICES } from '../../server/voice-cast'

const { api, server } = vi.hoisted(() => ({
  api: { state: vi.fn(), speak: vi.fn(), hurry: vi.fn(), ahead: vi.fn() },
  server: { voice: true, loginNeeded: false },
}))
vi.mock('../lib/server.svelte', () => ({ server, serverReady: Promise.resolve(), voiceApi: api, ServerError: class extends Error {} }))
const { clip, makeAhead } = await import('./voice.svelte')

let finish: (b: Blob) => void
beforeEach(() => {
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} })
  api.state.mockResolvedValue({ voices: [], cast: [], settings: structuredClone(DEFAULT_VOICES) })
  api.speak.mockReset().mockImplementation(() => new Promise((r) => (finish = r)))
  api.hurry.mockReset().mockResolvedValue({ ok: true })
  api.ahead.mockReset().mockResolvedValue({ ok: true })
})

it('hurries what was asked for in advance, once somebody waits for it', async () => {
  const parts = [{ text: '犬', ruby: 'いぬ' }]
  const early = clip(parts, {}, { ahead: true })
  await vi.waitFor(() => expect(api.speak).toHaveBeenCalledOnce())
  expect(api.speak.mock.calls[0][0]).toMatchObject({ parts, ahead: true })
  expect(api.hurry).not.toHaveBeenCalled()
  const wanted = clip(parts)
  await vi.waitFor(() => expect(api.hurry).toHaveBeenCalledOnce())
  finish(new Blob())
  expect(await Promise.all([early, wanted])).toEqual(['blob:x', 'blob:x'])
  // It's here now, so there is nothing left to hurry or ask for.
  await clip(parts, {}, { ahead: true })
  await clip(parts)
  expect([api.speak.mock.calls.length, api.hurry.mock.calls.length]).toEqual([1, 1])
})

it('asks right away for what nobody prepared', async () => {
  const wanted = clip([{ text: '猫' }])
  await vi.waitFor(() => expect(api.speak).toHaveBeenCalledOnce())
  expect(api.speak.mock.calls[0][0].ahead).toBe(false)
  finish(new Blob())
  await wanted
  expect(api.hurry).not.toHaveBeenCalled()
})

it('sends no more at once than the server takes, and nothing when there is nothing', async () => {
  await makeAhead([])
  expect(api.ahead).not.toHaveBeenCalled()
  await makeAhead(Array.from({ length: 150 }, () => [{ text: '犬' }]))
  expect(api.ahead.mock.calls[0][0]).toHaveLength(100)
})
