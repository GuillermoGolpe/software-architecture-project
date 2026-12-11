import {
  isClientError
  , serviceFailure
} from '../../../../platform/http-client'
import type { AiAnswer } from '../../application/ports'

// The same reading for every AI provider: a success carries the answer, a 4xx
// is a refusal that is not retried, and anything else is a failure of the AI
// that the component of ADR-0003 retries.
export async function toAiAnswer (
  response: Response
  , readAnswer: (body: unknown) => unknown
): Promise<AiAnswer> {
  if (response.ok) {
    return { status: 'answered', answer: readAnswer(await readJson(response)) }
  }
  if (isClientError(response)) {
    return {
      status: 'refused'
      , reason: `The AI refused the request with ${response.status}`
    }
  }
  throw serviceFailure('ai', response)
}

// The AI did answer, so a body that is not JSON is an invalid answer, not a
// failure to retry (ADR-0006): the check of the answer rejects null.
async function readJson (response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}
