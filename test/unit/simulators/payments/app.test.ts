import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { createLogger } from '../../../../src/platform/logger'
import {
  createPaymentsSimulatorApp
  , type PaymentsControl
} from '../../../../src/simulators/payments/app'
import {
  createLedger
  , type Payment
} from '../../../../src/simulators/payments/ledger'

interface TestSimulator {
  app: ReturnType<typeof createPaymentsSimulatorApp>
  control: PaymentsControl
  notified: Payment[]
}

function setUp (
  outcome: PaymentsControl['outcome'] = 'approve'
): TestSimulator {
  const notified: Payment[] = []
  const control: PaymentsControl = {
    behavior: { mode: 'success', delayMs: 0 }
    , delivery: 'normal'
    , outcome
  }
  const app = createPaymentsSimulatorApp({
    logger: createLogger('silent')
    , ledger: createLedger(control)
    , notifier: {
      notify: function record (payment) {
        notified.push(payment)
      }
      , whenIdle: function idle () {
        return Promise.resolve()
      }
    }
    , control
  })
  return { app, control, notified }
}

interface PaymentRequest {
  purchaseId: string
  amount: number
  callbackUrl: string
}

function aPayment (): PaymentRequest {
  return {
    purchaseId: randomUUID()
    , amount: 500
    , callbackUrl: 'http://localhost:1/payments/notifications'
  }
}

describe('payments simulator', function describePaymentsSimulator () {
  it('approves a payment at once, answers its state and notifies it'
    , async function approves () {
      const { app, notified } = setUp('approve')
      const payment = aPayment()

      const response = await request(app).post('/payments').send(payment)

      expect(response.status).toBe(201)
      expect(response.body).toEqual({ purchaseId: payment.purchaseId
        , status: 'APPROVED', version: 2 })
      expect(notified.map(({ status }) => status))
        .toEqual(['PENDING', 'APPROVED'])
    })

  it('takes the purchase id as its key: a retried start charges once'
    , async function takesKey () {
      const { app, notified } = setUp('approve')
      const payment = aPayment()

      await request(app).post('/payments').send(payment)
      const repeated = await request(app).post('/payments').send(payment)

      expect(repeated.status).toBe(200)
      expect(repeated.body).toMatchObject({ status: 'APPROVED', version: 2 })
      expect(notified).toHaveLength(2)
    })

  it('leaves a payment pending until the demo decides it'
    , async function leavesPending () {
      const { app, notified } = setUp('pending')
      const payment = aPayment()

      const started = await request(app).post('/payments').send(payment)
      const decided = await request(app)
        .put(`/control/payments/${payment.purchaseId}/status`)
        .send({ status: 'REJECTED' })
      const again = await request(app)
        .put(`/control/payments/${payment.purchaseId}/status`)
        .send({ status: 'APPROVED' })

      expect(started.body).toMatchObject({ status: 'PENDING', version: 1 })
      expect(decided.body).toMatchObject({ status: 'REJECTED', version: 2 })
      expect(again.status).toBe(409)
      expect(notified.map(({ status }) => status))
        .toEqual(['PENDING', 'REJECTED'])
    })

  it('answers the state of a payment, or 404 when it does not know it'
    , async function finds () {
      const { app } = setUp('reject')
      const payment = aPayment()
      await request(app).post('/payments').send(payment)

      const found = await request(app).get(`/payments/${payment.purchaseId}`)
      const missing = await request(app).get(`/payments/${randomUUID()}`)

      expect(found.body).toMatchObject({ status: 'REJECTED' })
      expect(missing.status).toBe(404)
      expect(missing.body).toMatchObject(
        { error: { code: 'PAYMENT_NOT_FOUND' } })
    })

  it('changes the outcome and the delivery while it runs'
    , async function changesControl () {
      const { app, control } = setUp()

      const outcome = await request(app).put('/control/outcome')
        .send({ outcome: 'pending' })
      const delivery = await request(app).put('/control/delivery')
        .send({ delivery: 'lost' })
      const invalid = await request(app).put('/control/outcome')
        .send({ outcome: 'maybe' })

      expect([outcome.status, delivery.status, invalid.status])
        .toEqual([200, 200, 400])
      expect(control).toMatchObject({ outcome: 'pending', delivery: 'lost' })
    })

  it('rejects in reject mode, like the other simulators'
    , async function rejectsInMode () {
      const { app, control } = setUp()
      control.behavior = { mode: 'reject', delayMs: 0 }

      const response = await request(app).post('/payments').send(aPayment())

      expect(response.status).toBe(422)
    })

  it('rejects a payment without a valid purchase id or amount'
    , async function rejectsInvalid () {
      const { app } = setUp()

      const response = await request(app).post('/payments')
        .send({ ...aPayment(), amount: -1 })

      expect(response.status).toBe(400)
    })
})
