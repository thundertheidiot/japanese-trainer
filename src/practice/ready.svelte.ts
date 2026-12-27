/** What the open setup page would start, for the button above the list on phones. Null when there is nothing to start. */
export const ready = $state<{ start: (() => void) | null; disabled: boolean; what: string }>({ start: null, disabled: false, what: '' })
