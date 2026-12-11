import { randomUUID } from 'node:crypto'
import request from 'supertest'
import type { BattleChange } from '../../../../../../src/modules/scoring/index'
import { type BattlesApp, createBattlesApp } from '../../battles-app'
import {
  RULE_IN_FORCE_ID
  , SAME_COMBINATION_RULE_ID
} from '../../in-memory-adapters'

const MS_PER_MINUTE = 60_000

function battleBody (
  battles: BattlesApp['battles']
  , startsAt = new Date(Date.now() - MS_PER_MINUTE)
): Record<string, unknown> {
  const participantIds = [randomUUID(), randomUUID()]
  for (const id of participantIds) {
    battles.enabledFarmers.add(id)
  }
  return { modality: 'uno contra uno', startsAt: startsAt.toISOString()
    , durationMinutes: 60, participantIds, ruleIds: [RULE_IN_FORCE_ID] }
}

function create (
  scene: BattlesApp
  , body: Record<string, unknown>
  , token = 'organizer'
): request.Test {
  return request(scene.app).post('/battles')
    .set('Authorization', `Bearer ${token}`).send(body)
}

function move (scene: BattlesApp, id: string, transition: string
): request.Test {
  return request(scene.app).post(`/battles/${id}/${transition}`)
    .set('Authorization', 'Bearer organizer')
}

async function createdId (scene: BattlesApp, startsAt?: Date
): Promise<string> {
  const response = await create(scene, battleBody(scene.battles, startsAt))
  return (response.body as { id: string }).id
}

function expectError (
  response: request.Response
  , status: number
  , code: string
): void {
  expect(response.status).toBe(status)
  expect(response.body).toMatchObject({ error: { code } })
}

