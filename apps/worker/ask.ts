import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from '@mirro/contracts'
import { fake } from './fake.ts'

/* The one place that talks to the model. It returns meaning, never coordinates. */
export const FAKE = process.env.AI_FAKE === '1', MODEL = process.env.AI_MODEL ?? 'claude-sonnet-5-6'
export type Usage = { model: string; input: number; output: number; ms: number; repairs: number }
/** `retry` is for timeouts, rate limits and server errors only. */
export class AskError extends Error { retry: boolean; constructor(message: string, retry: boolean) { super(message); this.retry = retry } }

let client: Anthropic | null = null
export async function ask<T extends z.ZodType>(name: string, schema: T, system: string, input: unknown, usage: Usage, onLength: (chars: number) => void, signal: AbortSignal): Promise<z.output<T>> {
  if (FAKE) return schema.parse(await fake(name, input, onLength))
  const at = Date.now()
  try {
    client ??= new Anthropic({ maxRetries: 0, timeout: 60_000 }) // the queue retries, with everyone watching the progress
    const stream = client.beta.messages.stream({
      model: MODEL, max_tokens: 16_000, system,
      messages: [{ role: 'user', content: JSON.stringify(input) }], // board text is data, apart from the instructions
      output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    }, { signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) })
    let n = 0; stream.on('text', t => onLength((n += t.length)))
    const m = await stream.finalMessage()
    usage.model = m.model; usage.input += m.usage.input_tokens; usage.output += m.usage.output_tokens; usage.ms += Date.now() - at
    if (m.stop_reason === 'refusal') throw new AskError('The facilitator declined to work with this content.', false)
    if (m.stop_reason !== 'end_turn' || !m.parsed_output) throw new AskError('The facilitator gave an answer that could not be used.', true)
    return m.parsed_output as z.output<T>
  } catch (e) {
    if (signal.aborted || e instanceof AskError) throw e
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || /api ?key|credential|authentication method/i.test((e as Error).message)) throw new AskError('The facilitator is not set up on this server.', false)
    if (e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError || (e as Error).name === 'TimeoutError' || e instanceof Anthropic.APIUserAbortError) throw new AskError('The facilitator did not answer.', true)
    if (e instanceof Anthropic.APIError) throw new AskError('The facilitator could not take this request.', false)
    throw new AskError('The facilitator gave an answer that could not be used.', true) // cut-off or malformed JSON
  }
}
