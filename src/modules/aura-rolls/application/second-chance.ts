import type { Logger } from '../../../platform/logger'
import type { AuraRoll } from '../domain/aura-roll'
import type {
  AuraRollRepository
  , BattleAccess
  , BattleParticipation
  , CloseEventDisputes
  , RollEvents
  , RollSkills
  , RollTransaction
} from './ports'

export type SecondChanceFailure =
  | 'ROLL_NOT_FOUND'
  | 'ROLL_WITHOUT_EVENT'
  | 'BATTLE_NOT_FOUND'
  | 'BATTLE_NOT_ACTIVE'
  | 'NOT_A_PARTICIPANT'
  | 'SECOND_CHANCE_ALREADY_USED'
  | 'SKILL_NOT_AVAILABLE'
  | 'EVENT_ALREADY_ANNULLED'

export class SecondChanceError extends Error {
  readonly reason: SecondChanceFailure

  constructor (reason: SecondChanceFailure) {
    super(`Second Chance failed: ${reason}`)
    this.name = 'SecondChanceError'
    this.reason = reason
  }
}

export interface SecondChanceRequest {
  rollId: string
  farmerId: string
  skillId: string
  requestId: string | null
}

// The roll back in pending, and the event it invalidated.
export interface SecondChanceResult {
  roll: AuraRoll
  invalidatedEventId: string
}

export type UseSecondChance = (
  request: SecondChanceRequest
) => Promise<SecondChanceResult>

export interface SecondChanceOptions {
  rolls: AuraRollRepository
  battles: BattleParticipation
  skills: RollSkills
  events: RollEvents
  closeDisputes: CloseEventDisputes
  logger: Logger
}

const ACCESS_FAILURES: Record<Exclude<BattleAccess, 'open'>
  , SecondChanceFailure> = {
  'battle-not-found': 'BATTLE_NOT_FOUND'
  , 'battle-not-active': 'BATTLE_NOT_ACTIVE'
  , 'not-a-participant': 'NOT_A_PARTICIPANT'
}

// The farmer reprocesses one of their rolls with the AI, once per roll and
// while the battle is active (F16, F9, ADR-0016). Everything is saved in
// one transaction, or nothing is: any failure rolls back the unit, the
// invalidation, the closed disputes and the compensation (ADR-0002).
export function createUseSecondChance (
  options: SecondChanceOptions
): UseSecondChance {
  const { rolls, battles, skills, events, closeDisputes, logger } = options

  // The roll and its event are read before the transaction: every step
  // inside checks again what it changes.
  async function findTarget (
    request: SecondChanceRequest
  ): Promise<{ roll: AuraRoll, eventId: string }> {
    const roll = await rolls.findById(request.rollId)
    // Someone else's roll is reported as missing, as when reading it.
    if (roll === null || roll.farmerId !== request.farmerId) {
      throw new SecondChanceError('ROLL_NOT_FOUND')
    }
    const event = await events.findOfRoll(roll.id)
    if (event === null) {
      throw await withoutEvent(roll.id)
    }
    return { roll, eventId: event.id }
  }

  // A roll without a valid event may be one that a Second Chance is
  // reprocessing: a repeated request gets the same answer as the second one
  // after it (ADR-0016, point 3).
  async function withoutEvent (
    rollId: string
    , transaction?: RollTransaction
  ): Promise<SecondChanceError> {
    return new SecondChanceError(
      await rolls.hasSecondChance(rollId, transaction)
        ? 'SECOND_CHANCE_ALREADY_USED'
        : 'ROLL_WITHOUT_EVENT')
  }

  return async function useSecondChance (request) {
    const { roll, eventId } = await findTarget(request)
    const { farmerId, skillId, requestId } = request
    // In the order of the locks of ADR-0016, point 5.
    const result = await rolls.runInTransaction(async function reprocess (
      transaction
    ) {
      const access = await battles.check(roll.battleId, farmerId, transaction)
      if (access !== 'open') {
        throw new SecondChanceError(ACCESS_FAILURES[access])
      }
      // Checked first, so a repeated request always gets the same answer.
      if (await rolls.hasSecondChance(roll.id, transaction)) {
        throw new SecondChanceError('SECOND_CHANCE_ALREADY_USED')
      }
      // A request that waited for another one sees the roll already pending,
      // and its Second Chance saved.
      if (!await rolls.returnToPending(roll.id, transaction)) {
        throw await withoutEvent(roll.id, transaction)
      }
      const skill = await skills.spendSecondChance({ farmerId, skillId }
        , transaction)
      if (skill === null) {
        throw new SecondChanceError('SKILL_NOT_AVAILABLE')
      }
      if (!await events.invalidate(eventId, transaction)) {
        throw new SecondChanceError('ROLL_WITHOUT_EVENT')
      }
      // An event annulled by a dispute is compensated but not invalidated,
      // and cannot be won back with a Second Chance (ADR-0016, point 5).
      if (await closeDisputes(eventId, transaction) === 'event-annulled') {
        throw new SecondChanceError('EVENT_ALREADY_ANNULLED')
      }
      const outcome = await events.compensate({ eventId, disputeId: null }
        , transaction)
      // invalidate has just changed its row, so the event exists: a missing
      // one is a broken invariant, as in disputes.
      if (outcome === 'event-not-found') {
        throw new Error(`The invalidated event ${eventId} does not exist`)
      }
      if (outcome === 'already-compensated') {
        throw new SecondChanceError('EVENT_ALREADY_ANNULLED')
      }
      if (!await rolls.insertSecondChance({ rollId: roll.id, eventId
        , farmerId, skill }, requestId, transaction)) {
        throw new SecondChanceError('SECOND_CHANCE_ALREADY_USED')
      }
      return { roll: { ...roll, status: 'PENDING' as const }
        , invalidatedEventId: eventId }
    })
    // Only after the commit, so a rolled back transaction is not logged.
    logger.info({ rollId: roll.id, eventId, battleId: roll.battleId
      , farmerId }, 'Second Chance used: roll back in pending')
    return result
  }
}
