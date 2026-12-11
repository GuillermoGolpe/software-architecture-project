import type { Combination } from '../../rules/index'
import {
  appliesTo
  , applyEffect
  , isOnSale
  , isSecondChance
  , type SkillSnapshot
  , snapshotOf
} from '../domain/skill'
import type {
  ArmedSkill
  , ReservationStore
  , SkillRepository
  , SkillTransaction
} from './ports'

// A classified roll with the base value its rules gave.
export interface SkillUse extends Combination {
  rollId: string
  baseValue: number
}

// The value of the event and the Skill that produced it, if one applied.
export interface SkillOutcome {
  result: number
  appliedSkill: SkillSnapshot | null
}

// The life of the Skill armed in a roll (F16, F9, F18, ADR-0011): aura-rolls
// reserves it, scoring applies it and gives it back when it compensates the
// event, and evaluation releases it, each in its own transaction.
export interface SkillReservations {
  // false when the Skill cannot be armed: it does not exist, is disabled,
  // out of its period or a Second Chance, or the Farmer has no unit of it.
  reserve: (
    skill: ArmedSkill
    , transaction: SkillTransaction
  ) => Promise<boolean>
  // The Skill armed in the roll, or null.
  skillOfRoll: (
    rollId: string
    , transaction: SkillTransaction
  ) => Promise<string | null>
  // Consumes the unit if the Skill applies and is consumable, and releases
  // it otherwise. Without a reserved Skill, the result is the base value.
  apply: (
    use: SkillUse
    , transaction: SkillTransaction
  ) => Promise<SkillOutcome>
  // For a rejected roll, which never gets an event.
  release: (rollId: string, transaction: SkillTransaction) => Promise<void>
  // For a roll whose event is compensated, by a dispute annulment or by
  // Second Chance: the effect is gone, so the unit goes back to the Farmer
  // (F16, F18, ADR-0015).
  giveBack: (rollId: string, transaction: SkillTransaction) => Promise<void>
  // Spends a unit of a Second Chance, which is never armed, and returns it
  // as it was; null when it is not a Second Chance, is disabled, out of its
  // period, or the Farmer has no unit of it (F16, ADR-0016).
  spendSecondChance: (
    use: SecondChanceUse
    , transaction: SkillTransaction
  ) => Promise<SkillSnapshot | null>
}

export interface SecondChanceUse {
  farmerId: string
  skillId: string
}

// The period is checked again when the roll is processed, since the Skill
// can expire while the roll waits in the queue (ADR-0011, point 8).
// Second Chance is never armed: it reprocesses a roll already processed,
// with its own flow (D4 of features/stage-8-skill-reservation.md).
export function createSkillReservations (
  skills: Pick<SkillRepository, 'findById'>
  , store: ReservationStore
): SkillReservations {
  return {
    reserve: async function reserve (armed, transaction) {
      const skill = await skills.findById(armed.skillId, transaction)
      if (skill === null || isSecondChance(skill)
        || !isOnSale(skill, new Date())) {
        return false
      }
      return await store.reserveUnit(armed, transaction)
    }
    , skillOfRoll: store.skillOfRoll
    , apply: async function apply (use, transaction) {
      const unused = { result: use.baseValue, appliedSkill: null }
      const skillId = await store.lockReserved(use.rollId, transaction)
      if (skillId === null) {
        return unused
      }
      const skill = await skills.findById(skillId, transaction)
      if (skill === null) {
        throw new Error(`The reserved Skill ${skillId} does not exist`)
      }
      if (!appliesTo(skill, use, new Date())) {
        await store.settle(use.rollId, 'RELEASED', transaction)
        return unused
      }
      await store.settle(use.rollId
        , skill.consumable ? 'CONSUMED' : 'RELEASED', transaction)
      return {
        result: applyEffect(skill, use.baseValue)
        , appliedSkill: snapshotOf(skill)
      }
    }
    , release: async function release (rollId, transaction) {
      await store.settle(rollId, 'RELEASED', transaction)
    }
    , giveBack: store.giveBack
    // A Second Chance that is not consumable is never spent, but the
    // Farmer still has to own it.
    , spendSecondChance: async function spendSecondChance (use, transaction) {
      const skill = await skills.findById(use.skillId, transaction)
      if (skill === null || !isSecondChance(skill)
        || !isOnSale(skill, new Date())) {
        return null
      }
      const spent = await store.spendUnit({ ...use
        , consumable: skill.consumable }, transaction)
      return spent ? snapshotOf(skill) : null
    }
  }
}
