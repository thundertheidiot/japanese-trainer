export class AnkiCallError extends Error {}

export type AnkiCall = <T>(action: string, params?: Record<string, unknown>) => Promise<T>

export function ankiClient(url: string): AnkiCall {
  return async <T>(action: string, params: Record<string, unknown> = {}) => {
    let body: { result: T; error: string | null }
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: JSON.stringify({ action, version: 6, params }),
        signal: AbortSignal.timeout(120_000),
      })
      body = (await res.json()) as typeof body
    } catch {
      throw new AnkiCallError("The trainer's server can't reach Anki. Is it running?")
    }
    if (body.error) throw new AnkiCallError(body.error)
    return body.result
  }
}
