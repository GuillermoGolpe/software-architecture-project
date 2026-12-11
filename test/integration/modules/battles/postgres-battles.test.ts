import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createBattleParticipation
  , createPostgresBattleRepository
} from '../../../../src/modules/battles/adapters/persistence/postgres-battles'
import type {
  BattleRepository
} from '../../../../src/modules/battles/application/ports'
import type {
  NewBattle
  , Transition
} from '../../../../src/modules/battles/domain/battle'
import {
  createLockEnabledFarmers
} from '../../../../src/modules/farmers/adapters/persistence/postgres-licences'
import {
  createPostgresRegistrationRepository
} from
  '../../../../src/modules/farmers/adapters/persistence/postgres-registrations'
import {
  createPostgresRulesRepository
} from '../../../../src/modules/rules/adapters/persistence/postgres-rules'
import { createBattleRulesAccess } from '../../../../src/modules/rules/index'
import {
  createSetFarmerRole
} from '../../../../src/modules/users/adapters/persistence/postgres-farmer-role'
import { createTestDatabase } from '../../test-database'

const MS_PER_MINUTE = 60_000
// Long enough for a blocked statement to show it is waiting.
const WAIT_MS = 300

describe('Postgres battles', function describeBattles () {
  let database: Sequelize
  let battles: BattleRepository

  beforeAll(function connect () {
    database = createTestDatabase()
    battles = createPostgresBattleRepository(database
      , createLockEnabledFarmers(database), createBattleRulesAccess(database))
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function runQuery<T extends object> (sql: string, bind: unknown[]
  ): Promise<T[]> {
    return await database.query<T>(sql, { bind, type: QueryTypes.SELECT })
  }

  async function createUser (): Promise<string> {
    const [{ id }] = await runQuery<{ id: string }>(`
      INSERT INTO users (email, auth_subject) VALUES ($1, $2) RETURNING id
    `, [`${randomUUID()}@example.com`, randomUUID()])
    return id
  }

  // A user with an approved licence, as a CNA notice would leave it.
  async function createFarmer (): Promise<{ id: string, requestId: string }> {
    const id = await createUser()
    const requestId = randomUUID()
    await runQuery(`
      INSERT INTO registration_requests (id, user_id, full_name, specialties
        , status, national_farmer_number, version)
      VALUES ($1, $2, 'Ana', '{fuego}', 'APPROVED', $3, 2)
    `, [requestId, id, `NNF-${requestId}`])
    return { id, requestId }
  }

  // A rule in force of its own category, so no other test takes it.
  async function createRule (category = `Category ${randomUUID()}`
  ): Promise<string> {
    const [{ id }] = await runQuery<{ id: string }>(`
      INSERT INTO scoring_rules (category, impact, magnitude, value)
      VALUES ($1, 'positive', 'epic', 1000) RETURNING id
    `, [category])
    return id
  }

  async function newBattle (startsAt = new Date(Date.now() - MS_PER_MINUTE)
  ): Promise<NewBattle> {
    return { modality: 'uno contra uno', startsAt, durationMinutes: 60
      , participantIds: [(await createFarmer()).id, (await createFarmer()).id]
      , ruleIds: [await createRule()] }
  }

  async function battlesOf (userId: string): Promise<string[]> {
    return await createBattleParticipation(database).battlesOf(userId)
  }

  async function usesOf (ruleId: string
  ): Promise<Array<{ released: boolean }>> {
    return await runQuery<{ released: boolean }>(`
      SELECT released_at IS NOT NULL AS released FROM scoring_rule_uses
      WHERE rule_id = $1
    `, [ruleId])
  }

  async function createBattle (battle?: NewBattle): Promise<string> {
    const organizer = await createUser()
    const creation = await battles.create(battle ?? await newBattle()
      , { actorId: organizer, requestId: null })
    if (creation.status !== 'created') {
      throw new Error('The test battle was not created')
    }
    return creation.battle.id
  }

  async function isPending (promise: Promise<unknown>): Promise<boolean> {
    const pending = Symbol('pending')
    return await Promise.race([promise, wait(WAIT_MS, pending)]) === pending
  }

  it('creates a battle with its participants and its operation'
    , async function creates () {
      const battle = await newBattle()
      const organizer = await createUser()
      const creation = await battles.create(battle
        , { actorId: organizer, requestId: 'request-1' })

      expect(creation).toMatchObject({ status: 'created', battle: {
        status: 'CREATED', participantIds: [...battle.participantIds].sort()
        , ruleIds: battle.ruleIds, durationMinutes: 60 } })
      const id = creation.status === 'created' ? creation.battle.id : ''
      const [operation] = await runQuery<{ action: string }>(
        'SELECT action FROM operations WHERE entity_id = $1', [id])
      expect(operation.action).toBe('BATTLE_CREATED')
    })

  it('rejects a participant without an approved licence'
    , async function rejectsUnlicensed () {
      const battle = await newBattle()
      const outsider = await createUser()
      const creation = await battles.create({ ...battle
        , participantIds: [...battle.participantIds, outsider] }
      , { actorId: outsider, requestId: null })
      expect(creation).toEqual({ status: 'farmers-not-enabled'
        , farmerIds: [outsider] })
    })

  it('makes a suspension wait for a battle being created with that Farmer'
    , async function ordersSuspension () {
      const farmer = await createFarmer()
      const registrations = createPostgresRegistrationRepository(database
        , createSetFarmerRole(database))
      const lock = createLockEnabledFarmers(database)
      let suspension: Promise<unknown> = Promise.resolve()

      await database.transaction(async function createInTransaction (
        transaction
      ) {
        expect(await lock(transaction, [farmer.id])).toEqual([farmer.id])
        suspension = registrations.applyNotice({
          registrationRequestId: farmer.requestId, status: 'SUSPENDED'
          , nationalFarmerNumber: `NNF-${farmer.requestId}`, version: 3 })
        expect(await isPending(suspension)).toBe(true)
      })

      expect(await suspension).toMatchObject({ status: 'applied' })
    })

  it('makes a creation wait for a suspension in progress, and leave the '
    + 'Farmer out', async function waitsForSuspension () {
    const battle = await newBattle()
    const [suspended] = battle.participantIds
    const organizer = await createUser()
    let creation: Promise<unknown> = Promise.resolve()

    await database.transaction(async function suspendInTransaction (
      transaction
    ) {
      await database.query(`UPDATE registration_requests
        SET status = 'SUSPENDED' WHERE user_id = $1`
      , { bind: [suspended], transaction })
      creation = battles.create(battle, { actorId: organizer
        , requestId: null })
      expect(await isPending(creation)).toBe(true)
    })

    expect(await creation).toEqual({ status: 'farmers-not-enabled'
      , farmerIds: [suspended] })
  })

  it('leaves a Farmer suspended before the creation out of the battle'
    , async function rejectsSuspended () {
      const battle = await newBattle()
      const [suspended] = battle.participantIds
      await runQuery(`UPDATE registration_requests SET status = 'SUSPENDED'
        WHERE user_id = $1`, [suspended])
      expect(await battles.create(battle, { actorId: suspended
        , requestId: null })).toEqual({ status: 'farmers-not-enabled'
        , farmerIds: [suspended] })
    })

  it('starts only inside the window', async function startsInWindow () {
    const change = { actorId: await createUser(), requestId: null }
    const future = await createBattle(await newBattle(
      new Date(Date.now() + 60 * MS_PER_MINUTE)))
    const past = await createBattle(await newBattle(
      new Date(Date.now() - 120 * MS_PER_MINUTE)))
    const current = await createBattle()

    expect(await battles.transition(future, 'start', change))
      .toEqual({ status: 'outside-window' })
    expect(await battles.transition(past, 'start', change))
      .toEqual({ status: 'outside-window' })
    expect(await battles.transition(current, 'start', change))
      .toMatchObject({ status: 'changed', battle: { status: 'IN_PROGRESS' } })
  })

  it('applies one of two cancellations at once (R4)'
    , async function cancelsOnce () {
      const id = await createBattle()
      const organizer = await createUser()
      const results = await Promise.all([
        battles.transition(id, 'cancel', { actorId: organizer
          , requestId: null })
        , battles.transition(id, 'cancel', { actorId: organizer
          , requestId: null })
      ])
      expect(results.map(function readStatus (result) {
        return result.status
      }).sort()).toEqual(['changed', 'invalid-transition'])
      const operations = await runQuery(
        'SELECT 1 FROM operations WHERE entity_id = $1', [id])
      expect(operations).toHaveLength(2)
    })

  it('makes a closing wait for a roll that read the battle as active'
    , async function ordersClosing () {
      const battle = await newBattle()
      const id = await createBattle(battle)
      const organizer = await createUser()
      await battles.transition(id, 'start', { actorId: organizer
        , requestId: null })
      const { check } = createBattleParticipation(database)
      const [farmer] = battle.participantIds
      let closing: Promise<unknown> = Promise.resolve()

      await database.transaction(async function rollInTransaction (
        transaction
      ) {
        expect(await check(id, farmer, transaction)).toBe('open')
        closing = battles.transition(id, 'finish', { actorId: organizer
          , requestId: null })
        expect(await isPending(closing)).toBe(true)
      })

      expect(await closing).toMatchObject({ status: 'changed' })
      await database.transaction(async function lateRoll (transaction) {
        expect(await check(id, farmer, transaction))
          .toBe('battle-not-active')
      })
    })

  // A battle stays in progress after its window until the Organizer finishes
  // it, and the window alone stops the rolls (ADR-0008).
  it('rejects rolls in a battle in progress whose window ended'
    , async function rejectsAfterWindow () {
      const battle = await newBattle()
      const id = await createBattle(battle)
      await battles.transition(id, 'start', { actorId: await createUser()
        , requestId: null })
      await runQuery(`UPDATE battles
        SET starts_at = now() - interval '2 hours', duration_minutes = 60
        WHERE id = $1`, [id])
      const { check } = createBattleParticipation(database)
      const [farmer] = battle.participantIds

      await database.transaction(async function lateRoll (transaction) {
        expect(await check(id, farmer, transaction))
          .toBe('battle-not-active')
      })
      const [{ status }] = await runQuery<{ status: string }>(
        'SELECT status FROM battles WHERE id = $1', [id])
      expect(status).toBe('IN_PROGRESS')
    })

  it('reports a Farmer who does not take part', async function notParticipant (
  ) {
    const id = await createBattle()
    await battles.transition(id, 'start', { actorId: await createUser()
      , requestId: null })
    const { check } = createBattleParticipation(database)
    await database.transaction(async function checkFarmer (transaction) {
      expect(await check(id, await createUser(), transaction))
        .toBe('not-a-participant')
    })
  })

  it('reports a battle that does not exist', async function notFound () {
    const { check } = createBattleParticipation(database)
    await database.transaction(async function checkBattle (transaction) {
      expect(await check(randomUUID(), await createUser(), transaction))
        .toBe('battle-not-found')
    })
  })

  it('lists the battles of a user, whatever their state'
    , async function listsBattles () {
      const battle = await newBattle()
      const id = await createBattle(battle)
      const [farmer] = battle.participantIds
      const organizer = await createUser()
      await battles.transition(id, 'cancel', { actorId: organizer
        , requestId: null })
      expect(await battlesOf(farmer)).toEqual([id])
      expect(await battlesOf(organizer)).toEqual([])
    })

  describe('the rules of the battle (ADR-0010)', function describeRules () {
    async function switchOff (ruleId: string): Promise<string> {
      const result = await createPostgresRulesRepository(database)
        .switchOffRule(ruleId, { adminId: await createUser(), requestId: null })
      return result.status
    }

    it('takes the rules with the battle', async function takes () {
      const battle = await newBattle()
      await createBattle(battle)
      expect(await usesOf(battle.ruleIds[0])).toEqual([{ released: false }])
    })

    it('saves nothing when a rule does not exist or is switched off'
      , async function rejectsUnavailable () {
        const switchedOff = await createRule()
        await switchOff(switchedOff)
        const missing = randomUUID()
        const battle = { ...await newBattle(), ruleIds: [switchedOff, missing] }

        const creation = await battles.create(battle
          , { actorId: await createUser(), requestId: null })

        expect(creation).toEqual({ status: 'rules-unavailable'
          , ruleIds: [switchedOff, missing] })
        expect(await usesOf(switchedOff)).toEqual([])
        expect(await battlesOf(battle.participantIds[0])).toEqual([])
      })

    it('saves nothing with two rules of the same combination'
      , async function rejectsRepeated () {
        const category = `Category ${randomUUID()}`
        const first = await createRule(category)
        const second = await createRule(category)
        const battle = { ...await newBattle(), ruleIds: [first, second] }

        const creation = await battles.create(battle
          , { actorId: await createUser(), requestId: null })

        expect(creation).toEqual({ status: 'repeated-rule-combination' })
        expect(await usesOf(first)).toEqual([])
        expect(await battlesOf(battle.participantIds[0])).toEqual([])
      })

    it.each<[Transition, Transition[]]>([['finish', ['start']]
      , ['cancel', []]])('releases the rules on %s, once (R4)'
      , async function releases (closing, before) {
        const battle = await newBattle()
        const id = await createBattle(battle)
        const change = { actorId: await createUser(), requestId: null }
        for (const step of before) {
          await battles.transition(id, step, change)
        }

        expect(await battles.transition(id, closing, change))
          .toMatchObject({ status: 'changed' })
        expect(await battles.transition(id, closing, change))
          .toEqual({ status: 'invalid-transition' })
        expect(await usesOf(battle.ruleIds[0])).toEqual([{ released: true }])
      })

    it('keeps a rule of a battle in progress in force until it is finished'
      , async function keepsInForce () {
        const battle = await newBattle()
        const id = await createBattle(battle)
        const change = { actorId: await createUser(), requestId: null }
        await battles.transition(id, 'start', change)

        expect(await switchOff(battle.ruleIds[0])).toBe('in-use')
        await battles.transition(id, 'finish', change)
        expect(await switchOff(battle.ruleIds[0])).toBe('switched-off')
      })
  })
})
