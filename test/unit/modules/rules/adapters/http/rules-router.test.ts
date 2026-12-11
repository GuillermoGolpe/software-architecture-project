import { randomUUID } from 'node:crypto'
import request from 'supertest'
import {
  createRulesRouter
} from '../../../../../../src/modules/rules/adapters/http/rules-router'
import {
  createManageRules
} from '../../../../../../src/modules/rules/application/manage-rules'
import {
  type AuthenticatedUser
  , createAccessControl
} from '../../../../../../src/platform/http/access-control'
import { createApp } from '../../../../../../src/platform/http/app'
import { createLogger } from '../../../../../../src/platform/logger'
import {
  createInMemoryRulesRepository
  , type InMemoryRulesRepository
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
const ORGANIZER = user(['ORGANIZER'])

const SPORTS = { name: 'Deportiva', description: 'deportes' }
const SPORTS_EPIC = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'epic'
  , value: 1000
}

function setUp (): {
  app: ReturnType<typeof createApp>
  repository: InMemoryRulesRepository
} {
  const repository = createInMemoryRulesRepository()
  const access = createAccessControl(async function authenticate (token) {
    await Promise.resolve()
    const found = [ADMIN, ORGANIZER].find(({ id }) => id === token)
    return found === undefined
      ? { status: 'invalid' }
      : { status: 'authenticated', user: found }
  })
  const app = createApp({
    logger: createLogger('silent')
    , metrics: null
    , checkReady: null
    , routers: [createRulesRouter({
      manageRules: createManageRules(repository)
      , access
    })]
  })
  return { app, repository }
}

function asAdmin (test: request.Test): request.Test {
  return test.set('Authorization', `Bearer ${ADMIN.id}`)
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

describe('categories and scoring rules over HTTP', function describeRouter () {
  it('lets the Admin create a category and a rule, recording who did it'
    , async function creates () {
      const { app, repository } = setUp()

      const category = await asAdmin(request(app).post('/categories'))
        .send(SPORTS)
      const rule = await asAdmin(request(app).post('/scoring-rules'))
        .send(SPORTS_EPIC)

      expect(category.status).toBe(201)
      expect(category.body).toMatchObject(SPORTS)
      expect(rule.status).toBe(201)
      expect(rule.body).toMatchObject({ ...SPORTS_EPIC, inForce: true })
      expect(repository.operations.map(({ action, change }) =>
        [action, change.adminId])).toEqual([
        ['CATEGORY_CREATED', ADMIN.id]
        , ['SCORING_RULE_CREATED', ADMIN.id]
      ])
    })

  it('rejects changes from anyone who is not an Admin'
    , async function rejectsOthers () {
      const { app, repository } = setUp()

      const response = await request(app).post('/categories')
        .set('Authorization', `Bearer ${ORGANIZER.id}`).send(SPORTS)

      expect(response.status).toBe(403)
      expectCode(response, 'FORBIDDEN')
      expect(repository.categories).toEqual([])
    })

  it('lets any logged in user read the rules in force'
    , async function lists () {
      const { app } = setUp()
      await asAdmin(request(app).post('/categories')).send(SPORTS)
      const on = idOf(await asAdmin(request(app).post('/scoring-rules'))
        .send(SPORTS_EPIC))
      const off = idOf(await asAdmin(request(app).post('/scoring-rules'))
        .send({ ...SPORTS_EPIC, value: 900 }))
      await asAdmin(request(app)
        .post(`/scoring-rules/${off}/switch-off`))

      const response = await request(app).get('/scoring-rules?inForce=true')
        .set('Authorization', `Bearer ${ORGANIZER.id}`)

      expect(response.status).toBe(200)
      expect(response.body).toMatchObject([{ id: on }])
    })

  it.each([
    ['a value with the wrong sign', { value: -5 }, 'INVALID_SCORING_RULE']
    , ['an unknown category', { category: 'Musical' }, 'UNKNOWN_CATEGORY']
  ])('rejects a rule with %s', async function rejectsRule (name, change
    , code) {
    const { app, repository } = setUp()
    await asAdmin(request(app).post('/categories')).send(SPORTS)

    const response = await asAdmin(request(app).post('/scoring-rules'))
      .send({ ...SPORTS_EPIC, ...change })

    expect(response.status).toBe(400)
    expectCode(response, code)
    expect(repository.rules).toEqual([])
  })

  it('rejects a category whose name exists, in any case'
    , async function rejectsTakenName () {
      const { app } = setUp()
      await asAdmin(request(app).post('/categories')).send(SPORTS)

      const response = await asAdmin(request(app).post('/categories'))
        .send({ ...SPORTS, name: 'DEPORTIVA' })

      expect(response.status).toBe(409)
      expectCode(response, 'CATEGORY_NAME_TAKEN')
    })

  it('does not delete a category that a rule in force uses'
    , async function keepsUsedCategory () {
      const { app } = setUp()
      const category = idOf(await asAdmin(request(app)
        .post('/categories')).send(SPORTS))
      const rule = idOf(await asAdmin(request(app).post('/scoring-rules'))
        .send(SPORTS_EPIC))
      const path = `/categories/${category}`

      const inUse = await asAdmin(request(app).delete(path))
      await asAdmin(request(app)
        .post(`/scoring-rules/${rule}/switch-off`))
      const deleted = await asAdmin(request(app).delete(path))

      expect(inUse.status).toBe(409)
      expectCode(inUse, 'CATEGORY_IN_USE')
      expect(deleted.status).toBe(204)
    })

  it('does not switch off a rule that a battle in play uses'
    , async function keepsUsedRule () {
      const { app, repository } = setUp()
      await asAdmin(request(app).post('/categories')).send(SPORTS)
      const rule = idOf(await asAdmin(request(app).post('/scoring-rules'))
        .send(SPORTS_EPIC))
      await repository.insertUses(randomUUID(), [rule], {})

      const response = await asAdmin(request(app)
        .post(`/scoring-rules/${rule}/switch-off`))

      expect(response.status).toBe(409)
      expectCode(response, 'SCORING_RULE_IN_USE')
    })

  it('switches a rule off once: the second time changes nothing'
    , async function switchesOffOnce () {
      const { app, repository } = setUp()
      await asAdmin(request(app).post('/categories')).send(SPORTS)
      const rule = idOf(await asAdmin(request(app).post('/scoring-rules'))
        .send(SPORTS_EPIC))
      const path = `/scoring-rules/${rule}/switch-off`

      const first = await asAdmin(request(app).post(path))
      const second = await asAdmin(request(app).post(path))

      expect(first.status).toBe(200)
      expect(second.status).toBe(200)
      expect(second.body).toMatchObject({ id: rule, inForce: false })
      expect(repository.operations.filter(({ action }) =>
        action === 'SCORING_RULE_SWITCHED_OFF')).toHaveLength(1)
    })

  it('answers 404 for a rule or a category that does not exist'
    , async function notFound () {
      const { app } = setUp()

      const rule = await asAdmin(request(app)
        .post('/scoring-rules/not-a-uuid/switch-off'))
      const category = await asAdmin(request(app)
        .delete(`/categories/${randomUUID()}`))

      expectCode(rule, 'SCORING_RULE_NOT_FOUND')
      expectCode(category, 'CATEGORY_NOT_FOUND')
      expect([rule.status, category.status]).toEqual([404, 404])
    })
})
