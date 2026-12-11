import { randomUUID } from 'node:crypto'
import {
  createEvaluationMeasures
} from
  '../../../../../src/modules/evaluation/adapters/metrics/evaluation-measures'
import {
  createAskAi
} from '../../../../../src/modules/evaluation/application/ask-ai'
import {
  createEvaluateRoll
  , type EvaluateRoll
} from '../../../../../src/modules/evaluation/application/evaluate-roll'
import type {
  AiAnswer
} from '../../../../../src/modules/evaluation/application/ports'
import type {
  AiEvaluation
} from '../../../../../src/modules/evaluation/domain/ai-evaluation'
import {
  ExternalServiceUnavailableError
} from '../../../../../src/platform/external-service'
import { createLogger } from '../../../../../src/platform/logger'
import {
  createInMemoryMetrics
  , type InMemoryMetrics
} from '../../../../../src/platform/metrics/in-memory'
import { captureLogs } from '../../../platform/log-capture'
import {
  createInMemoryAuraRollRepository
  , type InMemoryAuraRollRepository
} from '../../aura-rolls/in-memory-adapters'
import {
  createInMemoryCategories
  , createInMemoryEvaluationStore
  , createInMemoryEvaluator
  , type InMemoryEvaluationStore
  , NOTICE_WAIT
  , recordReleasedSkills
  , type ReleasedSkills
} from '../in-memory-adapters'

const CATEGORIES = [{ name: 'Deportiva', description: 'deportes' }]
const THRESHOLD = 0.7
const MAX_INVALID_ANSWERS = 2
const EVALUATION: AiEvaluation = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'medium'
  , confidence: 0.9
  , suggestedScore: 25
  , isConcreteAction: true
}

function answered (fields: Partial<AiEvaluation> = {}): AiAnswer {
  return { status: 'answered', answer: { ...EVALUATION, ...fields } }
}

const INVALID: AiAnswer = { status: 'answered', answer: 'not json' }

interface SetUp {
  evaluateRoll: EvaluateRoll
  rolls: InMemoryAuraRollRepository
  store: InMemoryEvaluationStore
  released: ReleasedSkills
  evaluator: ReturnType<typeof createInMemoryEvaluator>
  rollId: string
  noticeId: string
  logs: ReturnType<typeof captureLogs>
  metrics: InMemoryMetrics
}

async function setUp (answers: Array<AiAnswer | Error>): Promise<SetUp> {
  const rolls = createInMemoryAuraRollRepository()
  const store = createInMemoryEvaluationStore(THRESHOLD)
  const evaluator = createInMemoryEvaluator(answers)
  const logs = captureLogs()
  const metrics = createInMemoryMetrics()
  const released = recordReleasedSkills()
  const roll = await rolls.insert({
    battleId: randomUUID()
    , farmerId: randomUUID()
    , idempotencyKey: randomUUID()
    , description: 'Corrí 10 km'
    , evidence: null
  }, null, {})
  if (roll === null) {
    throw new Error('The roll was not saved')
  }
  return {
    evaluateRoll: createEvaluateRoll({
      askAi: createAskAi(evaluator, createInMemoryCategories(CATEGORIES))
      , rolls
      , store
      , releaseSkill: released.releaseSkill
      , maxInvalidAnswers: MAX_INVALID_ANSWERS
      , logger: createLogger('debug', logs.destination)
      , measures: createEvaluationMeasures(metrics)
    })
    , rolls
    , store
    , released
    , evaluator
    , rollId: roll.id
    , noticeId: randomUUID()
    , logs
    , metrics
  }
}

function statusOf (setup: SetUp): string | undefined {
  return setup.rolls.rolls.find(({ roll }) => roll.id === setup.rollId)
    ?.roll.status
}

async function evaluate (setup: SetUp): Promise<void> {
  await setup.evaluateRoll({ noticeId: setup.noticeId, rollId: setup.rollId })
}

