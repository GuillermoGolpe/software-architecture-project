import { randomUUID } from 'node:crypto'
import type {
  ApplySkill
  , EventStore
  , ScoringMeasures
  , SkillUse
} from '../../../../src/modules/scoring/application/ports'
import type {
  AppliedSkill
  , AuraEvent
  , BattleScore
} from '../../../../src/modules/scoring/domain/aura-event'
import type {
  NewAuraMoment
} from '../../../../src/modules/scoring/domain/aura-moment'
import type {
  CompensatingEntry
} from '../../../../src/modules/scoring/domain/score-change'

// How long each notice of the in-memory store waited, in seconds.
export const NOTICE_WAIT = 2

export interface InMemoryEventStore extends EventStore {
  events: AuraEvent[]
  compensations: CompensatingEntry[]
  // The last sequence by battle.
  sequences: Map<string, number>
  auraMoments: NewAuraMoment[]
  // By "battleId/farmerId".
  scores: Map<string, number>
  // The global score by Farmer, as the trigger keeps it.
  farmerScores: Map<string, number>
  closedNotices: string[]
}

// The events of ADR-0013 and ADR-0014 without Postgres: its locks, unique
// indexes and triggers are proved in the integration tests.
export function createInMemoryEventStore (): InMemoryEventStore {
  const events: AuraEvent[] = []
  const compensations: CompensatingEntry[] = []
  const sequences = new Map<string, number>()
  const auraMoments: NewAuraMoment[] = []
  const scores = new Map<string, number>()
  const farmerScores = new Map<string, number>()
  const closedNotices: string[] = []

  async function battleScores (battleId: string): Promise<BattleScore[]> {
    return await Promise.resolve([...scores.entries()]
      .filter(([key]) => key.startsWith(`${battleId}/`))
      .map(([key, score]) => ({ farmerId: key.split('/')[1], score }))
      .sort((first, second) => second.score - first.score))
  }

  return {
    events
    , compensations
    , sequences
    , auraMoments
    , scores
    , farmerScores
    , closedNotices
    , runInTransaction: async function runInTransaction (work) {
      return await work({})
    }
    , lockBattleSequence: async function lockBattleSequence (battleId) {
      return await Promise.resolve(sequences.get(battleId) ?? 0)
    }
    , setBattleSequence: async function setBattleSequence (
      battleId
      , sequence
    ) {
      await Promise.resolve()
      sequences.set(battleId, sequence)
    }
    , lockBattleScore: async function lockBattleScore (battleId, farmerId) {
      await Promise.resolve()
      const key = `${battleId}/${farmerId}`
      scores.set(key, scores.get(key) ?? 0)
      return scores.get(key) ?? 0
    }
    , insertEvent: async function insertEvent (event) {
      await Promise.resolve()
      if (events.some(({ sourceId }) => sourceId === event.sourceId)) {
        return null
      }
      const created = { ...event, id: randomUUID(), createdAt: new Date()
        , invalidatedAt: null }
      events.push(created)
      return created
    }
    , setBattleScore: async function setBattleScore (
      battleId
      , farmerId
      , score
    ) {
      await Promise.resolve()
      const key = `${battleId}/${farmerId}`
      const difference = score - (scores.get(key) ?? 0)
      scores.set(key, score)
      farmerScores.set(farmerId, (farmerScores.get(farmerId) ?? 0) + difference)
    }
    , standings: battleScores
    , streakEvents: async function streakEvents (battleId, farmerId, limit) {
      return await Promise.resolve(events
        .filter((event) => event.battleId === battleId
          && event.farmerId === farmerId && event.invalidatedAt === null
          && !compensations.some(({ eventId }) => eventId === event.id))
        .sort((first, second) => second.sequence - first.sequence)
        .slice(0, limit)
        .map(({ id, result }) => ({ id, result })))
    }
    , highestScore: async function highestScore (battleId) {
      const reached = [...events, ...compensations]
        .filter((change) => change.battleId === battleId)
        .map(({ scoreAfter }) => scoreAfter)
      return await Promise.resolve(reached.length === 0
        ? 0
        : Math.max(...reached))
    }
    , insertAuraMoments: async function insertAuraMoments (moments) {
      await Promise.resolve()
      auraMoments.push(...moments)
    }
    // Every notice waited NOTICE_WAIT seconds; an already closed one
    // returns null, as the port says.
    , closeNotice: async function closeNotice (noticeId) {
      await Promise.resolve()
      if (closedNotices.includes(noticeId)) {
        return null
      }
      closedNotices.push(noticeId)
      return NOTICE_WAIT
    }
    , findEvent: async function findEvent (eventId) {
      return await Promise.resolve(
        events.find((event) => event.id === eventId) ?? null)
    }
    , lockEvent: async function lockEvent (eventId) {
      return await Promise.resolve(
        events.find((event) => event.id === eventId) ?? null)
    }
    , insertCompensation: async function insertCompensation (entry) {
      await Promise.resolve()
      if (compensations.some(({ eventId }) => eventId === entry.eventId)) {
        return null
      }
      const created = { ...entry, id: randomUUID(), createdAt: new Date() }
      compensations.push(created)
      return created
    }
    , invalidateEvent: async function invalidateEvent (eventId) {
      await Promise.resolve()
      const index = events.findIndex((event) => event.id === eventId
        && event.invalidatedAt === null)
      if (index === -1) {
        return false
      }
      events[index] = { ...events[index], invalidatedAt: new Date() }
      return true
    }
    , findEventOfRoll: async function findEventOfRoll (rollId) {
      return await Promise.resolve(
        events.find((event) => event.rollId === rollId
          && event.invalidatedAt === null) ?? null)
    }
  }
}

export interface RecordedMeasures extends ScoringMeasures {
  processedOutcomes: Array<[string, boolean]>
  lags: number[]
}

export function recordMeasures (): RecordedMeasures {
  const processedOutcomes: Array<[string, boolean]> = []
  const lags: number[] = []
  return {
    processedOutcomes
    , lags
    , processed: function recordProcessed (outcome, ruleMatched) {
      processedOutcomes.push([outcome, ruleMatched])
    }
    , duration: function ignoreDuration () {}
    , lag: function recordLag (seconds) {
      lags.push(seconds)
    }
  }
}

export interface InMemoryArmedSkills {
  // By roll. Applied once, and then settled, as skills does (R4).
  armed: Map<string, AppliedSkill>
  uses: SkillUse[]
  applySkill: ApplySkill
}

// Skills in memory: an armed Skill multiplies the base value by its value,
// enough to see that the event takes the result and the snapshot.
export function createInMemoryArmedSkills (): InMemoryArmedSkills {
  const armed = new Map<string, AppliedSkill>()
  const uses: SkillUse[] = []
  return {
    armed
    , uses
    , applySkill: async function applySkill (use) {
      uses.push(use)
      const skill = armed.get(use.rollId)
      armed.delete(use.rollId)
      return await Promise.resolve(skill === undefined
        ? { result: use.baseValue, appliedSkill: null }
        : { result: use.baseValue * (skill.effectValue ?? 1)
          , appliedSkill: skill })
    }
  }
}
