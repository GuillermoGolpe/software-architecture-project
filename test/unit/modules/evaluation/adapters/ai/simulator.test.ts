import {
  createSimulatorEvaluator
} from '../../../../../../src/modules/evaluation/adapters/ai/simulator'
import {
  createExternalServiceClient
  , ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import { createLogger } from '../../../../../../src/platform/logger'
import { createAiSimulatorApp } from '../../../../../../src/simulators/ai/app'
import type { Behavior } from '../../../../../../src/simulators/ai/control'
import { closeServers, listen } from '../../../../http-servers'

const POLICY = {
  timeoutMs: 500
  , retries: 1
  , retryDelayMs: 1
  , failureThreshold: 10
  , openMs: 1000
}
const REQUEST = {
  roll: { description: 'Corrí 10 km', evidence: 'Strava' }
  , categories: [{ name: 'Deportiva', description: 'deportes' }]
  , previousError: null
}

// The real simulator over HTTP, in the given mode.
async function evaluatorIn (
  behavior: Behavior
): Promise<ReturnType<typeof createSimulatorEvaluator>> {
  const logger = createLogger('silent')
  const url = await listen(
    createAiSimulatorApp({ logger, control: { behavior } }))
  return createSimulatorEvaluator(url
    , createExternalServiceClient('ai', POLICY, logger))
}

describe('createSimulatorEvaluator', function describeSimulatorEvaluator () {
  afterAll(closeServers)

  it('returns the answer of the simulator', async function returnsAnswer () {
    const evaluator = await evaluatorIn({ mode: 'success', delayMs: 0 })
    expect(await evaluator.evaluate(REQUEST)).toEqual({
      status: 'answered'
      , answer: expect.objectContaining({
        category: 'Deportiva'
        , confidence: 0.9
      }) as object
    })
  })

  it('returns a low confidence in that mode', async function lowConfidence () {
    const evaluator = await evaluatorIn({ mode: 'low-confidence', delayMs: 0 })
    expect(await evaluator.evaluate(REQUEST)).toMatchObject(
      { answer: { confidence: 0.1 } })
  })

  it('reports a rejection as a refusal', async function reportsRefusal () {
    const evaluator = await evaluatorIn({ mode: 'reject', delayMs: 0 })
    expect(await evaluator.evaluate(REQUEST)).toEqual({
      status: 'refused'
      , reason: 'The AI refused the request with 422'
    })
  })

  it.each([
    { mode: 'down', delayMs: 0 }
    , { mode: 'delay', delayMs: POLICY.timeoutMs + 500 }
  ] as Behavior[])('gives up when the simulator is $mode'
    , async function givesUp (behavior) {
      const evaluator = await evaluatorIn(behavior)
      await expect(evaluator.evaluate(REQUEST))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
    })
})
