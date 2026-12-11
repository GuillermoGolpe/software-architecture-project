import { randomUUID } from 'node:crypto'
import {
  createEvaluationMeasures
} from '../../../../../../src/modules/evaluation/index'
import {
  createInMemoryMetrics
} from '../../../../../../src/platform/metrics/in-memory'
import request from 'supertest'
import {
  createEvaluationRouter
} from
  '../../../../../../src/modules/evaluation/adapters/http/evaluation-router'
import {
  createReviewRolls
} from '../../../../../../src/modules/aura-rolls/application/review-rolls'
import {
  createConfidenceThreshold
} from
  '../../../../../../src/modules/evaluation/application/confidence-threshold'
import {
  createModeration
} from '../../../../../../src/modules/evaluation/application/moderation'
import {
  type AuthenticatedUser
  , createAccessControl
} from '../../../../../../src/platform/http/access-control'
import { createApp } from '../../../../../../src/platform/http/app'
import { createLogger } from '../../../../../../src/platform/logger'
import {
  createInMemoryAuraRollRepository
  , createInMemoryBattles
  , type InMemoryAuraRollRepository
  , saveRollInReview
} from '../../../aura-rolls/in-memory-adapters'
import {
  createInMemoryCategories
  , createInMemoryEvaluationStore
  , type InMemoryEvaluationStore
  , recordReleasedSkills
} from '../../in-memory-adapters'

const PATH = '/evaluation/confidence-threshold'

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
const MODERATOR = user(['MODERATOR'])

const OTHER_MODERATOR = user(['MODERATOR'])
// A battle where MODERATOR also plays.
const OWN_BATTLE_ID = randomUUID()

function setUp (): {
  app: ReturnType<typeof createApp>
  store: InMemoryEvaluationStore
  rolls: InMemoryAuraRollRepository
} {
  const store = createInMemoryEvaluationStore(0.7)
  const rolls = createInMemoryAuraRollRepository()
  const battles = createInMemoryBattles([{
    id: OWN_BATTLE_ID
    , status: 'IN_PROGRESS'
    , participantIds: [MODERATOR.id]
  }])
  const access = createAccessControl(async function authenticate (token) {
    await Promise.resolve()
    const found = [ADMIN, MODERATOR, OTHER_MODERATOR]
      .find(({ id }) => id === token)
    return found === undefined
      ? { status: 'invalid' }
      : { status: 'authenticated', user: found }
  })
  const app = createApp({
    metrics: null
    , checkReady: null
    , logger: createLogger('silent')
    , routers: [createEvaluationRouter({
      confidenceThreshold: createConfidenceThreshold(store)
      , moderation: createModeration({
        rolls: createReviewRolls(rolls, battles)
        , store
        , releaseSkill: recordReleasedSkills().releaseSkill
        , categories: createInMemoryCategories(
          [{ name: 'Deportiva', description: 'deportes' }])
        , logger: createLogger('silent')
        , measures: createEvaluationMeasures(createInMemoryMetrics())
      })
      , access
    })]
  })
  return { app, store, rolls }
}

describe('confidence minimum endpoints', function describeThreshold () {
  it('gives the Admin the minimum in force', async function gets () {
    const { app } = setUp()
    const response = await request(app).get(PATH)
      .set('Authorization', `Bearer ${ADMIN.id}`)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ confidenceThreshold: 0.7 })
  })

  it('lets the Admin change it, recording who and in which request'
    , async function changes () {
      const { app, store } = setUp()
      const response = await request(app).put(PATH)
        .set('Authorization', `Bearer ${ADMIN.id}`)
        .send({ confidenceThreshold: 0.85 })

      expect(response.status).toBe(200)
      expect(response.body).toEqual({ confidenceThreshold: 0.85 })
      expect(store.confidenceThreshold).toBe(0.85)
      expect(store.thresholdChanges).toEqual([{
        value: 0.85
        , adminId: ADMIN.id
        , requestId: response.get('X-Request-Id')
      }])
    })

  it.each([0, 1])('accepts the bound %d', async function acceptsBound (value) {
    const { app } = setUp()
    const response = await request(app).put(PATH)
      .set('Authorization', `Bearer ${ADMIN.id}`)
      .send({ confidenceThreshold: value })
    expect(response.status).toBe(200)
  })

  it.each([
    { confidenceThreshold: 1.5 }
    , { confidenceThreshold: -0.1 }
    , { confidenceThreshold: '0.8' }
    , {}
  ])('rejects %j without changing anything', async function rejects (body) {
    const { app, store } = setUp()
    const response = await request(app).put(PATH)
      .set('Authorization', `Bearer ${ADMIN.id}`)
      .send(body)

    expect(response.status).toBe(400)
    expect(response.body).toMatchObject(
      { error: { code: 'INVALID_CONFIDENCE_THRESHOLD' } })
    expect(store.thresholdChanges).toEqual([])
  })

  it.each(['get', 'put'] as const)('forbids %s to a Moderator'
    , async function forbids (method) {
      const { app } = setUp()
      const response = await request(app)[method](PATH)
        .set('Authorization', `Bearer ${MODERATOR.id}`)
        .send({ confidenceThreshold: 0.5 })
      expect(response.status).toBe(403)
    })

  it('asks for a token', async function asksToken () {
    const { app } = setUp()
    expect((await request(app).get(PATH)).status).toBe(401)
  })
})

const CLASSIFICATION = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'high'
}

