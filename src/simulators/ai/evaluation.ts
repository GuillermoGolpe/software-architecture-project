import { createHash } from 'node:crypto'
import { z } from 'zod'

// The answer of the AI (ADR-0006). The Ollama adapter returns the same
// fields, so the backend reads both the same way.
export const IMPACTS = ['positive', 'negative'] as const
export const MAGNITUDES = ['minor', 'medium', 'high', 'epic'] as const

export interface Category {
  name: string
  description: string
}

export interface EvaluationRequest {
  text: string
  categories: Category[]
}

export interface Evaluation {
  category: string
  impact: typeof IMPACTS[number]
  magnitude: typeof MAGNITUDES[number]
  confidence: number
  suggestedScore: number
  isConcreteAction: boolean
}

const SCORE_BY_MAGNITUDE: Record<Evaluation['magnitude'], number> = {
  minor: 10
  , medium: 25
  , high: 50
  , epic: 100
}

// A hash of the text picks the answer, so the same roll always gets the same
// evaluation, as R9 asks of the real AI, and different rolls get different
// ones.
export function evaluate (
  request: EvaluationRequest
  , confidence: number
): Evaluation {
  const digest = createHash('sha256').update(request.text).digest()
  const category = pick(request.categories, digest.readUInt8(0))
  const impact = pick(IMPACTS, digest.readUInt8(1))
  const magnitude = pick(MAGNITUDES, digest.readUInt8(2))
  const sign = impact === 'positive' ? 1 : -1
  return {
    category: category.name
    , impact
    , magnitude
    , confidence
    , suggestedScore: sign * SCORE_BY_MAGNITUDE[magnitude]
    , isConcreteAction: true
  }
}

function pick<Item> (items: readonly Item[], byte: number): Item {
  return items[byte % items.length]
}

// The text is hashed as it comes, so it is not trimmed.
const EVALUATION_REQUEST = z.object({
  text: z.string().refine((text) => text.trim() !== '')
  , categories: z.array(z.object({
    name: z.string().min(1)
    , description: z.string()
  })).min(1)
})

export function parseEvaluationRequest (
  body: unknown
): EvaluationRequest | null {
  return EVALUATION_REQUEST.safeParse(body).data ?? null
}
