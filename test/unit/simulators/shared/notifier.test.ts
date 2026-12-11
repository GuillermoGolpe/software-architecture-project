import { createNotifier } from '../../../../src/simulators/shared/notifier'
import {
  type Backend
  , capturingLogger
  , createSigning
  , startBackend
} from '../cna/fixtures'
import { closeServers } from '../../http-servers'

interface Payment {
  id: string
  callbackUrl: string
  status: string
  version: number
}

async function setUp (delivery: 'lost' | 'out-of-order'): Promise<{
  backend: Backend
  notifier: ReturnType<typeof createNotifier<Payment>>
  readNotice: (token: string) => Promise<Record<string, unknown>>
}> {
  const backend = await startBackend()
  const { sign, readNotice } = await createSigning()
  const notifier = createNotifier<Payment>({
    name: 'Payment notice'
    , idField: 'purchaseId'
    , claimsOf: (payment) => ({ status: payment.status
      , version: payment.version })
    , logFieldsOf: (payment) => ({ paymentStatus: payment.status })
    , sign
    , logger: capturingLogger().logger
    , control: { delivery }
    , retries: 0
    , retryDelayMs: 0
    , timeoutMs: 1000
  })
  return { backend, notifier, readNotice }
}

function payment (backend: Backend, status: string, version: number)
  : Payment {
  return { id: 'purchase-1', callbackUrl: backend.url, status, version }
}

// The deliveries the CNA does not have; its tests cover the others.
describe('shared notifier', function describeNotifier () {
  afterEach(closeServers)

  it('never sends a notice in lost mode, so the backend has to ask'
    , async function losesNotices () {
      const { backend, notifier } = await setUp('lost')

      notifier.notify(payment(backend, 'APPROVED', 2))
      await notifier.whenIdle()

      expect(backend.tokens).toEqual([])
    })

  it('sends the approval before the pending notice in out-of-order mode'
    , async function reorders () {
      const { backend, notifier, readNotice } = await setUp('out-of-order')

      notifier.notify(payment(backend, 'PENDING', 1))
      notifier.notify(payment(backend, 'APPROVED', 2))
      await notifier.whenIdle()

      const notices = await Promise.all(backend.tokens.map(readNotice))
      expect(notices.map(({ status }) => status))
        .toEqual(['APPROVED', 'PENDING'])
    })
})
