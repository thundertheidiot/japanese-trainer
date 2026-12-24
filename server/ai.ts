export interface AiOptions {
  /** Root of an API with /responses that keeps conversations, such as albedo's proxy: http://127.0.0.1:4318/v1. */
  baseUrl: string
  model: string
  apiKey?: string
}

export class AiError extends Error {}
/** The conversation to go on with is gone, so it has to be started again. */
export class AiForgotten extends AiError {}

export interface AiReply {
  /** Names the conversation up to here, to go on from. */
  id: string
  json: Record<string, unknown>
  /** Tokens in the conversation up to here, or 0 when the service doesn't say. */
  tokens: number
  /** How many of them the provider still had cached for this reply. */
  cached: number
}

/** Far more than any answer asked for here. */
const MAX_REPLY = 1024 * 1024

async function readText(res: Response): Promise<string> {
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for await (const c of res.body ?? []) {
      size += c.length
      if (size > MAX_REPLY) break
      chunks.push(c)
    }
  } catch (e) {
    throw new AiError(`The AI service broke off its answer: ${e instanceof Error ? e.message : e}`)
  }
  if (size > MAX_REPLY) throw new AiError('The AI service sent far too long an answer.')
  return Buffer.concat(chunks).toString()
}

async function call(ai: AiOptions, path: string, timeout: number, body?: object): Promise<{ res: Response; body: string }> {
  try {
    const res = await fetch(`${ai.baseUrl.replace(/\/+$/, '')}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(ai.apiKey && { authorization: `Bearer ${ai.apiKey}` }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    })
    return { res, body: await readText(res) }
  } catch (e) {
    if (e instanceof AiError) throw e
    throw new AiError(`Can't reach the AI service: ${e instanceof Error ? e.message : e}`)
  }
}

interface ResponseObject {
  id: string
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } | null } | null
  output: { type: string; content?: { type: string; text?: string }[] }[]
}

/**
 * Says something and gets a JSON object back. With `previous`, the id of an earlier reply, it goes on from
 * there: the service still has everything said before, and the provider has it cached. `instructions` have
 * to stay the same all through a conversation for that.
 */
export async function ask(ai: AiOptions, instructions: string, input: string, previous?: string | null): Promise<AiReply> {
  const { res, body } = await call(ai, '/responses', 120_000, {
    model: ai.model, instructions, input, store: true, ...(previous && { previous_response_id: previous }),
  })
  if (!res.ok) {
    if (previous && body.includes('previous_response_not_found')) throw new AiForgotten('The AI service no longer has this conversation.')
    throw new AiError(`The AI service answered ${res.status}: ${body.slice(0, 300)}`)
  }
  try {
    const reply = JSON.parse(body) as ResponseObject
    const said = reply.output.flatMap((o) => (o.type === 'message' ? (o.content ?? []) : [])).map((c) => (c.type === 'output_text' ? (c.text ?? '') : ''))
    const { usage } = reply
    return {
      id: reply.id, json: parseReply(said.join('')),
      tokens: (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0), cached: usage?.input_tokens_details?.cached_tokens ?? 0,
    }
  } catch {
    throw new AiError("The AI's reply wasn't in the expected format. Try again.")
  }
}

/** Names of the models the service offers. */
export async function listModels(ai: AiOptions): Promise<string[]> {
  const { res, body } = await call(ai, '/models', 15_000)
  if (!res.ok) throw new AiError(`The AI service answered ${res.status}: ${body.slice(0, 300)}`)
  try {
    return (JSON.parse(body) as { data: { id: string }[] }).data.map((m) => String(m.id))
  } catch {
    throw new AiError("The AI service didn't say which models it has.")
  }
}

/** The JSON object in a reply, which models like to wrap in prose or a code fence. */
export function parseReply(text: string): Record<string, unknown> {
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
}
