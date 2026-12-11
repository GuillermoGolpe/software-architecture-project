import {
  checkAiModel
  , createAiEvaluation
} from '../../../../src/modules/evaluation'
import type { AiConfig } from '../../../../src/platform/config'
import { createLogger } from '../../../../src/platform/logger'
import { captureLogs } from '../../platform/log-capture'
import { createAiSimulatorApp } from '../../../../src/simulators/ai/app'
import { closeServers, listen } from '../../http-servers'
import {
  LETTER_CATEGORIES
} from '../../../../src/platform/database/demo-rules'
import { createInMemoryCategories } from './in-memory-adapters'

const POLICY = {
  timeoutMs: 1000
  , retries: 1
  , retryDelayMs: 1
  , failureThreshold: 10
  , openMs: 1000
}

describe('createAiEvaluation', function describeCreateAiEvaluation () {
  afterAll(closeServers)

  it('evaluates with the provider of the config and the categories it gets'
    , async function evaluatesWithSimulator () {
      const logger = createLogger('silent')
      const simulatorUrl = await listen(createAiSimulatorApp({
        logger
        , control: { behavior: { mode: 'success', delayMs: 0 } }
      }))
      const askAi = createAiEvaluation({
        provider: 'simulator'
        // Nothing listens here: the simulator must answer, not Ollama.
        , ollamaUrl: 'http://127.0.0.1:1'
        , ollamaModel: 'unused'
        , simulatorUrl
        , policy: POLICY
      }, logger, createInMemoryCategories(LETTER_CATEGORIES))

      const outcome = await askAi(
        { description: 'Corrí 10 km', evidence: null }, null)
      expect(outcome).toMatchObject({ status: 'valid' })
      expect(outcome.categories).toHaveLength(7)
    })
})

describe('checkAiModel', function describeCheckAiModel () {
  afterAll(closeServers)

  async function ollamaWith (models: string[]): Promise<AiConfig> {
    const ollamaUrl = await listen(function answer (request, response) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ models: models.map((name) => ({ name })) }))
    })
    return {
      provider: 'ollama'
      , ollamaUrl
      , ollamaModel: 'qwen2.5:7b'
      , simulatorUrl: 'http://127.0.0.1:1'
      , policy: POLICY
    }
  }

  it('passes when Ollama has the model', async function passes () {
    const ai = await ollamaWith(['qwen2.5:7b'])
    await expect(checkAiModel(ai, createLogger('silent'))).resolves
      .toBeUndefined()
  })

  it('fails with the command to pull a missing model'
    , async function failsMissing () {
      const ai = await ollamaWith(['qwen2.5:3b'])
      await expect(checkAiModel(ai, createLogger('silent'))).rejects
        .toThrow('ollama pull qwen2.5:7b')
    })

  it('only warns when Ollama does not answer, so the rolls wait for it'
    , async function warnsUnreachable () {
      const logs = captureLogs()
      const ai = { ...await ollamaWith([]), ollamaUrl: 'http://127.0.0.1:1' }
      await checkAiModel(ai, createLogger('info', logs.destination))
      expect(logs.lines).toContainEqual(
        expect.objectContaining({ level: 'warn', service: 'ai' }))
    })

  it('checks nothing with the simulator', async function skipsSimulator () {
    const ai = { ...await ollamaWith([]), provider: 'simulator' as const }
    await expect(checkAiModel(ai, createLogger('silent'))).resolves
      .toBeUndefined()
  })
})
