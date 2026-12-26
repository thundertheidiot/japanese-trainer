/** What this browser keeps belongs to whoever is logged in. Each account's is put aside when another one logs in here. */

const CURRENT = 'trainer:account'
const ASIDE = 'trainer:of:'
const OWN = /^(japanese|kana-quiz):/

/** Makes the stored state that of `account`. True when it was somebody else's; the page then has to load anew. */
export function switchAccount(account: string): boolean {
  let before: string | null
  try {
    before = localStorage.getItem(CURRENT)
    if (before === account) return false
    localStorage.setItem(CURRENT, account)
    // From before there were accounts, or from using it without a login: it goes to whoever logs in first.
    if (before === null) return false
  } catch {
    // Nothing is kept here then.
    return false
  }
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)
  const mine = `${ASIDE}${account}:`
  for (const key of keys) if (OWN.test(key)) move(key, `${ASIDE}${before}:${key}`)
  for (const key of keys) if (key.startsWith(mine)) move(key, key.slice(mine.length))
  return true
}

function move(from: string, to: string): void {
  const value = localStorage.getItem(from)!
  // In this order, as there may not be room for both.
  localStorage.removeItem(from)
  localStorage.setItem(to, value)
}

/** Other tabs of this browser still show the account from before. */
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key === CURRENT && e.oldValue !== null && location.reload())
