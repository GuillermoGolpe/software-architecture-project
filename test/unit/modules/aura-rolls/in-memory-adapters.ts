import { randomUUID } from 'node:crypto'
import type {
  AuraRollRepository
  , BattleAccess
  , BattleParticipation
  , NewAuraRoll
  , NewSecondChance
  , RollSkills
} from '../../../../src/modules/aura-rolls/application/ports'
import type {
  AuraRoll
  , RollStatus
} from '../../../../src/modules/aura-rolls/domain/aura-roll'

interface StoredRoll {
  roll: AuraRoll
  idempotencyKey: string
}

export interface InMemoryAuraRollRepository extends AuraRollRepository {
  rolls: StoredRoll[]
  // The ids of the rolls whose notice was published, one per notice.
  notices: string[]
  operations: Array<{ rollId: string, requestId: string | null }>
  secondChances: NewSecondChance[]
  // Simulates a concurrent request with the same key that saves first.
  loseNextInsertTo: (roll: NewAuraRoll) => void
}

// Unit tests use it instead of Postgres (AGENTS.md, "Pruebas").
export function createInMemoryAuraRollRepository (
): InMemoryAuraRollRepository {
  const rolls: StoredRoll[] = []
  const notices: string[] = []
  const operations: Array<{ rollId: string, requestId: string | null }> = []
  const secondChances: NewSecondChance[] = []
  let concurrentWinner: NewAuraRoll | null = null

  function store (roll: NewAuraRoll): AuraRoll {
    const stored: AuraRoll = {
      id: randomUUID()
      , battleId: roll.battleId
      , farmerId: roll.farmerId
      , description: roll.description
      , evidence: roll.evidence
      , status: 'PENDING'
      , registeredAt: new Date()
      , inReviewSince: null
    }
    rolls.push({ roll: stored, idempotencyKey: roll.idempotencyKey })
    return stored
  }

  return {
    rolls
    , notices
    , operations
    , secondChances
    , loseNextInsertTo: function loseNextInsertTo (roll) {
      concurrentWinner = roll
    }
    , runInTransaction: async function runInTransaction (work) {
      return await work({})
    }
    , findByIdempotencyKey: async function findByIdempotencyKey (
      farmerId
      , idempotencyKey
    ) {
      await Promise.resolve()
      const stored = rolls.find(function matches (candidate) {
        return candidate.roll.farmerId === farmerId
          && candidate.idempotencyKey === idempotencyKey
      })
      return stored?.roll ?? null
    }
    , insert: async function insert (roll, requestId) {
      await Promise.resolve()
      if (concurrentWinner !== null) {
        store(concurrentWinner)
        concurrentWinner = null
        return null
      }
      const stored = store(roll)
      notices.push(stored.id)
      operations.push({ rollId: stored.id, requestId })
      return stored
    }
    , findById: async function findById (id) {
      await Promise.resolve()
      return find(id)
    }
    // The states change at once, even if the transaction of the caller fails
    // later: a test of a rollback goes against Postgres.
    , leavePending: async function leavePending (id, outcome) {
      return await changeStatus(id, 'PENDING', outcome)
    }
    , listInReview: async function listInReview (excludedBattleIds, limit) {
      await Promise.resolve()
      return rolls.map(({ roll }) => roll)
        .filter(function inReview (roll) {
          return roll.status === 'IN_REVIEW'
            && !excludedBattleIds.includes(roll.battleId)
        })
        .slice(0, limit)
    }
    , leaveReview: async function leaveReview (id, outcome) {
      return await changeStatus(id, 'IN_REVIEW', outcome)
    }
    , hasSecondChance: async function hasSecondChance (rollId) {
      return await Promise.resolve(
        secondChances.some((used) => used.rollId === rollId))
    }
    , returnToPending: async function returnToPending (id) {
      return await changeStatus(id, 'EVALUATED', 'PENDING')
    }
    , insertSecondChance: async function insertSecondChance (
      secondChance
      , requestId
    ) {
      await Promise.resolve()
      if (secondChances.some((used) => used.rollId === secondChance.rollId)) {
        return false
      }
      secondChances.push(secondChance)
      notices.push(secondChance.rollId)
      operations.push({ rollId: secondChance.rollId, requestId })
      return true
    }
  }

  async function changeStatus (
    id: string
    , from: RollStatus
    , to: RollStatus
  ): Promise<boolean> {
    await Promise.resolve()
    const roll = find(id)
    if (roll?.status !== from) {
      return false
    }
    roll.status = to
    if (to === 'IN_REVIEW') {
      roll.inReviewSince = new Date()
    }
    return true
  }

  function find (id: string): AuraRoll | null {
    const stored = rolls.find(function matches (candidate) {
      return candidate.roll.id === id
    })
    return stored?.roll ?? null
  }
}

