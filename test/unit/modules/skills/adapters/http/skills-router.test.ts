import { randomUUID } from 'node:crypto'
import request from 'supertest'
import {
  createSkillsRouter
} from '../../../../../../src/modules/skills/adapters/http/skills-router'
import {
  createManageSkills
} from '../../../../../../src/modules/skills/application/manage-skills'
import {
  type AuthenticatedUser
  , createAccessControl
} from '../../../../../../src/platform/http/access-control'
import { createApp } from '../../../../../../src/platform/http/app'
import { createLogger } from '../../../../../../src/platform/logger'
import {
  createInMemoryFindCategory
  , createInMemorySkillRepository
  , type InMemorySkillRepository
} from '../../in-memory-adapters'

function user (roles: string[]): AuthenticatedUser {
  return {
    id: randomUUID()
    , roles
    , tokenId: randomUUID()
    , tokenExpiresAt: new Date(Date.now() + 60_000)
  }
}

// Each user's token is its id, so a test logs in as anyone.
const ADMIN = user(['ADMIN'])
const FARMER = user(['FARMER'])

const ANTI_CRINGE = {
  name: 'Anti-Cringe'
  , description: 'Limita una penalización de categoría Cringe'
  , price: 300
  , validFrom: '2026-01-01T00:00:00.000Z'
  , effect: 'CAP'
  , effectValue: 100
  , conditions: { category: 'cringe', impact: 'negative' }
  , consumable: true
}

function setUp (): {
  app: ReturnType<typeof createApp>
  repository: InMemorySkillRepository
} {
  const repository = createInMemorySkillRepository()
  const access = createAccessControl(async function authenticate (token) {
    await Promise.resolve()
    const found = [ADMIN, FARMER].find(({ id }) => id === token)
    return found === undefined
      ? { status: 'invalid' }
      : { status: 'authenticated', user: found }
  })
  const app = createApp({
    logger: createLogger('silent')
    , metrics: null
    , checkReady: null
    , routers: [createSkillsRouter({
      manageSkills: createManageSkills(repository
        , createInMemoryFindCategory(['Cringe', 'Deportiva']))
      , access
    })]
  })
  return { app, repository }
}

function as (who: AuthenticatedUser, test: request.Test): request.Test {
  return test.set('Authorization', `Bearer ${who.id}`)
}

function expectCode (response: request.Response, code: string): void {
  expect(response.body).toMatchObject({ error: { code } })
}

// The id of what a request created.
function idOf (response: request.Response): string {
  const { id } = response.body as { id: unknown }
  if (typeof id !== 'string') {
    throw new Error('The response has no id')
  }
  return id
}

