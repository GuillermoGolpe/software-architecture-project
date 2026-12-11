import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  checkOllamaModel
  , createOllamaEvaluator
} from '../../../../../../src/modules/evaluation/adapters/ai/ollama'
import type {
  AiRequest
} from '../../../../../../src/modules/evaluation/application/ports'
import {
  createExternalServiceClient
  , ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import { createLogger } from '../../../../../../src/platform/logger'
import { closeServers, listen } from '../../../../http-servers'

const POLICY = {
  timeoutMs: 1000
  , retries: 1
  , retryDelayMs: 1
  , failureThreshold: 10
  , openMs: 1000
}
const MODEL = 'qwen2.5:7b'
const REQUEST: AiRequest = {
  roll: { description: 'Corrí 10 km', evidence: null }
  , categories: [{ name: 'Deportiva', description: 'deportes' }]
  , previousError: null
}
const EVALUATION = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'medium'
  , confidence: 0.9
  , suggestedScore: 25
  , isConcreteAction: true
}

interface Chat {
  path: string | undefined
  body: {
    model: string
    format: object
    options: object
    messages: Array<{ role: string, content: string }>
  }
}

// Plays Ollama: keeps each request and answers with the given status and
// message content.
async function startFakeOllama (status: number, content: string): Promise<{
  url: string
  chats: Chat[]
}> {
  const chats: Chat[] = []
  const url = await listen(function answer (
    request: IncomingMessage
    , response: ServerResponse
  ) {
    let text = ''
    request.on('data', function read (chunk: Buffer) {
      text += chunk.toString()
    })
    request.on('end', function reply () {
      chats.push({ path: request.url, body: JSON.parse(text) as Chat['body'] })
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ message: { role: 'assistant', content } }))
    })
  })
  return { url, chats }
}

function evaluatorFor (url: string): ReturnType<typeof createOllamaEvaluator> {
  return createOllamaEvaluator({ url, model: MODEL }
    , createExternalServiceClient('ai', POLICY, createLogger('silent')))
}

describe('createOllamaEvaluator', function describeOllamaEvaluator () {
  afterAll(closeServers)

  it('asks with the rubric first, the examples, and the roll last'
    , async function sendsChat () {
      const ollama = await startFakeOllama(200, JSON.stringify(EVALUATION))
      await evaluatorFor(ollama.url).evaluate(REQUEST)

      const [{ path, body }] = ollama.chats
      const roles = body.messages.map(({ role }) => role)
      expect(path).toBe('/api/chat')
      expect(body).toMatchObject({
        model: MODEL
        , stream: false
        , options: { temperature: 0, seed: expect.any(Number) as number }
        , format: { properties: { category: { enum: ['Deportiva'] } } }
      })
      expect(roles[0]).toBe('system')
      expect(roles).toContain('assistant')
      expect(body.messages.at(-1)).toEqual({
        role: 'user'
        , content: '<roll>\nDescription: Corrí 10 km\n</roll>'
      })
    })

  it('tells the AI why its previous answer was invalid'
    , async function sendsPreviousError () {
      const ollama = await startFakeOllama(200, JSON.stringify(EVALUATION))
      await evaluatorFor(ollama.url).evaluate(
        { ...REQUEST, previousError: 'magnitude must be one of minor' })
      expect(ollama.chats[0].body.messages.at(-1)?.content)
        .toContain('previous answer for this roll was invalid: '
          + 'magnitude must be one of minor')
    })

  it('returns the JSON of the message as the answer'
    , async function returnsAnswer () {
      const ollama = await startFakeOllama(200, JSON.stringify(EVALUATION))
      expect(await evaluatorFor(ollama.url).evaluate(REQUEST))
        .toEqual({ status: 'answered', answer: EVALUATION })
    })

  it('returns a message that is not JSON as it came, for the check to reject'
    , async function returnsText () {
      const ollama = await startFakeOllama(200, 'Deportiva, alta')
      expect(await evaluatorFor(ollama.url).evaluate(REQUEST))
        .toEqual({ status: 'answered', answer: 'Deportiva, alta' })
    })

  it('returns an empty message as it came, for the check to reject'
    , async function returnsEmpty () {
      const ollama = await startFakeOllama(200, '')
      expect(await evaluatorFor(ollama.url).evaluate(REQUEST))
        .toEqual({ status: 'answered', answer: '' })
    })

  it('reports a 4xx as a refusal, without retrying'
    , async function reportsRefusal () {
      const ollama = await startFakeOllama(400, '')
      expect(await evaluatorFor(ollama.url).evaluate(REQUEST)).toEqual({
        status: 'refused'
        , reason: 'The AI refused the request with 400'
      })
      expect(ollama.chats).toHaveLength(1)
    })

  it('retries a 5xx and then gives up', async function givesUp () {
    const ollama = await startFakeOllama(500, '')
    await expect(evaluatorFor(ollama.url).evaluate(REQUEST))
      .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
    expect(ollama.chats).toHaveLength(POLICY.retries + 1)
  })
})

