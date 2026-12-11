import { randomUUID } from 'node:crypto'
import {
  createHttpPaymentGateway
} from
  '../../../../../../src/modules/skills/adapters/payments/http-payment-gateway'
import {
  createExternalServiceClient
  , ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import { createLogger } from '../../../../../../src/platform/logger'
import { closeServers, listen } from '../../../../http-servers'

const CALLBACK_URL = 'http://localhost:3000/payments/notifications'
const QUICK_POLICY = {
  timeoutMs: 500
  , retries: 1
  , retryDelayMs: 0
  , failureThreshold: 10
  , openMs: 1000
}

interface Answer {
  status: number
  body?: object
}

// A gateway that answers each request with the next answer of the list, and
// keeps what it received.
async function startGateway (answers: Answer[]): Promise<{
  url: string
  received: Array<{ method: string, url: string, body: string }>
}> {
  const received: Array<{ method: string, url: string, body: string }> = []
  const url = await listen(function answer (request, response) {
    let body = ''
    request.on('data', function read (chunk: Buffer) {
      body += chunk.toString()
    })
    request.on('end', function respond () {
      received.push({ method: request.method ?? '', url: request.url ?? ''
        , body })
      const next = answers.shift() ?? { status: 500 }
      response.writeHead(next.status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(next.body ?? {}))
    })
  })
  return { url, received }
}

function createGateway (url: string): ReturnType<
  typeof createHttpPaymentGateway> {
  return createHttpPaymentGateway(url, CALLBACK_URL
    , createExternalServiceClient('payments', QUICK_POLICY
      , createLogger('silent')))
}

describe('the payment gateway over HTTP', function describeGateway () {
  afterEach(closeServers)

  it('starts a payment with our id and the callback, and reads its state'
    , async function starts () {
      const gateway = await startGateway([{ status: 201
        , body: { status: 'APPROVED', version: 2 } }])
      const purchaseId = randomUUID()

      expect(await createGateway(gateway.url).start(purchaseId, 1000))
        .toEqual({ status: 'APPROVED', version: 2 })
      expect(JSON.parse(gateway.received[0].body))
        .toEqual({ purchaseId, amount: 1000, callbackUrl: CALLBACK_URL })
    })

  it('takes a refusal (422) as a rejected payment', async function refuses () {
    const gateway = await startGateway([{ status: 422 }])

    expect(await createGateway(gateway.url).start(randomUUID(), 100))
      .toEqual({ status: 'REJECTED', version: 1 })
  })

  it('retries another 4xx or an invalid state, and then gives up (R3)'
    , async function retries () {
      const gateway = await startGateway([{ status: 400 }
        , { status: 200, body: { status: 'PAID', version: 1 } }])

      await expect(createGateway(gateway.url).start(randomUUID(), 100))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      expect(gateway.received).toHaveLength(2)
    })

  it('finds the state of a payment, or null when the gateway does not know '
    + 'it', async function finds () {
    const gateway = await startGateway([
      { status: 200, body: { status: 'PENDING', version: 1 } }
      , { status: 404 }
    ])
    const payments = createGateway(gateway.url)
    const purchaseId = randomUUID()

    expect(await payments.find(purchaseId))
      .toEqual({ status: 'PENDING', version: 1 })
    expect(await payments.find(randomUUID())).toBeNull()
    expect(gateway.received[0]).toMatchObject({ method: 'GET'
      , url: `/payments/${purchaseId}` })
  })
})
