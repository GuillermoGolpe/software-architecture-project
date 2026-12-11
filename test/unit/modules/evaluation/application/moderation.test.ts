import { randomUUID } from 'node:crypto'
import {
  createEvaluationMeasures
} from
  '../../../../../src/modules/evaluation/adapters/metrics/evaluation-measures'
import {
  createInMemoryMetrics
  , type InMemoryMetrics
} from '../../../../../src/platform/metrics/in-memory'
import {
  createReviewRolls
} from '../../../../../src/modules/aura-rolls/application/review-rolls'
import {
  createModeration
  , type Moderation
  , ModerationError
  , type ModerationFailure
} from '../../../../../src/modules/evaluation/application/moderation'
import type {
  ModerationOutcome
} from '../../../../../src/modules/evaluation/application/ports'
import type {
  Classification
} from '../../../../../src/modules/evaluation/domain/moderation'
import { createLogger } from '../../../../../src/platform/logger'
import {
  createInMemoryAuraRollRepository
  , createInMemoryBattles
  , type InMemoryAuraRollRepository
  , saveRollInReview
} from '../../aura-rolls/in-memory-adapters'
import {
  createInMemoryCategories
  , createInMemoryEvaluationStore
  , type InMemoryEvaluationStore
  , recordReleasedSkills
  , type ReleasedSkills
} from '../in-memory-adapters'

const CATEGORIES = [{ name: 'Deportiva', description: 'deportes' }]
const MODERATOR_ID = randomUUID()
// A battle where the moderator also plays.
const OWN_BATTLE_ID = randomUUID()

const CLASSIFICATION: Classification = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'high'
}
const CLASSIFIED: ModerationOutcome = {
  decision: 'CLASSIFIED'
  , classification: CLASSIFICATION
}
const REJECTED: ModerationOutcome = {
  decision: 'REJECTED'
  , reason: 'No es una acción concreta'
}

interface SetUp {
  moderation: Moderation
  rolls: InMemoryAuraRollRepository
  store: InMemoryEvaluationStore
  released: ReleasedSkills
  metrics: InMemoryMetrics
}

function setUp (): SetUp {
  const rolls = createInMemoryAuraRollRepository()
  const store = createInMemoryEvaluationStore(0.7)
  const metrics = createInMemoryMetrics()
  const released = recordReleasedSkills()
  const battles = createInMemoryBattles([{
    id: OWN_BATTLE_ID
    , status: 'IN_PROGRESS'
    , participantIds: [MODERATOR_ID]
  }])
  return {
    moderation: createModeration({
      rolls: createReviewRolls(rolls, battles)
      , store
      , releaseSkill: released.releaseSkill
      , categories: createInMemoryCategories(CATEGORIES)
      , logger: createLogger('silent')
      , measures: createEvaluationMeasures(metrics)
    })
    , rolls
    , store
    , released
    , metrics
  }
}

async function expectFailure (
  work: Promise<unknown>
  , reason: ModerationFailure
): Promise<void> {
  await expect(work).rejects.toThrow(ModerationError)
  await expect(work).rejects.toMatchObject({ reason })
}

function statusOf (rolls: InMemoryAuraRollRepository, id: string): string {
  const stored = rolls.rolls.find(({ roll }) => roll.id === id)
  if (stored === undefined) {
    throw new Error(`No roll ${id}`)
  }
  return stored.roll.status
}

describe('listing the rolls in review', function describeList () {
  it('gives them oldest first, with what the AI said last'
    , async function lists () {
      const { moderation, rolls, store } = setUp()
      const first = await saveRollInReview(rolls)
      const second = await saveRollInReview(rolls)
      store.invalidAnswers.push(
        { rollId: first.id, reason: 'not json', rubricVersion: 1 })
      store.evaluations.push({
        id: randomUUID()
        , rollId: second.id
        , decision: 'IN_REVIEW'
        , evaluation: {
          category: 'Deportiva'
          , impact: 'positive'
          , magnitude: 'medium'
          , confidence: 0.4
          , suggestedScore: 10
          , isConcreteAction: true
        }
        , confidenceThreshold: 0.7
        , rubricVersion: 1
        , categories: CATEGORIES
      })

      expect(await moderation.listRolls(MODERATOR_ID)).toEqual([
        { ...first, lastEvaluation: null, invalidReasons: ['not json'] }
        , {
          ...second
          , lastEvaluation: {
            category: 'Deportiva'
            , impact: 'positive'
            , magnitude: 'medium'
            , confidence: 0.4
          }
          , invalidReasons: []
        }
      ])
    })

  it('leaves out the battles of the moderator and the rolls not in review'
    , async function leavesOut () {
      const { moderation, rolls } = setUp()
      await saveRollInReview(rolls, OWN_BATTLE_ID)
      await rolls.insert({
        battleId: randomUUID()
        , farmerId: randomUUID()
        , idempotencyKey: randomUUID()
        , description: 'Pendiente'
        , evidence: null
      }, null, {})
      expect(await moderation.listRolls(MODERATOR_ID)).toEqual([])
    })
})