describe('evaluateRoll', function describeEvaluateRoll () {
  it('evaluates a confident concrete action, saves it and publishes it'
    , async function evaluates () {
      const setup = await setUp([answered()])
      await evaluate(setup)

      expect(statusOf(setup)).toBe('EVALUATED')
      const [saved] = setup.store.evaluations
      expect(saved).toMatchObject({
        rollId: setup.rollId
        , decision: 'EVALUATED'
        , evaluation: EVALUATION
        , confidenceThreshold: THRESHOLD
        , categories: CATEGORIES
      })
      expect(setup.store.published).toEqual([expect.objectContaining({
        rollId: setup.rollId
        , evaluationId: saved.id
        , category: 'Deportiva'
        , evaluatedBy: 'ai'
      }) as unknown])
      expect(setup.store.closedNotices).toEqual([setup.noticeId])
      expect(setup.released.rollIds).toEqual([])
    })

  it('counts the resolved roll and the times of the AI'
    , async function countsMetrics () {
      const setup = await setUp([answered({ confidence: 0.1 })])
      await evaluate(setup)

      expect(setup.metrics.count('rolls_resolved_total'
        , { type: 'in_review' })).toBe(1)
      expect(setup.metrics.observations('evaluation_seconds'
        , { type: 'ai_call' })).toHaveLength(1)
      expect(setup.metrics.observations('evaluation_seconds'
        , { type: 'registration_to_ai_result' })).toEqual([NOTICE_WAIT])
    })

  // An old repeated notice that arrives after a Second Chance sent the roll
  // back to pending: its wait is not the one of this evaluation.
  it('counts the roll but not the wait of a notice already closed'
    , async function skipsClosedWait () {
      const setup = await setUp([answered()])
      setup.store.closedNotices.push(setup.noticeId)
      await evaluate(setup)

      expect(setup.metrics.count('rolls_resolved_total'
        , { type: 'evaluated' })).toBe(1)
      expect(setup.metrics.observations('evaluation_seconds'
        , { type: 'registration_to_ai_result' })).toEqual([])
    })

  it('logs how long the evaluation took', async function logsDuration () {
    const setup = await setUp([answered()])
    await evaluate(setup)
    expect(setup.logs.lines).toContainEqual(expect.objectContaining({
      level: 'info'
      , rollId: setup.rollId
      , decision: 'EVALUATED'
      , durationMs: expect.any(Number) as unknown
    }))
  })

  it('sends a low confidence to review, without publishing it'
    , async function lowConfidence () {
      const setup = await setUp([answered({ confidence: 0.4 })])
      await evaluate(setup)

      expect(statusOf(setup)).toBe('IN_REVIEW')
      expect(setup.store.evaluations[0].decision).toBe('IN_REVIEW')
      expect(setup.store.published).toEqual([])
      expect(setup.store.closedNotices).toEqual([setup.noticeId])
    })

  it('sends a low confidence to review even if it is not a concrete action'
    , async function lowConfidenceFirst () {
      const setup = await setUp([
        answered({ confidence: 0.4, isConcreteAction: false })
      ])
      await evaluate(setup)
      expect(statusOf(setup)).toBe('IN_REVIEW')
    })

  it('rejects by itself a confident answer that it is not a concrete action'
    , async function rejects () {
      const setup = await setUp([answered({ isConcreteAction: false })])
      await evaluate(setup)

      expect(statusOf(setup)).toBe('REJECTED')
      expect(setup.store.evaluations[0].decision).toBe('REJECTED')
      expect(setup.store.published).toEqual([])
      expect(setup.released.rollIds).toEqual([setup.rollId])
    })

  it('uses the minimum in force when it evaluates'
    , async function currentThreshold () {
      const setup = await setUp([answered({ confidence: 0.9 })])
      setup.store.confidenceThreshold = 0.95
      await evaluate(setup)
      expect(statusOf(setup)).toBe('IN_REVIEW')
      expect(setup.store.evaluations[0].confidenceThreshold).toBe(0.95)
    })

  describe('with the AI down', function describeAiDown () {
    it('throws for BullMQ, and leaves the roll pending with its notice open'
      , async function aiDown () {
        const setup = await setUp([new ExternalServiceUnavailableError('ai')])
        await expect(evaluate(setup))
          .rejects.toThrow(ExternalServiceUnavailableError)

        expect(statusOf(setup)).toBe('PENDING')
        expect(setup.store.invalidAnswers).toEqual([])
        expect(setup.store.closedNotices).toEqual([])
      })

    it('never sends the roll to a moderator, however many times it fails'
      , async function neverToReview () {
        const down = new ExternalServiceUnavailableError('ai')
        const setup = await setUp([down, down, down, down])
        for (let attempt = 0; attempt < 4; attempt++) {
          await expect(evaluate(setup)).rejects.toThrow()
        }
        expect(statusOf(setup)).toBe('PENDING')
      })
  })

  describe('with an invalid answer', function describeInvalid () {
    it('saves it and throws, so BullMQ tries again'
      , async function retries () {
        const setup = await setUp([INVALID])
        await expect(evaluate(setup)).rejects.toThrow('Invalid answer')

        expect(statusOf(setup)).toBe('PENDING')
        expect(setup.store.invalidAnswers).toEqual([expect.objectContaining({
          rollId: setup.rollId
          , reason: 'The answer is not a JSON object'
        }) as unknown])
        expect(setup.store.closedNotices).toEqual([])
      })

    it('tells the AI what was wrong on the next try'
      , async function tellsError () {
        const setup = await setUp([INVALID, answered()])
        await expect(evaluate(setup)).rejects.toThrow()
        await evaluate(setup)

        expect(setup.evaluator.requests[1].previousError)
          .toBe('The answer is not a JSON object')
        expect(statusOf(setup)).toBe('EVALUATED')
      })

    it('counts a refusal of the AI as an invalid answer'
      , async function refusal () {
        const setup = await setUp([{ status: 'refused', reason: 'No' }])
        await expect(evaluate(setup)).rejects.toThrow('Invalid answer')
        expect(setup.store.invalidAnswers).toHaveLength(1)
      })

    it('sends the roll to review at the limit, without an evaluation'
      , async function limit () {
        const setup = await setUp([INVALID, INVALID])
        await expect(evaluate(setup)).rejects.toThrow()
        await evaluate(setup)

        expect(statusOf(setup)).toBe('IN_REVIEW')
        expect(setup.store.invalidAnswers).toHaveLength(MAX_INVALID_ANSWERS)
        expect(setup.store.evaluations).toEqual([])
        expect(setup.store.closedNotices).toEqual([setup.noticeId])
      })

    it('sends the roll to review without asking the AI, if a previous try '
      + 'reached the limit', async function limitReached () {
      const setup = await setUp([])
      for (let index = 0; index < MAX_INVALID_ANSWERS; index++) {
        await setup.store.saveInvalidAnswer({
          rollId: setup.rollId, reason: 'bad', rubricVersion: 1
        })
      }
      await evaluate(setup)

      expect(statusOf(setup)).toBe('IN_REVIEW')
      expect(setup.evaluator.requests).toEqual([])
    })
  })

  describe('with the same notice twice (R4)', function describeRepeated () {
    it('ignores a roll already processed without asking the AI'
      , async function ignoresProcessed () {
        const setup = await setUp([answered()])
        await evaluate(setup)
        await evaluate(setup)

        expect(setup.evaluator.requests).toHaveLength(1)
        expect(setup.store.evaluations).toHaveLength(1)
        expect(setup.store.published).toHaveLength(1)
        // Counted once in the metrics too (ADR-0009).
        expect(setup.metrics.count('rolls_resolved_total'
          , { type: 'evaluated' })).toBe(1)
        expect(setup.store.closedNotices)
          .toEqual([setup.noticeId, setup.noticeId])
      })

    it('saves nothing if another notice took the roll out of pending first'
      , async function losesRace () {
        const setup = await setUp([answered()])
        const leavePending = setup.rolls.leavePending
        setup.rolls.leavePending = async function takenFirst (id, outcome, tx) {
          await leavePending(id, 'REJECTED', tx)
          return await leavePending(id, outcome, tx)
        }
        await evaluate(setup)

        expect(statusOf(setup)).toBe('REJECTED')
        expect(setup.store.evaluations).toEqual([])
        expect(setup.metrics.count('rolls_resolved_total'
          , { type: 'evaluated' })).toBe(0)
        expect(setup.store.published).toEqual([])
        expect(setup.store.closedNotices).toEqual([setup.noticeId])
      })

    it('closes the notice of a roll that does not exist'
      , async function missingRoll () {
        const setup = await setUp([])
        await setup.evaluateRoll({ noticeId: setup.noticeId
          , rollId: randomUUID() })
        expect(setup.store.closedNotices).toEqual([setup.noticeId])
      })
  })

  describe('with a notice without a valid rollId', function describeInvalid () {
    it.each([
      { name: 'without rollId', rollId: undefined }
      , { name: 'with a rollId that is not a UUID', rollId: 'abc' }
    ])('closes it $name, without asking the AI, and logs one error'
      , async function closesInvalidNotice ({ rollId }) {
        const setup = await setUp([])
        await setup.evaluateRoll({ noticeId: setup.noticeId, rollId })
        expect(setup.store.closedNotices).toEqual([setup.noticeId])
        expect(setup.evaluator.requests).toEqual([])
        expect(statusOf(setup)).toBe('PENDING')
        expect(setup.logs.lines.filter(({ level }) => level === 'error'))
          .toEqual([expect.objectContaining({ noticeId: setup.noticeId })])
      })
  })
})
