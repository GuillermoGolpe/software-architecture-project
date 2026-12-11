import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createPostgresScoringReads
} from '../../../../src/modules/scoring/adapters/persistence/postgres-reads'
import type {
  GenerateEvent
} from '../../../../src/modules/scoring/application/generate-event'
import {
  createEventCorrections
} from '../../../../src/modules/scoring/index'
import { createRollSkills } from '../../../../src/modules/skills/index'
import { createTestDatabase } from '../../test-database'
import {
  createFarmer
  , createSkill
  , giveUnits
  , inventoryOf
} from '../skills/skill-fixtures'
import {
  createBattle as createRuledBattle
  , createGenerate
  , evaluatedRoll
  , openNotice as openOutboxNotice
} from './scoring-fixtures'

// Each test uses its own Farmer and battle, so the shared test database
// needs no cleaning (ADR-0002).
describe('Aura Events and scores in Postgres', function describeScoring () {
  let database: Sequelize
  let generate: GenerateEvent

  beforeAll(function connect () {
    database = createTestDatabase()
    generate = createGenerate(database)
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function createBattle (): ReturnType<typeof createRuledBattle> {
    return await createRuledBattle(database)
  }

  async function openNotice (): Promise<string> {
    return await openOutboxNotice(database)
  }

  async function scoreOf (sql: string, bind: unknown[]): Promise<number> {
    const [row] = await database.query<{ score: number }>(sql
      , { bind, type: QueryTypes.SELECT })
    return row?.score ?? 0
  }

  async function battleScore (battleId: string, farmerId: string)
    : Promise<number> {
    return await scoreOf(`SELECT score::int AS score FROM battle_scores
      WHERE battle_id = $1 AND farmer_id = $2`, [battleId, farmerId])
  }

  async function farmerScore (farmerId: string): Promise<number> {
    return await scoreOf(`SELECT score::int AS score FROM farmer_scores
      WHERE farmer_id = $1`, [farmerId])
  }

  it('saves the event, moves the battle and global scores and closes the '
    + 'notice in one transaction', async function generates () {
    const farmerId = await createFarmer(database)
    const { battleId, category } = await createBattle()
    const noticeId = await openNotice()
    const payload = evaluatedRoll(battleId, farmerId, category)

    await generate({ noticeId, payload })

    const [event] = await database.query<{ result: number }>(
      'SELECT result FROM aura_events WHERE roll_id = $1'
      , { bind: [payload.rollId], type: QueryTypes.SELECT })
    expect(event.result).toBe(1000)
    expect(await battleScore(battleId, farmerId)).toBe(1000)
    expect(await farmerScore(farmerId)).toBe(1000)
    const [notice] = await database.query<{ closed: boolean }>(
      'SELECT closed_at IS NOT NULL AS closed FROM outbox WHERE id = $1'
      , { bind: [noticeId], type: QueryTypes.SELECT })
    expect(notice.closed).toBe(true)
  })

  it('applies the armed Skill, keeps its snapshot and consumes it once, even '
    + 'with the notice twice at the same time (F9, F16, R4)'
  , async function appliesSkill () {
    const farmerId = await createFarmer(database)
    const { battleId, category } = await createBattle()
    const skillId = await createSkill(database)
    await giveUnits(database, farmerId, skillId, 1)
    const payload = evaluatedRoll(battleId, farmerId, category)
    await database.transaction(async function arm (transaction) {
      await createRollSkills(database).reserve({ rollId: String(payload.rollId)
        , farmerId, skillId }, transaction)
    })

    await Promise.all([
      generate({ noticeId: await openNotice(), payload })
      , generate({ noticeId: await openNotice(), payload })
    ])

    const [event] = await database.query<{
      result: number
      appliedSkill: { skillId: string, effect: string }
    }>(`SELECT result, applied_skill AS "appliedSkill" FROM aura_events
      WHERE roll_id = $1`, { bind: [payload.rollId], type: QueryTypes.SELECT })
    expect(event).toMatchObject({ result: 2000
      , appliedSkill: { skillId, effect: 'MULTIPLY' } })
    expect(await farmerScore(farmerId)).toBe(2000)
    expect(await inventoryOf(database, farmerId, skillId))
      .toEqual({ available: 0, reserved: 0 })
  })

  it('adds once a notice that arrives twice at the same time (F10, R4)'
    , async function addsOnce () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()
      const payload = evaluatedRoll(battleId, farmerId, category)

      await Promise.all([
        generate({ noticeId: await openNotice(), payload })
        , generate({ noticeId: await openNotice(), payload })
      ])

      const events = await database.query('SELECT id FROM aura_events '
        + 'WHERE roll_id = $1', { bind: [payload.rollId]
        , type: QueryTypes.SELECT })
      expect(events).toHaveLength(1)
      expect(await battleScore(battleId, farmerId)).toBe(1000)
      expect(await farmerScore(farmerId)).toBe(1000)
    })

  it('chains the score before and after of simultaneous events, and keeps '
    + 'the global as the sum of the battles', async function chains () {
    const farmerId = await createFarmer(database)
    const first = await createBattle()
    const second = await createBattle()

    await Promise.all([
      generate({ noticeId: await openNotice()
        , payload: evaluatedRoll(first.battleId, farmerId, first.category) })
      , generate({ noticeId: await openNotice()
        , payload: evaluatedRoll(first.battleId, farmerId, first.category) })
      , generate({ noticeId: await openNotice()
        , payload: evaluatedRoll(second.battleId, farmerId, second.category
          , 'minor') })
    ])

    const steps = await database.query<{ before: number, after: number }>(`
      SELECT score_before::int AS before, score_after::int AS after
      FROM aura_events
      WHERE battle_id = $1 ORDER BY score_before`
    , { bind: [first.battleId], type: QueryTypes.SELECT })
    expect(steps).toEqual([{ before: 0, after: 1000 }
      , { before: 1000, after: 2000 }])
    expect(await battleScore(second.battleId, farmerId)).toBe(0)
    expect(await farmerScore(farmerId)).toBe(2000)
  })

  it('numbers the simultaneous changes of a battle without gaps, also with '
    + 'a repeated notice (ADR-0014)', async function numbers () {
    const { battleId, category } = await createBattle()
    async function rollOfNewFarmer (): Promise<Record<string, unknown>> {
      return evaluatedRoll(battleId, await createFarmer(database), category)
    }
    const payload = await rollOfNewFarmer()

    await Promise.all([
      generate({ noticeId: await openNotice(), payload })
      , generate({ noticeId: await openNotice(), payload })
      , generate({ noticeId: await openNotice()
        , payload: await rollOfNewFarmer() })
      , generate({ noticeId: await openNotice()
        , payload: await rollOfNewFarmer() })
    ])

    const sequences = await database.query<{ sequence: number }>(`
      SELECT sequence FROM aura_events WHERE battle_id = $1
      ORDER BY sequence`, { bind: [battleId], type: QueryTypes.SELECT })
    expect(sequences.map(({ sequence }) => sequence)).toEqual([1, 2, 3])
    const [{ last }] = await database.query<{ last: number }>(`
      SELECT last_sequence AS last FROM battle_sequences
      WHERE battle_id = $1`, { bind: [battleId], type: QueryTypes.SELECT })
    expect(last).toBe(3)
  })

  it('saves the Aura Moments in the transaction of the event (F11)'
    , async function savesMoments () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()
      const detecting = createGenerate(database
        , function detectRecord ({ change }) {
          return [{ kind: 'record', battleId: change.battleId
            , farmerId: change.farmerId, changeKind: change.kind
            , changeId: change.id, sequence: change.sequence
            , detail: { score: change.scoreAfter } }]
        })

      await detecting({ noticeId: await openNotice()
        , payload: evaluatedRoll(battleId, farmerId, category) })

      const moments = await createPostgresScoringReads(database)
        .auraMomentsOf(battleId)
      expect(moments).toMatchObject([{ kind: 'record', farmerId
        , changeKind: 'event', sequence: 1, detail: { score: 1000 } }])
      await expect(database.query('DELETE FROM aura_moments WHERE id = $1'
        , { bind: [moments[0].id] })).rejects.toThrow('append-only')
    })

  it('does not touch the global score with an event in 0'
    , async function leavesGlobal () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()

      await generate({ noticeId: await openNotice()
        , payload: evaluatedRoll(battleId, farmerId, category, 'minor') })

      const rows = await database.query(
        'SELECT 1 FROM farmer_scores WHERE farmer_id = $1'
        , { bind: [farmerId], type: QueryTypes.SELECT })
      expect(rows).toEqual([])
      expect(await battleScore(battleId, farmerId)).toBe(0)
    })

  it('keeps a score beyond an INTEGER and reads it as a number'
    , async function keepsBigScores () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()
      await database.query(`INSERT INTO battle_scores
        (battle_id, farmer_id, score) VALUES ($1, $2, 2147483000)`
      , { bind: [battleId, farmerId] })

      await generate({ noticeId: await openNotice()
        , payload: evaluatedRoll(battleId, farmerId, category) })

      const reads = createPostgresScoringReads(database)
      expect(await reads.battleScores(battleId))
        .toEqual([{ farmerId, score: 2_147_484_000 }])
      expect((await reads.globalRanking())
        .find((farmer) => farmer.farmerId === farmerId)?.score)
        .toBe(2_147_484_000)
      const [change] = await reads.latestChanges(battleId, 1)
      expect([change?.scoreBefore, change?.scoreAfter])
        .toEqual([2_147_483_000, 2_147_484_000])
    })

  it('fails a second valid event for a roll from another origin, until the '
    + 'first is invalidated (F9)', async function oneValid () {
    const farmerId = await createFarmer(database)
    const { battleId, category } = await createBattle()
    const payload = evaluatedRoll(battleId, farmerId, category)
    await generate({ noticeId: await openNotice(), payload })
    const again = { ...payload, evaluationId: randomUUID() }

    await expect(generate({ noticeId: await openNotice(), payload: again }))
      .rejects.toThrow()
    await database.query(`UPDATE aura_events SET invalidated_at = now()
      WHERE roll_id = $1`, { bind: [payload.rollId] })
    await generate({ noticeId: await openNotice(), payload: again })

    const events = await database.query(
      'SELECT 1 FROM aura_events WHERE roll_id = $1'
      , { bind: [payload.rollId], type: QueryTypes.SELECT })
    expect(events).toHaveLength(2)
  })

  describe('the protections of the database (ADR-0002, ADR-0013)'
    , function describeTriggers () {
      async function generatedEvent (): Promise<{
        eventId: string
        farmerId: string
        battleId: string
      }> {
        const farmerId = await createFarmer(database)
        const { battleId, category } = await createBattle()
        const payload = evaluatedRoll(battleId, farmerId, category)
        await generate({ noticeId: await openNotice(), payload })
        const [{ id }] = await database.query<{ id: string }>(
          'SELECT id FROM aura_events WHERE roll_id = $1'
          , { bind: [payload.rollId], type: QueryTypes.SELECT })
        return { eventId: id, farmerId, battleId }
      }

      it('keep an event unchanged, except invalidating it once'
        , async function keepsEvents () {
          const { eventId } = await generatedEvent()

          await expect(database.query(
            'UPDATE aura_events SET result = 1 WHERE id = $1'
            , { bind: [eventId] })).rejects.toThrow('append-only')
          await expect(database.query(
            'DELETE FROM aura_events WHERE id = $1'
            , { bind: [eventId] })).rejects.toThrow('append-only')
          await database.query(
            'UPDATE aura_events SET invalidated_at = now() WHERE id = $1'
            , { bind: [eventId] })
          await expect(database.query(
            'UPDATE aura_events SET invalidated_at = NULL WHERE id = $1'
            , { bind: [eventId] })).rejects.toThrow('append-only')
        })

      it('let only the trigger write the global score, and no score be '
        + 'deleted', async function keepsScores () {
        const { farmerId, battleId } = await generatedEvent()

        await expect(database.query(
          'UPDATE farmer_scores SET score = 5 WHERE farmer_id = $1'
          , { bind: [farmerId] })).rejects.toThrow('only by the trigger')
        await expect(database.query(
          'DELETE FROM battle_scores WHERE battle_id = $1'
          , { bind: [battleId] })).rejects.toThrow('append-only')
        await expect(database.query(
          'UPDATE battle_scores SET battle_id = gen_random_uuid() '
          + 'WHERE battle_id = $1', { bind: [battleId] }))
          .rejects.toThrow('do not change')
        await expect(database.query(
          'DELETE FROM farmer_scores WHERE farmer_id = $1'
          , { bind: [farmerId] })).rejects.toThrow('append-only')
      })
    })

  describe('the reads of other modules (ADR-0014)', function describeReads () {
    // Inserted by hand, to read it and to prove the constraints of the table.
    async function compensate (
      event: { id: string, battleId: string, farmerId: string }
      , sequence: number
    ): Promise<string> {
      const [{ id }] = await database.query<{ id: string }>(`
        INSERT INTO compensating_entries (event_id, battle_id, farmer_id
          , amount, score_before, score_after, sequence)
        VALUES ($1, $2, $3, -1000, 1000, 0, $4) RETURNING id`
      , { bind: [event.id, event.battleId, event.farmerId, sequence]
        , type: QueryTypes.SELECT })
      return id
    }

    it('read the scores, the changes in order and each change with its '
      + 'event', async function reads () {
      const leader = await createFarmer(database)
      const other = await createFarmer(database)
      const { battleId, category } = await createBattle()
      const leaderRoll = evaluatedRoll(battleId, leader, category)
      await generate({ noticeId: await openNotice(), payload: leaderRoll })
      await generate({ noticeId: await openNotice()
        , payload: evaluatedRoll(battleId, other, category, 'minor') })
      const reads = createPostgresScoringReads(database)
      const [event] = (await reads.changesOfFarmer(leader, 10, null))
        .map(({ event }) => event)
      const compensationId = await compensate(event, 3)

      expect(await reads.battleScores(battleId)).toEqual([
        { farmerId: leader, score: 1000 }, { farmerId: other, score: 0 }])
      expect((await reads.latestChanges(battleId, 2)).map(
        ({ kind, sequence, amount }) => [kind, sequence, amount]))
        .toEqual([['compensation', 3, -1000], ['event', 2, 0]])
      expect(await reads.changesOfFarmer(leader, 10, null)).toMatchObject([
        { change: { kind: 'compensation', id: compensationId
          , eventId: event.id, scoreAfter: 0 }, event: { id: event.id } }
        , { change: { kind: 'event', id: event.id, sequence: 1 }
          , event: { rollId: leaderRoll.rollId, appliedSkill: null
            , invalidatedAt: null } }
      ])
      expect((await reads.changesOfFarmer(leader, 1, null)).map(
        ({ change }) => change.id)).toEqual([compensationId])
      expect(await reads.changesOfFarmer(await createFarmer(database), 10
        , null)).toEqual([])
      const ranking = await reads.globalRanking()
      expect(ranking).toContainEqual({ farmerId: leader, score: 1000 })
      expect(ranking.map(({ score }) => score))
        .toEqual(ranking.map(({ score }) => score).sort((a, b) => b - a))
    })

    it('read the changes of a Farmer a page at a time, in every battle, '
      + 'without repeating or skipping one when a new one comes (F19)'
    , async function pagesChanges () {
      const farmerId = await createFarmer(database)
      const [first, second] = [await createBattle(), await createBattle()]
      async function generateIn (
        battle: Awaited<ReturnType<typeof createBattle>>
      ): Promise<void> {
        await generate({ noticeId: await openNotice()
          , payload: evaluatedRoll(battle.battleId, farmerId
            , battle.category) })
      }
      await generateIn(first)
      await generateIn(second)
      await generateIn(first)
      const reads = createPostgresScoringReads(database)
      async function idsOf (
        limit: number
        , before: string | null
      ): Promise<string[]> {
        return (await reads.changesOfFarmer(farmerId, limit, before))
          .map(({ change }) => change.id)
      }
      const [newest, middle, oldest] = await idsOf(10, null)

      expect(await idsOf(2, null)).toEqual([newest, middle])
      await generateIn(second)
      expect(await idsOf(2, middle)).toEqual([oldest])
      expect(await idsOf(2, oldest)).toEqual([])
      expect(await reads.changesOfFarmer(await createFarmer(database), 2
        , middle)).toEqual([])
    })

    it('sum the battles of a Farmer in the global ranking (F12)'
      , async function sumsBattles () {
        const farmerId = await createFarmer(database)
        const first = await createBattle()
        const second = await createBattle()
        await generate({ noticeId: await openNotice()
          , payload: evaluatedRoll(first.battleId, farmerId, first.category) })
        await generate({ noticeId: await openNotice()
          , payload: evaluatedRoll(second.battleId, farmerId
            , second.category) })
        const reads = createPostgresScoringReads(database)

        const inBattles = await Promise.all([first, second].map(
          async ({ battleId }) => (await reads.battleScores(battleId))
            .find((score) => score.farmerId === farmerId)?.score))
        expect(inBattles).toEqual([expect.any(Number), expect.any(Number)])
        expect(inBattles).not.toContain(0)
        const [inFirst, inSecond] = inBattles as number[]
        expect(await reads.globalRanking()).toContainEqual({ farmerId
          , score: inFirst + inSecond })
      })

    it('show each change with the classification and Skill of its event '
      + '(F12)', async function classifies () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()
      await generate({ noticeId: await openNotice()
        , payload: evaluatedRoll(battleId, farmerId, category) })
      const reads = createPostgresScoringReads(database)
      const [{ event }] = await reads.changesOfFarmer(farmerId, 10, null)
      await compensate(event, 2)

      // An event with a Skill, inserted directly to read it.
      await database.query(`INSERT INTO aura_events (roll_id, battle_id
        , farmer_id, category, impact, magnitude, evaluated_by, source_id
        , battle_rule_ids, base_value, result, applied_skill, score_before
        , score_after, sequence)
        VALUES (gen_random_uuid(), $1, $2, $3, 'positive', 'epic', 'ai'
          , gen_random_uuid(), '{}', 1000, 2000, $4, 0, 2000, 3)`
      , { bind: [battleId, farmerId, category
        , JSON.stringify({ name: 'Double Aura' })] })

      expect(await reads.latestChanges(battleId, 10)).toMatchObject([
        { kind: 'event', sequence: 3, skillName: 'Double Aura' }
        , { kind: 'compensation', eventId: event.id, category
          , impact: 'positive', magnitude: 'epic', skillName: null }
        , { kind: 'event', id: event.id, category, impact: 'positive'
          , magnitude: 'epic', skillName: null }
      ])
    })

    it('hide the streaks with a corrected event, and only those (F11, F12)'
      , async function hidesCorrectedStreaks () {
        const farmerId = await createFarmer(database)
        const { battleId, category } = await createBattle()
        for (let roll = 0; roll < 3; roll++) {
          await generate({ noticeId: await openNotice()
            , payload: evaluatedRoll(battleId, farmerId, category) })
        }
        const reads = createPostgresScoringReads(database)
        const [third, second, first] = (await reads
          .changesOfFarmer(farmerId, 10, null)).map(({ event }) => event)
        async function keepMoment (
          kind: string
          , sequence: number
          , detail: Record<string, unknown>
        ): Promise<void> {
          await database.query(`INSERT INTO aura_moments (kind, battle_id
            , farmer_id, change_kind, change_id, sequence, detail)
            VALUES ($1, $2, $3, 'event', gen_random_uuid(), $4, $5)`
          , { bind: [kind, battleId, farmerId, sequence
            , JSON.stringify(detail)] })
        }
        async function kindsShown (): Promise<string[]> {
          return (await reads.auraMomentsOf(battleId)).map(({ kind }) => kind)
        }
        await keepMoment('record', 2, { record: 2000 })
        await keepMoment('positive_streak', 3
          , { eventIds: [first.id, second.id, third.id], length: 3 })
        await keepMoment('positive_streak', 3
          , { eventIds: [first.id, third.id], length: 2 })

        await compensate(second, 4)
        expect(await kindsShown()).toEqual(['record', 'positive_streak'])

        await database.query(`UPDATE aura_events SET invalidated_at = now()
          WHERE id = $1`, { bind: [third.id] })
        expect(await kindsShown()).toEqual(['record'])
      })

    it('keep a compensation unchanged, consistent and in its own place'
      , async function keepsCompensations () {
        const farmerId = await createFarmer(database)
        const { battleId, category } = await createBattle()
        await generate({ noticeId: await openNotice()
          , payload: evaluatedRoll(battleId, farmerId, category) })
        await generate({ noticeId: await openNotice()
          , payload: evaluatedRoll(battleId, farmerId, category) })
        const [{ event: other }, { event }] = await createPostgresScoringReads(
          database).changesOfFarmer(farmerId, 10, null)
        const compensationId = await compensate(event, 3)

        await expect(database.query(`UPDATE compensating_entries
          SET amount = 0 WHERE id = $1`, { bind: [compensationId] }))
          .rejects.toThrow('append-only')
        await expect(compensate(other, 3)).rejects.toMatchObject({ parent:
          { constraint: 'compensating_entries_battle_sequence' } })
        await expect(compensate(event, 4)).rejects.toMatchObject({ parent:
          { constraint: 'compensating_entries_event' } })
        await expect(database.query(`INSERT INTO compensating_entries
          (event_id, battle_id, farmer_id, amount, score_before, score_after
          , sequence) VALUES ($1, $2, $3, -1000, 1000, 5, 9)`
        , { bind: [event.id, battleId, farmerId] })).rejects.toThrow('check')
        await expect(compensate({ ...other, battleId: randomUUID() }, 4))
          .rejects.toThrow('foreign key')
      })
  })

  describe('compensations (F18, ADR-0014)', function describeCompensations () {
    async function eventOf (rollId: unknown): Promise<string> {
      const [{ id }] = await database.query<{ id: string }>(
        'SELECT id FROM aura_events WHERE roll_id = $1'
        , { bind: [rollId], type: QueryTypes.SELECT })
      return id
    }

    async function compensations (eventId: string): Promise<Array<{
      sequence: number
      amount: number
    }>> {
      return await database.query(`SELECT sequence, amount
        FROM compensating_entries WHERE event_id = $1`
      , { bind: [eventId], type: QueryTypes.SELECT })
    }

    it('take the result back from both scores as the next change, and only '
      + 'once (R4, R5)', async function compensates () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()
      const payload = evaluatedRoll(battleId, farmerId, category)
      await generate({ noticeId: await openNotice(), payload })
      const eventId = await eventOf(payload.rollId)
      const { compensate } = createEventCorrections(database
        , createRollSkills(database).giveBack)

      const outcomes = await Promise.all([1, 2].map(async function once () {
        return await database.transaction(async function annul (transaction) {
          return await compensate({ eventId, disputeId: null }, transaction)
        })
      }))

      expect(outcomes.sort()).toEqual(['already-compensated', 'compensated'])
      expect(await compensations(eventId))
        .toEqual([{ sequence: 2, amount: -1000 }])
      expect(await battleScore(battleId, farmerId)).toBe(0)
      expect(await farmerScore(farmerId)).toBe(0)
      const [event] = await database.query<{ result: number }>(`SELECT result
        FROM aura_events WHERE id = $1 AND invalidated_at IS NULL`
      , { bind: [eventId], type: QueryTypes.SELECT })
      expect(event.result).toBe(1000)
    })

    it('number a compensation and a simultaneous event of the battle without '
      + 'gaps (ADR-0014)', async function numbers () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()
      const payload = evaluatedRoll(battleId, farmerId, category)
      await generate({ noticeId: await openNotice(), payload })
      const eventId = await eventOf(payload.rollId)
      const { compensate } = createEventCorrections(database
        , createRollSkills(database).giveBack)

      await Promise.all([
        database.transaction(async function annul (transaction) {
          return await compensate({ eventId, disputeId: null }, transaction)
        })
        , generate({ noticeId: await openNotice()
          , payload: evaluatedRoll(battleId, farmerId, category) })
      ])

      const sequences = await database.query<{ sequence: number }>(`
        SELECT sequence FROM aura_events WHERE battle_id = $1
        UNION ALL SELECT sequence FROM compensating_entries
        WHERE battle_id = $1 ORDER BY sequence`
      , { bind: [battleId], type: QueryTypes.SELECT })
      expect(sequences.map(({ sequence }) => sequence)).toEqual([1, 2, 3])
      expect(await battleScore(battleId, farmerId)).toBe(1000)
      expect(await farmerScore(farmerId)).toBe(1000)
    })

    it('save nothing when the transaction of the caller rolls back'
      , async function rollsBack () {
        const farmerId = await createFarmer(database)
        const { battleId, category } = await createBattle()
        const payload = evaluatedRoll(battleId, farmerId, category)
        await generate({ noticeId: await openNotice(), payload })
        const eventId = await eventOf(payload.rollId)
        const { compensate } = createEventCorrections(database
          , createRollSkills(database).giveBack)

        await expect(database.transaction(async function annul (transaction) {
          await compensate({ eventId, disputeId: null }, transaction)
          throw new Error('The dispute failed')
        })).rejects.toThrow('The dispute failed')

        expect(await compensations(eventId)).toEqual([])
        expect(await battleScore(battleId, farmerId)).toBe(1000)
        expect(await farmerScore(farmerId)).toBe(1000)
      })

    it('invalidate an event once', async function invalidates () {
      const farmerId = await createFarmer(database)
      const { battleId, category } = await createBattle()
      const payload = evaluatedRoll(battleId, farmerId, category)
      await generate({ noticeId: await openNotice(), payload })
      const eventId = await eventOf(payload.rollId)
      const { invalidate } = createEventCorrections(database
        , createRollSkills(database).giveBack)

      const results = await database.transaction(
        async function annul (transaction) {
          return [await invalidate(eventId, transaction)
            , await invalidate(eventId, transaction)
            , await invalidate(randomUUID(), transaction)]
        })

      expect(results).toEqual([true, false, false])
    })
  })
})
