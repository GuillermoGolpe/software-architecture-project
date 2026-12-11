import type { AuraRoll, UsedSecondChance } from '../../aura-rolls/index'
import type { DisputeOfEvent } from '../../disputes/index'
import type { RecordedEvaluation } from '../../evaluation/index'
import type { ScoringRule } from '../../rules/index'
import type { AuraEvent, ScoreChange } from '../../scoring/index'
import type { FarmerScoring, HistoryReads } from './ports'

// A change of the score with what explains it: the roll, the evaluation of
// the AI or the Moderator, the rule that set the base value (null when none
// matched, which is worth 0) and the event, whose Skill is the snapshot it
// kept (F19, R5, ADR-0011). An event is corrected by a dispute that annuls
// it or by a Second Chance (F16, F18): each change of the event, and the
// compensation, carry its disputes and its Second Chance.
export interface ExplainedChange {
  change: ScoreChange
  event: AuraEvent
  roll: AuraRoll
  evaluation: RecordedEvaluation
  appliedRule: ScoringRule | null
  disputes: DisputeOfEvent[]
  secondChance: UsedSecondChance | null
}

export interface FarmerHistory {
  farmerId: string
  // The global score, the same as in the global ranking (F12).
  score: number
  // The newest first, in every battle.
  changes: ExplainedChange[]
  // What to send as before for the next page, or null at the first change:
  // the history is read whole a page at a time (criteria.md).
  next: string | null
}

export type GetFarmerHistory = (
  farmerId: string
  , limit: number
  , before: string | null
) => Promise<FarmerHistory>

function byId<T extends { id: string }> (items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]))
}

function unique (ids: string[]): string[] {
  return [...new Set(ids)]
}

// Each module is read once for every change at the same time, so the
// history makes the same queries whatever its length (ADR-0014).
export function createGetFarmerHistory (
  scoring: FarmerScoring
  , reads: HistoryReads
): GetFarmerHistory {
  return async function getFarmerHistory (farmerId, limit, before) {
    // One more than the page says whether there is a next one.
    const [ranking, read] = await Promise.all([scoring.globalRanking()
      , scoring.changesOfFarmer(farmerId, limit + 1, before)])
    const changes = read.slice(0, limit)
    const events = changes.map(({ event }) => event)
    const eventIds = unique(events.map(({ id }) => id))
    const [rolls, evaluations, rules, disputes, secondChances]
      = await Promise.all([
        reads.findRolls(unique(events.map(({ rollId }) => rollId)))
        , reads.findEvaluations(unique(events.map(({ sourceId }) =>
          sourceId)))
        , reads.findRules(unique(events.flatMap(({ appliedRuleId }) =>
          appliedRuleId === null ? [] : [appliedRuleId])))
        , reads.findDisputes(eventIds)
        , reads.findSecondChances(eventIds)
      ])
    const [rollsById, evaluationsById, rulesById] = [byId(rolls)
      , byId(evaluations), byId(rules)]

    return {
      farmerId
      , score: ranking.find((entry) => entry.farmerId === farmerId)?.score
        ?? 0
      , changes: changes.map(function explain ({ change, event }) {
        const roll = rollsById.get(event.rollId)
        const evaluation = evaluationsById.get(event.sourceId)
        const appliedRule = event.appliedRuleId === null
          ? null
          : rulesById.get(event.appliedRuleId)
        if (roll === undefined || evaluation === undefined
          || appliedRule === undefined) {
          throw new Error(`The event ${event.id} lacks its roll, its `
            + 'evaluation or its rule')
        }
        return {
          change
          , event
          , roll
          , evaluation
          , appliedRule
          , disputes: disputes.filter(({ eventId }) => eventId === event.id)
          , secondChance: secondChances.find(({ eventId }) =>
            eventId === event.id) ?? null
        }
      })
      , next: read.length > limit ? changes[limit - 1].change.id : null
    }
  }
}
