import { randomUUID } from 'node:crypto'
import type { AuraRoll } from '../../../../../src/modules/aura-rolls/index'
import type {
  RecordedEvaluation
} from '../../../../../src/modules/evaluation/index'
import {
  createGetFarmerHistory
} from '../../../../../src/modules/farmers/application/farmer-history'
import type { ScoringRule } from '../../../../../src/modules/rules/index'
import type {
  AuraEvent
  , FarmerChange
  , ScoreChange
} from '../../../../../src/modules/scoring/index'
import {
  createInMemoryFarmerScoring
  , createInMemoryHistoryReads
  , type InMemoryFarmerScoring
  , type InMemoryHistoryReads
} from '../in-memory-adapters'

const FARMER = randomUUID()
const BATTLE = randomUUID()

interface Scene {
  scoring: InMemoryFarmerScoring
  reads: InMemoryHistoryReads
}

function createScene (): Scene {
  return { scoring: createInMemoryFarmerScoring()
    , reads: createInMemoryHistoryReads() }
}

function rollOf (description: string): AuraRoll {
  return { id: randomUUID(), battleId: BATTLE, farmerId: FARMER
    , description, evidence: null, status: 'EVALUATED'
    , registeredAt: new Date(), inReviewSince: null }
}

function ruleOf (value: number): ScoringRule {
  return { id: randomUUID(), category: 'Deportiva', impact: 'positive'
    , magnitude: 'epic', value, inForce: true }
}

function aiEvaluationOf (roll: AuraRoll): RecordedEvaluation {
  return { by: 'ai', id: randomUUID(), rollId: roll.id
    , category: 'Deportiva', impact: 'positive', magnitude: 'epic'
    , confidence: 0.97, suggestedScore: 920, evaluatedAt: new Date() }
}

function moderatorEvaluationOf (roll: AuraRoll): RecordedEvaluation {
  return { by: 'moderator', id: randomUUID(), rollId: roll.id
    , category: 'Social', impact: 'negative', magnitude: 'medium'
    , moderatorId: randomUUID(), evaluatedAt: new Date() }
}

function eventOf (
  roll: AuraRoll
  , evaluation: RecordedEvaluation
  , rule: ScoringRule | null
  , changes: Partial<AuraEvent> = {}
): AuraEvent {
  return { id: randomUUID(), rollId: roll.id, battleId: BATTLE
    , farmerId: FARMER, category: evaluation.category
    , impact: evaluation.impact, magnitude: evaluation.magnitude
    , evaluatedBy: evaluation.by, sourceId: evaluation.id
    , moderatorId: evaluation.by === 'moderator'
      ? evaluation.moderatorId
      : null
    , sequence: 1, battleRuleIds: rule === null ? [] : [rule.id]
    , appliedRuleId: rule?.id ?? null, baseValue: rule?.value ?? 0
    , result: rule?.value ?? 0, appliedSkill: null, scoreBefore: 0
    , scoreAfter: rule?.value ?? 0, createdAt: new Date()
    , invalidatedAt: null, ...changes }
}

function changeOf (event: AuraEvent): FarmerChange {
  return { event, change: { kind: 'event', id: event.id
    , eventId: event.id, battleId: BATTLE, farmerId: FARMER
    , sequence: event.sequence, amount: event.result
    , scoreBefore: event.scoreBefore, scoreAfter: event.scoreAfter
    , createdAt: event.createdAt } }
}

// Saves an event with its roll, its evaluation and its rule, as the other
// modules would have them.
function keepEvent (
  scene: Scene
  , rule: ScoringRule | null
  , changes: Partial<AuraEvent> = {}
): AuraEvent {
  const roll = rollOf('Marcó el punto ganador desde mitad de cancha')
  const evaluation = aiEvaluationOf(roll)
  const event = eventOf(roll, evaluation, rule, changes)
  scene.reads.rolls.push(roll)
  scene.reads.evaluations.push(evaluation)
  if (rule !== null) {
    scene.reads.rules.push(rule)
  }
  return event
}

