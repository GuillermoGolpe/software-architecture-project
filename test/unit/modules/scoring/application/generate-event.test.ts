import { randomUUID } from 'node:crypto'
import {
  createGenerateEvent
} from '../../../../../src/modules/scoring/application/generate-event'
import type { ScoringRule } from '../../../../../src/modules/rules/index'
import type {
  AuraMomentContext
  , DetectAuraMoments
} from '../../../../../src/modules/scoring/domain/aura-moment'
import { createLogger } from '../../../../../src/platform/logger'
import { captureLogs, type LogCapture } from '../../../platform/log-capture'
import {
  createInMemoryArmedSkills
  , createInMemoryEventStore
  , type InMemoryArmedSkills
  , type InMemoryEventStore
  , NOTICE_WAIT
  , recordMeasures
  , type RecordedMeasures
} from '../in-memory-adapters'

const BATTLE_ID = randomUUID()
const FARMER_ID = randomUUID()

const SPORTS_EPIC: ScoringRule = {
  id: randomUUID()
  , category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'epic'
  , value: 1000
  , inForce: true
}

function notice (fields: Record<string, unknown> = {}): {
  noticeId: string
  payload: Record<string, unknown>
} {
  return {
    noticeId: randomUUID()
    , payload: {
      rollId: randomUUID()
      , battleId: BATTLE_ID
      , farmerId: FARMER_ID
      , category: 'Deportiva'
      , impact: 'positive'
      , magnitude: 'epic'
      , evaluatedBy: 'ai'
      , evaluationId: randomUUID()
      , ...fields
    }
  }
}

function setUp (
  rules: ScoringRule[] = [SPORTS_EPIC]
  , detectAuraMoments: DetectAuraMoments = () => []
): {
  generate: ReturnType<typeof createGenerateEvent>
  store: InMemoryEventStore
  skills: InMemoryArmedSkills
  measures: RecordedMeasures
  logs: LogCapture
} {
  const store = createInMemoryEventStore()
  const logs = captureLogs()
  const skills = createInMemoryArmedSkills()
  const measures = recordMeasures()
  const generate = createGenerateEvent({
    store
    , rulesOf: async function rulesOf () {
      return await Promise.resolve(rules)
    }
    , applySkill: skills.applySkill
    , measures
    , logger: createLogger('debug', logs.destination)
    , detectAuraMoments
  })
  return { generate, store, skills, measures, logs }
}

