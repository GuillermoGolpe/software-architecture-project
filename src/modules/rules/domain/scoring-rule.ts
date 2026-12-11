import { z } from 'zod'
import { INTEGER, text } from '../../../platform/schemas'

// The impacts and magnitudes of the letter, with the names that the
// evaluation uses (ADR-0006), so a classification matches a rule as it is.
export const IMPACTS = ['positive', 'negative'] as const
export const MAGNITUDES = ['minor', 'medium', 'high', 'epic'] as const

export type Impact = typeof IMPACTS[number]
export type Magnitude = typeof MAGNITUDES[number]

export interface Combination {
  category: string
  impact: Impact
  magnitude: Magnitude
}

// One combination with its value, like "Deportiva + Positivo + Épica = 1.000
// Aura" (F8, ADR-0010). In force from its creation until an Admin switches
// it off.
export interface ScoringRule extends Combination {
  id: string
  value: number
  inForce: boolean
}

export type NewScoringRule = Omit<ScoringRule, 'id' | 'inForce'>

export interface Category {
  id: string
  name: string
  // The AI reads it in the rubric (ADR-0006).
  description: string
}

export type NewCategory = Omit<Category, 'id'>

export const MAX_NAME_LENGTH = 50
export const MAX_DESCRIPTION_LENGTH = 300

// Multiplied by the highest multiplier of a Skill (MAX_MULTIPLIER in skills),
// an event still fits the INTEGER column of its result. The database checks
// it too (scoring_rules_value_cap).
export const MAX_RULE_VALUE = 1_000_000

// A gain is never negative and a loss is never positive; 0 fits both
// (ADR-0010).
export function hasValidSign (impact: Impact, value: number): boolean {
  return impact === 'positive' ? value >= 0 : value <= 0
}

const NEW_SCORING_RULE = z.object({
  category: text(MAX_NAME_LENGTH)
  , impact: z.enum(IMPACTS)
  , magnitude: z.enum(MAGNITUDES)
  , value: INTEGER.min(-MAX_RULE_VALUE).max(MAX_RULE_VALUE)
}).refine(({ impact, value }) => hasValidSign(impact, value))

const NEW_CATEGORY = z.object({
  name: text(MAX_NAME_LENGTH)
  , description: text(MAX_DESCRIPTION_LENGTH)
})

export function parseNewScoringRule (body: unknown): NewScoringRule | null {
  return NEW_SCORING_RULE.safeParse(body).data ?? null
}

export function parseNewCategory (body: unknown): NewCategory | null {
  return NEW_CATEGORY.safeParse(body).data ?? null
}

// A battle cannot have two rules for the same combination, or a roll would
// have two base values (ADR-0010).
export function hasRepeatedCombination (rules: Combination[]): boolean {
  const keys = rules.map(function toKey ({ category, impact, magnitude }) {
    return `${category}/${impact}/${magnitude}`
  })
  return new Set(keys).size !== keys.length
}