export interface InMemoryRollSkills extends RollSkills {
  // Units the farmer can arm, or spend if it is a Second Chance, by Skill
  // id.
  units: Map<string, number>
  // The Skill armed in each roll, by roll id.
  armed: Map<string, string>
}

// The skills module as aura-rolls sees it. Whether a Skill is enabled and in
// its period is proved in the tests of skills: here only the units count.
export function createInMemoryRollSkills (
  units: Record<string, number> = {}
  , secondChanceIds: string[] = []
): InMemoryRollSkills {
  const available = new Map(Object.entries(units))
  const armed = new Map<string, string>()
  return {
    units: available
    , armed
    , reserve: async function reserve ({ rollId, skillId }) {
      await Promise.resolve()
      const left = available.get(skillId) ?? 0
      if (left < 1) {
        return false
      }
      available.set(skillId, left - 1)
      armed.set(rollId, skillId)
      return true
    }
    , skillOfRoll: async function skillOfRoll (rollId) {
      return await Promise.resolve(armed.get(rollId) ?? null)
    }
    , spendSecondChance: async function spendSecondChance ({ skillId }) {
      await Promise.resolve()
      const left = available.get(skillId) ?? 0
      if (!secondChanceIds.includes(skillId) || left < 1) {
        return null
      }
      available.set(skillId, left - 1)
      return { skillId, name: 'Second Chance', effect: 'SECOND_CHANCE' }
    }
  }
}

// A roll that the AI sent to review, for the tests of the moderation.
export async function saveRollInReview (
  rolls: AuraRollRepository
  , battleId = randomUUID()
): Promise<AuraRoll> {
  const roll = await rolls.insert({
    battleId
    , farmerId: randomUUID()
    , idempotencyKey: randomUUID()
    , description: 'Corrí 10 km'
    , evidence: null
  }, null, {})
  if (roll === null || !await rolls.leavePending(roll.id, 'IN_REVIEW', {})) {
    throw new Error('The roll was not sent to review')
  }
  return { ...roll, status: 'IN_REVIEW' }
}

// The states of F5, as the battles module keeps them.
export type BattleStatus = 'CREATED' | 'IN_PROGRESS' | 'FINISHED' | 'CANCELLED'

export interface KnownBattle {
  id: string
  status: BattleStatus
  participantIds: string[]
}

// Stands in for the battles module, so the tests choose the state of each
// battle. The backend uses battles/index.ts (ADR-0008).
export function createInMemoryBattles (
  battles: KnownBattle[]
): BattleParticipation {
  return {
    check: function check (battleId, farmerId) {
      return Promise.resolve(findAccess(battles, battleId, farmerId))
    }
    , battlesOf: function battlesOf (userId) {
      return Promise.resolve(battles
        .filter(({ participantIds }) => participantIds.includes(userId))
        .map(({ id }) => id))
    }
  }
}

function findAccess (
  battles: KnownBattle[]
  , battleId: string
  , farmerId: string
): BattleAccess {
  const battle = battles.find(function matches (candidate) {
    return candidate.id === battleId
  })
  if (battle === undefined) {
    return 'battle-not-found'
  }
  if (battle.status !== 'IN_PROGRESS') {
    return 'battle-not-active'
  }
  return battle.participantIds.includes(farmerId)
    ? 'open'
    : 'not-a-participant'
}
