import request from 'supertest'
import { createCnaSimulatorApp } from '../../../../src/simulators/cna/app'
import type { Notifier } from '../../../../src/simulators/cna/notifier'
import {
  createRegistry
  , type RegistrationRequest
} from '../../../../src/simulators/cna/registry'
import type { RequestBehavior } from '../../../../src/simulators/shared/control'
import { capturingLogger, SUBMISSION } from './fixtures'

interface TestSimulator {
  app: ReturnType<typeof createCnaSimulatorApp>
  notified: RegistrationRequest[]
}

function setUp (
  behavior: RequestBehavior = { mode: 'success', delayMs: 0 }
): TestSimulator {
  const notified: RegistrationRequest[] = []
  const notifier: Notifier = {
    notify: function record (notice) {
      notified.push(notice)
    }
    , whenIdle: function idle () {
      return Promise.resolve()
    }
  }
  const app = createCnaSimulatorApp({
    logger: capturingLogger().logger
    , registry: createRegistry()
    , notifier
    , control: { behavior, delivery: 'normal' }
  })
  return { app, notified }
}

function expectErrorCode (response: request.Response, code: string): void {
  expect(response.body).toMatchObject({ error: { code } })
}

function decide (
  simulator: TestSimulator
  , status: string
): request.Test {
  return request(simulator.app)
    .put(`/control/registration-requests/${SUBMISSION.id}/status`)
    .send({ status })
}

describe('CNA simulator', function describeCnaSimulator () {
  describe('registration requests', function describeRequests () {
    it('takes a request as pending and finds it when it comes again'
      , async function takesRequest () {
        const { app } = setUp()
        const created = await request(app).post('/registration-requests')
          .send(SUBMISSION)
        const repeated = await request(app).post('/registration-requests')
          .send(SUBMISSION)

        expect(created.status).toBe(202)
        expect(created.body).toEqual({
          id: SUBMISSION.id
          , status: 'PENDING'
          , nationalFarmerNumber: null
          , version: 1
        })
        expect(repeated.status).toBe(200)
        expect(repeated.body).toEqual(created.body)
      })

    it.each([
      ['no specialty', { ...SUBMISSION, specialties: [] }]
      , ['an empty specialty', { ...SUBMISSION, specialties: [' '] }]
      , ['no full name', { ...SUBMISSION, fullName: '' }]
      , ['an invalid callback URL', { ...SUBMISSION, callbackUrl: 'nowhere' }]
    ])('rejects a request with %s', async function rejectsInvalid (
      name
      , body
    ) {
      const response = await request(setUp().app)
        .post('/registration-requests').send(body)
      expect(response.status).toBe(400)
      expectErrorCode(response, 'INVALID_REGISTRATION_REQUEST')
    })

    it('refuses every request in reject mode', async function rejectMode () {
      const { app } = setUp({ mode: 'reject', delayMs: 0 })
      const response = await request(app).post('/registration-requests')
        .send(SUBMISSION)
      expect(response.status).toBe(422)
      expectErrorCode(response, 'CNA_REJECTED')
    })

    it('closes the connection without answering in down mode'
      , async function downMode () {
        const { app } = setUp({ mode: 'down', delayMs: 0 })
        await expect(request(app).post('/registration-requests')
          .send(SUBMISSION)).rejects.toThrow('socket hang up')
      })
  })

  describe('decisions', function describeDecisions () {
    it('approves a request and notifies the backend'
      , async function approves () {
        const simulator = setUp()
        await request(simulator.app).post('/registration-requests')
          .send(SUBMISSION)

        const response = await decide(simulator, 'APPROVED')

        expect(response.status).toBe(200)
        expect(response.body).toEqual({
          id: SUBMISSION.id
          , status: 'APPROVED'
          , nationalFarmerNumber: expect.stringMatching(/^NNF-/) as string
          , version: 2
        })
        expect(simulator.notified).toEqual([
          expect.objectContaining({ status: 'APPROVED', version: 2
            , callbackUrl: SUBMISSION.callbackUrl })
        ])
      })

    it('shows the current state of a request', async function showsState () {
      const simulator = setUp()
      await request(simulator.app).post('/registration-requests')
        .send(SUBMISSION)
      await decide(simulator, 'APPROVED')
      await decide(simulator, 'SUSPENDED')

      const response = await request(simulator.app)
        .get(`/control/registration-requests/${SUBMISSION.id}`)

      expect(response.body).toMatchObject({ status: 'SUSPENDED', version: 3 })
    })

    it('refuses a transition the CNA does not make'
      , async function refusesTransition () {
        const simulator = setUp()
        await request(simulator.app).post('/registration-requests')
          .send(SUBMISSION)
        const response = await decide(simulator, 'SUSPENDED')
        expect(response.status).toBe(409)
        expectErrorCode(response, 'INVALID_TRANSITION')
        expect(simulator.notified).toEqual([])
      })

    it('reports an unknown request', async function reportsUnknown () {
      const response = await decide(setUp(), 'APPROVED')
      expect(response.status).toBe(404)
      expectErrorCode(response, 'REGISTRATION_REQUEST_NOT_FOUND')
    })

    it('rejects an unknown status', async function rejectsStatus () {
      const response = await decide(setUp(), 'PROMOTED')
      expect(response.status).toBe(400)
      expectErrorCode(response, 'INVALID_STATUS')
    })

    it('decides even in down mode', async function decidesWhenDown () {
      const behavior: RequestBehavior = { mode: 'success', delayMs: 0 }
      const simulator = setUp(behavior)
      await request(simulator.app).post('/registration-requests')
        .send(SUBMISSION)
      behavior.mode = 'down'
      const response = await decide(simulator, 'APPROVED')
      expect(response.status).toBe(200)
    })
  })

  describe('delivery control', function describeDelivery () {
    it('changes the delivery and reports it', async function changes () {
      const { app } = setUp()
      const changed = await request(app).put('/control/delivery')
        .send({ delivery: 'out-of-order' })
      const current = await request(app).get('/control/delivery')
      expect(changed.status).toBe(200)
      expect(current.body).toEqual({ delivery: 'out-of-order' })
    })

    it('rejects an unknown delivery', async function rejectsDelivery () {
      const response = await request(setUp().app).put('/control/delivery')
        .send({ delivery: 'never' })
      expect(response.status).toBe(400)
      expectErrorCode(response, 'INVALID_DELIVERY')
    })
  })
})
