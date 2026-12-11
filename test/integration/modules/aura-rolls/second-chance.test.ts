import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createInMemoryBattles
  , type KnownBattle
} from '../../../unit/modules/aura-rolls/in-memory-adapters'
import {
  createPostgresAuraRollRepository
} from
  '../../../../src/modules/aura-rolls/adapters/persistence/postgres-aura-rolls'
import {
  createUseSecondChance
  , type UseSecondChance
} from '../../../../src/modules/aura-rolls/application/second-chance'
import {
  createPostgresDisputeStore
} from '../../../../src/modules/disputes/adapters/persistence/postgres-disputes'
import {
  createDisputes
  , type Disputes
} from '../../../../src/modules/disputes/application/disputes'
import { createDisputesClosing } from '../../../../src/modules/disputes/index'
import { createEventCorrections } from '../../../../src/modules/scoring/index'
import { createRollSkills } from '../../../../src/modules/skills/index'
import { createLogger } from '../../../../src/platform/logger'
import { createTestDatabase } from '../../test-database'
import {
  createBattle
  , createGenerate
  , evaluatedRoll
  , openNotice
} from '../scoring/scoring-fixtures'
import {
  createFarmer
  , createSkill
  , giveUnits
  , inventoryOf
} from '../skills/skill-fixtures'

interface Reprocessable {
  battleId: string
  farmerId: string
  rivalId: string
  rollId: string
  eventId: string
  doubleAuraId: string
  secondChanceId: string
}