describe('generating an Aura Event', function describeGenerate () {
  it('applies the rule of the battle, keeps why, and moves both scores'
    , async function generates () {
      const { generate, store } = setUp()
      const evaluated = notice()

      await generate(evaluated)

      expect(store.events).toMatchObject([{
        rollId: evaluated.payload.rollId
        , evaluatedBy: 'ai'
        , sourceId: evaluated.payload.evaluationId
        , battleRuleIds: [SPORTS_EPIC.id]
        , appliedRuleId: SPORTS_EPIC.id
        , baseValue: 1000
        , result: 1000
        , scoreBefore: 0
        , scoreAfter: 1000
      }])
      expect(store.scores.get(`${BATTLE_ID}/${FARMER_ID}`)).toBe(1000)
      expect(store.farmerScores.get(FARMER_ID)).toBe(1000)
      expect(store.closedNotices).toEqual([evaluated.noticeId])
    })

  it('generates the event in 0 when no rule of the battle matches'
    , async function generatesZero () {
      const { generate, store, measures } = setUp()

      await generate(notice({ magnitude: 'minor' }))

      expect(store.events).toMatchObject([{ appliedRuleId: null
        , baseValue: 0, scoreAfter: 0 }])
      expect(measures.processedOutcomes).toEqual([['created', false]])
    })

  it('does not add twice a repeated notice, and still closes it (R4)'
    , async function ignoresRepeated () {
      const { generate, store, measures } = setUp()
      const evaluated = notice()

      await generate(evaluated)
      await generate({ ...evaluated, noticeId: randomUUID() })

      expect(store.events).toHaveLength(1)
      expect(store.scores.get(`${BATTLE_ID}/${FARMER_ID}`)).toBe(1000)
      expect(store.closedNotices).toHaveLength(2)
      expect(measures.processedOutcomes)
        .toEqual([['created', true], ['repeated', false]])
    })

  it('keeps the score before and after of each event'
    , async function chains () {
      const { generate, store } = setUp()

      await generate(notice())
      await generate(notice())

      expect(store.events.map(({ scoreBefore, scoreAfter }) =>
        [scoreBefore, scoreAfter])).toEqual([[0, 1000], [1000, 2000]])
    })

  it('numbers the changes of each battle, and a repeated one takes none'
    , async function numbers () {
      const { generate, store } = setUp()
      const evaluated = notice()
      const otherBattle = randomUUID()

      await generate(evaluated)
      await generate({ ...evaluated, noticeId: randomUUID() })
      await generate(notice())
      await generate(notice({ battleId: otherBattle }))

      expect(store.events.map(({ battleId, sequence }) =>
        [battleId, sequence])).toEqual([[BATTLE_ID, 1], [BATTLE_ID, 2]
        , [otherBattle, 1]])
      expect(store.sequences.get(BATTLE_ID)).toBe(2)
    })

  it('saves the Aura Moments of each new change, with the scores before'
    , async function detects () {
      const contexts: AuraMomentContext[] = []
      const { generate, store } = setUp([SPORTS_EPIC]
        , function detectLeader (context) {
          contexts.push(context)
          return [{ kind: 'leader_change', battleId: context.change.battleId
            , farmerId: context.change.farmerId, changeKind: 'event'
            , changeId: context.change.id, sequence: context.change.sequence
            , detail: {} }]
        })
      const evaluated = notice()

      await generate(evaluated)
      await generate({ ...evaluated, noticeId: randomUUID() })
      await generate(notice())

      // The table is read before the row of the Farmer is created, so on its
      // first change the Farmer is not in it yet (features/
      // stage-6-aura-moments.md, Acuerdo, point 2).
      expect(contexts.map(({ standingsBefore, change }) =>
        [standingsBefore, change.sequence, change.amount])).toEqual([
        [[], 1, 1000]
        , [[{ farmerId: FARMER_ID, score: 1000 }], 2, 1000]
      ])
      expect(contexts.map(({ streakBefore, highestScore, rules }) =>
        [streakBefore.length, highestScore, rules])).toEqual([
        [0, 0, [SPORTS_EPIC]]
        , [1, 1000, [SPORTS_EPIC]]
      ])
      expect(store.auraMoments.map(({ changeId }) => changeId))
        .toEqual(store.events.map(({ id }) => id))
    })

  it('records a Moderator classification with its decision and Moderator'
    , async function recordsModerator () {
      const { generate, store } = setUp()
      const decisionId = randomUUID()
      const moderatorId = randomUUID()

      await generate(notice({ evaluatedBy: 'moderator', evaluationId: undefined
        , decisionId, moderatorId }))

      expect(store.events).toMatchObject([{ evaluatedBy: 'moderator'
        , sourceId: decisionId, moderatorId }])
    })

  it('counts nothing when the transaction fails (R7)'
    , async function countsAfterCommit () {
      const { generate, store, measures } = setUp()
      store.closeNotice = async function failToClose () {
        return await Promise.reject(new Error('connection lost'))
      }

      await expect(generate(notice())).rejects.toThrow('connection lost')
      expect(measures.processedOutcomes).toEqual([])
      expect(measures.lags).toEqual([])
    })

  it('measures how long the notice of each new event waited, and not of a '
    + 'repeated one (R7)', async function measuresLag () {
    const { generate, measures } = setUp()
    const evaluated = notice()

    await generate(evaluated)
    await generate({ ...evaluated, noticeId: randomUUID() })
    await generate(evaluated)

    expect(measures.lags).toEqual([NOTICE_WAIT])
  })

  it('closes a notice without a valid origin, with one error and no event'
    , async function closesInvalid () {
      const { generate, store, logs } = setUp()
      const invalid = notice({ evaluationId: 'not-a-uuid' })

      await generate(invalid)

      expect(store.closedNotices).toEqual([invalid.noticeId])
      expect(store.events).toEqual([])
      expect(logs.lines.filter(({ level }) => level === 'error'))
        .toEqual([expect.objectContaining({ noticeId: invalid.noticeId })])
    })
})

describe('generating an Aura Event with a Skill (F9, F16)'
  , function describeWithSkill () {
    const DOUBLE_AURA = {
      skillId: randomUUID()
      , name: 'Double Aura'
      , effect: 'MULTIPLY' as const
      , effectValue: 2
      , conditions: { category: null, impact: null, magnitude: null }
    }

    it('moves the score by the result of the Skill and keeps its snapshot'
      , async function appliesSkill () {
        const { generate, store, skills } = setUp()
        const evaluated = notice()
        skills.armed.set(String(evaluated.payload.rollId), DOUBLE_AURA)

        await generate(evaluated)

        expect(skills.uses).toEqual([expect.objectContaining({
          rollId: evaluated.payload.rollId, baseValue: 1000 }) as unknown])
        expect(store.events).toMatchObject([{ baseValue: 1000, result: 2000
          , appliedSkill: DOUBLE_AURA, scoreAfter: 2000 }])
        expect(store.farmerScores.get(FARMER_ID)).toBe(2000)
      })

    it('keeps the base value when no Skill is armed'
      , async function withoutSkill () {
        const { generate, store } = setUp()

        await generate(notice())

        expect(store.events).toMatchObject([{ result: 1000
          , appliedSkill: null }])
      })

    it('does not apply the Skill again for a repeated notice (R4)'
      , async function repeatsWithSkill () {
        const { generate, store, skills } = setUp()
        const evaluated = notice()
        skills.armed.set(String(evaluated.payload.rollId), DOUBLE_AURA)

        await generate(evaluated)
        await generate({ ...evaluated, noticeId: randomUUID() })

        expect(store.events).toHaveLength(1)
        expect(store.farmerScores.get(FARMER_ID)).toBe(2000)
      })
  })
