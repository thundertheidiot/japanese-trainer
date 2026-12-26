export class AnkiCallError extends Error {}

/** Asks about somebody's cards, in AnkiConnect's terms. */
export type AnkiCall = <T>(action: string, params?: Record<string, unknown>) => Promise<T>
