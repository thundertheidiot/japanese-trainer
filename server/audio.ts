import type { AnkiCall } from './anki.ts'
import { mediaIn } from './review.ts'

/**
 * A file one note's fields refer to, or null. `name` comes from the browser, so it only counts when the
 * note itself mentions it. Notes from shared decks may name anything, so paths are refused even then.
 */
export async function noteFile(anki: AnkiCall, noteId: number, name: string): Promise<Buffer | null> {
  if (!Number.isSafeInteger(noteId) || noteId <= 0 || !name || /[/\\\0]/.test(name)) return null
  // Anki describes a note it doesn't have as {}.
  const [note] = await anki<{ noteId?: number; fields?: Record<string, { value: string }> }[]>('notesInfo', { notes: [noteId] })
  if (note?.noteId !== noteId) return null
  if (!Object.values(note.fields ?? {}).some((f) => mediaIn(f.value).includes(name))) return null
  const data = await anki<string | false>('retrieveMediaFile', { filename: name })
  return data ? Buffer.from(data, 'base64') : null
}
