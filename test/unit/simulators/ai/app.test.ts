import request from 'supertest'
import { createLogger } from '../../../../src/platform/logger'
import { createAiSimulatorApp } from '../../../../src/simulators/ai/app'
import type { Behavior } from '../../../../src/simulators/ai/control'
import {
  IMPACTS
  , MAGNITUDES
} from '../../../../src/simulators/ai/evaluation'
import { captureLogs, type LogCapture } from '../../platform/log-capture'

const ROLL = {
  text: 'Cleared the dungeon without taking damage'
  , categories: [
    { name: 'combat', description: 'Fights and duels' }
    , { name: 'style', description: 'Looks and attitude' }
  ]
}
const DELAY_MS = 100

function setUp (
  behavior: Behavior = { mode: 'success', delayMs: 0 }
  , capture: LogCapture = captureLogs()
): ReturnType<typeof createAiSimulatorApp> {
  return createAiSimulatorApp({
    logger: createLogger('info', capture.destination)
    , control: { behavior }
  })
}

function expectErrorCode (response: request.Response, code: string): void {
  expect(response.body).toMatchObject({ error: { code } })
}

describe('AI simulator', function describeAiSimulator () {
  describe('in success mode', function describeSuccess () {
    it('answers with every field of the evaluation'
      , async function answersEvaluation () {
        const response = await request(setUp()).post('/evaluations').send(ROLL)
        expect(response.status).toBe(200)
        expect(response.body).toEqual({
          category: expect.stringMatching(/^(combat|style)$/) as string
          , impact: expect.stringMatching(
            new RegExp(`^(${IMPACTS.join('|')})$`)) as string
          , magnitude: expect.stringMatching(
            new RegExp(`^(${MAGNITUDES.join('|')})$`)) as string
          , confidence: 0.9
          , suggestedScore: expect.any(Number) as number
          , isConcreteAction: true
        })
      })

    it('gives the same roll the same evaluation', async function consistent () {
      const app = setUp()
      const first = await request(app).post('/evaluations').send(ROLL)
      const second = await request(app).post('/evaluations').send(ROLL)
      expect(second.body).toEqual(first.body)
    })

    it.each([
      ['no text', { ...ROLL, text: ' ' }]
      , ['no categories', { ...ROLL, categories: [] }]
      , ['a category without a name', { ...ROLL, categories: [{}] }]
      , ['a body that is not JSON', 'not json']
    ])('rejects a request with %s', async function rejectsRequest (name, body) {
      const response = await request(setUp()).post('/evaluations').send(body)
      expect(response.status).toBe(400)
      expectErrorCode(response, 'INVALID_EVALUATION_REQUEST')
    })

    it('never logs the text of the roll', async function hidesText () {
      const capture = captureLogs()
      await request(setUp(undefined, capture)).post('/evaluations').send(ROLL)
      expect(capture.lines.length).toBeGreaterThan(0)
      expect(JSON.stringify(capture.lines)).not.toContain(ROLL.text)
    })
  })

  it('rejects every request in reject mode', async function rejectMode () {
    const app = setUp({ mode: 'reject', delayMs: 0 })
    const response = await request(app).post('/evaluations').send(ROLL)
    expect(response.status).toBe(422)
    expectErrorCode(response, 'AI_REJECTED')
  })

  it('answers after the delay in delay mode', async function delayMode () {
    const app = setUp({ mode: 'delay', delayMs: DELAY_MS })
    const startedAt = performance.now()
    const response = await request(app).post('/evaluations').send(ROLL)
    expect(response.status).toBe(200)
    // Node may fire a timer about a millisecond early.
    expect(performance.now() - startedAt)
      .toBeGreaterThanOrEqual(DELAY_MS - 5)
  })

  it('closes the connection without answering in down mode'
    , async function downMode () {
      const app = setUp({ mode: 'down', delayMs: 0 })
      await expect(request(app).post('/evaluations').send(ROLL))
        .rejects.toThrow('socket hang up')
    })

  it('answers with low confidence in low-confidence mode'
    , async function lowConfidenceMode () {
      const app = setUp({ mode: 'low-confidence', delayMs: 0 })
      const response = await request(app).post('/evaluations').send(ROLL)
      expect(response.status).toBe(200)
      expect(response.body).toMatchObject({ confidence: 0.1 })
    })

  describe('control', function describeControl () {
    it('changes the mode and reports it', async function changesMode () {
      const app = setUp()
      const changed = await request(app).put('/control/mode')
        .send({ mode: 'low-confidence', delayMs: 0 })
      const current = await request(app).get('/control/mode')
      expect(changed.status).toBe(200)
      expect(current.body).toEqual({ mode: 'low-confidence', delayMs: 0 })
    })

    it('rejects a mode of the auth simulator', async function rejectsMode () {
      const response = await request(setUp()).put('/control/mode')
        .send({ mode: 'duplicate', delayMs: 0 })
      expect(response.status).toBe(400)
      expectErrorCode(response, 'INVALID_BEHAVIOR')
    })
  })
})
