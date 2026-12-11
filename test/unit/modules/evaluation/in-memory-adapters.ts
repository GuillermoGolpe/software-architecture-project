import { randomUUID } from 'node:crypto'
import type {
  AiAnswer
  , AiEvaluator
  , AiRequest
  , CategoryCatalog
  , EvaluationStore
  , NewEvaluation
  , NewInvalidAnswer
  , NewModerationDecision
  , ReleaseSkill
  , RollEvaluated
  , ThresholdChange
} from '../../../../src/modules/evaluation/application/ports'
import type {
  Category
} from '../../../../src/modules/evaluation/domain/ai-evaluation'

// The seconds every notice waited, in the store in memory.
export const NOTICE_WAIT = 2

// The AI in memory (ADR-0006): it gives the answers in order, or throws an
// Error in the list as the component does when the AI is down. It keeps the
// requests to check what the AI got.
export function createInMemoryEvaluator (
  answers: Array<AiAnswer | Error>
): AiEvaluator & { requests: AiRequest[] } {
  const requests: AiRequest[] = []
  return {
    requests
    , evaluate: async function evaluate (request) {
      await Promise.resolve()
      requests.push(request)
      const answer = answers.shift()
      if (answer === undefined) {
        throw new Error('No answer left for the AI in memory')
      }
      if (answer instanceof Error) {
        throw answer
      }
      return answer
    }
  }
}

export function createInMemoryCategories (
  categories: Category[]
): CategoryCatalog {
  return {
    list: function list () {
      return Promise.resolve(categories)
    }
  }
}

export interface InMemoryEvaluationStore extends EvaluationStore {
  confidenceThreshold: number
  evaluations: Array<NewEvaluation & { id: string }>
  invalidAnswers: NewInvalidAnswer[]
  published: RollEvaluated[]
  closedNotices: string[]
  thresholdChanges: ThresholdChange[]
  decisions: Array<NewModerationDecision & { id: string }>
}

// The tables of evaluation in memory, for the unit tests (AGENTS.md,
// "Pruebas"). A transaction keeps nothing if its work throws.
export function createInMemoryEvaluationStore (
  confidenceThreshold: number
): InMemoryEvaluationStore {
  const pending: Array<() => void> = []

  // Kept until the transaction ends well.
  function later<Item> (list: Item[], item: Item): Promise<void> {
    pending.push(function add () {
      list.push(item)
    })
    return Promise.resolve()
  }

  const store: InMemoryEvaluationStore = {
    confidenceThreshold
    , evaluations: []
    , invalidAnswers: []
    , published: []
    , closedNotices: []
    , thresholdChanges: []
    , decisions: []
    , runInTransaction: async function runInTransaction (work) {
      try {
        const result = await work({})
        for (const change of pending.splice(0)) {
          change()
        }
        return result
      } catch (error) {
        pending.splice(0)
        throw error
      }
    }
    , findConfidenceThreshold: function findConfidenceThreshold () {
      return Promise.resolve(store.confidenceThreshold)
    }
    , changeConfidenceThreshold: function changeConfidenceThreshold (change) {
      store.confidenceThreshold = change.value
      store.thresholdChanges.push(change)
      return Promise.resolve()
    }
    , findInvalidAnswers: function findInvalidAnswers (rollId) {
      const answers = store.invalidAnswers
        .filter((answer) => answer.rollId === rollId)
      return Promise.resolve({
        count: answers.length
        , lastReason: answers.at(-1)?.reason ?? null
      })
    }
    , saveInvalidAnswer: function saveInvalidAnswer (answer) {
      store.invalidAnswers.push(answer)
      return Promise.resolve()
    }
    , saveEvaluation: async function saveEvaluation (evaluation) {
      const id = randomUUID()
      await later(store.evaluations, { ...evaluation, id })
      return id
    }
    , publishRollEvaluated: async function publishRollEvaluated (notice) {
      await later(store.published, notice)
    }
    // Keeps every call. Every notice waited NOTICE_WAIT seconds; an already
    // closed one returns null, as the port says.
    , closeNotice: async function closeNotice (noticeId) {
      const closed = store.closedNotices.includes(noticeId)
      await later(store.closedNotices, noticeId)
      return closed ? null : NOTICE_WAIT
    }
    , findLastAiAnswers: function findLastAiAnswers (rollIds) {
      return Promise.resolve(rollIds.map(function lastAnswer (rollId) {
        const last = store.evaluations
          .findLast((evaluation) => evaluation.rollId === rollId)
        return {
          rollId
          , lastEvaluation: last === undefined
            ? null
            : {
              category: last.evaluation.category
              , impact: last.evaluation.impact
              , magnitude: last.evaluation.magnitude
              , confidence: last.evaluation.confidence
            }
          , invalidReasons: store.invalidAnswers
            .filter((answer) => answer.rollId === rollId)
            .map(({ reason }) => reason)
        }
      }))
    }
    , saveModerationDecision: async function saveModerationDecision (
      decision
    ) {
      const id = randomUUID()
      await later(store.decisions, { ...decision, id })
      return id
    }
  }
  return store
}

export interface ReleasedSkills {
  // The rolls whose Skill was released.
  rollIds: string[]
  releaseSkill: ReleaseSkill
}

export function recordReleasedSkills (): ReleasedSkills {
  const rollIds: string[] = []
  return {
    rollIds
    , releaseSkill: async function releaseSkill (rollId) {
      rollIds.push(rollId)
      await Promise.resolve()
    }
  }
}
