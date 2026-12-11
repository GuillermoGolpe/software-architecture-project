import type { AuraRoll } from '../domain/aura-roll'
import type {
  AuraRollRepository
  , BattleAccess
  , BattleParticipation
  , NewAuraRoll
  , RollSkills
  , RollTransaction
} from './ports'

export type RollRegistrationFailure =
  | 'BATTLE_NOT_FOUND'
  | 'BATTLE_NOT_ACTIVE'
  | 'NOT_A_PARTICIPANT'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'SKILL_NOT_AVAILABLE'

export class RollRegistrationError extends Error {
  readonly reason: RollRegistrationFailure

  constructor (reason: RollRegistrationFailure) {
    super(`Roll registration failed: ${reason}`)
    this.name = 'RollRegistrationError'
    this.reason = reason
  }
}

export interface RollRegistration {
  roll: NewAuraRoll
  // The Skill the farmer arms in the roll, or null (F16).
  skillId: string | null
  requestId: string | null
}

// repeated: the same request arrived again and got the roll it created (R4).
export interface RegisteredRoll {
  status: 'created' | 'repeated'
  roll: AuraRoll
}

export type RegisterRoll = (
  registration: RollRegistration
) => Promise<RegisteredRoll>

const ACCESS_FAILURES: Record<Exclude<BattleAccess, 'open'>
  , RollRegistrationFailure> = {
  'battle-not-found': 'BATTLE_NOT_FOUND'
  , 'battle-not-active': 'BATTLE_NOT_ACTIVE'
  , 'not-a-participant': 'NOT_A_PARTICIPANT'
}

// Only Postgres is touched, never the AI or the queue, so a roll is accepted
// while they are down and within 500 ms (F6, R1, ADR-0005).
export function createRegisterRoll (
  rolls: AuraRollRepository
  , battles: BattleParticipation
  , skills: RollSkills
): RegisterRoll {
  return async function registerRoll ({ roll, skillId, requestId }) {
    return await rolls.runInTransaction(async function register (transaction) {
      const existing = await findRepeated(roll, skillId, transaction)
      if (existing !== null) {
        return existing
      }
      const access = await battles.check(roll.battleId, roll.farmerId
        , transaction)
      if (access !== 'open') {
        throw new RollRegistrationError(ACCESS_FAILURES[access])
      }
      const created = await rolls.insert(roll, requestId, transaction)
      if (created !== null) {
        await armSkill(created.id, roll.farmerId, skillId, transaction)
        return { status: 'created', roll: created }
      }
      // Another request with the same key saved it first.
      const winner = await findRepeated(roll, skillId, transaction)
      if (winner === null) {
        throw new Error('The roll of a taken idempotency key was not found')
      }
      return winner
    })
  }

  // Only for a roll just created, so a repeat never takes a second unit. The
  // error rolls back the roll, its notice and its operation (D2 of the
  // feature).
  async function armSkill (
    rollId: string
    , farmerId: string
    , skillId: string | null
    , transaction: RollTransaction
  ): Promise<void> {
    if (skillId === null) {
      return
    }
    if (!await skills.reserve({ rollId, farmerId, skillId }, transaction)) {
      throw new RollRegistrationError('SKILL_NOT_AVAILABLE')
    }
  }

  // A repeated request is answered with the roll it created, and the same
  // key with another roll or another Skill is a client error.
  async function findRepeated (
    roll: NewAuraRoll
    , skillId: string | null
    , transaction: RollTransaction
  ): Promise<RegisteredRoll | null> {
    const existing = await rolls.findByIdempotencyKey(roll.farmerId
      , roll.idempotencyKey, transaction)
    if (existing === null) {
      return null
    }
    if (existing.battleId !== roll.battleId
      || existing.description !== roll.description
      || existing.evidence !== roll.evidence
      || await skills.skillOfRoll(existing.id, transaction) !== skillId) {
      throw new RollRegistrationError('IDEMPOTENCY_KEY_REUSED')
    }
    return { status: 'repeated', roll: existing }
  }
}

// Counts each roll the API accepted, after its transaction committed. A
// repeated request with the same key is not a new roll (R4, ADR-0009).
export interface RegistrationCounter {
  registered: () => void
}

export function countRegistrations (
  registerRoll: RegisterRoll
  , counter: RegistrationCounter
): RegisterRoll {
  return async function registerAndCount (request) {
    const result = await registerRoll(request)
    if (result.status === 'created') {
      counter.registered()
    }
    return result
  }
}