describe('the history of a Farmer', function describeFarmerHistory () {
  it('explains each change with its roll, evaluation, rule and Skill'
    , async function explains () {
      const scene = createScene()
      const rule = ruleOf(1000)
      const skill = { skillId: randomUUID(), name: 'Double Aura'
        , effect: 'MULTIPLY' as const, effectValue: 2
        , conditions: { category: null, impact: null, magnitude: null } }
      const event = keepEvent(scene, rule, { result: 2000, scoreAfter: 2000
        , appliedSkill: skill })
      scene.scoring.changes.push(changeOf(event))
      scene.scoring.scores.push({ farmerId: FARMER, score: 2000 })

      const history = await createGetFarmerHistory(scene.scoring
        , scene.reads)(FARMER, 10, null)

      expect(history.farmerId).toBe(FARMER)
      expect(history.score).toBe(2000)
      expect(history.changes).toEqual([{ change: changeOf(event).change
        , event, roll: scene.reads.rolls[0]
        , evaluation: scene.reads.evaluations[0], appliedRule: rule
        , disputes: [], secondChance: null }])
      expect(history.changes[0].event.appliedSkill).toEqual(skill)
    })

  it('explains a compensation with the event it corrects'
    , async function explainsCompensation () {
      const scene = createScene()
      const event = keepEvent(scene, ruleOf(1000))
      const compensation: ScoreChange = { ...changeOf(event).change
        , kind: 'compensation', id: randomUUID(), sequence: 2, amount: -1000
        , scoreBefore: 1000, scoreAfter: 0 }
      scene.scoring.changes.push({ change: compensation, event }
        , changeOf(event))

      const history = await createGetFarmerHistory(scene.scoring
        , scene.reads)(FARMER, 10, null)

      expect(history.changes.map(({ change }) => change.kind))
        .toEqual(['compensation', 'event'])
      expect(history.changes[0].event.id).toBe(event.id)
    })

  // The compensation and the event it corrects say why: a dispute that a
  // Moderator annulled, or a Second Chance (F16, F18).
  it('explains a correction with its dispute and its Second Chance'
    , async function explainsCorrections () {
      const scene = createScene()
      const annulled = keepEvent(scene, ruleOf(1000))
      const reprocessed = keepEvent(scene, ruleOf(1000))
      const other = keepEvent(scene, ruleOf(1000))
      const disputeId = randomUUID()
      const dispute = { id: disputeId, eventId: annulled.id
        , battleId: BATTLE, farmerId: randomUUID(), reason: 'No pasó'
        , createdAt: new Date()
        , resolution: { id: randomUUID(), disputeId
          , moderatorId: randomUUID(), decision: 'ANNULLED' as const
          , resolvedAt: new Date() } }
      const secondChance = { id: randomUUID(), rollId: reprocessed.rollId
        , eventId: reprocessed.id, farmerId: FARMER
        , skill: { name: 'Second Chance' }, usedAt: new Date() }
      scene.reads.disputes.push(dispute)
      scene.reads.secondChances.push(secondChance)
      scene.scoring.changes.push(changeOf(annulled), changeOf(reprocessed)
        , changeOf(other))

      const history = await createGetFarmerHistory(scene.scoring
        , scene.reads)(FARMER, 10, null)

      expect(history.changes.map(({ disputes, secondChance: used }) =>
        [disputes, used])).toEqual([[[dispute], null], [[], secondChance]
        , [[], null]])
    })

  it('explains an event a Moderator classified, with who it was'
    , async function explainsModerator () {
      const scene = createScene()
      const roll = rollOf('Intentó una entrada triunfal y se cayó')
      const evaluation = moderatorEvaluationOf(roll)
      const rule: ScoringRule = { ...ruleOf(0), category: 'Social'
        , impact: 'negative', magnitude: 'medium', value: -200 }
      const event = eventOf(roll, evaluation, rule)
      scene.reads.rolls.push(roll)
      scene.reads.evaluations.push(evaluation)
      scene.reads.rules.push(rule)
      scene.scoring.changes.push(changeOf(event))

      const [change] = (await createGetFarmerHistory(scene.scoring
        , scene.reads)(FARMER, 10, null)).changes

      expect(change.event.evaluatedBy).toBe('moderator')
      expect(change.event.moderatorId).toBe(evaluation.by === 'moderator'
        ? evaluation.moderatorId
        : null)
      expect(change.evaluation).toEqual(evaluation)
      expect(change.appliedRule).toEqual(rule)
    })

  it('explains an event no rule matched, worth 0, without a rule'
    , async function explainsUnruled () {
      const scene = createScene()
      scene.scoring.changes.push(changeOf(keepEvent(scene, null)))

      const [change] = (await createGetFarmerHistory(scene.scoring
        , scene.reads)(FARMER, 10, null)).changes

      expect(change.appliedRule).toBeNull()
      expect(change.event.result).toBe(0)
    })

  it('reads each module once, whatever the number of changes'
    , async function readsOnce () {
      const scene = createScene()
      const rule = ruleOf(1000)
      scene.scoring.changes.push(changeOf(keepEvent(scene, rule))
        , changeOf(keepEvent(scene, rule)), changeOf(keepEvent(scene, rule)))

      await createGetFarmerHistory(scene.scoring, scene.reads)(FARMER, 10, null)

      expect(scene.reads.asked).toHaveLength(5)
      expect(scene.reads.asked[2]).toEqual([rule.id])
      expect(scene.scoring.limits).toEqual([11])
    })

  it('reads the whole history a page at a time, with next until the first '
    + 'change', async function pages () {
    const scene = createScene()
    const rule = ruleOf(1000)
    const [third, second, first] = [keepEvent(scene, rule)
      , keepEvent(scene, rule), keepEvent(scene, rule)].map(changeOf)
    scene.scoring.changes.push(third, second, first)
    const getHistory = createGetFarmerHistory(scene.scoring, scene.reads)

    const page = await getHistory(FARMER, 2, null)
    const last = await getHistory(FARMER, 2, page.next)

    expect(page.changes.map(({ change }) => change.id))
      .toEqual([third.change.id, second.change.id])
    expect(page.next).toBe(second.change.id)
    expect(last.changes.map(({ change }) => change.id))
      .toEqual([first.change.id])
    expect(last.next).toBeNull()
  })

  it('has score 0 and no changes for a Farmer without changes'
    , async function empty () {
      const scene = createScene()
      expect(await createGetFarmerHistory(scene.scoring, scene.reads)(FARMER
        , 10, null)).toEqual({ farmerId: FARMER, score: 0, changes: []
        , next: null })
    })

  it('fails loudly when a module lacks a part of an event'
    , async function failsLoudly () {
      const scene = createScene()
      const event = keepEvent(scene, ruleOf(1000))
      scene.reads.rolls.length = 0
      scene.scoring.changes.push(changeOf(event))

      await expect(createGetFarmerHistory(scene.scoring, scene.reads)(FARMER
        , 10, null)).rejects.toThrow(event.id)
    })
})
