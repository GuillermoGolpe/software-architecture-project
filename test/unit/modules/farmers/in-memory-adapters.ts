import type {
  CnaAnswer
  , CnaService
  , CnaSubmission
  , FarmerScoring
  , HistoryReads
  , RegistrationRepository
} from '../../../../src/modules/farmers/application/ports'
import type {
  AuraRoll
  , UsedSecondChance
} from '../../../../src/modules/aura-rolls/index'
import type {
  DisputeOfEvent
} from '../../../../src/modules/disputes/index'
import type {
  RecordedEvaluation
} from '../../../../src/modules/evaluation/index'
import type { ScoringRule } from '../../../../src/modules/rules/index'
import type {
  FarmerChange
  , FarmerScore
} from '../../../../src/modules/scoring/index'
import {
  BLOCKING_STATUSES
  , grantsFarmerRole
  , type RegistrationRequest
} from '../../../../src/modules/farmers/domain/registration-request'

export interface InMemoryRegistrationRepository extends RegistrationRepository {
  requests: RegistrationRequest[]
  farmers: Set<string>
  requestIds: Array<string | null>
}

// Unit tests use it instead of Postgres (AGENTS.md, "Pruebas"), with the same
// rules as the unique indexes and the conditional UPDATE.
export function createInMemoryRegistrationRepository (
): InMemoryRegistrationRepository {
  const requests: RegistrationRequest[] = []
  const farmers = new Set<string>()
  const requestIds: Array<string | null> = []

  // The index of one blocking request per user.
  function hasBlockingRequest (request: RegistrationRequest): boolean {
    return requests.some(function blocks (other) {
      return other.id !== request.id && other.userId === request.userId
        && BLOCKING_STATUSES.includes(other.status)
    })
  }

  return {
    requests
    , farmers
    , requestIds
    , findLatest: async function findLatest (userId) {
      await Promise.resolve()
      const own = requests.filter(function isOwn (request) {
        return request.userId === userId
      })
      return own.length === 0 ? null : { ...own[own.length - 1] }
    }
    , create: async function create (request, requestId) {
      await Promise.resolve()
      if (hasBlockingRequest(request)) {
        return 'already-exists'
      }
      requests.push({ ...request })
      requestIds.push(requestId)
      return 'created'
    }
    , applyNotice: async function applyNotice (notice) {
      await Promise.resolve()
      const request = requests.find(function hasId (candidate) {
        return candidate.id === notice.registrationRequestId
      })
      if (request === undefined) {
        return { status: 'not-found' }
      }
      if (notice.version <= request.version) {
        return { status: 'stale' }
      }
      if (notice.nationalFarmerNumber !== null && requests.some(
        function hasNumber (other) {
          return other.id !== request.id
            && other.nationalFarmerNumber === notice.nationalFarmerNumber
        })) {
        return { status: 'national-farmer-number-taken' }
      }
      if (BLOCKING_STATUSES.includes(notice.status)
        && hasBlockingRequest(request)) {
        return { status: 'another-request-blocks' }
      }
      request.status = notice.status
      request.nationalFarmerNumber = notice.nationalFarmerNumber
      request.version = notice.version
      if (grantsFarmerRole(notice.status)) {
        farmers.add(request.userId)
      } else {
        farmers.delete(request.userId)
      }
      return { status: 'applied', userId: request.userId }
    }
  }
}

export interface RecordingCnaService extends CnaService {
  submissions: CnaSubmission[]
}

// Answers every submission with the given answer, or fails like a CNA that
// is down.
export function createFixedCnaService (
  answer: CnaAnswer | Error
): RecordingCnaService {
  const submissions: CnaSubmission[] = []
  return {
    submissions
    , submit: async function submit (submission) {
      await Promise.resolve()
      submissions.push(submission)
      if (answer instanceof Error) {
        throw answer
      }
      return answer
    }
  }
}

export interface InMemoryFarmerScoring extends FarmerScoring {
  // Highest first, as scoring would return them.
  scores: FarmerScore[]
  // The newest first, as scoring would return them.
  changes: FarmerChange[]
  // The limits and the cursors the history asked for.
  limits: number[]
  befores: Array<string | null>
}

// The reads of scoring that farmers receives from src/index.ts (ADR-0014),
// without Postgres: what they sum and order is proved in the scoring
// integration tests.
export function createInMemoryFarmerScoring (): InMemoryFarmerScoring {
  const scores: FarmerScore[] = []
  const changes: FarmerChange[] = []
  const limits: number[] = []
  const befores: Array<string | null> = []
  return {
    scores
    , changes
    , limits
    , befores
    , globalRanking: async function globalRanking () {
      return await Promise.resolve(scores)
    }
    , changesOfFarmer: async function changesOfFarmer (
      farmerId
      , limit
      , before
    ) {
      limits.push(limit)
      befores.push(before)
      const own = changes.filter(({ change }) => change.farmerId === farmerId)
      if (before === null) {
        return await Promise.resolve(own.slice(0, limit))
      }
      const index = own.findIndex(({ change }) => change.id === before)
      return await Promise.resolve(index === -1
        ? []
        : own.slice(index + 1, index + 1 + limit))
    }
  }
}

export interface InMemoryHistoryReads extends HistoryReads {
  rolls: AuraRoll[]
  evaluations: RecordedEvaluation[]
  rules: ScoringRule[]
  disputes: DisputeOfEvent[]
  secondChances: UsedSecondChance[]
  // The ids each read was asked for, one list per call.
  asked: string[][]
}

// The reads of aura-rolls, evaluation, rules and disputes for the history
// (F19).
export function createInMemoryHistoryReads (): InMemoryHistoryReads {
  const rolls: AuraRoll[] = []
  const evaluations: RecordedEvaluation[] = []
  const rules: ScoringRule[] = []
  const disputes: DisputeOfEvent[] = []
  const secondChances: UsedSecondChance[] = []
  const asked: string[][] = []

  function reader<T extends { id: string }> (items: T[])
    : (ids: string[]) => Promise<T[]> {
    return async function read (ids) {
      asked.push(ids)
      return await Promise.resolve(items.filter(({ id }) => ids.includes(id)))
    }
  }

  function readerByEvent<T extends { eventId: string }> (items: T[])
    : (eventIds: string[]) => Promise<T[]> {
    return async function read (eventIds) {
      asked.push(eventIds)
      return await Promise.resolve(items
        .filter(({ eventId }) => eventIds.includes(eventId)))
    }
  }

  return {
    rolls
    , evaluations
    , rules
    , disputes
    , secondChances
    , asked
    , findRolls: reader(rolls)
    , findEvaluations: reader(evaluations)
    , findRules: reader(rules)
    , findDisputes: readerByEvent(disputes)
    , findSecondChances: readerByEvent(secondChances)
  }
}
