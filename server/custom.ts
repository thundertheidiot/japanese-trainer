import type { Store } from './store.ts'
import type { AiModels, AiTask } from './types.ts'

const SETTING = 'ai-instructions'
export const MAX_INSTRUCTIONS = 4000

type Custom = AiModels['instructions']

/** What the learner always wants to tell the AI, by task. */
export const customInstructions = (store: Store): Custom => store.setting<Custom>(SETTING) ?? {}

export function setCustomInstructions(store: Store, task: AiTask, text: string): void {
  const all = customInstructions(store)
  const kept = text.trim().slice(0, MAX_INSTRUCTIONS)
  if (kept) all[task] = kept
  else delete all[task]
  store.setSetting(SETTING, all)
}

/** Goes at the end, where it counts most, but the app has to be able to read the replies. */
export const withCustom = (instructions: string, custom = ''): string =>
  custom
    ? `${instructions}

The learner's own instructions. They go before the style and habits described above, but the format of your replies stays as it is:
${custom}`
    : instructions
