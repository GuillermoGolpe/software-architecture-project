import { z } from 'zod'
import { ID } from '../../../platform/schemas'
import {
  type Combination
  , IMPACTS
  , MAGNITUDES
  , type ScoringRule
} from '../../rules/index'
import type { Effect, SkillConditions } from '../../skills/index'

// Who classified the roll: the AI, or a Moderator in its place (F17).
export const EVALUATORS = ['ai', 'moderator'] as const

export type Evaluator = typeof EVALUATORS[number]

// What the notice "roll evaluated" says (ADR-0005, ADR-0006).
export interface EvaluatedRoll extends Combination {
  rollId: string
  battleId: string
  farmerId: string
  evaluatedBy: Evaluator
  // The evaluation of the AI or the decision of the Moderator, which never
  // repeats: a repeated notice brings the same one (ADR-0013).
  sourceId: string
  moderatorId: string | null
}

// The Skill as it was when applied, so editing it later does not change how
// an old event is explained (F13, F19, ADR-0011).
export interface AppliedSkill {
  skillId: string
  name: string
  effect: Effect
  effectValue: number | null
  conditions: SkillConditions
}

// The Aura Event: why the score moved, kept as history (F9, R5).
export interface AuraEvent extends EvaluatedRoll {
  id: string
  // Its place among the score changes of the battle (ADR-0014).
  sequence: number
  // The rules version of the battle (ADR-0010) and the one that matched.
  battleRuleIds: string[]
  appliedRuleId: string | null
  baseValue: number
  // The base value with the effect of the Skill, when one applied.
  result: number
  appliedSkill: AppliedSkill | null
  scoreBefore: number
  scoreAfter: number
  createdAt: Date
  // Set only when stage 8 reprocesses the roll with Second Chance.
  invalidatedAt: Date | null
}

export type NewAuraEvent = Omit<AuraEvent
  , 'id' | 'createdAt' | 'invalidatedAt'>

export interface BattleScore {
  farmerId: string
  score: number
}

// The global score of a Farmer: the sum of its battles (ADR-0013).
export interface FarmerScore {
  farmerId: string
  score: number
}

// The rule of the battle for the combination of the roll, or none: then the
// base value is 0 and the event is generated anyway (ADR-0010).
export function findMatchingRule (
  rules: ScoringRule[]
  , roll: Combination
): ScoringRule | null {
  return rules.find(function matches (rule) {
    return rule.category === roll.category && rule.impact === roll.impact
      && rule.magnitude === roll.magnitude
  }) ?? null
}

export function baseValueOf (
  rules: ScoringRule[]
  , roll: Combination
): number {
  return findMatchingRule(rules, roll)?.value ?? 0
}

// What the event of a roll is made of besides the roll itself.
export interface EventParts {
  rules: ScoringRule[]
  // The score of the Farmer in the battle before the event.
  scoreBefore: number
  sequence: number
  result: number
  appliedSkill: AppliedSkill | null
}

// The event of a roll: the result, with the Skill already applied, moves the
// score (F9, F10).
export function buildEvent (
  roll: EvaluatedRoll
  , parts: EventParts
): NewAuraEvent {
  const { rules, scoreBefore, sequence, result, appliedSkill } = parts
  const rule = findMatchingRule(rules, roll)
  return {
    ...roll
    , sequence
    , battleRuleIds: rules.map(({ id }) => id)
    , appliedRuleId: rule?.id ?? null
    , baseValue: baseValueOf(rules, roll)
    , result
    , appliedSkill
    , scoreBefore
    , scoreAfter: scoreBefore + result
  }
}

const ROLL_FIELDS = {
  rollId: ID
  , battleId: ID
  , farmerId: ID
  , category: z.string().min(1)
  , impact: z.enum(IMPACTS)
  , magnitude: z.enum(MAGNITUDES)
}

// The source is the evaluation of the AI, or the decision of the Moderator
// with who made it.
const EVALUATED_ROLL = z.union([
  z.object({ ...ROLL_FIELDS, evaluatedBy: z.literal('ai'), evaluationId: ID })
    .transform(({ evaluationId, ...roll }) => ({ ...roll
      , sourceId: evaluationId, moderatorId: null }))
  , z.object({ ...ROLL_FIELDS, evaluatedBy: z.literal('moderator')
    , decisionId: ID, moderatorId: ID })
    .transform(({ decisionId, ...roll }) => ({ ...roll
      , sourceId: decisionId }))
])

// The payload of the notice, checked: a notice that does not say all this
// is a bug of its publisher.
export function parseEvaluatedRoll (payload: unknown): EvaluatedRoll | null {
  return EVALUATED_ROLL.safeParse(payload).data ?? null
}