// Plays the list of models of Ollama.
async function startFakeTags (status: number, body: unknown): Promise<string> {
  return await listen(function answer (request, response) {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(body))
  })
}

// Plays Ollama answering 404 to every chat, with the given models listed.
async function startOllamaAnswering404 (models: string[]): Promise<{
  url: string
  paths: Array<string | undefined>
}> {
  const paths: Array<string | undefined> = []
  const url = await listen(function answer (request, response) {
    paths.push(request.url)
    const isTags = request.url === '/api/tags'
    response.writeHead(isTags ? 200 : 404
      , { 'content-type': 'application/json' })
    response.end(JSON.stringify(isTags
      ? { models: models.map((name) => ({ name })) }
      : { error: 'not found' }))
  })
  return { url, paths }
}

describe('createOllamaEvaluator with a 404'
  , function describeOllamaNotFound () {
    afterAll(closeServers)

    it('fails like a fall of the AI when the model is missing, and retries'
      , async function missingModel () {
        const ollama = await startOllamaAnswering404(['llama3:8b'])
        const error: unknown = await evaluatorFor(ollama.url)
          .evaluate(REQUEST).catch((thrown: unknown) => thrown)

        expect(error).toBeInstanceOf(ExternalServiceUnavailableError)
        expect((error as Error).cause).toEqual(
          new Error(`Ollama does not have the model ${MODEL}: `
            + `docker compose exec ollama ollama pull ${MODEL}`))
        expect(ollama.paths).toEqual(
          Array(POLICY.retries + 1).fill(['/api/chat', '/api/tags']).flat())
      })

    it('reports a refusal when the model is there'
      , async function presentModel () {
        const ollama = await startOllamaAnswering404([MODEL])
        expect(await evaluatorFor(ollama.url).evaluate(REQUEST)).toEqual({
          status: 'refused'
          , reason: 'The AI refused the request with 404'
        })
        expect(ollama.paths).toEqual(['/api/chat', '/api/tags'])
      })
  })

describe('checkOllamaModel', function describeCheckOllamaModel () {
  afterAll(closeServers)

  function client (): ReturnType<typeof createExternalServiceClient> {
    return createExternalServiceClient('ai', POLICY, createLogger('silent'))
  }

  it.each([
    [MODEL, MODEL]
    , ['llama3', 'llama3:latest']
  ])('finds %s listed as %s', async function ready (model, listed) {
    const url = await startFakeTags(200, { models: [{ name: listed }] })
    expect(await checkOllamaModel({ url, model }, client())).toBe('ready')
  })

  it.each([
    { models: [{ name: 'llama3:8b' }] }
    , { models: [] }
    , { nothing: true }
  ])('says the model is missing with %j', async function missing (body) {
    const url = await startFakeTags(200, body)
    expect(await checkOllamaModel({ url, model: MODEL }, client()))
      .toBe('missing')
  })

  it('fails like any call when Ollama fails or nothing listens'
    , async function unreachable () {
      const failing = await startFakeTags(500, {})
      await expect(checkOllamaModel({ url: failing, model: MODEL }, client()))
        .rejects.toThrow(ExternalServiceUnavailableError)
      await expect(checkOllamaModel(
        { url: 'http://127.0.0.1:1', model: MODEL }, client()))
        .rejects.toThrow(ExternalServiceUnavailableError)
    })
})
