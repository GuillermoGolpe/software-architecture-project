import { randomUUID } from 'node:crypto'
import request from 'supertest'
import {
  createAuraRollsRouter
} from
  '../../../../../../src/modules/aura-rolls/adapters/http/aura-rolls-router'
import {
  createRegisterRoll
} from '../../../../../../src/modules/aura-rolls/application/register-roll'
import {
  createUseSecondChance
} from '../../../../../../src/modules/aura-rolls/application/second-chance'
import {
  type AuthenticatedUser
  , createAccessControl
} from '../../../../../../src/platform/http/access-control'
import { createApp } from '../../../../../../src/platform/http/app'
import { createLogger } from '../../../../../../src/platform/logger'
import { captureLogs, type LogCapture } from '../../../../platform/log-capture'
import {
  createInMemoryAuraRollRepository
  , createInMemoryBattles
  , createInMemoryRollSkills
} from '../../in-memory-adapters'

type App = ReturnType<typeof createApp>

function user (roles: string[]): AuthenticatedUser {
  return {
    id: randomUUID()
    , roles
    , tokenId: randomUUID()
    , tokenExpiresAt: new Date(Date.now() + 60_000)
  }
}

// Each user's token is its id, so a test logs in as anyone.
const FARMER = user(['FARMER'])
const OTHER_FARMER = user(['FARMER'])
const MODERATOR = user(['MODERATOR'])
const ORGANIZER = user(['ORGANIZER'])
const USERS = [FARMER, OTHER_FARMER, MODERATOR, ORGANIZER]

const ACTIVE = randomUUID()
const FINISHED = randomUUID()
// The farmer has one unit of it.
const SKILL_ID = randomUUID()
const ROLL = {
  description: 'Sang the national anthem in the bus'
  , evidence: 'https://example.com/video'
}

function setUp (capture: LogCapture = captureLogs()): App {
  const rolls = createInMemoryAuraRollRepository()
  const battles = createInMemoryBattles([
    { id: ACTIVE, status: 'IN_PROGRESS', participantIds: [FARMER.id] }
    , { id: FINISHED, status: 'FINISHED', participantIds: [FARMER.id] }
  ])
  const access = createAccessControl(async function authenticate (token) {
    await Promise.resolve()
    const found = USERS.find(function matches (candidate) {
      return candidate.id === token
    })
    return found === undefined
      ? { status: 'invalid' }
      : { status: 'authenticated', user: found }
  })
  return createApp({
    metrics: null
    , checkReady: null
    , logger: createLogger('info', capture.destination)
    , routers: [createAuraRollsRouter({
      registerRoll: createRegisterRoll(rolls, battles
        , createInMemoryRollSkills({ [SKILL_ID]: 1 }))
      , findRoll: rolls.findById
      , useSecondChance: createUseSecondChance({
        rolls
        , battles
        , skills: createInMemoryRollSkills()
        , events: {
          findOfRoll: async function findOfRoll () {
            return await Promise.resolve(null)
          }
          , invalidate: async function invalidate () {
            return await Promise.resolve(false)
          }
          , compensate: async function compensate () {
            return await Promise.resolve('event-not-found' as const)
          }
        }
        , closeDisputes: async function closeDisputes () {
          return await Promise.resolve('voided' as const)
        }
        , logger: createLogger('silent')
      })
      , access
    })]
  })
}

interface PostOptions {
  as?: AuthenticatedUser
  battleId?: string
  // An empty key sends no header.
  key?: string
  body?: object
}

function postRoll (app: App, options: PostOptions = {}): request.Test {
  const test = request(app)
    .post(`/battles/${options.battleId ?? ACTIVE}/rolls`)
    .set('Authorization', `Bearer ${(options.as ?? FARMER).id}`)
  if (options.key !== '') {
    test.set('Idempotency-Key', options.key ?? randomUUID())
  }
  return test.send(options.body ?? ROLL)
}

function idOf (response: request.Response): string {
  return (response.body as { id: string }).id
}

function getRoll (
  app: App
  , rollId: string
  , viewer: AuthenticatedUser
): request.Test {
  return request(app).get(`/rolls/${rollId}`)
    .set('Authorization', `Bearer ${viewer.id}`)
}

function expectError (
  response: request.Response
  , status: number
  , code: string
): void {
  expect(response.status).toBe(status)
  expect(response.body).toMatchObject({ error: { code } })
}

