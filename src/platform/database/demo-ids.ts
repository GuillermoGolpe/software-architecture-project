// Ids that demo data in several places refers to, kept apart from the demo
// credentials and the seed logic so the running API never loads those.
export const DEMO_FARMER_ID = '6f1c2a40-0000-4000-8000-0000000000f1'

// The battles that bruno/aura-rolls/, ai-failures/ and moderation/ roll in
// (activeBattleId and finishedBattleId in bruno/environments/local.bru).
export const DEMO_ACTIVE_BATTLE_ID = '6f1c2a40-0000-4000-8000-000000000001'
export const DEMO_FINISHED_BATTLE_ID = '6f1c2a40-0000-4000-8000-000000000002'

// The scoring rules of the demo, which the demo battle in progress took
// (ADR-0010). Fixed, so battles and Bruno can name them.
export const DEMO_RULE_IDS = {
  sportsEpic: '6f1c2a40-0000-4000-8000-0000000000a1'
  , sportsMinor: '6f1c2a40-0000-4000-8000-0000000000a2'
  , academicHigh: '6f1c2a40-0000-4000-8000-0000000000a3'
  , cringeMedium: '6f1c2a40-0000-4000-8000-0000000000a4'
} as const

// The Skills of the demo store, the examples of the letter (ADR-0011).
// Fixed, so bruno/purchases/ can buy them.
export const DEMO_SKILL_IDS = {
  doubleAura: '6f1c2a40-0000-4000-8000-0000000000b1'
  , auraShield: '6f1c2a40-0000-4000-8000-0000000000b2'
  , secondChance: '6f1c2a40-0000-4000-8000-0000000000b3'
  , antiCringe: '6f1c2a40-0000-4000-8000-0000000000b4'
} as const