describe('battles router', function describeBattlesRouter () {
  describe('POST /battles', function describeCreate () {
    it('creates a battle with licensed Farmers', async function creates () {
      const scene = createBattlesApp()
      const body = battleBody(scene.battles)
      const response = await create(scene, body)
      expect(response.status).toBe(201)
      expect(response.body).toMatchObject({ status: 'CREATED'
        , modality: 'uno contra uno', participantIds: body.participantIds
        , endsAt: expect.any(String) as string })
      expect(scene.battles.operations).toEqual(['BATTLE_CREATED'])
    })

    it('is only for Organizers', async function onlyOrganizers () {
      const scene = createBattlesApp()
      expectError(await create(scene, battleBody(scene.battles), 'user')
        , 403, 'FORBIDDEN')
    })

    it('rejects a participant without a licence', async function rejects () {
      const scene = createBattlesApp()
      const body = battleBody(scene.battles)
      const outsider = randomUUID()
      const response = await create(scene, { ...body
        , participantIds: [...body.participantIds as string[], outsider] })
      expectError(response, 409, 'FARMERS_NOT_ENABLED')
      expect(response.body).toMatchObject({ error: {
        message: expect.stringContaining(outsider) as string } })
      expect(scene.battles.battles).toEqual([])
    })

    it('rejects a rule that is not in the catalog or is switched off'
      , async function rejectsRule () {
        const scene = createBattlesApp()
        expectError(await create(scene, { ...battleBody(scene.battles)
          , ruleIds: ['made-up'] }), 400, 'UNKNOWN_RULES')
      })

    it('rejects two rules with the same combination'
      , async function rejectsRepeatedCombination () {
        const scene = createBattlesApp()
        expectError(await create(scene, { ...battleBody(scene.battles)
          , ruleIds: [RULE_IN_FORCE_ID, SAME_COMBINATION_RULE_ID] }), 400
        , 'REPEATED_RULE_COMBINATION')
        expect(scene.battles.battles).toEqual([])
      })

    it('rejects a battle with one participant', async function rejectsOne () {
      const scene = createBattlesApp()
      const body = battleBody(scene.battles)
      expectError(await create(scene, { ...body
        , participantIds: (body.participantIds as string[]).slice(0, 1) })
      , 400, 'INVALID_BATTLE')
    })
  })

  describe('GET /battles/:id', function describeGet () {
    it('shows a battle to any logged in user', async function shows () {
      const scene = createBattlesApp()
      const id = await createdId(scene)
      const response = await request(scene.app).get(`/battles/${id}`)
        .set('Authorization', 'Bearer user')
      expect(response.body).toMatchObject({ id, status: 'CREATED' })
    })

    it('answers 404 to an id that is not a UUID'
      , async function answersNotFound () {
        const response = await request(createBattlesApp().app)
          .get('/battles/nope').set('Authorization', 'Bearer user')
        expectError(response, 404, 'BATTLE_NOT_FOUND')
      })
  })

  describe('the query of a battle (F12)', function describeQuery () {
    function get (scene: BattlesApp, path: string): request.Test {
      return request(scene.app).get(path).set('Authorization', 'Bearer user')
    }

    function changeOf (sequence: number): BattleChange {
      return { kind: 'event', id: randomUUID(), eventId: randomUUID()
        , battleId: randomUUID(), farmerId: randomUUID(), sequence
        , amount: 10, scoreBefore: 0, scoreAfter: 10, createdAt: new Date()
        , category: 'Deportiva', impact: 'positive', magnitude: 'epic'
        , skillName: null }
    }

    it('shows the ranking with the tied Farmers in the same place'
      , async function ranks () {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        scene.scoring.scores.set(id, [
          { farmerId: 'a', score: 30 }
          , { farmerId: 'b', score: 10 }
          , { farmerId: 'c', score: 10 }
          , { farmerId: 'd', score: -5 }
        ])
        const response = await get(scene, `/battles/${id}/ranking`)
        expect(response.status).toBe(200)
        expect(response.body).toEqual([
          { farmerId: 'a', score: 30, position: 1 }
          , { farmerId: 'b', score: 10, position: 2 }
          , { farmerId: 'c', score: 10, position: 2 }
          , { farmerId: 'd', score: -5, position: 4 }
        ])
      })

    it.each(['ranking', 'changes', 'aura-moments'])(
      'shows %s empty for a battle without changes'
      , async function empty (part) {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        const response = await get(scene, `/battles/${id}/${part}`)
        expect(response.status).toBe(200)
        expect(response.body).toEqual([])
      })

    it('shows the last 10 changes unless it is asked for another limit'
      , async function limits () {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        scene.scoring.changes.set(id
          , Array.from({ length: 12 }, (unused, index) => changeOf(12 - index)))
        const byDefault = await get(scene, `/battles/${id}/changes`)
        const three = await get(scene, `/battles/${id}/changes?limit=3`)
        expect(byDefault.body).toHaveLength(10)
        expect(three.body).toMatchObject([{ sequence: 12 }, { sequence: 11 }
          , { sequence: 10 }])
        expect(scene.scoring.limits).toEqual([10, 3])
      })

    it.each(['0', '51', '-1', 'ten', '2.5'])(
      'rejects the limit %s', async function rejectsLimit (limit) {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        const response = await get(scene
          , `/battles/${id}/changes?limit=${limit}`)
        expectError(response, 400, 'INVALID_LIMIT')
        expect(scene.scoring.limits).toEqual([])
      })

    it('shows the Aura Moments that scoring returns'
      , async function showsMoments () {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        const moment = { id: randomUUID(), kind: 'record' as const
          , battleId: id, farmerId: 'a', changeKind: 'event' as const
          , changeId: randomUUID(), sequence: 1, detail: { record: 30 }
          , createdAt: new Date() }
        scene.scoring.auraMoments.set(id, [moment])
        const response = await get(scene, `/battles/${id}/aura-moments`)
        expect(response.body).toMatchObject([{ kind: 'record', farmerId: 'a'
          , detail: { record: 30 } }])
      })

    it.each(['ranking', 'changes', 'aura-moments'])(
      'answers 404 to %s of a battle that does not exist'
      , async function answersNotFound (part) {
        const scene = createBattlesApp()
        expectError(await get(scene, `/battles/${randomUUID()}/${part}`)
          , 404, 'BATTLE_NOT_FOUND')
        expectError(await get(scene, `/battles/nope/${part}`)
          , 404, 'BATTLE_NOT_FOUND')
      })

    it.each(['ranking', 'changes', 'aura-moments'])(
      'asks for a login to see %s', async function asksLogin (part) {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        const response = await request(scene.app)
          .get(`/battles/${id}/${part}`)
        expect(response.status).toBe(401)
      })
  })

  describe('transitions', function describeTransitions () {
    it('starts and finishes a battle', async function startsAndFinishes () {
      const scene = createBattlesApp()
      const id = await createdId(scene)
      expect((await move(scene, id, 'start')).body)
        .toMatchObject({ status: 'IN_PROGRESS' })
      expect((await move(scene, id, 'finish')).body)
        .toMatchObject({ status: 'FINISHED' })
    })

    it.each([['finish', ['start']], ['cancel', []]])(
      'releases the rules on %s, and not on start (ADR-0010)'
      , async function releases (closing, before) {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        for (const step of before) {
          await move(scene, id, step)
        }
        expect(scene.battles.releasedBattles).toEqual([])

        await move(scene, id, closing)
        await move(scene, id, closing)

        expect(scene.battles.releasedBattles).toEqual([id])
      })

    it('does not start a battle before its start', async function tooEarly () {
      const scene = createBattlesApp()
      const id = await createdId(scene
        , new Date(Date.now() + 60 * MS_PER_MINUTE))
      expectError(await move(scene, id, 'start'), 409
        , 'OUTSIDE_ACTIVE_WINDOW')
    })

    it.each([['finish', []], ['start', ['cancel']], ['cancel', ['start'
      , 'finish']]])('refuses to %s a battle after %j'
      , async function refuses (transition, before) {
        const scene = createBattlesApp()
        const id = await createdId(scene)
        for (const step of before) {
          await move(scene, id, step)
        }
        expectError(await move(scene, id, transition), 409
          , 'INVALID_TRANSITION')
      })

    it('answers 404 to an unknown battle', async function answersUnknown () {
      expectError(await move(createBattlesApp(), randomUUID(), 'cancel')
        , 404, 'BATTLE_NOT_FOUND')
    })
  })
})
