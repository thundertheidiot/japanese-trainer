import type { StudyEvent } from '../../server/types'
import { outbox } from '../lib/outbox.svelte'
import { mixupAnswers, server, syncHistory } from '../lib/server.svelte'

/** Wrong answers and duels of the last months. Without a server, or when it can't be reached, this browser still has its own. */
export async function wrongAnswers(): Promise<{ answers: StudyEvent[]; error: string }> {
  await syncHistory()
  let sent: StudyEvent[] = []
  let error = ''
  try {
    if (server.online) sent = await mixupAnswers()
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  const have = new Set(sent.map((e) => e.uid))
  return { answers: [...sent, ...$state.snapshot(outbox.events).filter((e) => !have.has(e.uid))], error }
}
