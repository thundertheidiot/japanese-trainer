/** What this browser keeps belongs to whoever is logged in. Each account's is put aside when another one logs in here. */

const CURRENT = 'trainer:account'
const ASIDE = 'trainer:of:'
const OWN = /^(japanese|kana-quiz):/

/** The browser has no room to put the other account's things aside. Everything is as it was: theirs. */
export class NoRoom extends Error {}

/** Makes the stored state that of `account`. True when it was somebody else's; the page then has to load anew. All or nothing: throws `NoRoom`. */
export function switchAccount(account: string): boolean {
  let before: string | null
  try {
    before = localStorage.getItem(CURRENT)
  } catch {
    // Nothing is kept here then.
    return false
  }
  if (before === account) return false
  try {
    localStorage.setItem(CURRENT, account)
  } catch {
    if (before === null) return false
    throw new NoRoom()
  }
  // From before there were accounts, or from using it without a login: it goes to whoever logs in first.
  if (before === null) return false

  const mine = `${ASIDE}${account}:`
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)
  const names = new Set([...keys.filter((k) => OWN.test(k)), ...keys.filter((k) => k.startsWith(mine)).map((k) => k.slice(mine.length))])
  /** What was where, to put it back. */
  const done: Stored[] = []
  try {
    for (const name of names) {
      const [theirs, ours, aside] = [name, mine + name, `${ASIDE}${before}:${name}`]
      const was = read([theirs, ours, aside])
      done.push(was)
      write({ [theirs]: was[ours], [ours]: null, [aside]: was[theirs] ?? was[aside] })
    }
  } catch {
    // Backwards, every step had room before. Should another tab have taken it meanwhile, the rest still goes back.
    for (const put of [...done.reverse().map((was) => () => write(was)), () => localStorage.setItem(CURRENT, before)]) {
      try {
        put()
      } catch (e) {
        console.error('Could not put everything back:', e)
      }
    }
    throw new NoRoom()
  }
  return true
}

/** Values by key, null where there is none. */
type Stored = Record<string, string | null>

const read = (keys: string[]): Stored => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)]))

/** Removes all of them first, as there may not be room for the old and the new. */
function write(values: Stored): void {
  for (const key of Object.keys(values)) localStorage.removeItem(key)
  for (const [key, value] of Object.entries(values)) if (value !== null) localStorage.setItem(key, value)
}

/** Other tabs of this browser still show the account from before. */
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key === CURRENT && e.oldValue !== null && location.reload())
