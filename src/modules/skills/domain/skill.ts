import { z } from 'zod'
import { DATE, INTEGER, text } from '../../../platform/schemas'
import {
  type Combination
  , type Impact
  , IMPACTS
  , type Magnitude
  , MAGNITUDES
} from '../../rules/index'

// The closed catalog of effects (ADR-0011), from the letter's examples:
// MULTIPLY doubles a positive event (Double Aura), SHIELD reduces a negative
// one by a percentage (Aura Shield), CAP limits a loss (Anti-Cringe) and
// SECOND_CHANCE reprocesses a roll (ADR-0016).
export const EFFECTS = ['MULTIPLY', 'SHIELD', 'CAP', 'SECOND_CHANCE'] as const

export type Effect = typeof EFFECTS[number]

// The impact each effect works on, so a condition cannot contradict it.
const EFFECT_IMPACTS: Record<Effect, Impact | null> = {
  MULTIPLY: 'positive'
  , SHIELD: 'negative'
  , CAP: 'negative'
  , SECOND_CHANCE: null
}

// Each condition is optional: null means any.
export interface SkillConditions {
  category: string | null
  impact: Impact | null
  magnitude: Magnitude | null
}

// What the Admin can change after creating a Skill (F13).
export interface SkillDefinition {
  name: string
  description: string
  price: number
  // In the store and usable only in this period (ADR-0011).
  validFrom: Date
  validUntil: Date | null
  effect: Effect
  effectValue: number | null
  conditions: SkillConditions
}

export interface Skill extends SkillDefinition {
  id: string
  // Fixed at creation (ADR-0011).
  consumable: boolean
  enabled: boolean
}

export interface NewSkill extends SkillDefinition {
  consumable: boolean
}

export type SkillChanges = Partial<SkillDefinition>

export const MAX_NAME_LENGTH = 50
export const MAX_DESCRIPTION_LENGTH = 300

// Multiplied by the highest value of a rule (MAX_RULE_VALUE in rules), an
// event still fits the INTEGER column of its result: 1.000.000 x 2.000 <
// 2^31. The database checks it too (skills_multiplier_cap).
export const MAX_MULTIPLIER = 2_000

const NO_CONDITIONS: SkillConditions = {
  category: null
  , impact: null
  , magnitude: null
}

// Absent and null both mean "any".
const CONDITIONS = z.object({
  category: text(MAX_NAME_LENGTH).nullish().transform((value) => value ?? null)
  , impact: z.enum(IMPACTS).nullish().transform((value) => value ?? null)
  , magnitude: z.enum(MAGNITUDES).nullish()
    .transform((value) => value ?? null)
})

// Each field valid on its own; isValidDefinition checks them together.
const DEFINITION = z.object({
  name: text(MAX_NAME_LENGTH)
  , description: text(MAX_DESCRIPTION_LENGTH)
  , price: INTEGER
  , validFrom: DATE
  , validUntil: DATE.nullable()
  , effect: z.enum(EFFECTS)
  , effectValue: INTEGER.nullable()
  , conditions: CONDITIONS.nullable()
    .transform((conditions) => conditions ?? { ...NO_CONDITIONS })
})

const NEW_SKILL = DEFINITION.extend({
  validUntil: DEFINITION.shape.validUntil.default(null)
  , effectValue: DEFINITION.shape.effectValue.default(null)
  , conditions: DEFINITION.shape.conditions
    .default(() => ({ ...NO_CONDITIONS }))
  , consumable: z.boolean()
})

// The rules a whole definition has to follow, also after a change.
export function isValidDefinition (definition: SkillDefinition): boolean {
  const { price, validFrom, validUntil, effect, effectValue } = definition
  const impact = EFFECT_IMPACTS[effect]
  return price >= 0
    && (validUntil === null || validUntil > validFrom)
    && hasValidValue(effect, effectValue)
    && (definition.conditions.impact === null || impact === null
      || definition.conditions.impact === impact)
}

function hasValidValue (effect: Effect, value: number | null): boolean {
  if (effect === 'SECOND_CHANCE') {
    return value === null
  }
  if (value === null) {
    return false
  }
  if (effect === 'MULTIPLY') {
    return value >= 2 && value <= MAX_MULTIPLIER
  }
  return effect === 'SHIELD' ? value >= 1 && value <= 100 : value >= 0
}

export function parseNewSkill (body: unknown): NewSkill | null {
  const skill = NEW_SKILL.safeParse(body).data
  return skill !== undefined && isValidDefinition(skill) ? skill : null
}

// The fields a request sends, each one valid on its own. consumable is not
// one of them: it is fixed at creation.
export function parseSkillChanges (body: unknown): SkillChanges | null {
  return DEFINITION.partial().safeParse(body).data ?? null
}

// The part of a Skill that the Admin can change.
export function definitionOf (skill: Skill): SkillDefinition {
  return {
    name: skill.name
    , description: skill.description
    , price: skill.price
    , validFrom: skill.validFrom
    , validUntil: skill.validUntil
    , effect: skill.effect
    , effectValue: skill.effectValue
    , conditions: skill.conditions
  }
}

// A Skill that reprocesses a roll instead of changing its event. Its effect
// is fixed: no Skill becomes one or stops being one (ADR-0016, point 4).
export function isSecondChance (
  skill: Pick<SkillDefinition, 'effect'>
): boolean {
  return skill.effect === 'SECOND_CHANCE'
}

// On sale and usable: enabled and within its period (ADR-0011).
export function isOnSale (skill: Skill, now: Date): boolean {
  return skill.enabled && isInPeriod(skill, now)
}

function isInPeriod (skill: Skill, now: Date): boolean {
  return skill.validFrom <= now
    && (skill.validUntil === null || now < skill.validUntil)
}

// Whether an armed Skill applies to the classified roll: within its period,
// with the impact of its effect and every condition met (a condition on the
// impact can only repeat that one). Being enabled is
// not checked again, since the unit was already armed (ADR-0011, points 5
// and 8). It is spent even if the result does not change (D3 of
// features/stage-8-apply-skill.md).
export function appliesTo (
  skill: Skill
  , roll: Combination
  , now: Date
): boolean {
  const { category, magnitude } = skill.conditions
  return isInPeriod(skill, now)
    && EFFECT_IMPACTS[skill.effect] === roll.impact
    && (category === null || category === roll.category)
    && (magnitude === null || magnitude === roll.magnitude)
}

// The Skill as it was when applied, which the event keeps so editing it
// later does not change how the event is explained (F13, ADR-0011).
export interface SkillSnapshot {
  skillId: string
  name: string
  effect: Effect
  effectValue: number | null
  conditions: SkillConditions
}

export function snapshotOf (skill: Skill): SkillSnapshot {
  return {
    skillId: skill.id
    , name: skill.name
    , effect: skill.effect
    , effectValue: skill.effectValue
    , conditions: skill.conditions
  }
}

// The value of the event once the effect of the Skill applies to its base
// value (D2 of features/stage-8-apply-skill.md). Losses are negative and
// scores are integers. Subtracting from 0 avoids returning -0.
export function applyEffect (skill: Skill, baseValue: number): number {
  const value = skill.effectValue ?? 0
  switch (skill.effect) {
    case 'MULTIPLY':
      return baseValue * value
    case 'SHIELD':
      // The loss left, rounded to the nearest integer, .5 up.
      return 0 - Math.round(-baseValue * (100 - value) / 100)
    case 'CAP':
      return Math.max(baseValue, 0 - value)
    case 'SECOND_CHANCE':
      throw new Error('Second Chance is never applied as an armed Skill')
  }
}
