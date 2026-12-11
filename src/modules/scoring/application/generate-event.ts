import type { Logger } from '../../../platform/logger'
import {
  baseValueOf
  , buildEvent
  , parseEvaluatedRoll
} from '../domain/aura-event'
import type { DetectAuraMoments } from '../domain/aura-moment'
import { changeOfEvent } from '../domain/score-change'
import { applyChange, lockBattle } from './battle-change'
import type {
  ApplySkill
  , EventStore
  , RulesOfBattle
  , ScoringMeasures
} from './ports'

export interface EvaluatedRollNotice {
  noticeId: string
  payload: unknown
}

export type GenerateEvent = (notice: EvaluatedRollNotice) => Promise<void>

export interface GenerateEventOptions {
  store: EventStore
  rulesOf: RulesOfBattle
  // From skills (F16, ADR-0011).
  applySkill: ApplySkill
  measures: ScoringMeasures
  logger: Logger
  // From the domain (F11, ADR-0014).
  detectAuraMoments: DetectAuraMoments
}

// Turns a classified roll into its Aura Event, its score and its Aura
// Moments, all in one transaction with the closing of the notice (F9, F10,
// F11, ADR-0013, ADR-0014). The roll is processed whatever the state of its
// battle or Farmer now: it was accepted.
export function createGenerateEvent (
  options: GenerateEventOptions
): GenerateEvent {
  const { store, rulesOf, applySkill, measures, logger, detectAuraMoments }
    = options

  return async function generateEvent ({ noticeId, payload }) {
    const roll = parseEvaluatedRoll(payload)
    // Only a bug of its publisher makes such a notice, and retrying it never
    // fixes it, so it is closed with one error, as the evaluation does with
    // a roll notice without a valid rollId (ADR-0005).
    if (roll === null) {
      await store.runInTransaction(async function close (transaction) {
        await store.closeNotice(noticeId, transaction)
      })
      logger.error({ noticeId }, 'Evaluated roll notice not valid, closed')
      return
    }
    const startedAt = Date.now()
    const { event, waited } = await store.runInTransaction(
      async function process (transaction) {
        // The Skill is locked after the battle and the score, and before
        // the global (ADR-0014, point 3).
        const locked = await lockBattle(store, rulesOf, roll.battleId
          , roll.farmerId, transaction)
        const { lastSequence, scoreBefore, rules } = locked
        // A repeated notice finds the Skill already settled and changes
        // nothing; its event is not inserted either (R4).
        const skill = await applySkill({ ...roll
          , baseValue: baseValueOf(rules, roll) }, transaction)
        const created = await store.insertEvent(buildEvent(roll, { rules
          , scoreBefore, sequence: lastSequence + 1, ...skill }), transaction)
        // A repeated notice takes no sequence, so the order has no gaps.
        if (created !== null) {
          await applyChange(store, detectAuraMoments, changeOfEvent(created)
            , locked, transaction)
        }
        const waited = await store.closeNotice(noticeId, transaction)
        return { event: created, waited }
      })
    // Measured and logged only after the commit: a transaction that rolls
    // back and is retried would otherwise count its event twice (R7).
    const fields = { rollId: roll.rollId, battleId: roll.battleId
      , farmerId: roll.farmerId }
    if (event === null) {
      measures.processed('repeated', false)
      logger.info(fields, 'Repeated evaluated roll: no new event')
    } else {
      measures.processed('created', event.appliedRuleId !== null)
      logger.info({ ...fields, eventId: event.id
        , durationMs: Date.now() - startedAt }, 'Aura Event generated')
    }
    measures.duration((Date.now() - startedAt) / 1000)
    // Only a new event moves the rankings, so only its wait is their lag.
    // waited is null only for a notice already closed, which has no event.
    if (event !== null && waited !== null) {
      measures.lag(waited)
    }
  }
}
