import { z } from 'zod'
import type {
  ExternalServiceClient
} from '../../../../platform/external-service'
import {
  postJson
  , serviceFailure
} from '../../../../platform/http-client'
import type { AiEvaluator, AiRequest } from '../../application/ports'
import { answerSchema } from '../../domain/ai-evaluation'
import {
  rollPrompt
  , rubricExamples
  , rubricPrompt
} from '../../domain/rubric'
import { toAiAnswer } from './ai-answer'

export interface OllamaOptions {
  url: string
  model: string
}

// With temperature 0 and a fixed seed, the same roll gets the same answer
// (R9, ADR-0006).
const SEED = 42
const HTTP_NOT_FOUND = 404

// The local AI that evaluates the rolls (ADR-0006), through its chat API.
export function createOllamaEvaluator (
  options: OllamaOptions
  , client: ExternalServiceClient
): AiEvaluator {
  return {
    evaluate: function evaluate (request) {
      return client.call('evaluateRoll', async function postChat (signal) {
        const response = await postJson(`${options.url}/api/chat`
          , chatRequest(options.model, request), signal)
        if (response.status === HTTP_NOT_FOUND
          && !await hasModel(options, signal)) {
          // Unread, the body would keep the connection busy.
          await response.body?.cancel()
          throw missingModelError(options.model)
        }
        return await toAiAnswer(response, readContent)
      })
    }
  }
}

// The rubric and its examples go first, the same in every request, so Ollama
// reuses them. The roll goes last (ADR-0006).
function chatRequest (model: string, request: AiRequest): object {
  const roll = rollPrompt(request.roll)
  const content = request.previousError === null
    ? roll
    : `${roll}\n\nYour previous answer for this roll was invalid: `
      + `${request.previousError}. Answer again following the rubric.`
  return {
    model
    , stream: false
    , format: answerSchema(request.categories)
    , options: { temperature: 0, seed: SEED }
    , messages: [
      { role: 'system', content: rubricPrompt(request.categories) }
      , ...rubricExamples(request.categories).flatMap((example) => [
        { role: 'user', content: rollPrompt(example.roll) }
        , { role: 'assistant', content: JSON.stringify(example.answer) }
      ])
      , { role: 'user', content }
    ]
  }
}

// Ollama returns the answer as JSON text inside the message. Text that is not
// JSON is returned as it came, and the check of the answer rejects it.
const CHAT_ANSWER = z.object({ message: z.object({ content: z.string() }) })

function readContent (body: unknown): unknown {
  const content = CHAT_ANSWER.safeParse(body).data?.message.content
  if (content === undefined) {
    return null
  }
  try {
    return JSON.parse(content)
  } catch {
    return content
  }
}

export type OllamaModelCheck = 'ready' | 'missing'

// The worker checks the model before taking rolls, so a missing model shows
// up as soon as it starts (feature stage-4-ai-evaluation, D10). It throws,
// like any call, when Ollama is down.
export async function checkOllamaModel (
  options: OllamaOptions
  , client: ExternalServiceClient
): Promise<OllamaModelCheck> {
  return await client.call('checkModel', async function getTags (signal) {
    return await hasModel(options, signal) ? 'ready' : 'missing'
  })
}

// Also used when the model goes missing with the worker running: then it is a
// fall of the AI, so the roll waits in the queue and never reaches a moderator
// (feature stage-4-model-check).
export function missingModelError (model: string): Error {
  return new Error(`Ollama does not have the model ${model}: `
    + `docker compose exec ollama ollama pull ${model}`)
}

async function hasModel (
  options: OllamaOptions
  , signal: AbortSignal
): Promise<boolean> {
  const response = await fetch(`${options.url}/api/tags`, { signal })
  if (!response.ok) {
    throw serviceFailure('ai', response)
  }
  return isListed(await response.json(), options.model)
}

// A model pulled without a tag is listed as "latest".
const TAGS = z.object({ models: z.array(z.object({ name: z.string() })) })

function isListed (body: unknown, model: string): boolean {
  const names = [model, `${model}:latest`]
  return TAGS.safeParse(body).data?.models
    .some((listed) => names.includes(listed.name)) ?? false
}
