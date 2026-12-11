import { randomUUID } from 'node:crypto'
import request from 'supertest'
import type {
  CnaAnswer
  , NoticeVerification
} from '../../../../../../src/modules/farmers/application/ports'
import type {
  Notice
} from '../../../../../../src/modules/farmers/domain/registration-request'
import {
  ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import { createFarmersApp, type FarmersApp } from '../../farmers-app'
import { createFixedCnaService } from '../../in-memory-adapters'

const BODY = { fullName: 'Ana Pérez', specialties: ['aura de fuego'] }

function setUp (
  answer: CnaAnswer | Error = { status: 'accepted' }
  , verification: NoticeVerification = { status: 'invalid' }
): FarmersApp {
  return createFarmersApp(createFixedCnaService(answer)
    , function verify () {
      return Promise.resolve(verification)
    })
}

function submit (farmers: FarmersApp, body: object = BODY): request.Test {
  return request(farmers.app).post('/farmers/registration-requests')
    .set('Authorization', 'Bearer user-1').send(body)
}

function sendNotice (farmers: FarmersApp): request.Test {
  return request(farmers.app).post('/cna/notifications')
    .set('Content-Type', 'application/jwt').send('token')
}

function expectError (
  response: request.Response
  , status: number
  , code: string
): void {
  expect(response.status).toBe(status)
  expect(response.body).toMatchObject({ error: { code } })
}

describe('farmers router', function describeFarmersRouter () {
  describe('POST /farmers/registration-requests', function describeRequest () {
    it('creates a pending request', async function creates () {
      const response = await submit(setUp())
      expect(response.status).toBe(201)
      expect(response.body).toEqual({
        id: expect.any(String) as string
        , status: 'PENDING'
        , specialties: ['aura de fuego']
        , nationalFarmerNumber: null
      })
    })

    it('asks for a token', async function asksToken () {
      const response = await request(setUp().app)
        .post('/farmers/registration-requests').send(BODY)
      expectError(response, 401, 'MISSING_TOKEN')
    })

    it('rejects a request without specialties', async function rejects () {
      expectError(await submit(setUp(), { ...BODY, specialties: [] })
        , 400, 'INVALID_REGISTRATION_REQUEST')
    })

    it('rejects a second request', async function rejectsSecond () {
      const farmers = setUp()
      await submit(farmers)
      expectError(await submit(farmers), 409, 'REGISTRATION_ALREADY_EXISTS')
    })

    it('answers 503 when the CNA is down', async function answersDown () {
      const farmers = setUp(new ExternalServiceUnavailableError('cna'))
      expectError(await submit(farmers), 503, 'CNA_SERVICE_UNAVAILABLE')
      expect(farmers.requests.requests).toEqual([])
    })

    it('answers 502 when the CNA rejects', async function answersRejected () {
      expectError(await submit(setUp({ status: 'rejected' })), 502
        , 'CNA_REJECTED')
    })
  })

  describe('GET /farmers/registration-requests/current'
    , function describeCurrent () {
      it('shows the latest request', async function showsLatest () {
        const farmers = setUp()
        await submit(farmers)
        const response = await request(farmers.app)
          .get('/farmers/registration-requests/current')
          .set('Authorization', 'Bearer user-1')
        expect(response.body).toMatchObject({ status: 'PENDING' })
      })

      it('answers 404 without requests', async function answersNotFound () {
        const response = await request(setUp().app)
          .get('/farmers/registration-requests/current')
          .set('Authorization', 'Bearer user-1')
        expectError(response, 404, 'REGISTRATION_REQUEST_NOT_FOUND')
      })
    })

  describe('POST /cna/notifications', function describeNotifications () {
    it('rejects a notice with an invalid signature'
      , async function rejectsSignature () {
        expectError(await sendNotice(setUp()), 401, 'INVALID_NOTICE_SIGNATURE')
      })

    it('rejects a notice with invalid content'
      , async function rejectsContent () {
        const farmers = setUp(undefined, { status: 'malformed' })
        expectError(await sendNotice(farmers), 400, 'INVALID_NOTICE')
      })

    it('answers 404 to a notice of an unknown request'
      , async function answersUnknown () {
        const farmers = setUp(undefined, { status: 'valid', notice: {
          registrationRequestId: 'missing', status: 'APPROVED'
          , nationalFarmerNumber: 'NNF-000001', version: 2 } })
        expectError(await sendNotice(farmers), 404
          , 'REGISTRATION_REQUEST_NOT_FOUND')
      })

    it('answers 204 to a notice it applies and to its duplicate'
      , async function answersApplied () {
        let notice: Notice = { registrationRequestId: '', status: 'APPROVED'
          , nationalFarmerNumber: 'NNF-000001', version: 2 }
        const farmers = createFarmersApp(
          createFixedCnaService({ status: 'accepted' })
          , function verify () {
            return Promise.resolve({ status: 'valid', notice })
          })
        const { id } = (await submit(farmers)).body as { id: string }
        notice = { ...notice, registrationRequestId: id }

        expect((await sendNotice(farmers)).status).toBe(204)
        expect((await sendNotice(farmers)).status).toBe(204)
        expect(farmers.requests.farmers.has('user-1')).toBe(true)
      })
  })

  describe('GET /farmers/ranking', function describeRanking () {
    function getRanking (farmers: FarmersApp): request.Test {
      return request(farmers.app).get('/farmers/ranking')
        .set('Authorization', 'Bearer user-1')
    }

    it('shows the global ranking with the tied Farmers in the same place'
      , async function ranks () {
        const farmers = setUp()
        farmers.scoring.scores.push({ farmerId: 'a', score: 3000 }
          , { farmerId: 'b', score: 1200 }, { farmerId: 'c', score: 1200 }
          , { farmerId: 'd', score: -400 })
        const response = await getRanking(farmers)
        expect(response.status).toBe(200)
        expect(response.body).toEqual([
          { farmerId: 'a', score: 3000, position: 1 }
          , { farmerId: 'b', score: 1200, position: 2 }
          , { farmerId: 'c', score: 1200, position: 2 }
          , { farmerId: 'd', score: -400, position: 4 }
        ])
      })

    it('is empty before any score change', async function empty () {
      const response = await getRanking(setUp())
      expect(response.status).toBe(200)
      expect(response.body).toEqual([])
    })

    it('asks for a token', async function asksToken () {
      expectError(await request(setUp().app).get('/farmers/ranking'), 401
        , 'MISSING_TOKEN')
    })
  })

  describe('GET /farmers/:id/history', function describeHistory () {
    const FARMER = randomUUID()

    function getHistory (farmers: FarmersApp, query = ''): request.Test {
      return request(farmers.app).get(`/farmers/${FARMER}/history${query}`)
        .set('Authorization', 'Bearer user-1')
    }

    it('shows the score and the last 10 changes unless asked for another '
      + 'limit', async function showsHistory () {
      const farmers = setUp()
      farmers.scoring.scores.push({ farmerId: FARMER, score: 1200 })
      const byDefault = await getHistory(farmers)
      const three = await getHistory(farmers, '?limit=3')
      expect(byDefault.status).toBe(200)
      expect(byDefault.body).toEqual({ farmerId: FARMER, score: 1200
        , changes: [], next: null })
      expect(three.status).toBe(200)
      expect(farmers.scoring.limits).toEqual([11, 4])
    })

    it('passes before to the history, in lower case'
      , async function passesCursor () {
        const farmers = setUp()
        const before = randomUUID()

        expect((await getHistory(farmers, `?before=${before.toUpperCase()}`))
          .status).toBe(200)
        expect(farmers.scoring.befores).toEqual([before])
      })

    it('rejects a before that is not the id of a change'
      , async function rejectsCursor () {
        expectError(await getHistory(setUp(), '?before=nope'), 400
          , 'INVALID_CURSOR')
      })

    it.each(['0', '51', 'ten'])('rejects the limit %s'
      , async function rejectsLimit (limit) {
        expectError(await getHistory(setUp(), `?limit=${limit}`), 400
          , 'INVALID_LIMIT')
      })

    it('answers 404 to an id that is not a farmer'
      , async function answersNotFound () {
        expectError(await request(setUp().app).get('/farmers/nope/history')
          .set('Authorization', 'Bearer user-1'), 404, 'FARMER_NOT_FOUND')
      })

    it('asks for a token', async function asksToken () {
      expectError(await request(setUp().app)
        .get(`/farmers/${FARMER}/history`), 401, 'MISSING_TOKEN')
    })
  })
})