describe('Skills over HTTP', function describeRouter () {
  it('lets the Admin create a Skill, with the category as rules has it'
    , async function creates () {
      const { app, repository } = setUp()

      const response = await as(ADMIN, request(app).post('/skills'))
        .send(ANTI_CRINGE)

      expect(response.status).toBe(201)
      expect(response.body).toMatchObject({
        name: 'Anti-Cringe'
        , enabled: true
        , conditions: { category: 'Cringe', impact: 'negative'
          , magnitude: null }
      })
      expect(repository.operations.map(({ action, change }) =>
        [action, change.adminId])).toEqual([['SKILL_CREATED', ADMIN.id]])
    })

  it('rejects a condition with a category that rules does not have'
    , async function rejectsCategory () {
      const { app, repository } = setUp()

      const response = await as(ADMIN, request(app).post('/skills'))
        .send({ ...ANTI_CRINGE, conditions: { category: 'Musical' } })

      expect(response.status).toBe(400)
      expectCode(response, 'UNKNOWN_CATEGORY')
      expect(repository.skills).toEqual([])
    })

  it('rejects changes from anyone who is not an Admin'
    , async function rejectsFarmer () {
      const { app } = setUp()

      const response = await as(FARMER, request(app).post('/skills'))
        .send(ANTI_CRINGE)

      expect(response.status).toBe(403)
    })

  it('modifies a Skill, checking it as a whole', async function modifies () {
    const { app } = setUp()
    const id = idOf(await as(ADMIN, request(app).post('/skills'))
      .send(ANTI_CRINGE))

    const priced = await as(ADMIN, request(app).patch(`/skills/${id}`))
      .send({ price: 250 })
    const contradicting = await as(ADMIN, request(app).patch(`/skills/${id}`))
      .send({ effect: 'MULTIPLY' })

    expect(priced.status).toBe(200)
    expect(priced.body).toMatchObject({ price: 250, effect: 'CAP' })
    expect(contradicting.status).toBe(400)
    expectCode(contradicting, 'INVALID_SKILL')
  })

  it('does not let a Skill become a Second Chance or stop being one'
    , async function keepsSecondChance () {
      const { app } = setUp()
      const capId = idOf(await as(ADMIN, request(app).post('/skills'))
        .send(ANTI_CRINGE))
      const secondChanceId = idOf(await as(ADMIN, request(app).post('/skills'))
        .send({ ...ANTI_CRINGE, name: 'Second Chance'
          , effect: 'SECOND_CHANCE', effectValue: null, conditions: {} }))

      const becoming = await as(ADMIN, request(app).patch(`/skills/${capId}`))
        .send({ effect: 'SECOND_CHANCE', effectValue: null
          , conditions: {} })
      const leaving = await as(ADMIN
        , request(app).patch(`/skills/${secondChanceId}`))
        .send({ effect: 'MULTIPLY', effectValue: 2 })

      expect(becoming.status).toBe(400)
      expectCode(becoming, 'SECOND_CHANCE_NOT_EDITABLE')
      expect(leaving.status).toBe(400)
      expectCode(leaving, 'SECOND_CHANCE_NOT_EDITABLE')
    })

  it('does not let consumable change', async function keepsConsumable () {
    const { app, repository } = setUp()
    const id = idOf(await as(ADMIN, request(app).post('/skills'))
      .send(ANTI_CRINGE))

    const response = await as(ADMIN, request(app).patch(`/skills/${id}`))
      .send({ consumable: false })

    expect(response.status).toBe(400)
    expectCode(response, 'CONSUMABLE_NOT_EDITABLE')
    expect(repository.skills[0].consumable).toBe(true)
  })

  it('rejects a name that another Skill has, in any case'
    , async function rejectsTakenName () {
      const { app } = setUp()
      await as(ADMIN, request(app).post('/skills')).send(ANTI_CRINGE)
      const otherId = idOf(await as(ADMIN, request(app).post('/skills'))
        .send({ ...ANTI_CRINGE, name: 'Other' }))

      const created = await as(ADMIN, request(app).post('/skills'))
        .send({ ...ANTI_CRINGE, name: 'ANTI-CRINGE' })
      const renamed = await as(ADMIN, request(app)
        .patch(`/skills/${otherId}`)).send({ name: 'anti-cringe' })

      expectCode(created, 'SKILL_NAME_TAKEN')
      expectCode(renamed, 'SKILL_NAME_TAKEN')
      expect([created.status, renamed.status]).toEqual([409, 409])
    })

  it('takes a disabled Skill out of the store, and disabling twice records '
    + 'once', async function disables () {
    const { app, repository } = setUp()
    const id = idOf(await as(ADMIN, request(app).post('/skills'))
      .send(ANTI_CRINGE))

    const first = await as(ADMIN, request(app)
      .post(`/skills/${id}/disable`))
    const second = await as(ADMIN, request(app)
      .post(`/skills/${id}/disable`))
    const store = await as(FARMER, request(app).get('/skills'))
    const all = await as(ADMIN, request(app).get('/skills/all'))

    expect([first.status, second.status]).toEqual([200, 200])
    expect(second.body).toMatchObject({ id, enabled: false })
    expect(store.body).toEqual([])
    expect(all.body).toMatchObject([{ id }])
    expect(repository.operations.filter(({ action }) =>
      action === 'SKILL_DISABLED')).toHaveLength(1)
  })

  it('shows in the store only the Skills in their period'
    , async function showsInPeriod () {
      const { app } = setUp()
      await as(ADMIN, request(app).post('/skills')).send(ANTI_CRINGE)
      await as(ADMIN, request(app).post('/skills')).send({ ...ANTI_CRINGE
        , name: 'Future', validFrom: '2099-01-01T00:00:00.000Z' })

      const store = await as(FARMER, request(app).get('/skills'))

      expect(store.body).toMatchObject([{ name: 'Anti-Cringe' }])
    })

  it('answers 404 for a Skill that does not exist', async function notFound () {
    const { app } = setUp()

    const malformed = await as(ADMIN, request(app)
      .post('/skills/not-a-uuid/enable'))
    const missing = await as(ADMIN, request(app)
      .patch(`/skills/${randomUUID()}`)).send({ price: 1 })

    expectCode(malformed, 'SKILL_NOT_FOUND')
    expectCode(missing, 'SKILL_NOT_FOUND')
    expect([malformed.status, missing.status]).toEqual([404, 404])
  })
})