describe('moderation endpoints', function describeModeration () {
  it('lists the rolls in review, without those of the battles of the '
    + 'moderator', async function lists () {
    const { app, rolls } = setUp()
    const roll = await saveRollInReview(rolls)
    await saveRollInReview(rolls, OWN_BATTLE_ID)

    const response = await request(app).get('/moderation/rolls')
      .set('Authorization', `Bearer ${MODERATOR.id}`)

    expect(response.status).toBe(200)
    expect(response.body).toEqual([{
      ...roll
      , registeredAt: roll.registeredAt.toISOString()
      , inReviewSince: roll.inReviewSince?.toISOString()
      , lastEvaluation: null
      , invalidReasons: []
    }])
  })

  it('classifies a roll, recording who and in which request'
    , async function classifies () {
      const { app, rolls, store } = setUp()
      const roll = await saveRollInReview(rolls)

      const response = await request(app)
        .post(`/moderation/rolls/${roll.id}/classification`)
        .set('Authorization', `Bearer ${MODERATOR.id}`)
        .send(CLASSIFICATION)

      expect(response.status).toBe(201)
      expect(response.body).toEqual({ id: store.decisions[0].id
        , rollId: roll.id, decision: 'CLASSIFIED', ...CLASSIFICATION })
      expect(store.decisions[0]).toMatchObject({
        moderatorId: MODERATOR.id
        , requestId: response.get('X-Request-Id')
      })
    })

  it('rejects a roll with its reason', async function rejects () {
    const { app, rolls } = setUp()
    const roll = await saveRollInReview(rolls)

    const response = await request(app)
      .post(`/moderation/rolls/${roll.id}/rejection`)
      .set('Authorization', `Bearer ${MODERATOR.id}`)
      .send({ reason: '  No es una acción concreta  ' })

    expect(response.status).toBe(201)
    expect(response.body).toMatchObject(
      { decision: 'REJECTED', reason: 'No es una acción concreta' })
  })

  it('answers 409 to the second moderator', async function secondModerator () {
    const { app, rolls } = setUp()
    const roll = await saveRollInReview(rolls)
    await request(app).post(`/moderation/rolls/${roll.id}/classification`)
      .set('Authorization', `Bearer ${MODERATOR.id}`).send(CLASSIFICATION)

    const response = await request(app)
      .post(`/moderation/rolls/${roll.id}/rejection`)
      .set('Authorization', `Bearer ${OTHER_MODERATOR.id}`)
      .send({ reason: 'Tarde' })

    expect(response.status).toBe(409)
    expect(response.body).toMatchObject(
      { error: { code: 'ROLL_NOT_IN_REVIEW' } })
  })

  it('answers 403 when the moderator plays the battle'
    , async function ownBattle () {
      const { app, rolls } = setUp()
      const roll = await saveRollInReview(rolls, OWN_BATTLE_ID)
      const response = await request(app)
        .post(`/moderation/rolls/${roll.id}/classification`)
        .set('Authorization', `Bearer ${MODERATOR.id}`).send(CLASSIFICATION)
      expect(response.status).toBe(403)
      expect(response.body).toMatchObject(
        { error: { code: 'MODERATOR_IN_BATTLE' } })
    })

  it.each([
    [{ ...CLASSIFICATION, category: 'Magia' }, 'UNKNOWN_CATEGORY']
    , [{ ...CLASSIFICATION, impact: 'neutral' }, 'INVALID_CLASSIFICATION']
    , [{ ...CLASSIFICATION, magnitude: 'huge' }, 'INVALID_CLASSIFICATION']
    , [{ impact: 'positive', magnitude: 'high' }, 'INVALID_CLASSIFICATION']
  ])('rejects the classification %j', async function badClassification (
    body
    , code
  ) {
    const { app, rolls, store } = setUp()
    const roll = await saveRollInReview(rolls)
    const response = await request(app)
      .post(`/moderation/rolls/${roll.id}/classification`)
      .set('Authorization', `Bearer ${MODERATOR.id}`).send(body)
    expect(response.status).toBe(400)
    expect(response.body).toMatchObject({ error: { code } })
    expect(store.decisions).toEqual([])
  })

  it.each([{}, { reason: '   ' }, { reason: 'x'.repeat(2001) }])(
    'rejects the rejection %#', async function badRejection (body) {
      const { app, rolls } = setUp()
      const roll = await saveRollInReview(rolls)
      const response = await request(app)
        .post(`/moderation/rolls/${roll.id}/rejection`)
        .set('Authorization', `Bearer ${MODERATOR.id}`).send(body)
      expect(response.status).toBe(400)
      expect(response.body).toMatchObject(
        { error: { code: 'INVALID_REJECTION' } })
    })

  it.each(['not-a-uuid', randomUUID()])('answers 404 for the roll %s'
    , async function missing (rollId) {
      const { app } = setUp()
      const response = await request(app)
        .post(`/moderation/rolls/${rollId}/rejection`)
        .set('Authorization', `Bearer ${MODERATOR.id}`)
        .send({ reason: 'No existe' })
      expect(response.status).toBe(404)
      expect(response.body).toMatchObject(
        { error: { code: 'ROLL_NOT_FOUND' } })
    })

  it('forbids moderating to an Admin', async function forbidsAdmin () {
    const { app } = setUp()
    const response = await request(app).get('/moderation/rolls')
      .set('Authorization', `Bearer ${ADMIN.id}`)
    expect(response.status).toBe(403)
  })
})
