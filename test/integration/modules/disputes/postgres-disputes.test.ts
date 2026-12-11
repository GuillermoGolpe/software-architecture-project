import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createPostgresDisputeStore
} from '../../../../src/modules/disputes/adapters/persistence/postgres-disputes'
import {
  createDisputes
  , type Disputes
} from '../../../../src/modules/disputes/application/disputes'
import {
  createEventCorrections
} from '../../../../src/modules/scoring/index'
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

interface DisputedBattle {
  battleId: string
  farmerId: string
  rivalId: string
  moderatorId: string
  skillId: string
  eventId: string
}

// The disputes of F18 with scoring and skills in Postgres (ADR-0015). Each
// test uses its own users and battle.
describe('disputes in Postgres', function describeDisputes () {
  let database: Sequelize
  let disputes: Disputes
  // The participants of each battle, as battles would answer.
  const participants = new Map<string, string[]>()

  beforeAll(function connect () {
    database = createTestDatabase()
    const corrections = createEventCorrections(database
      , createRollSkills(database).giveBack)
    disputes = createDisputes({
      store: createPostgresDisputeStore(database)
      , lockEvent: corrections.lock
      , compensate: corrections.compensate
      , battlesOf: async function battlesOf (userId) {
        return await Promise.resolve([...participants]
          .filter(([, users]) => users.includes(userId))
          .map(([battleId]) => battleId))
      }
      , logger: createLogger('silent')
    })
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function armAndGenerate (
    battleId: string
    , category: string
    , farmerId: string
    , skillId: string
  ): Promise<string> {
    const payload = evaluatedRoll(battleId, farmerId, category)
    const rollId = String(payload.rollId)
    await database.transaction(async function arm (transaction) {
      await createRollSkills(database).reserve({ rollId, farmerId, skillId }
        , transaction)
    })
    await createGenerate(database)({ noticeId: await openNotice(database)
      , payload })
    return rollId
  }

  // An event of 2000: the epic rule with a Double Aura armed.
  async function disputedBattle (units = 1): Promise<DisputedBattle> {
    const farmerId = await createFarmer(database)
    const rivalId = await createFarmer(database)
    const moderatorId = await createFarmer(database)
    const { battleId, category } = await createBattle(database)
    participants.set(battleId, [farmerId, rivalId])
    const skillId = await createSkill(database)
    await giveUnits(database, farmerId, skillId, units)
    const rollId = await armAndGenerate(battleId, category, farmerId, skillId)
    const [{ id }] = await database.query<{ id: string }>(
      'SELECT id FROM aura_events WHERE roll_id = $1'
      , { bind: [rollId], type: QueryTypes.SELECT })
    return { battleId, farmerId, rivalId, moderatorId, skillId, eventId: id }
  }

  async function disputeAs (
    battle: DisputedBattle
    , farmerId: string
  ): Promise<string> {
    const { id } = await disputes.dispute({ eventId: battle.eventId, farmerId
      , reason: 'No pasó', requestId: null })
    return id
  }

  async function resolveAs (
    moderatorId: string
    , disputeId: string
    , decision: 'CONFIRMED' | 'ANNULLED'
  ): Promise<string> {
    const { decision: saved } = await disputes.resolve({ disputeId
      , moderatorId, decision, requestId: null })
    return saved
  }

  async function rowsOf (sql: string, bind: unknown[]): Promise<unknown[]> {
    return await database.query(sql, { bind, type: QueryTypes.SELECT })
  }

  async function scoresOf (battle: DisputedBattle): Promise<unknown[]> {
    return await rowsOf(`SELECT b.score::int AS battle, f.score::int AS global
      FROM battle_scores b JOIN farmer_scores f USING (farmer_id)
      WHERE b.battle_id = $1 AND b.farmer_id = $2`
    , [battle.battleId, battle.farmerId])
  }

  it('annuls: takes the event back from both scores, gives the Skill back '
    + 'and records who disputed and who resolved (F18, R6)'
  , async function annuls () {
    const battle = await disputedBattle()
    const disputeId = await disputeAs(battle, battle.rivalId)

    await resolveAs(battle.moderatorId, disputeId, 'ANNULLED')

    expect(await scoresOf(battle)).toEqual([{ battle: 0, global: 0 }])
    expect(await inventoryOf(database, battle.farmerId, battle.skillId))
      .toEqual({ available: 1, reserved: 0 })
    expect(await rowsOf(`SELECT amount FROM compensating_entries
      WHERE event_id = $1 AND dispute_id = $2`, [battle.eventId, disputeId]))
      .toEqual([{ amount: -2000 }])
    expect(await rowsOf(`SELECT actor_id AS "actorId", action
      FROM operations WHERE entity_id = $1 ORDER BY id`
    , [disputeId])).toEqual([
      { actorId: battle.rivalId, action: 'DISPUTE_FILED' }
      , { actorId: battle.moderatorId, action: 'DISPUTE_RESOLVED' }])
  })

  it('lets one of two moderators resolve the same dispute at once (R4)'
    , async function oneModerator () {
      const battle = await disputedBattle()
      const disputeId = await disputeAs(battle, battle.rivalId)

      const results = await Promise.allSettled([
        resolveAs(battle.moderatorId, disputeId, 'ANNULLED')
        , resolveAs(await createFarmer(database), disputeId, 'ANNULLED')])

      expect(results.map(({ status }) => status).sort())
        .toEqual(['fulfilled', 'rejected'])
      expect(results.find(({ status }) => status === 'rejected'))
        .toMatchObject({ reason: { reason: 'DISPUTE_ALREADY_RESOLVED' } })
      expect(await scoresOf(battle)).toEqual([{ battle: 0, global: 0 }])
      expect(await inventoryOf(database, battle.farmerId, battle.skillId))
        .toEqual({ available: 1, reserved: 0 })
    })

  it('annuls once two disputes of the same event at once, and closes the '
    + 'other', async function twoDisputes () {
    const battle = await disputedBattle()
    const rivalDispute = await disputeAs(battle, battle.rivalId)
    const ownDispute = await disputeAs(battle, battle.farmerId)

    await Promise.allSettled([
      resolveAs(battle.moderatorId, rivalDispute, 'ANNULLED')
      , resolveAs(await createFarmer(database), ownDispute, 'ANNULLED')])

    expect(await rowsOf(`SELECT decision FROM dispute_resolutions
      WHERE dispute_id IN ($1, $2)`, [rivalDispute, ownDispute]))
      .toEqual([{ decision: 'ANNULLED' }, { decision: 'ANNULLED' }])
    expect(await rowsOf(`SELECT 1 FROM compensating_entries
      WHERE event_id = $1`, [battle.eventId])).toHaveLength(1)
    expect(await scoresOf(battle)).toEqual([{ battle: 0, global: 0 }])
  })

  it('confirms without moving the score, and leaves the other disputes '
    + 'pending', async function confirms () {
    const battle = await disputedBattle()
    const confirmed = await disputeAs(battle, battle.rivalId)
    const pending = await disputeAs(battle, battle.farmerId)

    await resolveAs(battle.moderatorId, confirmed, 'CONFIRMED')

    expect(await scoresOf(battle)).toEqual([{ battle: 2000, global: 2000 }])
    expect((await disputes.listPending(battle.moderatorId))
      .map(({ id }) => id)).toContain(pending)
    expect(await disputes.listPending(battle.farmerId)).toEqual([])
  })

  it('saves one dispute per participant and event, even at once (R4)'
    , async function oncePerFarmer () {
      const battle = await disputedBattle()

      const results = await Promise.allSettled([
        disputeAs(battle, battle.rivalId), disputeAs(battle, battle.rivalId)])

      expect(results.find(({ status }) => status === 'rejected'))
        .toMatchObject({ reason: { reason: 'EVENT_ALREADY_DISPUTED' } })
      expect(await rowsOf('SELECT 1 FROM disputes WHERE event_id = $1'
        , [battle.eventId])).toHaveLength(1)
    })

  it('admits no dispute of an annulled event, also one that arrives at '
    + 'once with the annulment', async function annulledEvent () {
    const battle = await disputedBattle()
    const disputeId = await disputeAs(battle, battle.rivalId)

    const [, late] = await Promise.allSettled([
      resolveAs(battle.moderatorId, disputeId, 'ANNULLED')
      , disputeAs(battle, battle.farmerId)])

    if (late.status === 'rejected') {
      expect(late.reason).toMatchObject({ reason: 'EVENT_ALREADY_ANNULLED' })
    }
    expect(await rowsOf(`SELECT r.decision FROM disputes d
      LEFT JOIN dispute_resolutions r ON r.dispute_id = d.id
      WHERE d.event_id = $1`, [battle.eventId]))
      .not.toContainEqual({ decision: null })
    await expect(disputeAs(battle, battle.farmerId)).rejects
      .toMatchObject({ reason: /EVENT_ALREADY_(ANNULLED|DISPUTED)/ })
  })

  it('annuls while the worker applies the same Skill of the farmer in '
    + 'another battle, without waiting in a circle (ADR-0014)'
  , async function noDeadlock () {
    const battle = await disputedBattle(2)
    const disputeId = await disputeAs(battle, battle.rivalId)
    const other = await createBattle(database)
    const payload = evaluatedRoll(other.battleId, battle.farmerId
      , other.category)
    await database.transaction(async function arm (transaction) {
      await createRollSkills(database).reserve({ rollId: String(payload.rollId)
        , farmerId: battle.farmerId, skillId: battle.skillId }, transaction)
    })

    await Promise.all([
      resolveAs(battle.moderatorId, disputeId, 'ANNULLED')
      , createGenerate(database)({ noticeId: await openNotice(database)
        , payload })])

    expect(await inventoryOf(database, battle.farmerId, battle.skillId))
      .toEqual({ available: 1, reserved: 0 })
    expect(await rowsOf(`SELECT score::int FROM farmer_scores
      WHERE farmer_id = $1`, [battle.farmerId])).toEqual([{ score: 2000 }])
  })

  it('keeps disputes and resolutions unchanged (ADR-0002)'
    , async function keepsHistory () {
      const battle = await disputedBattle()
      const disputeId = await disputeAs(battle, battle.rivalId)
      await resolveAs(battle.moderatorId, disputeId, 'CONFIRMED')

      await expect(database.query(
        "UPDATE disputes SET reason = 'Otro' WHERE id = $1"
        , { bind: [disputeId] })).rejects.toThrow('append-only')
      await expect(database.query(
        'DELETE FROM dispute_resolutions WHERE dispute_id = $1'
        , { bind: [disputeId] })).rejects.toThrow('append-only')
      await expect(disputes.dispute({ eventId: randomUUID()
        , farmerId: battle.rivalId, reason: 'No pasó', requestId: null }))
        .rejects.toMatchObject({ reason: 'EVENT_NOT_FOUND' })
    })
})
