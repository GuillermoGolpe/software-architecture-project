import {
  createHttpCnaService
} from '../../../../../../src/modules/farmers/adapters/cna/http-cna-service'
import {
  createExternalServiceClient
  , ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import { createLogger } from '../../../../../../src/platform/logger'
import { captureLogs } from '../../../../platform/log-capture'
import {
  type RunningCnaSimulator
  , startCnaSimulator
  , stopCnaSimulators
} from '../../../../simulators/cna/running-simulator'

const SUBMISSION = { id: 'request-1', fullName: 'Ana Pérez'
  , specialties: ['aura de fuego'] }
const POLICY = { timeoutMs: 300, retries: 2, retryDelayMs: 0
  , failureThreshold: 10, openMs: 1000 }

function createService (
  simulator: RunningCnaSimulator
): ReturnType<typeof createHttpCnaService> {
  return createHttpCnaService(simulator.url, 'http://localhost:1/notices'
    , createExternalServiceClient('cna', POLICY
      , createLogger('silent', captureLogs().destination)))
}

describe('HTTP CNA service', function describeHttpCnaService () {
  afterAll(stopCnaSimulators)

  it('gets the version of a submission the CNA accepted'
    , async function accepts () {
      const service = createService(await startCnaSimulator())
      expect(await service.submit(SUBMISSION))
        .toEqual({ status: 'accepted' })
    })

  it('finds the same request when the first answer is lost (R4)'
    , async function retriesDuplicate () {
      const simulator = await startCnaSimulator({
        behavior: { mode: 'duplicate', delayMs: 0 }, delivery: 'normal' })
      expect(await createService(simulator).submit(SUBMISSION))
        .toEqual({ status: 'accepted' })
    })

  it('reports a rejection without retrying', async function rejects () {
    const simulator = await startCnaSimulator({
      behavior: { mode: 'reject', delayMs: 0 }, delivery: 'normal' })
    expect(await createService(simulator).submit(SUBMISSION))
      .toEqual({ status: 'rejected' })
  })

  it.each([['down'], ['delay']] as const)(
    'fails as unavailable when the CNA is %s (R3)'
    , async function failsWhenUnavailable (mode) {
      const simulator = await startCnaSimulator({
        behavior: { mode, delayMs: 1000 }, delivery: 'normal' })
      await expect(createService(simulator).submit(SUBMISSION))
        .rejects.toThrow(ExternalServiceUnavailableError)
    })
})
