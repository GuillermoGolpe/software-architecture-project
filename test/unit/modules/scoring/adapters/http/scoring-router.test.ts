import { randomUUID } from 'node:crypto'
import request from 'supertest'
import {
  createScoringRouter
} from '../../../../../../src/modules/scoring/adapters/http/scoring-router'
import {
  createGenerateEvent
} from '../../../../../../src/modules/scoring/application/generate-event'
import {
  type AuthenticatedUser
  , createAccessControl
} from '../../../../../../src/platform/http/access-control'
import { createApp } from '../../../../../../src/platform/http/app'
import { createLogger } from '../../../../../../src/platform/logger'
import {
  createInMemoryArmedSkills
  , createInMemoryEventStore
  , recordMeasures
} from '../../in-memory-adapters'

const USER: AuthenticatedUser = {
  id: randomUUID()
  , roles: []
  , tokenId: randomUUID()
  , tokenExpiresAt: new Date(Date.now() + 60_000)
}

describe('the scoring routes', function describeRouter () {
  it('show the event of a roll'
    , async function shows () {
      const store = createInMemoryEventStore()
      const rollId = randomUUID()
      const battleId = randomUUID()
      const farmerId = randomUUID()
      await createGenerateEvent({
        store
        , rulesOf: async function noRules () {
          return await Promise.resolve([])
        }
        , applySkill: createInMemoryArmedSkills().applySkill
        , measures: recordMeasures()
        , logger: createLogger('silent')
        , detectAuraMoments: () => []
      })({ noticeId: randomUUID(), payload: { rollId, battleId, farmerId
        , category: 'Social', impact: 'negative', magnitude: 'high'
        , evaluatedBy: 'ai', evaluationId: randomUUID() } })
      const app = createApp({
        logger: createLogger('silent')
        , metrics: null
        , checkReady: null
        , routers: [createScoringRouter({
          findEventOfRoll: store.findEventOfRoll
          , access: createAccessControl(async function authenticate (token) {
            await Promise.resolve()
            return token === USER.id
              ? { status: 'authenticated', user: USER }
              : { status: 'invalid' }
          })
        })]
      })

      const event = await request(app).get(`/rolls/${rollId}/event`)
        .set('Authorization', `Bearer ${USER.id}`)
      const missing = await request(app).get(`/rolls/${randomUUID()}/event`)
        .set('Authorization', `Bearer ${USER.id}`)
      const anonymous = await request(app).get(`/rolls/${rollId}/event`)

      expect(event.body).toMatchObject({ rollId, baseValue: 0 })
      expect(missing.status).toBe(404)
      expect(missing.body).toMatchObject(
        { error: { code: 'AURA_EVENT_NOT_FOUND' } })
      expect(anonymous.status).toBe(401)
    })
})
