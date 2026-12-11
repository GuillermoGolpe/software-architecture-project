import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createPostgresSkillRepository
} from '../../../../src/modules/skills/adapters/persistence/postgres-skills'
import type {
  SkillRepository
} from '../../../../src/modules/skills/application/ports'
import type { NewSkill } from '../../../../src/modules/skills/domain/skill'
import { createTestDatabase } from '../../test-database'

// Each test uses Skills with their own name, so the shared test database
// needs no cleaning (ADR-0002).
describe('Skills in Postgres', function describeSkills () {
  let database: Sequelize
  let repository: SkillRepository

  beforeAll(function connect () {
    database = createTestDatabase()
    repository = createPostgresSkillRepository(database)
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  function change (): { adminId: string, requestId: string } {
    return { adminId: randomUUID(), requestId: randomUUID() }
  }

  function aShield (): NewSkill {
    return {
      name: `Shield ${randomUUID()}`
      , description: 'Reduce el siguiente evento negativo'
      , price: 400
      , validFrom: new Date('2026-01-01T00:00:00.000Z')
      , validUntil: new Date('2027-01-01T00:00:00.000Z')
      , effect: 'SHIELD'
      , effectValue: 50
      , conditions: { category: null, impact: 'negative', magnitude: 'epic' }
      , consumable: true
    }
  }

  async function createShield (): Promise<string> {
    const result = await repository.create(aShield(), change())
    if (result.status !== 'created') {
      throw new Error('The Skill was not created')
    }
    return result.skill.id
  }

  async function actionsOn (skillId: string): Promise<string[]> {
    const rows = await database.query<{ action: string }>(`SELECT action
      FROM operations WHERE entity_id = $1 ORDER BY id`
    , { bind: [skillId], type: QueryTypes.SELECT })
    return rows.map(({ action }) => action)
  }

  it('saves and reads a Skill as the domain has it', async function reads () {
    const skill = aShield()
    const result = await repository.create(skill, change())
    if (result.status !== 'created') {
      throw new Error('The Skill was not created')
    }

    const { id, enabled, consumable, ...definition } = result.skill
    expect(await repository.findById(id)).toEqual(result.skill)
    expect({ ...definition, consumable }).toEqual(skill)
    expect(enabled).toBe(true)
  })

  it('records who created, modified, disabled and enabled it, once each '
    + '(R6, R4)', async function records () {
    const id = await createShield()
    const skill = await repository.findById(id)
    if (skill === null) {
      throw new Error('The Skill was not found')
    }

    await repository.update(id, { ...skill, price: 350 }, change())
    await repository.setEnabled(id, false, change())
    await repository.setEnabled(id, false, change())
    await repository.setEnabled(id, true, change())

    expect(await actionsOn(id)).toEqual(['SKILL_CREATED', 'SKILL_MODIFIED'
      , 'SKILL_DISABLED', 'SKILL_ENABLED'])
  })

  it('refuses a name another Skill has, in any case', async function names () {
    const skill = aShield()
    await repository.create(skill, change())
    const otherId = await createShield()
    const other = await repository.findById(otherId)
    if (other === null) {
      throw new Error('The Skill was not found')
    }

    expect(await repository.create(
      { ...skill, name: skill.name.toUpperCase() }, change()))
      .toEqual({ status: 'name-taken' })
    expect(await repository.update(otherId
      , { ...other, name: skill.name.toLowerCase() }, change()))
      .toEqual({ status: 'name-taken' })
  })

  it('rejects changing consumable in the database (ADR-0011)'
    , async function fixesConsumable () {
      const id = await createShield()

      await expect(database.query(
        'UPDATE skills SET consumable = false WHERE id = $1'
        , { bind: [id] })).rejects.toThrow('consumable is fixed')
    })

  it('rejects an effect value out of its range in the database'
    , async function checksValue () {
      const id = await createShield()

      await expect(database.query(
        'UPDATE skills SET effect_value = 150 WHERE id = $1'
        , { bind: [id] })).rejects.toThrow()
    })

  it('takes the highest multiplier and rejects one over it in the database'
    , async function capsMultiplier () {
      const id = await createShield()
      const setMultiplier = async (value: number): Promise<unknown> =>
        await database.query(`UPDATE skills
          SET effect = 'MULTIPLY', effect_value = $2 WHERE id = $1`
        , { bind: [id, value] })

      await setMultiplier(2000)
      await expect(setMultiplier(2001)).rejects
        .toThrow('skills_multiplier_cap')
    })

  it('rejects an effect without a value in the database'
    , async function requiresValue () {
      const id = await createShield()

      await expect(database.query(
        'UPDATE skills SET effect_value = NULL WHERE id = $1'
        , { bind: [id] })).rejects.toThrow('skills_effect_value_present')
    })
})
