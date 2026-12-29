export type Section = 'general' | 'cards' | 'voices' | 'ai' | 'account'

/** The settings page, which lies over whatever was open. That stays as it is, so a review goes on with the same card. */
export const settingsPage = $state({
  section: null as Section | null,
  /** What it was opened from, for the way back. */
  from: '',
  /** Cards are being added, which leaving would cut off. */
  importing: false,
  /** Cards were changed: words are looked up once and used all over the app, so it has to load anew. */
  changed: false,
})

export function openSettings(section: Section, from: string): void {
  settingsPage.from = from
  settingsPage.changed = false
  settingsPage.section = section
}

/** Marks the page in the browser's history. */
export const MARK = 'settings'

/** What is still being saved. Each says where it went wrong, or null. */
const saves = new Set<Promise<Section | null>>()

/** `save` says whether it worked, and never throws. */
export function track(section: Section, save: Promise<boolean>): void {
  const mine = save.then((ok) => (ok ? null : section))
  saves.add(mine)
  void mine.finally(() => saves.delete(mine))
}

interface Editor {
  /** Saves what was typed last. Called before leaving, and again after a failure. */
  flush: () => void
  /** Forgets what couldn't be saved. */
  discard: () => void
}
const editors = new Set<Editor>()

/** Returns how to take it back. */
export function beforeLeaving(editor: Editor): () => void {
  editors.add(editor)
  return () => void editors.delete(editor)
}

/** Waits for all that is on its way, also what started meanwhile. Gives the first section where something couldn't be saved. */
async function settle(): Promise<Section | null> {
  let failed: Section | null = null
  while (saves.size) failed = (await Promise.all(saves)).find((s) => s) ?? failed
  return failed
}

export function saveAll(): Promise<Section | null> {
  for (const e of editors) e.flush()
  return settle()
}

/** What is on its way already can't be called back. */
export async function discardAll(): Promise<void> {
  for (const e of editors) e.discard()
  await settle()
}
