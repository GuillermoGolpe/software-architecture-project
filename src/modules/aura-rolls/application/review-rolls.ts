import type { AuraRoll, ReviewOutcome } from '../domain/aura-roll'
import type {
  AuraRollRepository
  , BattleParticipation
  , RollTransaction
} from './ports'

// What the moderation of evaluation needs from the rolls in review (F17). A
// moderator never sees nor moderates the rolls of a battle they take part in
// (feature stage-4-moderation, D3).
export interface ReviewRolls {
  findById: (id: string) => Promise<AuraRoll | null>
  listInReview: (moderatorId: string, limit: number) => Promise<AuraRoll[]>
  takesPart: (battleId: string, userId: string) => Promise<boolean>
  leaveReview: (
    id: string
    , outcome: ReviewOutcome
    , transaction: RollTransaction
  ) => Promise<boolean>
}

export function createReviewRolls (
  rolls: AuraRollRepository
  , battles: BattleParticipation
): ReviewRolls {
  return {
    findById: rolls.findById
    , listInReview: async function listInReview (moderatorId, limit) {
      return await rolls.listInReview(await battles.battlesOf(moderatorId)
        , limit)
    }
    , takesPart: async function takesPart (battleId, userId) {
      return (await battles.battlesOf(userId)).includes(battleId)
    }
    , leaveReview: rolls.leaveReview
  }
}
