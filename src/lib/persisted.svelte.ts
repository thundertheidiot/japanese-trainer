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

/** Fill in keys missing from stored data (e.g. settings added in a newer version), recursively for plain objects. */
function mergeDefaults<T>(defaults: T, stored: unknown): T {
  if (!isPlainObject(defaults) || !isPlainObject(stored)) return (stored ?? defaults) as T
  const out: Record<string, unknown> = { ...defaults }
  for (const [k, v] of Object.entries(stored)) out[k] = k in out ? mergeDefaults(out[k], v) : v
  return out as T
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
