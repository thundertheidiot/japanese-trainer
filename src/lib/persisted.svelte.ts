/**
 * Deeply reactive state mirrored to localStorage.
 * Storage failures (private mode, blocked site data) fall back to defaults silently.
 */
export function persisted<T extends object>(key: string, defaults: T): T {
  let initial = defaults
  try {
    const raw = localStorage.getItem(key)
    if (raw) initial = { ...defaults, ...JSON.parse(raw) }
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