describe('moderating a roll', function describeModerate () {
  it('classifies it, keeps the decision and publishes it for the scoring'
    , async function classifies () {
      const { moderation, rolls, store, released } = setUp()
      const roll = await saveRollInReview(rolls)
      const request = {
        rollId: roll.id
        , moderatorId: MODERATOR_ID
        , requestId: 'r-1'
        , outcome: CLASSIFIED
      }

      const decision = await moderation.moderate(request)

      expect(decision).toEqual({
        id: store.decisions[0].id
        , rollId: roll.id
        , decision: 'CLASSIFIED'
        , category: 'Deportiva'
        , impact: 'positive'
        , magnitude: 'high'
      })
      expect(statusOf(rolls, roll.id)).toBe('EVALUATED')
      expect(store.decisions).toEqual([{ ...request, id: decision.id }])
      expect(store.published).toEqual([{
        rollId: roll.id
        , battleId: roll.battleId
        , farmerId: roll.farmerId
        , category: 'Deportiva'
        , impact: 'positive'
        , magnitude: 'high'
        , evaluatedBy: 'moderator'
        , moderatorId: MODERATOR_ID
        , decisionId: decision.id
      }])
      expect(released.rollIds).toEqual([])
    })

  it('rejects it with its reason, without publishing anything, and releases '
    + 'its Skill', async function rejects () {
    const { moderation, rolls, store, released } = setUp()
    const roll = await saveRollInReview(rolls)

    const decision = await moderation.moderate({ rollId: roll.id
      , moderatorId: MODERATOR_ID, requestId: null, outcome: REJECTED })

    expect(decision).toEqual({ id: store.decisions[0].id, rollId: roll.id
      , decision: 'REJECTED', reason: 'No es una acción concreta' })
    expect(statusOf(rolls, roll.id)).toBe('REJECTED')
    expect(store.published).toEqual([])
    expect(released.rollIds).toEqual([roll.id])
  })

  it('lets only the first moderator decide', async function firstWins () {
    const { moderation, rolls, store } = setUp()
    const roll = await saveRollInReview(rolls)
    await moderation.moderate({ rollId: roll.id, moderatorId: MODERATOR_ID
      , requestId: null, outcome: CLASSIFIED })

    await expectFailure(moderation.moderate({ rollId: roll.id
      , moderatorId: randomUUID(), requestId: null, outcome: REJECTED })
    , 'ROLL_NOT_IN_REVIEW')
    expect(statusOf(rolls, roll.id)).toBe('EVALUATED')
    expect(store.decisions).toHaveLength(1)
    expect(store.published).toHaveLength(1)
  })

  it('does not moderate a roll that is still pending'
    , async function stillPending () {
      const { moderation, rolls, store } = setUp()
      const roll = await rolls.insert({ battleId: randomUUID()
        , farmerId: randomUUID(), idempotencyKey: randomUUID()
        , description: 'Corrí', evidence: null }, null, {})
      if (roll === null) {
        throw new Error('The roll was not saved')
      }
      await expectFailure(moderation.moderate({ rollId: roll.id
        , moderatorId: MODERATOR_ID, requestId: null, outcome: CLASSIFIED })
      , 'ROLL_NOT_IN_REVIEW')
      expect(statusOf(rolls, roll.id)).toBe('PENDING')
      expect(store.decisions).toEqual([])
    })

  it('does not let a moderator moderate a battle they play'
    , async function ownBattle () {
      const { moderation, rolls, store } = setUp()
      const roll = await saveRollInReview(rolls, OWN_BATTLE_ID)
      await expectFailure(moderation.moderate({ rollId: roll.id
        , moderatorId: MODERATOR_ID, requestId: null, outcome: CLASSIFIED })
      , 'MODERATOR_IN_BATTLE')
      expect(statusOf(rolls, roll.id)).toBe('IN_REVIEW')
      expect(store.decisions).toEqual([])
    })

  it('rejects a category out of the catalog'
    , async function unknownCategory () {
      const { moderation, rolls, store } = setUp()
      const roll = await saveRollInReview(rolls)
      await expectFailure(moderation.moderate({
        rollId: roll.id
        , moderatorId: MODERATOR_ID
        , requestId: null
        , outcome: {
          decision: 'CLASSIFIED'
          , classification: { ...CLASSIFICATION, category: 'Magia' }
        }
      }), 'UNKNOWN_CATEGORY')
      expect(statusOf(rolls, roll.id)).toBe('IN_REVIEW')
      expect(store.decisions).toEqual([])
    })

  it('reports a roll that does not exist', async function missing () {
    const { moderation } = setUp()
    await expectFailure(moderation.moderate({ rollId: randomUUID()
      , moderatorId: MODERATOR_ID, requestId: null, outcome: REJECTED })
    , 'ROLL_NOT_FOUND')
  })
})

describe('the metrics of the moderation (ADR-0009)'
  , function describeMetrics () {
    it('counts each decision and the time since the registration'
      , async function countsDecisions () {
        const { moderation, rolls, metrics } = setUp()
        const classified = await saveRollInReview(rolls)
        const rejected = await saveRollInReview(rolls)
        await moderation.moderate({ rollId: classified.id
          , moderatorId: MODERATOR_ID, requestId: null, outcome: CLASSIFIED })
        await moderation.moderate({ rollId: rejected.id
          , moderatorId: MODERATOR_ID, requestId: null, outcome: REJECTED })

        expect(metrics.count('rolls_resolved_total', { type: 'classified' }))
          .toBe(1)
        expect(metrics.count('rolls_resolved_total'
          , { type: 'rejected_by_moderator' })).toBe(1)
        expect(metrics.observations('evaluation_seconds'
          , { type: 'review_to_moderation' })).toHaveLength(2)
      })

    it('does not count a second moderator', async function onlyFirst () {
      const { moderation, rolls, metrics } = setUp()
      const roll = await saveRollInReview(rolls)
      await moderation.moderate({ rollId: roll.id, moderatorId: MODERATOR_ID
        , requestId: null, outcome: CLASSIFIED })
      await expectFailure(moderation.moderate({ rollId: roll.id
        , moderatorId: randomUUID(), requestId: null, outcome: REJECTED })
      , 'ROLL_NOT_IN_REVIEW')

      expect(metrics.count('rolls_resolved_total', { type: 'classified' }))
        .toBe(1)
      expect(metrics.count('rolls_resolved_total'
        , { type: 'rejected_by_moderator' })).toBe(0)
    })
  })
