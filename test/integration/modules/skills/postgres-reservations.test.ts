import { randomUUID } from 'node:crypto'
import type { Sequelize } from 'sequelize'
import type {
  SkillOutcome
  , SkillUse
} from '../../../../src/modules/skills/application/reservations'
import {
  createRollSkills
  , type SkillReservations
} from '../../../../src/modules/skills/index'
import type { NewSkill } from '../../../../src/modules/skills/domain/skill'
import { createTestDatabase } from '../../test-database'
import {
  createFarmer
  , createSkill
  , giveUnits
  , inventoryOf
} from './skill-fixtures'

interface Armed {
  farmerId: string
  skillId: string
}

// Arming a Skill in a roll (F16, ADR-0011), through the interface that
// aura-rolls receives. Each test uses its own farmer and Skill.
describe('skill reservations in Postgres', function describeReservations () {
  let database: Sequelize
  let reservations: SkillReservations

  beforeAll(function connect () {
    database = createTestDatabase()
    reservations = createRollSkills(database)
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function aFarmerWith (
    units: number
    , skill: Partial<NewSkill> = {}
  ): Promise<Armed> {
    const farmerId = await createFarmer(database)
    const skillId = await createSkill(database, skill)
    await giveUnits(database, farmerId, skillId, units)
    return { farmerId, skillId }
  }

  async function reserve (armed: Armed, rollId = randomUUID())
    : Promise<boolean> {
    return await database.transaction(async function arm (transaction) {
      return await reservations.reserve({ ...armed, rollId }, transaction)
    })
  }

  it('moves a unit from available to reserved and remembers the roll'
    , async function reserves () {
      const armed = await aFarmerWith(2)
      const rollId = randomUUID()

      expect(await reserve(armed, rollId)).toBe(true)

      expect(await inventoryOf(database, armed.farmerId, armed.skillId))
        .toEqual({ available: 1, reserved: 1 })
      const skillId = await database.transaction(async function read (
        transaction
      ) {
        return await reservations.skillOfRoll(rollId, transaction)
      })
      expect(skillId).toBe(armed.skillId)
    })

  it('arms the last unit in only one of two rolls at once (R4)'
    , async function oneOfTwo () {
      const armed = await aFarmerWith(1)

      const results = await Promise.all([reserve(armed), reserve(armed)])

      expect(results.sort()).toEqual([false, true])
      expect(await inventoryOf(database, armed.farmerId, armed.skillId))
        .toEqual({ available: 0, reserved: 1 })
    })

  it('does not arm a Skill the farmer never got', async function notOwned () {
    const farmerId = await createFarmer(database)
    const skillId = await createSkill(database)

    expect(await reserve({ farmerId, skillId })).toBe(false)
  })

  it.each([
    ['expired', { validUntil: new Date('2026-02-01T00:00:00.000Z') }]
    , ['not yet in its period', { validFrom: new Date('2999-01-01') }]
  ])('does not arm a Skill %s', async function outOfPeriod (name, skill) {
    const armed = await aFarmerWith(1, skill)

    expect(await reserve(armed)).toBe(false)
    expect(await inventoryOf(database, armed.farmerId, armed.skillId))
      .toEqual({ available: 1, reserved: 0 })
  })

  it('does not arm a disabled Skill', async function disabled () {
    const armed = await aFarmerWith(1)
    await database.query('UPDATE skills SET enabled = false WHERE id = $1'
      , { bind: [armed.skillId] })

    expect(await reserve(armed)).toBe(false)
  })

  it('does not arm a Second Chance, which has its own flow'
    , async function secondChance () {
      const armed = await aFarmerWith(1
        , { effect: 'SECOND_CHANCE', effectValue: null })

      expect(await reserve(armed)).toBe(false)
      expect(await inventoryOf(database, armed.farmerId, armed.skillId))
        .toEqual({ available: 1, reserved: 0 })
    })

  it('leaves nothing when the transaction that armed it fails'
    , async function rollsBack () {
      const armed = await aFarmerWith(1)

      await expect(database.transaction(async function fail (transaction) {
        await reservations.reserve({ ...armed, rollId: randomUUID() }
          , transaction)
        throw new Error('The roll could not be saved')
      })).rejects.toThrow('The roll could not be saved')

      expect(await inventoryOf(database, armed.farmerId, armed.skillId))
        .toEqual({ available: 1, reserved: 0 })
    })

  describe('applying it when the event is generated (F9, F16)'
    , function describeApplying () {
      const WIN = { category: 'Deportiva', impact: 'positive'
        , magnitude: 'epic', baseValue: 1000 } as const

      async function armedIn (
        units: number
        , skill: Partial<NewSkill> = {}
      ): Promise<Armed & { rollId: string }> {
        const armed = await aFarmerWith(units, skill)
        const rollId = randomUUID()
        await reserve(armed, rollId)
        return { ...armed, rollId }
      }

      async function apply (
        rollId: string
        , use: Omit<SkillUse, 'rollId'> = WIN
      ): Promise<SkillOutcome> {
        return await database.transaction(async function settle (
          transaction
        ) {
          return await reservations.apply({ ...use, rollId }, transaction)
        })
      }

      it('consumes a consumable Skill that applies, and gives its result'
        , async function consumes () {
          const armed = await armedIn(1)

          expect(await apply(armed.rollId)).toMatchObject({ result: 2000
            , appliedSkill: { skillId: armed.skillId, effect: 'MULTIPLY'
              , effectValue: 2 } })
          expect(await inventoryOf(database, armed.farmerId, armed.skillId))
            .toEqual({ available: 0, reserved: 0 })
        })

      it('gives back a Skill that is not consumable after applying it'
        , async function givesBack () {
          const armed = await armedIn(1, { consumable: false })

          expect((await apply(armed.rollId)).result).toBe(2000)
          expect(await inventoryOf(database, armed.farmerId, armed.skillId))
            .toEqual({ available: 1, reserved: 0 })
        })

      it('releases a Skill whose conditions the roll does not meet'
        , async function releasesUnmet () {
          const armed = await armedIn(1)

          expect(await apply(armed.rollId, { ...WIN, impact: 'negative'
            , baseValue: -500 })).toEqual({ result: -500, appliedSkill: null })
          expect(await inventoryOf(database, armed.farmerId, armed.skillId))
            .toEqual({ available: 1, reserved: 0 })
        })

      it('releases a Skill that expired while the roll waited'
        , async function releasesExpired () {
          const armed = await armedIn(1)
          await database.query(
            'UPDATE skills SET valid_until = now() WHERE id = $1'
            , { bind: [armed.skillId] })

          expect((await apply(armed.rollId)).appliedSkill).toBeNull()
          expect(await inventoryOf(database, armed.farmerId, armed.skillId))
            .toEqual({ available: 1, reserved: 0 })
        })

      it('uses a Skill disabled after it was armed (ADR-0011)'
        , async function usesDisabled () {
          const armed = await armedIn(1)
          await database.query('UPDATE skills SET enabled = false WHERE id = $1'
            , { bind: [armed.skillId] })

          expect((await apply(armed.rollId)).result).toBe(2000)
        })

      it('settles nothing for a repeated notice (R4)'
        , async function settlesOnce () {
          const armed = await armedIn(2)

          await apply(armed.rollId)
          expect(await apply(armed.rollId))
            .toEqual({ result: 1000, appliedSkill: null })
          expect(await inventoryOf(database, armed.farmerId, armed.skillId))
            .toEqual({ available: 1, reserved: 0 })
        })

      it('gives the base value for a roll without a Skill'
        , async function withoutSkill () {
          expect(await apply(randomUUID()))
            .toEqual({ result: 1000, appliedSkill: null })
        })

      it('releases the Skill of a rejected roll once'
        , async function releases () {
          const armed = await armedIn(1)
          async function reject (): Promise<void> {
            await database.transaction(async function release (transaction) {
              await reservations.release(armed.rollId, transaction)
            })
          }

          await reject()
          await reject()

          expect(await inventoryOf(database, armed.farmerId, armed.skillId))
            .toEqual({ available: 1, reserved: 0 })
        })

      it('gives back a consumed Skill once when its event is annulled, and '
        + 'nothing for one that was released (F18)', async function returns () {
        const consumed = await armedIn(1)
        const released = await armedIn(1)
        await apply(consumed.rollId)
        await apply(released.rollId, { ...WIN, impact: 'negative'
          , baseValue: -500 })
        async function giveBack (rollId: string): Promise<void> {
          await database.transaction(async function annul (transaction) {
            await reservations.giveBack(rollId, transaction)
          })
        }

        await giveBack(consumed.rollId)
        await giveBack(consumed.rollId)
        await giveBack(released.rollId)

        expect(await inventoryOf(database, consumed.farmerId, consumed.skillId))
          .toEqual({ available: 1, reserved: 0 })
        expect(await inventoryOf(database, released.farmerId, released.skillId))
          .toEqual({ available: 1, reserved: 0 })
      })
    })
})
