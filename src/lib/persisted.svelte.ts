/**
 * Deeply reactive state mirrored to localStorage.
 * Storage failures (private mode, blocked site data) fall back to defaults silently.
 */
export function persisted<T extends object>(key: string, defaults: T): T {
  let initial = defaults
  try {
    const raw = localStorage.getItem(key)
    if (raw) initial = mergeDefaults(defaults, JSON.parse(raw))
  } catch {
    /* ignore */
  }
  const state = $state(initial)
  $effect.root(() => {
    $effect(() => {
      const json = JSON.stringify(state)
      try {
        localStorage.setItem(key, json)
      } catch {
        /* ignore */
      }
    })
  })
  return state
}

/**
 * State that several tabs change. Change it only inside `update`, which starts from what is stored
 * now and stores the result right away, so one tab doesn't undo what another just did. `refresh` only takes over what is
 * stored now: every write can cross one from another tab, so none is made without need.
 */
export function sharedState<T extends object>(key: string, defaults: T): { state: T; update: (change: () => void) => void; refresh: () => void } {
  const state = $state(structuredClone(defaults))
  let known: string | null = null

  function read() {
    let raw: string | null
    let next: T
    try {
      raw = localStorage.getItem(key)
      if (raw === null || raw === known) return
      next = mergeDefaults(structuredClone(defaults), JSON.parse(raw))
    } catch {
      return
    }
    known = raw
    const mine = state as Record<string, unknown>
    for (const k of Object.keys(mine)) if (!(k in next)) delete mine[k]
    Object.assign(mine, next)
  }

  read()
  // Look at what is stored now, not at the event: by the time it arrives it may be outdated.
  if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key === key && read())
  return {
    state,
    refresh: read,
    update(change) {
      read()
      change()
      try {
        const json = JSON.stringify(state)
        localStorage.setItem(key, json)
        known = json
      } catch {
        /* ignore */
      }
    },
  }
}

/** Fill in keys missing from stored data (e.g. settings added in a newer version), recursively for plain objects. */
function mergeDefaults<T>(defaults: T, stored: unknown): T {
  if (!isPlainObject(defaults) || !isPlainObject(stored)) return (stored ?? defaults) as T
  const out: Record<string, unknown> = { ...defaults }
  for (const [k, v] of Object.entries(stored)) out[k] = k in out ? mergeDefaults(out[k], v) : v
  return out as T
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
