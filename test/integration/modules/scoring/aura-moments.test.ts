import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createEventCorrections
} from '../../../../src/modules/scoring/index'
import {
  createPostgresEventStore
} from '../../../../src/modules/scoring/adapters/persistence/postgres-events'
import {
  detectAuraMoments
  , STREAK_LENGTH
} from '../../../../src/modules/scoring/domain/aura-moment'
import { createRollSkills } from '../../../../src/modules/skills/index'
import { createFarmer } from '../skills/skill-fixtures'
import { createTestDatabase } from '../../test-database'
import {
  createBattle
  , createGenerate
  , evaluatedRoll
  , openNotice
} from './scoring-fixtures'

interface SavedMoment {
  kind: string
  farmerId: string
  changeKind: string
  sequence: number
  detail: Record<string, unknown>
}

// The Aura Moments of F11 with the context lockBattle loads, saved in the
// transaction of the change that triggers them (ADR-0014, point 4).
describe('the Aura Moments in Postgres', function describeAuraMoments () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function momentsOf (battleId: string): Promise<SavedMoment[]> {
    return await database.query<SavedMoment>(`SELECT kind
      , farmer_id AS "farmerId", change_kind AS "changeKind", sequence
      , detail FROM aura_moments WHERE battle_id = $1
      ORDER BY sequence, kind`, { bind: [battleId], type: QueryTypes.SELECT })
  }

  async function eventIdOf (rollId: unknown): Promise<string> {
    const [{ id }] = await database.query<{ id: string }>(
      'SELECT id FROM aura_events WHERE roll_id = $1'
      , { bind: [rollId], type: QueryTypes.SELECT })
    return id
  }

  it('saves the moments of each event with it, and none for a repeated '
    + 'notice (R4)', async function savesWithEvent () {
    const generate = createGenerate(database, detectAuraMoments)
    const { battleId, category } = await createBattle(database)
    const first = await createFarmer(database)
    const second = await createFarmer(database)
    const roll = evaluatedRoll(battleId, first, category)

    await generate({ noticeId: await openNotice(database), payload: roll })
    await generate({ noticeId: await openNotice(database), payload: roll })
    await generate({ noticeId: await openNotice(database)
      , payload: evaluatedRoll(battleId, second, category) })

    expect((await momentsOf(battleId)).map(({ kind, farmerId, sequence }) =>
      [kind, farmerId, sequence])).toEqual([
      ['leader_change', first, 1]
      , ['record', first, 1]
      , ['record', second, 2]
      , ['tie', second, 2]
    ])
  })

  it('shows a streak once, with the three events that made it'
    , async function showsStreakOnce () {
      const generate = createGenerate(database, detectAuraMoments)
      const { battleId, category } = await createBattle(database)
      const farmerId = await createFarmer(database)
      const rolls = [1, 2, 3, 4].map(() =>
        evaluatedRoll(battleId, farmerId, category))
      for (const payload of rolls) {
        await generate({ noticeId: await openNotice(database), payload })
      }

      const streaks = (await momentsOf(battleId))
        .filter(({ kind }) => kind === 'positive_streak')
      expect(streaks).toMatchObject([{ farmerId, sequence: 3 }])
      expect(streaks[0].detail.eventIds).toEqual(await Promise.all(
        rolls.slice(0, 3).map(async ({ rollId }) => await eventIdOf(rollId))))
    })

  it('detects the moments of a compensation too, and the event it corrects '
    + 'leaves the streak', async function detectsCompensation () {
    const generate = createGenerate(database, detectAuraMoments)
    const { battleId, category } = await createBattle(database)
    const first = await createFarmer(database)
    const second = await createFarmer(database)
    const firstRoll = evaluatedRoll(battleId, first, category)
    await generate({ noticeId: await openNotice(database)
      , payload: firstRoll })
    await generate({ noticeId: await openNotice(database)
      , payload: evaluatedRoll(battleId, second, category) })
    const eventId = await eventIdOf(firstRoll.rollId)
    const corrections = createEventCorrections(database
      , createRollSkills(database).giveBack)

    await database.transaction(async function annul (transaction) {
      await corrections.compensate({ eventId, disputeId: null }, transaction)
    })

    expect((await momentsOf(battleId)).filter(({ changeKind }) =>
      changeKind === 'compensation').map(({ kind, farmerId }) =>
      [kind, farmerId])).toEqual([['leader_change', second]])
    const store = createPostgresEventStore(database)
    await database.transaction(async function read (transaction) {
      expect(await store.streakEvents(battleId, first, STREAK_LENGTH
        , transaction)).toEqual([])
      expect(await store.highestScore(battleId, transaction)).toBe(1000)
    })
  })

  it('reads the streak without an invalidated event, which neither counts '
    + 'nor breaks it', async function skipsInvalidated () {
    const generate = createGenerate(database)
    const { battleId, category } = await createBattle(database)
    const farmerId = await createFarmer(database)
    const rolls = [1, 2, 3].map(() =>
      evaluatedRoll(battleId, farmerId, category))
    for (const payload of rolls) {
      await generate({ noticeId: await openNotice(database), payload })
    }
    const [first, second, third] = await Promise.all(
      rolls.map(async ({ rollId }) => await eventIdOf(rollId)))
    await database.query(`UPDATE aura_events SET invalidated_at = now()
      WHERE id = $1`, { bind: [second] })

    const store = createPostgresEventStore(database)
    await database.transaction(async function read (transaction) {
      expect((await store.streakEvents(battleId, farmerId, STREAK_LENGTH
        , transaction)).map(({ id }) => id)).toEqual([third, first])
    })
  })

  it('reads 0 as the highest score of a battle without changes'
    , async function readsNoHighest () {
      const store = createPostgresEventStore(database)
      await database.transaction(async function read (transaction) {
        expect(await store.highestScore(randomUUID(), transaction)).toBe(0)
      })
    })
})
