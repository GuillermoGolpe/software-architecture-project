import {
  definitionOf
  , isOnSale
  , isSecondChance
  , isValidDefinition
  , type NewSkill
  , type Skill
  , type SkillChanges
  , type SkillDefinition
} from '../domain/skill'
import type { Change, FindCategory, SkillRepository } from './ports'

export type SkillsFailure =
  | 'SKILL_NOT_FOUND'
  | 'SKILL_NAME_TAKEN'
  | 'UNKNOWN_CATEGORY'
  | 'INVALID_SKILL'
  | 'SECOND_CHANCE_NOT_EDITABLE'

export class SkillsError extends Error {
  readonly reason: SkillsFailure

  constructor (reason: SkillsFailure) {
    super(`Skills change failed: ${reason}`)
    this.name = 'SkillsError'
    this.reason = reason
  }
}

// What the Admin does with Skills (F13, ADR-0011), and the store that any
// user sees. Every change is recorded in operations (R6).
export interface ManageSkills {
  listStore: (now: Date) => Promise<Skill[]>
  listAll: () => Promise<Skill[]>
  create: (skill: NewSkill, change: Change) => Promise<Skill>
  update: (
    id: string
    , changes: SkillChanges
    , change: Change
  ) => Promise<Skill>
  setEnabled: (
    id: string
    , enabled: boolean
    , change: Change
  ) => Promise<Skill>
}

export function createManageSkills (
  skills: SkillRepository
  , findCategory: FindCategory
): ManageSkills {
  // A condition names a category of rules, kept as the category has it.
  async function withKnownCategory<T extends SkillDefinition> (
    definition: T
  ): Promise<T> {
    const { category } = definition.conditions
    if (category === null) {
      return definition
    }
    const name = await findCategory(category)
    if (name === null) {
      throw new SkillsError('UNKNOWN_CATEGORY')
    }
    return { ...definition
      , conditions: { ...definition.conditions, category: name } }
  }

  return {
    listStore: async function listStore (now) {
      return (await skills.list()).filter((skill) => isOnSale(skill, now))
    }
    , listAll: skills.list
    , create: async function create (skill, change) {
      const result = await skills.create(await withKnownCategory(skill)
        , change)
      if (result.status === 'name-taken') {
        throw new SkillsError('SKILL_NAME_TAKEN')
      }
      return result.skill
    }
    // The changes apply over the Skill as it is, and the result has to be a
    // valid Skill as a whole: a new effect may need a new value.
    , update: async function update (id, changes, change) {
      const current = await skills.findById(id)
      if (current === null) {
        throw new SkillsError('SKILL_NOT_FOUND')
      }
      const changed = { ...definitionOf(current), ...changes }
      // Second Chance is never reserved, which keeps its inventory out of
      // the locks of the event worker (ADR-0016, point 4).
      if (isSecondChance(current) !== isSecondChance(changed)) {
        throw new SkillsError('SECOND_CHANCE_NOT_EDITABLE')
      }
      if (!isValidDefinition(changed)) {
        throw new SkillsError('INVALID_SKILL')
      }
      const result = await skills.update(id, await withKnownCategory(changed)
        , change)
      if (result.status !== 'updated') {
        throw new SkillsError(result.status === 'not-found'
          ? 'SKILL_NOT_FOUND'
          : 'SKILL_NAME_TAKEN')
      }
      return result.skill
    }
    , setEnabled: async function setEnabled (id, enabled, change) {
      const result = await skills.setEnabled(id, enabled, change)
      if (result.status === 'not-found') {
        throw new SkillsError('SKILL_NOT_FOUND')
      }
      return result.skill
    }
  }
}