describe('aura rolls routes', function describeAuraRollsRoutes () {
  describe('POST /battles/:battleId/rolls', function describeRegister () {
    it('registers a pending roll', async function registers () {
      const response = await postRoll(setUp())
      expect(response.status).toBe(201)
      expect(response.body).toMatchObject({
        ...ROLL
        , id: expect.any(String) as string
        , battleId: ACTIVE
        , farmerId: FARMER.id
        , status: 'PENDING'
      })
    })

    it('answers a repeated request with the same roll and 200'
      , async function repeats () {
        const app = setUp()
        const key = randomUUID()
        const first = await postRoll(app, { key })
        const second = await postRoll(app, { key })
        expect(second.status).toBe(200)
        expect(second.body).toEqual(first.body)
      })

    it('reads a battle id in upper case as the same battle'
      , async function ignoresCase () {
        const app = setUp()
        const key = randomUUID()
        const first = await postRoll(app
          , { key, battleId: ACTIVE.toUpperCase() })
        const second = await postRoll(app, { key })
        expect(first.status).toBe(201)
        expect(second.status).toBe(200)
      })

    it.each([
      ['an invalid roll', { body: { description: '' } }, 400, 'INVALID_ROLL']
      , ['no Idempotency-Key', { key: '' }, 400, 'INVALID_IDEMPOTENCY_KEY']
      , ['an Idempotency-Key that is not a UUID', { key: 'abc' }, 400
        , 'INVALID_IDEMPOTENCY_KEY']
      , ['no Farmer role', { as: ORGANIZER }, 403, 'FORBIDDEN']
      , ['an unknown battle', { battleId: randomUUID() }, 404
        , 'BATTLE_NOT_FOUND']
      , ['a battle id that is not a UUID', { battleId: 'abc' }, 404
        , 'BATTLE_NOT_FOUND']
      , ['a finished battle', { battleId: FINISHED }, 409, 'BATTLE_NOT_ACTIVE']
      , ['a battle without the farmer', { as: OTHER_FARMER }, 403
        , 'NOT_A_PARTICIPANT']
      , ['a Skill id that is not a UUID'
        , { body: { ...ROLL, skillId: 'abc' } }, 400, 'INVALID_ROLL']
      , ['a Skill without units'
        , { body: { ...ROLL, skillId: randomUUID() } }, 409
        , 'SKILL_NOT_AVAILABLE']
    ])('rejects %s', async function rejects (name, options, status, code) {
      expectError(await postRoll(setUp(), options), status, code)
    })

    it('arms a Skill sent in upper case as the same Skill'
      , async function armsSkill () {
        const app = setUp()
        const key = randomUUID()
        const body = { ...ROLL, skillId: SKILL_ID.toUpperCase() }
        const first = await postRoll(app, { key, body })
        const second = await postRoll(app
          , { key, body: { ...ROLL, skillId: SKILL_ID } })
        expect(first.status).toBe(201)
        expect(second.status).toBe(200)
      })

    it('rejects the same key with another roll'
      , async function rejectsReuse () {
        const app = setUp()
        const key = randomUUID()
        await postRoll(app, { key })
        const response = await postRoll(app
          , { key, body: { description: 'Another roll' } })
        expectError(response, 409, 'IDEMPOTENCY_KEY_REUSED')
      })

    it('never logs the text of the roll', async function hidesText () {
      const capture = captureLogs()
      await postRoll(setUp(capture))
      expect(capture.lines.length).toBeGreaterThan(0)
      expect(JSON.stringify(capture.lines)).not.toContain(ROLL.description)
    })
  })

  describe('GET /rolls/:rollId', function describeGet () {
    // Anyone logged in sees any roll: the history shows it too (criteria.md,
    // features/stage-4-register-roll.md).
    it.each([
      ['its author', FARMER]
      , ['a Moderator', MODERATOR]
      , ['another farmer', OTHER_FARMER]
    ])('shows the roll to %s', async function shows (name, viewer) {
      const app = setUp()
      const created = await postRoll(app)
      const response = await getRoll(app, idOf(created), viewer)
      expect(response.status).toBe(200)
      expect(response.body).toEqual(created.body)
    })

    it.each([
      ['for an unknown roll', async function unknown (
        app: App
      ) {
        return await getRoll(app, randomUUID(), FARMER)
      }]
      , ['for an id that is not a UUID', async function notUuid (
        app: App
      ) {
        return await getRoll(app, 'abc', FARMER)
      }]
    ])('answers 404 %s', async function answersNotFound (name, read) {
      expectError(await read(setUp()), 404, 'ROLL_NOT_FOUND')
    })
  })

  // The flow is proved in the tests of the use case: here, the HTTP part.
  describe('POST /rolls/:rollId/second-chance'
    , function describeSecondChance () {
      function useSecondChance (
        app: App
        , rollId: string
        , options: { as?: AuthenticatedUser, body?: object } = {}
      ): request.Test {
        return request(app).post(`/rolls/${rollId}/second-chance`)
          .set('Authorization', `Bearer ${(options.as ?? FARMER).id}`)
          .send(options.body ?? { skillId: SKILL_ID })
      }

      it('answers 400 without the id of the Skill'
        , async function needsSkill () {
          const app = setUp()
          const created = await postRoll(app)
          expectError(await useSecondChance(app, idOf(created), { body: {} })
            , 400, 'INVALID_SECOND_CHANCE')
        })

      it('answers 404 for an id that is not a UUID'
        , async function notUuid () {
          expectError(await useSecondChance(setUp(), 'abc'), 404
            , 'ROLL_NOT_FOUND')
        })

      it('answers 409 for a roll without an event'
        , async function withoutEvent () {
          const app = setUp()
          const created = await postRoll(app)
          expectError(await useSecondChance(app, idOf(created)), 409
            , 'ROLL_WITHOUT_EVENT')
        })

      it('is only for Farmers', async function onlyFarmers () {
        const response = await useSecondChance(setUp(), randomUUID()
          , { as: MODERATOR })
        expect(response.status).toBe(403)
      })
    })
})
