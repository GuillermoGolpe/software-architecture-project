import type {
  ExternalServiceClient
} from '../../../../platform/external-service'
import { postJson } from '../../../../platform/http-client'
import type { AiEvaluator } from '../../application/ports'
import { rollPrompt } from '../../domain/rubric'
import { toAiAnswer } from './ai-answer'

// The AI simulator (ADR-0006), to show success, rejection, delay, downtime and
// low confidence. It needs no rubric: it answers from a hash of the text.
export function createSimulatorEvaluator (
  url: string
  , client: ExternalServiceClient
): AiEvaluator {
  return {
    evaluate: function evaluate (request) {
      return client.call('evaluateRoll', async function post (signal) {
        const response = await postJson(`${url}/evaluations`, {
          text: rollPrompt(request.roll)
          , categories: request.categories
        }, signal)
        return await toAiAnswer(response, (body) => body)
      })
    }
  }
}