// Second Chance with aura-rolls, skills, scoring and disputes in Postgres
// (ADR-0016). Each test uses its own users, battle and roll.
describe('Second Chance in Postgres', function describeSecondChance () {
  let database: Sequelize
  let useSecondChance: UseSecondChance
  let disputes: Disputes
  // The battles in progress and their participants, as battles answers.
  const battles: KnownBattle[] = []

  beforeAll(function connect () {
    database = createTestDatabase()
    const skills = createRollSkills(database)
    const corrections = createEventCorrections(database, skills.giveBack)
    const participation = createInMemoryBattles(battles)
    useSecondChance = createUseSecondChance({
      rolls: createPostgresAuraRollRepository(database)
      , battles: participation
      , skills
      , events: corrections
      , closeDisputes: createDisputesClosing(database)
      , logger: createLogger('silent')
    })
    disputes = createDisputes({
      store: createPostgresDisputeStore(database)
      , lockEvent: corrections.lock
      , compensate: corrections.compensate
      , battlesOf: participation.battlesOf
      , logger: createLogger('silent')
    })
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  // An evaluated roll with a Double Aura armed and its event of 2000, and
  // the given units of a Second Chance.
  async function reprocessable (units = 1): Promise<Reprocessable> {
    const farmerId = await createFarmer(database)
    const rivalId = await createFarmer(database)
    const { battleId, category } = await createBattle(database)
    battles.push({ id: battleId, status: 'IN_PROGRESS'
      , participantIds: [farmerId, rivalId] })
    const doubleAuraId = await createSkill(database)
    const secondChanceId = await createSkill(database
      , { effect: 'SECOND_CHANCE', effectValue: null })
    await giveUnits(database, farmerId, doubleAuraId, 1)
    await giveUnits(database, farmerId, secondChanceId, units)
    const [{ id: rollId }] = await database.query<{ id: string }>(`
      INSERT INTO aura_rolls (battle_id, farmer_id, idempotency_key
        , description, status)
      VALUES ($1, $2, $3, 'Corrí 10 km', 'EVALUATED') RETURNING id
    `, { bind: [battleId, farmerId, randomUUID()], type: QueryTypes.SELECT })
    await database.transaction(async function arm (transaction) {
      await createRollSkills(database).reserve({ rollId, farmerId
        , skillId: doubleAuraId }, transaction)
    })
    await createGenerate(database)({ noticeId: await openNotice(database)
      , payload: { ...evaluatedRoll(battleId, farmerId, category), rollId } })
    const [{ id: eventId }] = await rowsOf<{ id: string }>(
      'SELECT id FROM aura_events WHERE roll_id = $1', [rollId])
    return { battleId, farmerId, rivalId, rollId, eventId, doubleAuraId
      , secondChanceId }
  }

  async function use (roll: Reprocessable): Promise<unknown> {
    return await useSecondChance({ rollId: roll.rollId
      , farmerId: roll.farmerId, skillId: roll.secondChanceId
      , requestId: null })
  }

  async function rowsOf<T extends object = Record<string, unknown>> (
    sql: string
    , bind: unknown[]
  ): Promise<T[]> {
    return await database.query<T>(sql, { bind, type: QueryTypes.SELECT })
  }

  async function stateOf (roll: Reprocessable): Promise<unknown> {
    const [state] = await rowsOf(`
      SELECT r.status
        , (SELECT invalidated_at IS NOT NULL FROM aura_events
          WHERE id = $2) AS invalidated
        , (SELECT count(*)::int FROM compensating_entries
          WHERE event_id = $2) AS compensations
        , (SELECT count(*)::int FROM second_chances
          WHERE roll_id = r.id) AS "secondChances"
        , (SELECT b.score::int FROM battle_scores b
          WHERE b.battle_id = r.battle_id AND b.farmer_id = r.farmer_id)
          AS score
      FROM aura_rolls r WHERE r.id = $1
    `, [roll.rollId, roll.eventId])
    return state
  }

  it('puts the roll back in pending, takes its event back and gives the '
    + 'Double Aura back, all together (F16, F9)'
  , async function reprocesses () {
    const roll = await reprocessable()

    await use(roll)

    expect(await stateOf(roll)).toEqual({ status: 'PENDING'
      , invalidated: true, compensations: 1, secondChances: 1, score: 0 })
    expect(await inventoryOf(database, roll.farmerId, roll.secondChanceId))
      .toEqual({ available: 0, reserved: 0 })
    expect(await inventoryOf(database, roll.farmerId, roll.doubleAuraId))
      .toEqual({ available: 1, reserved: 0 })
    expect(await rowsOf(`SELECT dispute_id AS "disputeId"
      FROM compensating_entries WHERE event_id = $1`, [roll.eventId]))
      .toEqual([{ disputeId: null }])
    // The roll goes back to the AI with the notice of a new roll.
    expect(await rowsOf(`SELECT count(*)::int AS notices FROM outbox
      WHERE type = 'roll-registered' AND payload->>'rollId' = $1`
    , [roll.rollId])).toEqual([{ notices: 1 }])
    expect(await rowsOf(`SELECT actor_id AS "actorId" FROM operations
      WHERE action = 'SECOND_CHANCE_USED' AND entity_id = $1`
    , [roll.rollId])).toEqual([{ actorId: roll.farmerId }])
  })

  it('spends one unit when two requests arrive at once (R4)'
    , async function onceAtATime () {
      const roll = await reprocessable(2)

      const results = await Promise.allSettled([use(roll), use(roll)])

      expect(results.map(({ status }) => status).sort())
        .toEqual(['fulfilled', 'rejected'])
      expect(results.find((result) => result.status === 'rejected'))
        .toMatchObject({ reason: { reason: 'SECOND_CHANCE_ALREADY_USED' } })
      expect(await inventoryOf(database, roll.farmerId, roll.secondChanceId))
        .toEqual({ available: 1, reserved: 0 })
      expect(await stateOf(roll)).toMatchObject({ compensations: 1
        , secondChances: 1 })
    })

  it('voids the pending disputes of the event, without a moderator'
    , async function voidsDisputes () {
      const roll = await reprocessable()
      const { id: disputeId } = await disputes.dispute({
        eventId: roll.eventId, farmerId: roll.rivalId, reason: 'No pasó'
        , requestId: null })

      await use(roll)

      expect(await rowsOf(`SELECT decision, moderator_id AS "moderatorId"
        FROM dispute_resolutions WHERE dispute_id = $1`, [disputeId]))
        .toEqual([{ decision: 'VOIDED', moderatorId: null }])
      expect(await disputes.listPending(randomUUID())).not
        .toContainEqual(expect.objectContaining({ id: disputeId }))
    })

  it('refuses an event a Moderator annulled, and changes nothing'
    , async function refusesAnnulled () {
      const roll = await reprocessable()
      const { id: disputeId } = await disputes.dispute({
        eventId: roll.eventId, farmerId: roll.rivalId, reason: 'No pasó'
        , requestId: null })
      await disputes.resolve({ disputeId
        , moderatorId: await createFarmer(database), decision: 'ANNULLED'
        , requestId: null })

      await expect(use(roll)).rejects
        .toMatchObject({ reason: 'EVENT_ALREADY_ANNULLED' })

      expect(await stateOf(roll)).toEqual({ status: 'EVALUATED'
        , invalidated: false, compensations: 1, secondChances: 0, score: 0 })
      expect(await inventoryOf(database, roll.farmerId, roll.secondChanceId))
        .toEqual({ available: 1, reserved: 0 })
    })

  it('never leaves a dispute pending on the event it invalidates, when both '
    + 'arrive at once (ADR-0016, point 7)', async function meetsOnEvent () {
    const roll = await reprocessable()

    const [disputed] = await Promise.allSettled([
      disputes.dispute({ eventId: roll.eventId, farmerId: roll.rivalId
        , reason: 'No pasó', requestId: null })
      , use(roll)
    ])

    expect(await rowsOf(`SELECT d.id FROM disputes d
      WHERE d.event_id = $1 AND NOT EXISTS (SELECT 1
        FROM dispute_resolutions r WHERE r.dispute_id = d.id)`
    , [roll.eventId])).toEqual([])
    if (disputed.status === 'rejected') {
      expect(disputed.reason).toMatchObject({ reason: 'EVENT_INVALIDATED' })
    }
  })

  it('keeps a moderator for every decision but voided'
    , async function check () {
      const roll = await reprocessable()
      const { id: disputeId } = await disputes.dispute({
        eventId: roll.eventId, farmerId: roll.rivalId, reason: 'No pasó'
        , requestId: null })

      await expect(database.query(`INSERT INTO dispute_resolutions
      (dispute_id, moderator_id, decision) VALUES ($1, NULL, 'CONFIRMED')`
      , { bind: [disputeId] })).rejects.toThrow('dispute_resolutions_moderator')
      await expect(database.query(`INSERT INTO dispute_resolutions
      (dispute_id, moderator_id, decision) VALUES ($1, $2, 'VOIDED')`
      , { bind: [disputeId, await createFarmer(database)] }))
        .rejects.toThrow('dispute_resolutions_moderator')
      // So no other test sees it pending.
      await use(roll)
    })
})
